package com.threatintel.incident.service;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "app.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class AlertConsumer {

    private final AlertIngestionService ingestion;

    public AlertConsumer(AlertIngestionService ingestion) {
        this.ingestion = ingestion;
    }

    @KafkaListener(topics = "security.alerts")
    public void onAlert(String payload) {
        ingestion.handleAlert(payload);
    }

    @KafkaListener(topics = "security.correlations")
    public void onCorrelation(String payload) {
        ingestion.handleCorrelation(payload);
    }
}
