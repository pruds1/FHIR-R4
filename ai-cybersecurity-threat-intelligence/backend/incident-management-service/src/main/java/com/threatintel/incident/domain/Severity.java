package com.threatintel.incident.domain;

import java.util.Locale;
import java.util.Optional;

public enum Severity {
    INFO,
    LOW,
    MEDIUM,
    HIGH,
    CRITICAL;

    public static Optional<Severity> parse(String value) {
        if (value == null) {
            return Optional.empty();
        }
        try {
            return Optional.of(valueOf(value.trim().toUpperCase(Locale.ROOT)));
        } catch (IllegalArgumentException ex) {
            return Optional.empty();
        }
    }

    public static Severity fromRiskScore(int score) {
        if (score >= 85) {
            return CRITICAL;
        }
        if (score >= 65) {
            return HIGH;
        }
        if (score >= 40) {
            return MEDIUM;
        }
        return score >= 15 ? LOW : INFO;
    }
}
