package com.threatintel.auth.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.threatintel.auth.security.CorrelationIdFilter;
import java.util.Map;
import org.slf4j.MDC;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/** Appends to audit_logs. The table rejects UPDATE and DELETE at the database level. */
@Service
public class AuditService {

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public AuditService(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.mapper = mapper;
    }

    public void record(String actor, String action, String resourceType, String resourceId, String clientIp, Map<String, Object> metadata) {
        String json;
        try {
            json = mapper.writeValueAsString(metadata == null ? Map.of() : metadata);
        } catch (JsonProcessingException ex) {
            json = "{}";
        }
        jdbc.update(
                "INSERT INTO audit_logs (actor, action, resource_type, resource_id, correlation_id, client_ip, metadata) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?::jsonb)",
                actor, action, resourceType, resourceId, MDC.get(CorrelationIdFilter.MDC_KEY), clientIp, json);
    }
}
