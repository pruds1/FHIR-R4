package com.threatintel.incident.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "app.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class KafkaIncidentEventPublisher implements IncidentEventPublisher {

    private static final Logger log = LoggerFactory.getLogger(KafkaIncidentEventPublisher.class);

    private final KafkaTemplate<String, String> kafka;
    private final ObjectMapper mapper;

    public KafkaIncidentEventPublisher(KafkaTemplate<String, String> kafka, ObjectMapper mapper) {
        this.kafka = kafka;
        this.mapper = mapper;
    }

    @Override
    public void publish(String incidentId, Map<String, Object> event) {
        try {
            kafka.send(TOPIC, incidentId, mapper.writeValueAsString(event)).whenComplete((result, error) -> {
                if (error != null) {
                    log.error("incident event publish failed", error);
                }
            });
        } catch (JsonProcessingException ex) {
            log.error("incident event could not be serialized", ex);
        }
    }
}
