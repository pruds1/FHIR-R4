package com.threatintel.incident.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.threatintel.incident.config.AppProperties;
import com.threatintel.incident.domain.IncidentStatus;
import com.threatintel.incident.domain.Severity;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Turns alert and correlation messages into incidents. Handlers are idempotent: the unique correlation id means a
 * redelivered message cannot create a second incident. Alerts are never marked as verified here.
 */
@Service
public class AlertIngestionService {

    private static final String SYSTEM = "system";

    private final IncidentRepository repository;
    private final IncidentService incidents;
    private final ObjectMapper mapper;
    private final int minRiskScore;

    public AlertIngestionService(IncidentRepository repository, IncidentService incidents, ObjectMapper mapper, AppProperties properties) {
        this.repository = repository;
        this.incidents = incidents;
        this.mapper = mapper;
        this.minRiskScore = properties.incident().autoCreateMinRiskScore();
    }

    /** @return the incident id that was created, or null when the alert was skipped or already handled. */
    @Transactional
    public UUID handleAlert(String payload) {
        JsonNode alert = parse(payload);
        String alertId = text(alert, "alertId");
        int riskScore = score(alert);
        if (riskScore < minRiskScore) {
            return null;
        }
        String title = text(alert, "title");
        Severity severity = Severity.parse(alert.path("severity").asText(null)).orElse(Severity.fromRiskScore(riskScore));
        String classification = "SUSPICIOUS_ACTIVITY".equals(alert.path("classification").asText()) ? "SUSPICIOUS_ACTIVITY" : "ALERT";
        UUID id = UUID.randomUUID();
        String description = "Created automatically from alert " + alertId + " (" + alert.path("detector").asText("unknown detector")
                + "). A rule or model fired; an analyst has not verified this activity.";
        if (!repository.insert(id, title, description, severity.name(), riskScore, classification, "alert:" + alertId, SYSTEM)) {
            return null;
        }
        int linked = repository.linkEvents(id, strings(alert.path("eventIds")));
        repository.addHistory(id, SYSTEM, "incident.created_from_alert", Map.of("alertId", alertId, "linkedEvents", linked));
        incidents.publishAfterCommit(id, "CREATED", severity.name(), riskScore, IncidentStatus.NEW.name());
        return id;
    }

    @Transactional
    public UUID handleCorrelation(String payload) {
        JsonNode correlation = parse(payload);
        String correlationId = text(correlation, "correlationId");
        int riskScore = score(correlation);
        String key = "corr:" + correlationId;
        List<String> eventIds = strings(correlation.path("eventIds"));
        var existing = repository.findByCorrelation(key);
        if (existing.isPresent()) {
            UUID id = existing.get().id();
            repository.raiseRisk(id, riskScore, Severity.fromRiskScore(riskScore).name());
            int linked = repository.linkEvents(id, eventIds);
            if (linked > 0) {
                repository.addHistory(id, SYSTEM, "incident.correlation_updated", Map.of("newEvents", linked));
            }
            return null;
        }
        Severity severity = Severity.parse(correlation.path("severity").asText(null)).orElse(Severity.fromRiskScore(riskScore));
        UUID id = UUID.randomUUID();
        String description = "Related events were grouped automatically. " + correlation.path("rationale").asText("")
                + " This grouping is a prediction and has not been verified by an analyst.";
        if (!repository.insert(id, text(correlation, "title"), description.trim(), severity.name(), riskScore, "SUSPICIOUS_ACTIVITY", key, SYSTEM)) {
            return null;
        }
        int linked = repository.linkEvents(id, eventIds);
        repository.addHistory(id, SYSTEM, "incident.created_from_correlation", Map.of("correlationId", correlationId, "linkedEvents", linked));
        incidents.publishAfterCommit(id, "CREATED", severity.name(), riskScore, IncidentStatus.NEW.name());
        return id;
    }

    private JsonNode parse(String payload) {
        try {
            JsonNode node = mapper.readTree(payload);
            if (node == null || !node.isObject()) {
                throw new IllegalArgumentException("message is not a JSON object");
            }
            return node;
        } catch (JsonProcessingException ex) {
            throw new IllegalArgumentException("message is not valid JSON", ex);
        }
    }

    private static String text(JsonNode node, String field) {
        String value = node.path(field).asText(null);
        if (value == null || value.isBlank() || value.length() > 255) {
            throw new IllegalArgumentException("missing or invalid field: " + field);
        }
        return value;
    }

    private static int score(JsonNode node) {
        JsonNode value = node.path("riskScore");
        if (!value.isInt() || value.asInt() < 0 || value.asInt() > 100) {
            throw new IllegalArgumentException("riskScore must be an integer from 0 to 100");
        }
        return value.asInt();
    }

    private static List<String> strings(JsonNode array) {
        List<String> values = new ArrayList<>();
        if (array.isArray()) {
            array.forEach(item -> {
                if (item.isTextual() && item.asText().length() <= 128) {
                    values.add(item.asText());
                }
            });
        }
        return values;
    }
}
