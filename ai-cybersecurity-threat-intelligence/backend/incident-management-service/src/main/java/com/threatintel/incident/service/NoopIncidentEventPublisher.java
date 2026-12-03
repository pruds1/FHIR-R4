package com.threatintel.incident.service;

import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "app.kafka.enabled", havingValue = "false")
public class NoopIncidentEventPublisher implements IncidentEventPublisher {

    @Override
    public void publish(String incidentId, Map<String, Object> event) {
        // Kafka is disabled for this run; the event is not delivered anywhere.
    }
}
