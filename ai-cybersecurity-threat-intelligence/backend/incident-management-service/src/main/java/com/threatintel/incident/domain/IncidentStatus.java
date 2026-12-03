package com.threatintel.incident.domain;

import java.util.Map;
import java.util.Set;

/** Incident lifecycle from docs/architecture/CONTRACT.md. CLOSED is final. */
public enum IncidentStatus {
    NEW,
    INVESTIGATING,
    ESCALATED,
    RESOLVED,
    CLOSED;

    private static final Map<IncidentStatus, Set<IncidentStatus>> ALLOWED = Map.of(
            NEW, Set.of(INVESTIGATING),
            INVESTIGATING, Set.of(ESCALATED, RESOLVED),
            ESCALATED, Set.of(INVESTIGATING, RESOLVED),
            RESOLVED, Set.of(CLOSED, INVESTIGATING),
            CLOSED, Set.of());

    public boolean canMoveTo(IncidentStatus next) {
        return ALLOWED.get(this).contains(next);
    }

    /** Resolving or closing needs the incidents:close permission (SOC manager and admin). */
    public boolean needsClosePermission() {
        return this == RESOLVED || this == CLOSED;
    }

    public boolean isOpen() {
        return this == NEW || this == INVESTIGATING || this == ESCALATED;
    }
}
