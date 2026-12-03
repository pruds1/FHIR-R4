package com.threatintel.incident.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app")
public record AppProperties(Security security, Kafka kafka, Incident incident) {

    public record Security(String jwtSecret, String issuer) {}

    public record Kafka(boolean enabled) {}

    public record Incident(int autoCreateMinRiskScore) {}
}
