package com.threatintel.auth.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app")
public record AppProperties(Security security, Seed seed) {

    public record Security(
            String jwtSecret,
            String issuer,
            Duration accessTtl,
            Duration refreshTtl,
            Duration lockDuration,
            int maxFailedAttempts) {}

    public record Seed(boolean enabled, String username, String email, String password) {}
}
