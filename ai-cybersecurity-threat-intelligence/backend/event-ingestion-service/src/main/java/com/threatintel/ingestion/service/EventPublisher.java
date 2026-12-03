package com.threatintel.ingestion.service;

import com.threatintel.ingestion.model.NormalizedEvent;

public interface EventPublisher {

    /** Publishes synchronously. Throws if the broker did not acknowledge, so the caller can roll back. */
    void publish(NormalizedEvent event);

    class PublishException extends RuntimeException {
        public PublishException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
