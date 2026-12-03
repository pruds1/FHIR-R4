package com.threatintel.auth.service;

import com.threatintel.auth.domain.RoleEntity;
import com.threatintel.auth.domain.UserEntity;
import com.threatintel.auth.repo.Repositories.RefreshTokenRepository;
import com.threatintel.auth.repo.Repositories.RoleRepository;
import com.threatintel.auth.repo.Repositories.UserRepository;
import com.threatintel.auth.service.AuthService.UserView;
import com.threatintel.auth.service.Errors.BadRequestException;
import com.threatintel.auth.service.Errors.ConflictException;
import com.threatintel.auth.service.Errors.NotFoundException;
import java.time.Clock;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class UserService {

    private final UserRepository users;
    private final RoleRepository roles;
    private final RefreshTokenRepository refreshTokens;
    private final PasswordEncoder encoder;
    private final AuditService audit;
    private final Clock clock;

    public UserService(
            UserRepository users,
            RoleRepository roles,
            RefreshTokenRepository refreshTokens,
            PasswordEncoder encoder,
            AuditService audit,
            Clock clock) {
        this.users = users;
        this.roles = roles;
        this.refreshTokens = refreshTokens;
        this.encoder = encoder;
        this.audit = audit;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public Page<UserView> list(Pageable pageable) {
        return users.findAll(pageable).map(AuthService::view);
    }

    @Transactional(readOnly = true)
    public List<RoleEntity> allRoles() {
        return roles.findAll();
    }

    @Transactional
    public UserView create(String username, String email, String password, Set<String> roleNames, String actor) {
        String normalized = AuthService.normalize(username);
        if (users.existsByUsername(normalized)) {
            throw new ConflictException("Username is already in use");
        }
        if (users.existsByEmailIgnoreCase(email)) {
            throw new ConflictException("Email is already in use");
        }
        Set<RoleEntity> resolved = resolveRoles(roleNames);
        UserEntity saved = users.save(new UserEntity(normalized, email.trim(), encoder.encode(password), resolved, clock.instant()));
        audit.record(actor, "user.create", "User", saved.getId().toString(), null,
                Map.of("username", saved.getUsername(), "roles", saved.roleNames()));
        return AuthService.view(saved);
    }

    @Transactional
    public UserView update(UUID id, String email, Boolean enabled, Set<String> roleNames, String password, String actor) {
        UserEntity user = users.findById(id).orElseThrow(() -> new NotFoundException("User not found"));
        Instant now = clock.instant();
        Set<String> changed = new HashSet<>();
        if (email != null && !email.equalsIgnoreCase(user.getEmail())) {
            if (users.existsByEmailIgnoreCase(email)) {
                throw new ConflictException("Email is already in use");
            }
            user.setEmail(email.trim(), now);
            changed.add("email");
        }
        if (enabled != null && enabled != user.isEnabled()) {
            user.setEnabled(enabled, now);
            changed.add("enabled");
            if (!enabled) {
                refreshTokens.revokeAllForUser(user.getId(), now);
            }
        }
        if (roleNames != null) {
            user.setRoles(resolveRoles(roleNames), now);
            changed.add("roles");
        }
        if (password != null) {
            user.setPasswordHash(encoder.encode(password), now);
            refreshTokens.revokeAllForUser(user.getId(), now);
            changed.add("password");
        }
        users.save(user);
        audit.record(actor, "user.update", "User", user.getId().toString(), null, Map.of("changed", changed));
        return AuthService.view(user);
    }

    private Set<RoleEntity> resolveRoles(Set<String> names) {
        List<RoleEntity> found = roles.findByNameIn(names);
        if (found.size() != names.size()) {
            throw new BadRequestException("One or more roles do not exist");
        }
        return new HashSet<>(found);
    }
}
