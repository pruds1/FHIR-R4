package com.threatintel.incident;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.web.servlet.MockMvc;

class IncidentApiIT extends PostgresIntegrationTest {

    private static final List<String> ANALYST = List.of("incidents:read", "incidents:write", "alerts:read", "events:read", "events:raw:read");
    private static final List<String> MANAGER = List.of("incidents:read", "incidents:write", "incidents:assign", "incidents:close", "alerts:read", "events:read", "events:raw:read");
    private static final List<String> VIEWER = List.of("incidents:read", "alerts:read", "events:read");

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired JdbcTemplate jdbc;

    private static JwtRequestPostProcessor as(String username, List<String> permissions) {
        return jwt().jwt(token -> token.subject(UUID.randomUUID().toString()).claim("username", username).claim("permissions", permissions))
                .authorities(permissions.stream().map(SimpleGrantedAuthority::new).toList());
    }

    private JsonNode createIncident() throws Exception {
        String body = mapper.writeValueAsString(Map.of("title", "Suspicious sign-ins", "riskScore", 72, "description", "synthetic"));
        String response = mvc.perform(post("/api/v1/incidents").with(as("analyst", ANALYST)).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.incident.status").value("NEW"))
                .andExpect(jsonPath("$.incident.classification").value("SUSPICIOUS_ACTIVITY"))
                .andExpect(jsonPath("$.incident.severity").value("HIGH"))
                .andReturn().getResponse().getContentAsString();
        return mapper.readTree(response);
    }

    private void move(String id, String status, String details, List<String> permissions, int expected) throws Exception {
        Map<String, Object> body = details == null ? Map.of("status", status) : Map.of("status", status, "resolutionDetails", details);
        mvc.perform(patch("/api/v1/incidents/" + id + "/status").with(as("someone", permissions))
                        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body)))
                .andExpect(status().is(expected));
    }

    @Test
    void viewersCanReadButNotCreate() throws Exception {
        createIncident();
        mvc.perform(get("/api/v1/incidents").with(as("viewer", VIEWER))).andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isArray());
        mvc.perform(post("/api/v1/incidents").with(as("viewer", VIEWER)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"x\",\"riskScore\":10}")).andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/incidents")).andExpect(status().isUnauthorized());
    }

    @Test
    void validationRejectsBadInput() throws Exception {
        mvc.perform(post("/api/v1/incidents").with(as("analyst", ANALYST)).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"\",\"riskScore\":500}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors").isArray());
    }

    @Test
    void statusMovesFollowTheStateMachineAndPermissions() throws Exception {
        String id = createIncident().at("/incident/id").asText();
        move(id, "RESOLVED", "done", MANAGER, 409);          // NEW cannot jump to RESOLVED
        move(id, "INVESTIGATING", null, ANALYST, 200);
        move(id, "RESOLVED", "done", ANALYST, 403);          // analysts cannot resolve
        move(id, "RESOLVED", null, MANAGER, 400);            // resolution details required
        move(id, "RESOLVED", "False positive after review", MANAGER, 200);
        move(id, "CLOSED", null, MANAGER, 200);
        move(id, "INVESTIGATING", null, MANAGER, 409);       // closed is final
        move(id, "NONSENSE", null, MANAGER, 400);

        mvc.perform(get("/api/v1/incidents/" + id + "/timeline").with(as("viewer", VIEWER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].action").value("incident.created"))
                .andExpect(jsonPath("$[?(@.action == 'incident.status_changed')]").isNotEmpty());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM audit_logs WHERE resource_id = ? AND action = 'incident.status_changed'",
                Integer.class, id)).isEqualTo(3);
    }

    @Test
    void reopeningAResolvedIncidentIsRecorded() throws Exception {
        String id = createIncident().at("/incident/id").asText();
        move(id, "INVESTIGATING", null, ANALYST, 200);
        move(id, "RESOLVED", "Handled", MANAGER, 200);
        move(id, "INVESTIGATING", null, ANALYST, 200);
        mvc.perform(get("/api/v1/incidents/" + id + "/timeline").with(as("viewer", VIEWER)))
                .andExpect(jsonPath("$[?(@.action == 'incident.reopened')]").isNotEmpty());
    }

    @Test
    void staleVersionsAreRejected() throws Exception {
        JsonNode created = createIncident();
        String id = created.at("/incident/id").asText();
        long version = created.at("/incident/version").asLong();
        move(id, "INVESTIGATING", null, ANALYST, 200);
        mvc.perform(patch("/api/v1/incidents/" + id + "/status").with(as("analyst", ANALYST)).contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("status", "ESCALATED", "expectedVersion", version))))
                .andExpect(status().isConflict());
    }

    @Test
    void assignmentNeedsThePermissionAndAnEligibleAnalyst() throws Exception {
        String id = createIncident().at("/incident/id").asText();
        UUID eligible = userWithRole("SECURITY_ANALYST");
        UUID viewerOnly = userWithRole("VIEWER");
        String body = mapper.writeValueAsString(Map.of("analystId", eligible));

        mvc.perform(post("/api/v1/incidents/" + id + "/assign").with(as("analyst", ANALYST)).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/incidents/" + id + "/assign").with(as("manager", MANAGER)).contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("analystId", viewerOnly))))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/incidents/" + id + "/assign").with(as("manager", MANAGER)).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.incident.assignedAnalystId").value(eligible.toString()));
    }

    @Test
    void notesAreStoredAndShownOnTheIncident() throws Exception {
        String id = createIncident().at("/incident/id").asText();
        mvc.perform(post("/api/v1/incidents/" + id + "/notes").with(as("analyst", ANALYST)).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\":\"Checked VPN logs, user was travelling.\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.notes[0].note").value("Checked VPN logs, user was travelling."))
                .andExpect(jsonPath("$.notes[0].authorName").value("analyst"));
    }

    @Test
    void onlyAnAnalystConfirmationMakesAnIncidentVerified() throws Exception {
        String id = createIncident().at("/incident/id").asText();
        mvc.perform(post("/api/v1/incidents/" + id + "/confirm").with(as("analyst", ANALYST))).andExpect(status().isConflict());
        move(id, "INVESTIGATING", null, ANALYST, 200);
        mvc.perform(post("/api/v1/incidents/" + id + "/confirm").with(as("analyst", ANALYST)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.incident.classification").value("VERIFIED_INCIDENT"));
    }

    @Test
    void aiSummariesNeedAnApproverAndAreStoredAsText() throws Exception {
        String id = createIncident().at("/incident/id").asText();
        String body = "{\"summary\":\"Repeated sign-in failures followed by a success from a new country.\"}";
        mvc.perform(post("/api/v1/incidents/" + id + "/ai-summary").with(as("analyst", ANALYST)).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());
        List<String> approver = new java.util.ArrayList<>(MANAGER);
        approver.add("agents:approve");
        mvc.perform(post("/api/v1/incidents/" + id + "/ai-summary").with(as("manager", approver)).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.incident.aiSummary").value("Repeated sign-in failures followed by a success from a new country."));
    }

    @Test
    void listingFiltersAndPagesOnTheServer() throws Exception {
        for (int i = 0; i < 3; i++) {
            createIncident();
        }
        mvc.perform(get("/api/v1/incidents?status=NEW&severity=HIGH&size=2&page=0&sort=riskScore,desc").with(as("viewer", VIEWER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(2))
                .andExpect(jsonPath("$.totalElements").isNumber());
        mvc.perform(get("/api/v1/incidents?status=BOGUS").with(as("viewer", VIEWER))).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/incidents?q=%25%27%3B--").with(as("viewer", VIEWER))).andExpect(status().isOk());
    }

    @Test
    void unknownIncidentsReturnProblemJson() throws Exception {
        mvc.perform(get("/api/v1/incidents/" + UUID.randomUUID()).with(as("viewer", VIEWER)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.title").value("Not found"));
        mvc.perform(get("/api/v1/incidents/not-a-uuid").with(as("viewer", VIEWER))).andExpect(status().isBadRequest());
    }

    @Test
    void dashboardAggregatesComeFromTheDatabaseAndMaskIdentitiesForViewers() throws Exception {
        String eventId = "evt-" + UUID.randomUUID();
        jdbc.update("INSERT INTO security_events (event_id, \"timestamp\", source, event_type, severity, username, source_ip) "
                + "VALUES (?, now(), 'AUTHENTICATION', 'LOGIN_FAILURE', 'HIGH', 'alice.example', '198.51.100.7')", eventId);
        jdbc.update("INSERT INTO threat_alerts (detector, classification, severity, risk_score, confidence, title, event_ids) "
                + "VALUES ('RULE', 'ALERT', 'CRITICAL', 90, 0.9, 'burst', ARRAY[?])", eventId);

        mvc.perform(get("/api/v1/overview/summary").with(as("viewer", VIEWER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalEvents").value(org.hamcrest.Matchers.greaterThanOrEqualTo(1)))
                .andExpect(jsonPath("$.criticalAlerts").value(org.hamcrest.Matchers.greaterThanOrEqualTo(1)));
        mvc.perform(get("/api/v1/overview/distribution").with(as("viewer", VIEWER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.topSuspiciousUsers[0].name").value("al***"));
        mvc.perform(get("/api/v1/overview/distribution").with(as("analyst", ANALYST)))
                .andExpect(jsonPath("$.topSuspiciousUsers[0].name").value("alice.example"));
        mvc.perform(get("/api/v1/overview/timeline").with(as("viewer", VIEWER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].events").isNumber());
        mvc.perform(get("/api/v1/incidents/stats").with(as("viewer", VIEWER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.byStatus").isArray());
    }

    @Test
    void healthEndpointsAreOpen() throws Exception {
        mvc.perform(get("/health/live")).andExpect(status().isOk());
        mvc.perform(get("/health/ready")).andExpect(status().isOk());
    }

    private UUID userWithRole(String role) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO users (id, username, email, password_hash) VALUES (?, ?, ?, ?)",
                id, "u-" + id.toString().substring(0, 8), id + "@example.org", "$2a$12$notarealhashnotarealhashnotarealhashnotarealhashnotareal");
        jdbc.update("INSERT INTO user_roles (user_id, role_id) SELECT ?, r.id FROM roles r WHERE r.name = ?", id, role);
        return id;
    }
}
