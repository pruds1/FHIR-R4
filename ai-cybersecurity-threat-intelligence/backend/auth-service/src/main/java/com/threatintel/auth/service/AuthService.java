package com.threatintel.auth.service;

import com.threatintel.auth.config.AppProperties;
import com.threatintel.auth.domain.RefreshTokenEntity;
import com.threatintel.auth.domain.UserEntity;
import com.threatintel.auth.repo.Repositories.RefreshTokenRepository;
import com.threatintel.auth.repo.Repositories.UserRepository;
import com.threatintel.auth.security.JwtService;
import com.threatintel.auth.service.Errors.InvalidCredentialsException;
import com.threatintel.auth.service.Errors.InvalidRefreshTokenException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

    private final UserRepository users;
    private final RefreshTokenRepository refreshTokens;
    private final PasswordEncoder encoder;
    private final JwtService jwt;
    private final AuditService audit;
    private final AppProperties properties;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();
    /** Verified on unknown usernames so response time does not reveal whether an account exists. */
    private final String timingHash;

    public AuthService(
            UserRepository users,
            RefreshTokenRepository refreshTokens,
            PasswordEncoder encoder,
            JwtService jwt,
            AuditService audit,
            AppProperties properties,
            Clock clock) {
        this.users = users;
        this.refreshTokens = refreshTokens;
        this.encoder = encoder;
        this.jwt = jwt;
        this.audit = audit;
        this.properties = properties;
        this.clock = clock;
        this.timingHash = encoder.encode("timing-equalisation-value");
    }

    public record Tokens(String accessToken, String refreshToken, long expiresIn, UserView user) {}

    public record UserView(String id, String username, String email, java.util.Set<String> roles, java.util.Set<String> permissions) {}

    @Transactional(noRollbackFor = InvalidCredentialsException.class)
    public Tokens login(String rawUsername, String password, String clientIp) {
        String username = normalize(rawUsername);
        Instant now = clock.instant();
        UserEntity user = users.findByUsername(username).orElse(null);
        if (user == null) {
            encoder.matches(password, timingHash);
            audit.record(username, "auth.login.failure", "User", null, clientIp, Map.of("reason", "unknown_user"));
            throw new InvalidCredentialsException();
        }
        if (!user.isEnabled()) {
            encoder.matches(password, timingHash);
            audit.record(username, "auth.login.failure", "User", user.getId().toString(), clientIp, Map.of("reason", "disabled"));
            throw new InvalidCredentialsException();
        }
        if (user.isLocked(now)) {
            encoder.matches(password, timingHash);
            audit.record(username, "auth.login.blocked", "User", user.getId().toString(), clientIp, Map.of("reason", "locked"));
            throw new InvalidCredentialsException();
        }
        if (!encoder.matches(password, user.getPasswordHash())) {
            user.recordFailure(properties.security().maxFailedAttempts(), properties.security().lockDuration(), now);
            users.save(user);
            boolean lockedNow = user.isLocked(now);
            audit.record(username, lockedNow ? "auth.account.locked" : "auth.login.failure", "User",
                    user.getId().toString(), clientIp, Map.of("reason", "bad_password"));
            throw new InvalidCredentialsException();
        }
        user.recordSuccess(now);
        users.save(user);
        audit.record(username, "auth.login.success", "User", user.getId().toString(), clientIp, Map.of());
        return issue(user, now);
    }

    @Transactional(noRollbackFor = InvalidRefreshTokenException.class)
    public Tokens refresh(String presentedToken, String clientIp) {
        Instant now = clock.instant();
        RefreshTokenEntity stored = refreshTokens.findByTokenHash(hash(presentedToken)).orElse(null);
        if (stored == null) {
            throw new InvalidRefreshTokenException();
        }
        if (stored.isRevoked()) {
            // A revoked token is being replayed: assume theft and end every session for this user.
            refreshTokens.revokeAllForUser(stored.getUserId(), now);
            audit.record(stored.getUserId().toString(), "auth.refresh.reuse_detected", "User",
                    stored.getUserId().toString(), clientIp, Map.of());
            throw new InvalidRefreshTokenException();
        }
        if (stored.isExpired(now)) {
            throw new InvalidRefreshTokenException();
        }
        UserEntity user = users.findById(stored.getUserId()).orElseThrow(InvalidRefreshTokenException::new);
        if (!user.isEnabled() || user.isLocked(now)) {
            stored.revoke(now);
            throw new InvalidRefreshTokenException();
        }
        stored.revoke(now);
        audit.record(user.getUsername(), "auth.refresh", "User", user.getId().toString(), clientIp, Map.of());
        return issue(user, now);
    }

    @Transactional
    public void logout(String presentedToken, String clientIp) {
        refreshTokens.findByTokenHash(hash(presentedToken)).ifPresent(token -> {
            token.revoke(clock.instant());
            audit.record(token.getUserId().toString(), "auth.logout", "User", token.getUserId().toString(), clientIp, Map.of());
        });
    }

    private Tokens issue(UserEntity user, Instant now) {
        String access = jwt.issueAccessToken(user.getId(), user.getUsername(), user.roleNames(), user.permissionNames());
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String refresh = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        refreshTokens.save(new RefreshTokenEntity(
                user.getId(), hash(refresh), now.plus(properties.security().refreshTtl()), now));
        return new Tokens(access, refresh, jwt.accessTtlSeconds(), view(user));
    }

    public static UserView view(UserEntity user) {
        return new UserView(user.getId().toString(), user.getUsername(), user.getEmail(), user.roleNames(), user.permissionNames());
    }

    public static String normalize(String username) {
        return username == null ? "" : username.trim().toLowerCase(Locale.ROOT);
    }

    static String hash(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
