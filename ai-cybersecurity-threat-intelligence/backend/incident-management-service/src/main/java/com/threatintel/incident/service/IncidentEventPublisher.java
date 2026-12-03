package com.threatintel.incident.service;

import java.util.Map;

/** Publishes lifecycle events to the security.incidents topic. */
public interface IncidentEventPublisher {

    String TOPIC = "security.incidents";

    void publish(String incidentId, Map<String, Object> event);
}
