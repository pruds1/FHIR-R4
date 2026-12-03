package com.threatintel.ingestion.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.threatintel.ingestion.model.NormalizedEvent;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class EventRepository {

    public record EventView(
            String eventId,
            OffsetDateTime timestamp,
            String source,
            String eventType,
            String severity,
            String sourceIp,
            String destinationIp,
            String username,
            String deviceId,
            String application,
            String rawEvent,
            Map<String, Object> normalizedEvent,
            Map<String, Object> metadata,
            OffsetDateTime ingestedAt) {}

    public record Filter(String source, String severity, String username, String sourceIp, Instant from, Instant to,
                         String query, boolean searchIdentities) {}

    private static final String SELECT = """
            SELECT event_id, "timestamp", source, event_type, severity, source_ip, destination_ip, username, device_id,
                   application, raw_event, normalized_event::text AS normalized_event, metadata::text AS metadata, ingested_at
              FROM security_events
            """;

    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;
    private final ObjectMapper mapper;
    private final RowMapper<EventView> rowMapper;

    public EventRepository(JdbcTemplate jdbc, NamedParameterJdbcTemplate named, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.named = named;
        this.mapper = mapper;
        this.rowMapper = (rs, n) -> new EventView(
                rs.getString("event_id"),
                rs.getObject("timestamp", OffsetDateTime.class),
                rs.getString("source"),
                rs.getString("event_type"),
                rs.getString("severity"),
                rs.getString("source_ip"),
                rs.getString("destination_ip"),
                rs.getString("username"),
                rs.getString("device_id"),
                rs.getString("application"),
                rs.getString("raw_event"),
                readMap(rs.getString("normalized_event")),
                readMap(rs.getString("metadata")),
                rs.getObject("ingested_at", OffsetDateTime.class));
    }

    /** @return true when the row was inserted, false when the event id already exists. */
    public boolean insert(NormalizedEvent event) {
        return jdbc.update("""
                INSERT INTO security_events (event_id, "timestamp", source, event_type, severity, source_ip, destination_ip,
                                             username, device_id, application, raw_event, normalized_event, metadata)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb)
                ON CONFLICT (event_id) DO NOTHING
                """,
                event.eventId(), Timestamp.from(event.timestamp()), event.source(), event.eventType(), event.severity(),
                event.sourceIp(), event.destinationIp(), event.username(), event.deviceId(), event.application(),
                event.rawEvent(), json(event.normalizedEvent()), json(event.metadata())) == 1;
    }

    public Optional<EventView> find(String eventId) {
        return jdbc.query(SELECT + " WHERE event_id = ?", rowMapper, eventId).stream().findFirst();
    }

    public long count(Filter filter) {
        MapSqlParameterSource params = new MapSqlParameterSource();
        Long total = named.queryForObject("SELECT count(*) FROM security_events" + where(filter, params), params, Long.class);
        return total == null ? 0 : total;
    }

    public List<EventView> list(Filter filter, String sort, int page, int size) {
        MapSqlParameterSource params = new MapSqlParameterSource().addValue("limit", size).addValue("offset", (long) page * size);
        String order = switch (sort == null ? "" : sort.toLowerCase()) {
            case "timestamp,asc" -> "\"timestamp\" ASC, event_id";
            case "ingestedat,desc" -> "ingested_at DESC, event_id";
            case "ingestedat,asc" -> "ingested_at ASC, event_id";
            default -> "\"timestamp\" DESC, event_id";
        };
        return named.query(SELECT + where(filter, params) + " ORDER BY " + order + " LIMIT :limit OFFSET :offset", params, rowMapper);
    }

    private static String where(Filter filter, MapSqlParameterSource params) {
        List<String> clauses = new ArrayList<>();
        if (filter.source() != null) {
            clauses.add("source = :source");
            params.addValue("source", filter.source());
        }
        if (filter.severity() != null) {
            clauses.add("severity = :severity");
            params.addValue("severity", filter.severity());
        }
        if (filter.username() != null) {
            clauses.add("username = :username");
            params.addValue("username", filter.username());
        }
        if (filter.sourceIp() != null) {
            clauses.add("source_ip = :sourceIp");
            params.addValue("sourceIp", filter.sourceIp());
        }
        if (filter.from() != null) {
            clauses.add("\"timestamp\" >= :from");
            params.addValue("from", Timestamp.from(filter.from()));
        }
        if (filter.to() != null) {
            clauses.add("\"timestamp\" < :to");
            params.addValue("to", Timestamp.from(filter.to()));
        }
        if (filter.query() != null && !filter.query().isBlank()) {
            String columns = filter.searchIdentities()
                    ? "event_type ILIKE :q ESCAPE '\\' OR application ILIKE :q ESCAPE '\\' OR username ILIKE :q ESCAPE '\\' "
                            + "OR source_ip ILIKE :q ESCAPE '\\' OR destination_ip ILIKE :q ESCAPE '\\' OR device_id ILIKE :q ESCAPE '\\' OR event_id = :exact"
                    : "event_type ILIKE :q ESCAPE '\\' OR application ILIKE :q ESCAPE '\\'";
            clauses.add("(" + columns + ")");
            params.addValue("q", "%" + filter.query().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
            params.addValue("exact", filter.query());
        }
        return clauses.isEmpty() ? "" : " WHERE " + String.join(" AND ", clauses);
    }

    private String json(Map<String, Object> value) {
        try {
            return mapper.writeValueAsString(value == null ? Map.of() : value);
        } catch (JsonProcessingException ex) {
            throw new IllegalArgumentException("could not serialise event metadata", ex);
        }
    }

    private Map<String, Object> readMap(String value) {
        try {
            return value == null ? new LinkedHashMap<>() : mapper.readValue(value, MAP);
        } catch (JsonProcessingException ex) {
            return new LinkedHashMap<>();
        }
    }
}
