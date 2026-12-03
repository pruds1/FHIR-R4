package com.threatintel.ingestion.service;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/** Used when Redis is disabled. Bounded so it cannot grow without limit. */
@Component
@ConditionalOnProperty(name = "app.redis.enabled", havingValue = "false")
public class InMemoryDedupCache implements DedupCache {

    private static final int MAX_ENTRIES = 100_000;

    private final Set<String> ids = Collections.newSetFromMap(Collections.synchronizedMap(new BoundedMap()));

    @Override
    public boolean seen(String eventId) {
        return ids.contains(eventId);
    }

    @Override
    public void remember(String eventId) {
        ids.add(eventId);
    }

    private static final class BoundedMap extends LinkedHashMap<String, Boolean> {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Boolean> eldest) {
            return size() > MAX_ENTRIES;
        }
    }
}
