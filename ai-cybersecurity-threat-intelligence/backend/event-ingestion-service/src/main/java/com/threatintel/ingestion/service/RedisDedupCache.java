package com.threatintel.ingestion.service;

import com.threatintel.ingestion.config.AppProperties;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "app.redis.enabled", havingValue = "true", matchIfMissing = true)
public class RedisDedupCache implements DedupCache {

    private static final Logger log = LoggerFactory.getLogger(RedisDedupCache.class);

    private final StringRedisTemplate redis;
    private final Duration ttl;

    public RedisDedupCache(StringRedisTemplate redis, AppProperties properties) {
        this.redis = redis;
        this.ttl = properties.redis().dedupTtl();
    }

    @Override
    public boolean seen(String eventId) {
        try {
            return Boolean.TRUE.equals(redis.hasKey("evt:" + eventId));
        } catch (RuntimeException ex) {
            log.warn("redis unavailable, relying on the database unique index");
            return false;
        }
    }

    @Override
    public void remember(String eventId) {
        try {
            redis.opsForValue().setIfAbsent("evt:" + eventId, "1", ttl);
        } catch (RuntimeException ex) {
            log.warn("redis unavailable, duplicate fast-path not updated");
        }
    }
}
