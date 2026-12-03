package com.threatintel.ingestion.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app")
public record AppProperties(Security security, Kafka kafka, Redis redis, Limits limits) {

    public record Security(String jwtSecret, String issuer) {}

    public record Kafka(boolean enabled, String topic) {}

    public record Redis(boolean enabled, Duration dedupTtl) {}

    public record Limits(int maxBatchSize, int maxCsvRows, int maxCsvBytes, int maxRawEventChars) {}
}
