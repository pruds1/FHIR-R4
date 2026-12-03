package com.threatintel.ingestion.model;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.Map;

/** Inbound event. Fields mirror the contract's security event schema; eventId and normalizedEvent are optional. */
public record SecurityEventRequest(
        @Size(max = 128) String eventId,
        @Size(max = 128) String sourceEventId,
        @NotBlank @Size(max = 64) String timestamp,
        @NotBlank @Size(max = 32) String source,
        @NotBlank @Size(max = 64) String eventType,
        @Size(max = 16) String severity,
        @Size(max = 45) String sourceIp,
        @Size(max = 45) String destinationIp,
        @Size(max = 128) String username,
        @Size(max = 128) String deviceId,
        @Size(max = 128) String application,
        String rawEvent,
        Map<String, Object> normalizedEvent,
        Map<String, Object> metadata) {}
