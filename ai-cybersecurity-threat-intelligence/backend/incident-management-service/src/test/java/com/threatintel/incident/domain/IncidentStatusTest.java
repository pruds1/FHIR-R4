package com.threatintel.incident.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

class IncidentStatusTest {

    private static final Map<IncidentStatus, Set<IncidentStatus>> EXPECTED = Map.of(
            IncidentStatus.NEW, Set.of(IncidentStatus.INVESTIGATING),
            IncidentStatus.INVESTIGATING, Set.of(IncidentStatus.ESCALATED, IncidentStatus.RESOLVED),
            IncidentStatus.ESCALATED, Set.of(IncidentStatus.INVESTIGATING, IncidentStatus.RESOLVED),
            IncidentStatus.RESOLVED, Set.of(IncidentStatus.CLOSED, IncidentStatus.INVESTIGATING),
            IncidentStatus.CLOSED, Set.of());

    @Test
    void everyTransitionMatchesTheContractTable() {
        for (IncidentStatus from : IncidentStatus.values()) {
            for (IncidentStatus to : IncidentStatus.values()) {
                assertThat(from.canMoveTo(to))
                        .as("%s -> %s", from, to)
                        .isEqualTo(EXPECTED.get(from).contains(to));
            }
        }
    }

    @Test
    void closedIsFinal() {
        for (IncidentStatus to : IncidentStatus.values()) {
            assertThat(IncidentStatus.CLOSED.canMoveTo(to)).isFalse();
        }
    }

    @Test
    void onlyResolvingAndClosingNeedTheClosePermission() {
        assertThat(IncidentStatus.RESOLVED.needsClosePermission()).isTrue();
        assertThat(IncidentStatus.CLOSED.needsClosePermission()).isTrue();
        assertThat(IncidentStatus.INVESTIGATING.needsClosePermission()).isFalse();
        assertThat(IncidentStatus.ESCALATED.needsClosePermission()).isFalse();
    }

    @Test
    void riskScoreMapsToSeverityBands() {
        assertThat(Severity.fromRiskScore(0)).isEqualTo(Severity.INFO);
        assertThat(Severity.fromRiskScore(15)).isEqualTo(Severity.LOW);
        assertThat(Severity.fromRiskScore(40)).isEqualTo(Severity.MEDIUM);
        assertThat(Severity.fromRiskScore(65)).isEqualTo(Severity.HIGH);
        assertThat(Severity.fromRiskScore(85)).isEqualTo(Severity.CRITICAL);
        assertThat(Severity.parse("nonsense")).isEmpty();
    }
}
