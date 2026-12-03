package com.threatintel.ingestion.service;

/** Fast-path duplicate check. The database unique index on event_id is still the authority. */
public interface DedupCache {

    boolean seen(String eventId);

    void remember(String eventId);
}
