package com.threatintel.ingestion.service;

import com.threatintel.ingestion.model.NormalizedEvent;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/** Used when Kafka is disabled (tests and Kafka-less local runs). Keeps what it was given so tests can assert on it. */
@Component
@ConditionalOnProperty(name = "app.kafka.enabled", havingValue = "false")
public class NoopEventPublisher implements EventPublisher {

    private final List<String> published = Collections.synchronizedList(new ArrayList<>());

    @Override
    public void publish(NormalizedEvent event) {
        published.add(event.eventId());
    }

    public List<String> published() {
        return List.copyOf(published);
    }
}
