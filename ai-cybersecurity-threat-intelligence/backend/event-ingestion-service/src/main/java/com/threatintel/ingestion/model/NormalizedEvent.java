package com.threatintel.ingestion.model;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

public record NormalizedEvent(
        String eventId,
        Instant timestamp,
        String source,
        String eventType,
        String severity,
        String sourceIp,
        String destinationIp,
        String username,
        String deviceId,
        String application,
        String rawEvent,
        Map<String, Object> normalizedEvent,
        Map<String, Object> metadata) {

    /** The contract JSON shape used on Kafka. */
    public Map<String, Object> toContractMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("eventId", eventId);
        map.put("timestamp", timestamp.toString());
        map.put("source", source);
        map.put("eventType", eventType);
        map.put("severity", severity);
        map.put("sourceIp", sourceIp);
        map.put("destinationIp", destinationIp);
        map.put("username", username);
        map.put("deviceId", deviceId);
        map.put("application", application);
        map.put("rawEvent", rawEvent);
        map.put("normalizedEvent", normalizedEvent);
        map.put("metadata", metadata);
        return map;
    }
}
