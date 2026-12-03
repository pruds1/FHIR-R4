package com.threatintel.incident.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Array;
import java.sql.Connection;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class IncidentRepository {

    public record Row(
            UUID id,
            String title,
            String description,
            String severity,
            int riskScore,
            String status,
            String classification,
            UUID assignedAnalystId,
            String assignedAnalystName,
            String correlationId,
            String aiSummary,
            String resolutionDetails,
            long version,
            String createdBy,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt,
            OffsetDateTime resolvedAt,
            OffsetDateTime closedAt) {}

    public record Note(UUID id, String authorName, String note, OffsetDateTime createdAt) {}

    public record HistoryEntry(UUID id, String actor, String action, Object detail, OffsetDateTime createdAt) {}

    public record Filter(String status, String severity, UUID assignee, String query) {}

    private static final String SELECT = """
            SELECT i.id, i.title, i.description, i.severity, i.risk_score, i.status, i.classification,
                   i.assigned_analyst_id, u.username AS assigned_analyst_name, i.correlation_id, i.ai_summary,
                   i.resolution_details, i.version, i.created_by, i.created_at, i.updated_at, i.resolved_at, i.closed_at
              FROM incidents i LEFT JOIN users u ON u.id = i.assigned_analyst_id
            """;

    private static final RowMapper<Row> ROW = (rs, n) -> new Row(
            rs.getObject("id", UUID.class),
            rs.getString("title"),
            rs.getString("description"),
            rs.getString("severity"),
            rs.getInt("risk_score"),
            rs.getString("status"),
            rs.getString("classification"),
            rs.getObject("assigned_analyst_id", UUID.class),
            rs.getString("assigned_analyst_name"),
            rs.getString("correlation_id"),
            rs.getString("ai_summary"),
            rs.getString("resolution_details"),
            rs.getLong("version"),
            rs.getString("created_by"),
            rs.getObject("created_at", OffsetDateTime.class),
            rs.getObject("updated_at", OffsetDateTime.class),
            rs.getObject("resolved_at", OffsetDateTime.class),
            rs.getObject("closed_at", OffsetDateTime.class));

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;
    private final ObjectMapper mapper;

    public IncidentRepository(JdbcTemplate jdbc, NamedParameterJdbcTemplate named, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.named = named;
        this.mapper = mapper;
    }

    /** Returns false when an incident with the same correlation id already exists. */
    public boolean insert(UUID id, String title, String description, String severity, int riskScore,
                          String classification, String correlationId, String createdBy) {
        return jdbc.update("""
                INSERT INTO incidents (id, title, description, severity, risk_score, classification, correlation_id, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (correlation_id) DO NOTHING
                """, id, title, description, severity, riskScore, classification, correlationId, createdBy) == 1;
    }

    public Optional<Row> findById(UUID id) {
        return jdbc.query(SELECT + " WHERE i.id = ?", ROW, id).stream().findFirst();
    }

    public Optional<Row> findByCorrelation(String correlationId) {
        return jdbc.query(SELECT + " WHERE i.correlation_id = ?", ROW, correlationId).stream().findFirst();
    }

    public long count(Filter filter) {
        MapSqlParameterSource params = new MapSqlParameterSource();
        String where = where(filter, params);
        Long total = named.queryForObject("SELECT count(*) FROM incidents i" + where, params, Long.class);
        return total == null ? 0 : total;
    }

    public List<Row> list(Filter filter, String sort, int page, int size) {
        MapSqlParameterSource params = new MapSqlParameterSource().addValue("limit", size).addValue("offset", (long) page * size);
        String where = where(filter, params);
        return named.query(SELECT + where + " ORDER BY " + orderBy(sort) + " LIMIT :limit OFFSET :offset", params, ROW);
    }

    private static String where(Filter filter, MapSqlParameterSource params) {
        List<String> clauses = new ArrayList<>();
        if (filter.status() != null) {
            clauses.add("i.status = :status");
            params.addValue("status", filter.status());
        }
        if (filter.severity() != null) {
            clauses.add("i.severity = :severity");
            params.addValue("severity", filter.severity());
        }
        if (filter.assignee() != null) {
            clauses.add("i.assigned_analyst_id = :assignee");
            params.addValue("assignee", filter.assignee());
        }
        if (filter.query() != null && !filter.query().isBlank()) {
            clauses.add("i.title ILIKE :query ESCAPE '\\'");
            params.addValue("query", "%" + filter.query().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
        }
        return clauses.isEmpty() ? "" : " WHERE " + String.join(" AND ", clauses);
    }

    /** Only whitelisted sort keys reach the SQL text. */
    static String orderBy(String sort) {
        String key = sort == null ? "priority" : sort.toLowerCase();
        return switch (key) {
            case "createdat,asc" -> "i.created_at ASC";
            case "createdat,desc", "createdat" -> "i.created_at DESC";
            case "updatedat,asc" -> "i.updated_at ASC";
            case "updatedat,desc", "updatedat" -> "i.updated_at DESC";
            case "riskscore,asc" -> "i.risk_score ASC, i.created_at DESC";
            case "riskscore,desc", "riskscore" -> "i.risk_score DESC, i.created_at DESC";
            default -> """
                    CASE i.severity WHEN 'CRITICAL' THEN 5 WHEN 'HIGH' THEN 4 WHEN 'MEDIUM' THEN 3 WHEN 'LOW' THEN 2 ELSE 1 END DESC,
                    i.risk_score DESC, i.created_at ASC
                    """;
        };
    }

    public boolean updateStatus(UUID id, long version, String status, boolean resolved, boolean closed, String resolutionDetails) {
        return jdbc.update("""
                UPDATE incidents
                   SET status = ?, version = version + 1, updated_at = now(),
                       resolved_at = CASE WHEN ? THEN now() WHEN ? = 'INVESTIGATING' THEN NULL ELSE resolved_at END,
                       closed_at = CASE WHEN ? THEN now() ELSE closed_at END,
                       resolution_details = COALESCE(?, resolution_details)
                 WHERE id = ? AND version = ?
                """, status, resolved, status, closed, resolutionDetails, id, version) == 1;
    }

    public boolean assign(UUID id, long version, UUID analyst) {
        return jdbc.update("UPDATE incidents SET assigned_analyst_id = ?, version = version + 1, updated_at = now() WHERE id = ? AND version = ?",
                analyst, id, version) == 1;
    }

    public boolean setClassification(UUID id, long version, String classification) {
        return jdbc.update("UPDATE incidents SET classification = ?, version = version + 1, updated_at = now() WHERE id = ? AND version = ?",
                classification, id, version) == 1;
    }

    public boolean setAiSummary(UUID id, long version, String summary) {
        return jdbc.update("UPDATE incidents SET ai_summary = ?, version = version + 1, updated_at = now() WHERE id = ? AND version = ?",
                summary, id, version) == 1;
    }

    public void raiseRisk(UUID id, int riskScore, String severity) {
        jdbc.update("""
                UPDATE incidents SET risk_score = ?, severity = ?, version = version + 1, updated_at = now()
                 WHERE id = ? AND risk_score < ?
                """, riskScore, severity, id, riskScore);
    }

    public boolean assigneeCanInvestigate(UUID userId) {
        Integer count = jdbc.queryForObject("""
                SELECT count(*) FROM users u
                  JOIN user_roles ur ON ur.user_id = u.id
                  JOIN role_permissions rp ON rp.role_id = ur.role_id
                  JOIN permissions p ON p.id = rp.permission_id
                 WHERE u.id = ? AND u.enabled AND p.name = 'incidents:write'
                """, Integer.class, userId);
        return count != null && count > 0;
    }

    public int linkEvents(UUID incidentId, List<String> eventIds) {
        if (eventIds == null || eventIds.isEmpty()) {
            return 0;
        }
        return jdbc.execute((Connection connection) -> {
            Array array = connection.createArrayOf("text", eventIds.toArray());
            try (var statement = connection.prepareStatement("""
                    INSERT INTO incident_events (incident_id, event_id)
                    SELECT ?, e.event_id FROM security_events e WHERE e.event_id = ANY (?)
                    ON CONFLICT DO NOTHING
                    """)) {
                statement.setObject(1, incidentId);
                statement.setArray(2, array);
                return statement.executeUpdate();
            }
        });
    }

    public boolean linkIndicator(UUID incidentId, UUID indicatorId) {
        return jdbc.update("""
                INSERT INTO incident_indicators (incident_id, indicator_id)
                SELECT ?, t.id FROM threat_indicators t WHERE t.id = ?
                ON CONFLICT DO NOTHING
                """, incidentId, indicatorId) == 1;
    }

    public List<String> eventIds(UUID incidentId) {
        return jdbc.queryForList("SELECT event_id FROM incident_events WHERE incident_id = ? ORDER BY added_at, event_id", String.class, incidentId);
    }

    public List<UUID> indicatorIds(UUID incidentId) {
        return jdbc.query("SELECT indicator_id FROM incident_indicators WHERE incident_id = ? ORDER BY added_at",
                (rs, n) -> rs.getObject(1, UUID.class), incidentId);
    }

    public UUID addNote(UUID incidentId, UUID authorId, String authorName, String note) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO incident_notes (id, incident_id, author_id, author_name, note)
                VALUES (?, ?, (SELECT u.id FROM users u WHERE u.id = ?), ?, ?)
                """, id, incidentId, authorId, authorName, note);
        return id;
    }

    public List<Note> notes(UUID incidentId) {
        return jdbc.query("SELECT id, author_name, note, created_at FROM incident_notes WHERE incident_id = ? ORDER BY created_at",
                (rs, n) -> new Note(rs.getObject("id", UUID.class), rs.getString("author_name"), rs.getString("note"),
                        rs.getObject("created_at", OffsetDateTime.class)), incidentId);
    }

    public void addHistory(UUID incidentId, String actor, String action, Map<String, Object> detail) {
        jdbc.update("INSERT INTO investigation_history (incident_id, actor, action, detail) VALUES (?, ?, ?, ?::jsonb)",
                incidentId, actor, action, json(detail));
    }

    public List<HistoryEntry> timeline(UUID incidentId) {
        return jdbc.query("SELECT id, actor, action, detail, created_at FROM investigation_history WHERE incident_id = ? ORDER BY created_at, id",
                (rs, n) -> new HistoryEntry(rs.getObject("id", UUID.class), rs.getString("actor"), rs.getString("action"),
                        parse(rs.getString("detail")), rs.getObject("created_at", OffsetDateTime.class)), incidentId);
    }

    public void audit(String actor, String action, UUID incidentId, Map<String, Object> metadata, String correlationId) {
        jdbc.update("INSERT INTO audit_logs (actor, action, resource_type, resource_id, correlation_id, metadata) VALUES (?, ?, 'Incident', ?, ?, ?::jsonb)",
                actor, action, incidentId == null ? null : incidentId.toString(), correlationId, json(metadata));
    }

    private String json(Map<String, Object> value) {
        try {
            return mapper.writeValueAsString(value == null ? Map.of() : value);
        } catch (JsonProcessingException ex) {
            return "{}";
        }
    }

    private Object parse(String value) {
        try {
            return mapper.readValue(value, Object.class);
        } catch (JsonProcessingException | RuntimeException ex) {
            return Map.of();
        }
    }
}
