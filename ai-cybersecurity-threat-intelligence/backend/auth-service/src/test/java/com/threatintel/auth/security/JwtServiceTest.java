package com.threatintel.auth.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.threatintel.auth.config.AppProperties;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtException;

class JwtServiceTest {

    private static String secret() {
        return UUID.randomUUID() + "-" + UUID.randomUUID();
    }

    private static AppProperties props(String secret, String issuer) {
        return new AppProperties(
                new AppProperties.Security(secret, issuer, Duration.ofMinutes(30), Duration.ofHours(8), Duration.ofMinutes(15), 5),
                new AppProperties.Seed(false, "admin", "admin@example.org", ""));
    }

    @Test
    void issuedTokenCarriesTheContractClaims() {
        JwtService service = new JwtService(props(secret(), "threatintel-auth"), Clock.systemUTC());
        UUID id = UUID.randomUUID();
        String token = service.issueAccessToken(id, "alice", List.of("SOC_MANAGER"), List.of("alerts:read", "incidents:assign"));

        Jwt jwt = service.decoder().decode(token);
        assertThat(jwt.getSubject()).isEqualTo(id.toString());
        assertThat(jwt.getClaimAsString("iss")).isEqualTo("threatintel-auth");
        assertThat(jwt.getClaimAsString("username")).isEqualTo("alice");
        assertThat(jwt.getClaimAsStringList("roles")).containsExactly("SOC_MANAGER");
        assertThat(jwt.getClaimAsStringList("permissions")).containsExactly("alerts:read", "incidents:assign");
        assertThat(Duration.between(jwt.getIssuedAt(), jwt.getExpiresAt())).isEqualTo(Duration.ofMinutes(30));
    }

    @Test
    void expiredTokensAreRejected() {
        Clock past = Clock.fixed(Instant.now().minus(Duration.ofHours(2)), ZoneOffset.UTC);
        String sharedSecret = secret();
        String token = new JwtService(props(sharedSecret, "threatintel-auth"), past)
                .issueAccessToken(UUID.randomUUID(), "bob", List.of("VIEWER"), List.of());
        JwtService now = new JwtService(props(sharedSecret, "threatintel-auth"), Clock.systemUTC());
        assertThatThrownBy(() -> now.decoder().decode(token)).isInstanceOf(JwtException.class);
    }

    @Test
    void tokensSignedWithAnotherSecretAreRejected() {
        String token = new JwtService(props(secret(), "threatintel-auth"), Clock.systemUTC())
                .issueAccessToken(UUID.randomUUID(), "mallory", List.of("ADMIN"), List.of("users:manage"));
        JwtService verifier = new JwtService(props(secret(), "threatintel-auth"), Clock.systemUTC());
        assertThatThrownBy(() -> verifier.decoder().decode(token)).isInstanceOf(JwtException.class);
    }

    @Test
    void tokensFromAnotherIssuerAreRejected() {
        String sharedSecret = secret();
        String token = new JwtService(props(sharedSecret, "someone-else"), Clock.systemUTC())
                .issueAccessToken(UUID.randomUUID(), "eve", List.of("VIEWER"), List.of());
        JwtService verifier = new JwtService(props(sharedSecret, "threatintel-auth"), Clock.systemUTC());
        assertThatThrownBy(() -> verifier.decoder().decode(token)).isInstanceOf(JwtException.class);
    }

    @Test
    void shortSecretsAreRefusedAtStartup() {
        assertThatThrownBy(() -> new JwtService(props("too-short", "threatintel-auth"), Clock.systemUTC()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("32");
    }
}
