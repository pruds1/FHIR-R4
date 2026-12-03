package com.threatintel.incident.service;

import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Aggregations for the dashboard. Every number comes from the database at request time. */
@Service
@Transactional(readOnly = true)
public class OverviewService {

    private final JdbcTemplate jdbc;

    public OverviewService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Map<String, Object> summary() {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("totalEvents", count("SELECT count(*) FROM security_events"));
        result.put("criticalAlerts", count("SELECT count(*) FROM threat_alerts WHERE severity = 'CRITICAL' AND created_at > now() - interval '24 hours'"));
        result.put("highRiskIncidents", count("SELECT count(*) FROM incidents WHERE risk_score >= 70 AND status IN ('NEW','INVESTIGATING','ESCALATED')"));
        result.put("openInvestigations", count("SELECT count(*) FROM incidents WHERE status IN ('NEW','INVESTIGATING','ESCALATED')"));
        result.put("generatedAt", OffsetDateTime.now().toString());
        return result;
    }

    public List<Map<String, Object>> timeline(int hours) {
        int bounded = Math.min(Math.max(hours, 1), 168);
        return jdbc.queryForList("""
                SELECT to_char(date_trunc('hour', "timestamp"), 'YYYY-MM-DD"T"HH24:00:00"Z"') AS bucket, count(*) AS events
                  FROM security_events
                 WHERE "timestamp" > now() - make_interval(hours => ?)
                 GROUP BY 1 ORDER BY 1
                """, bounded);
    }

    public Map<String, Object> distribution(boolean maySeeIdentities) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("alertsBySeverity", jdbc.queryForList("SELECT severity AS name, count(*) AS value FROM threat_alerts GROUP BY severity ORDER BY value DESC"));
        result.put("alertsByDetector", jdbc.queryForList("SELECT detector AS name, count(*) AS value FROM threat_alerts GROUP BY detector ORDER BY value DESC"));
        result.put("eventsBySource", jdbc.queryForList("SELECT source AS name, count(*) AS value FROM security_events GROUP BY source ORDER BY value DESC"));
        List<Map<String, Object>> users = jdbc.queryForList("""
                SELECT e.username AS name, count(DISTINCT a.id) AS alerts, max(a.risk_score) AS "maxRisk"
                  FROM threat_alerts a
                  CROSS JOIN LATERAL unnest(a.event_ids) AS u(event_id)
                  JOIN security_events e ON e.event_id = u.event_id
                 WHERE e.username IS NOT NULL AND a.created_at > now() - interval '7 days'
                 GROUP BY e.username
                 ORDER BY max(a.risk_score) DESC, count(DISTINCT a.id) DESC
                 LIMIT 10
                """);
        if (!maySeeIdentities) {
            users.forEach(user -> user.put("name", mask(String.valueOf(user.get("name")))));
        }
        result.put("topSuspiciousUsers", users);
        return result;
    }

    public Map<String, Object> incidentStats() {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("byStatus", jdbc.queryForList("SELECT status AS name, count(*) AS value FROM incidents GROUP BY status ORDER BY status"));
        result.put("openBySeverity", jdbc.queryForList("""
                SELECT severity AS name, count(*) AS value FROM incidents
                 WHERE status IN ('NEW','INVESTIGATING','ESCALATED') GROUP BY severity ORDER BY value DESC
                """));
        result.put("averageResolutionHours", jdbc.queryForObject(
                "SELECT COALESCE(round(avg(extract(epoch FROM (resolved_at - created_at)) / 3600.0)::numeric, 2), 0) FROM incidents WHERE resolved_at IS NOT NULL",
                Double.class));
        result.put("resolutionTrend", jdbc.queryForList("""
                SELECT to_char(date_trunc('day', resolved_at), 'YYYY-MM-DD') AS day, count(*) AS resolved
                  FROM incidents WHERE resolved_at > now() - interval '14 days'
                 GROUP BY 1 ORDER BY 1
                """));
        return result;
    }

    static String mask(String value) {
        if (value == null || value.length() <= 2) {
            return "***";
        }
        return value.substring(0, 2) + "***";
    }

    private long count(String sql) {
        Long value = jdbc.queryForObject(sql, Long.class);
        return value == null ? 0 : value;
    }
}
