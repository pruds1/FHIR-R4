package com.threatintel.ingestion.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.threatintel.ingestion.config.AppProperties;
import com.threatintel.ingestion.model.NormalizedEvent;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "app.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class KafkaEventPublisher implements EventPublisher {

    private final KafkaTemplate<String, String> kafka;
    private final ObjectMapper mapper;
    private final String topic;

    public KafkaEventPublisher(KafkaTemplate<String, String> kafka, ObjectMapper mapper, AppProperties properties) {
        this.kafka = kafka;
        this.mapper = mapper;
        this.topic = properties.kafka().topic();
    }

    @Override
    public void publish(NormalizedEvent event) {
        try {
            kafka.send(topic, event.eventId(), mapper.writeValueAsString(event.toContractMap())).get(8, TimeUnit.SECONDS);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new PublishException("interrupted while publishing the event", ex);
        } catch (ExecutionException | TimeoutException | JsonProcessingException ex) {
            throw new PublishException("the event could not be published", ex);
        }
    }
}
