package com.threatintel.incident;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.threatintel.incident.service.AlertIngestionService;
import com.threatintel.incident.service.IncidentRepository;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

class AlertIngestionIT extends PostgresIntegrationTest {

    @Autowired AlertIngestionService ingestion;
    @Autowired IncidentRepository repository;
    @Autowired JdbcTemplate jdbc;

    private String event() {
        String eventId = "evt-" + UUID.randomUUID();
        jdbc.update("INSERT INTO security_events (event_id, \"timestamp\", source, event_type, severity) VALUES (?, now(), 'AUTHENTICATION', 'LOGIN_FAILURE', 'HIGH')", eventId);
        return eventId;
    }

    private static String alert(String alertId, int score, String classification, String... eventIds) {
        String ids = String.join("\",\"", eventIds);
        return "{\"alertId\":\"" + alertId + "\",\"detector\":\"RULE\",\"classification\":\"" + classification
                + "\",\"severity\":\"HIGH\",\"riskScore\":" + score + ",\"title\":\"Failed login burst\",\"eventIds\":[\"" + ids + "\"]}";
    }

    @Test
    void anAlertCreatesOneIncidentEvenWhenDeliveredTwice() {
        String alertId = UUID.randomUUID().toString();
        String known = event();
        String payload = alert(alertId, 80, "ALERT", known, "evt-does-not-exist");

        UUID first = ingestion.handleAlert(payload);
        UUID second = ingestion.handleAlert(payload);

        assertThat(first).isNotNull();
        assertThat(second).isNull();
        assertThat(repository.eventIds(first)).containsExactly(known);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM incidents WHERE correlation_id = ?", Integer.class, "alert:" + alertId)).isEqualTo(1);
        assertThat(repository.timeline(first)).extracting(entry -> entry.action()).contains("incident.created_from_alert");
    }

    @Test
    void lowRiskAlertsDoNotCreateIncidents() {
        assertThat(ingestion.handleAlert(alert(UUID.randomUUID().toString(), 20, "ALERT", event()))).isNull();
    }

    @Test
    void anAlertCannotArriveAlreadyVerified() {
        UUID id = ingestion.handleAlert(alert(UUID.randomUUID().toString(), 90, "VERIFIED_INCIDENT", event()));
        assertThat(repository.findById(id).orElseThrow().classification()).isEqualTo("ALERT");
        assertThat(repository.findById(id).orElseThrow().status()).isEqualTo("NEW");
    }

    @Test
    void malformedMessagesAreRejectedAsPoisonMessages() {
        assertThatThrownBy(() -> ingestion.handleAlert("not json")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> ingestion.handleAlert("{\"alertId\":\"a\",\"title\":\"t\",\"riskScore\":900}")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> ingestion.handleAlert("{\"title\":\"t\",\"riskScore\":70}")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void correlationsCreateOneIncidentAndLaterMessagesRaiseItsRiskAndAddEvents() {
        String correlationId = UUID.randomUUID().toString();
        String first = event();
        String second = event();
        String createPayload = "{\"correlationId\":\"" + correlationId + "\",\"title\":\"Credential attack chain\",\"riskScore\":70,"
                + "\"rationale\":\"Failed logins then a success.\",\"eventIds\":[\"" + first + "\"]}";
        String updatePayload = "{\"correlationId\":\"" + correlationId + "\",\"title\":\"Credential attack chain\",\"riskScore\":88,"
                + "\"eventIds\":[\"" + first + "\",\"" + second + "\"]}";

        UUID id = ingestion.handleCorrelation(createPayload);
        assertThat(ingestion.handleCorrelation(updatePayload)).isNull();

        var incident = repository.findByCorrelation("corr:" + correlationId).orElseThrow();
        assertThat(incident.id()).isEqualTo(id);
        assertThat(incident.riskScore()).isEqualTo(88);
        assertThat(incident.classification()).isEqualTo("SUSPICIOUS_ACTIVITY");
        assertThat(repository.eventIds(id)).containsExactlyInAnyOrder(first, second);
    }
}
