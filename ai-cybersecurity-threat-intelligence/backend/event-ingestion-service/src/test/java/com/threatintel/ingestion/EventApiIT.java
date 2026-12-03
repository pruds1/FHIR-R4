package com.threatintel.ingestion;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.threatintel.ingestion.service.NoopEventPublisher;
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

class EventApiIT extends PostgresIntegrationTest {

    private static final List<String> ANALYST = List.of("events:read", "events:raw:read", "events:ingest");
    private static final List<String> VIEWER = List.of("events:read");

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired JdbcTemplate jdbc;
    @Autowired NoopEventPublisher publisher;

    private static JwtRequestPostProcessor as(List<String> permissions) {
        return jwt().jwt(token -> token.subject(UUID.randomUUID().toString()).claim("permissions", permissions))
                .authorities(permissions.stream().map(SimpleGrantedAuthority::new).toList());
    }

    private static Map<String, Object> event(String user, String raw) {
        return Map.of("timestamp", "2026-11-30T10:15:00Z", "source", "AUTHENTICATION", "eventType", "LOGIN_FAILURE",
                "severity", "MEDIUM", "sourceIp", "203.0.113.10", "username", user, "application", "sso-portal", "rawEvent", raw);
    }

    private String submit(Map<String, Object> body) throws Exception {
        return mvc.perform(post("/api/v1/events").with(as(ANALYST)).contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body)))
                .andReturn().getResponse().getContentAsString();
    }

    @Test
    void anEventIsAcceptedStoredPublishedAndASecondCopyIsADuplicate() throws Exception {
        String user = "user-" + UUID.randomUUID().toString().substring(0, 8);
        Map<String, Object> body = event(user, "raw " + user);

        mvc.perform(post("/api/v1/events").with(as(ANALYST)).contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body)))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("ACCEPTED"));
        String id = mapper.readTree(submit(body)).get("eventId").asText();
        assertThat(mapper.readTree(submit(body)).get("status").asText()).isEqualTo("DUPLICATE");

        assertThat(jdbc.queryForObject("SELECT count(*) FROM security_events WHERE event_id = ?", Integer.class, id)).isEqualTo(1);
        assertThat(publisher.published().stream().filter(id::equals).count()).isEqualTo(1);
    }

    @Test
    void invalidEventsAreRejectedWithProblemJsonAndNothingIsStored() throws Exception {
        Integer before = jdbc.queryForObject("SELECT count(*) FROM security_events", Integer.class);
        mvc.perform(post("/api/v1/events").with(as(ANALYST)).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"timestamp\":\"nope\",\"source\":\"WHATEVER\",\"eventType\":\"x\",\"sourceIp\":\"999.1.1.1\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors.length()").value(org.hamcrest.Matchers.greaterThanOrEqualTo(3)));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM security_events", Integer.class)).isEqualTo(before);
    }

    @Test
    void unknownFieldsAreRejected() throws Exception {
        mvc.perform(post("/api/v1/events").with(as(ANALYST)).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"timestamp\":\"2026-11-30T10:15:00Z\",\"source\":\"NETWORK\",\"eventType\":\"NETWORK_CONNECTION\",\"admin\":true}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void ingestingNeedsThePermission() throws Exception {
        mvc.perform(post("/api/v1/events").with(as(VIEWER)).contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(event("nobody", "raw")))).andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/events").contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(event("nobody", "raw")))).andExpect(status().isUnauthorized());
    }

    @Test
    void aBatchStoresValidEventsReportsDuplicatesAndRejectsBadOnes() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        Map<String, Object> good = event("batch-" + suffix, "raw batch " + suffix);
        Map<String, Object> bad = Map.of("timestamp", "nope", "source", "NETWORK", "eventType", "NETWORK_CONNECTION");
        String body = mapper.writeValueAsString(Map.of("events", List.of(good, bad, good)));

        mvc.perform(post("/api/v1/events/batch").with(as(ANALYST)).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accepted").value(1))
                .andExpect(jsonPath("$.duplicates").value(1))
                .andExpect(jsonPath("$.rejected").value(1))
                .andExpect(jsonPath("$.results[1].status").value("REJECTED"))
                .andExpect(jsonPath("$.results[1].errors").isNotEmpty());
    }

    @Test
    void csvRowsAreIngestedWithRowNumbersInTheReport() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String csv = "timestamp,source,eventType,severity,sourceIp,username,rawEvent\n"
                + "2026-11-30T10:15:00Z,FIREWALL,FIREWALL_DENY,LOW,198.51.100.9,csv-" + suffix + ",\"deny, tcp\"\n"
                + "not-a-date,FIREWALL,FIREWALL_DENY,LOW,198.51.100.9,csv-bad,x\n";
        mvc.perform(post("/api/v1/events/csv").with(as(ANALYST)).contentType("text/csv").content(csv))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accepted").value(1))
                .andExpect(jsonPath("$.rejected").value(1))
                .andExpect(jsonPath("$.results[1].index").value(3));
        mvc.perform(post("/api/v1/events/csv").with(as(ANALYST)).contentType("text/csv").content("a,b\n1,2\n"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void viewersSeeMaskedIdentifiersAndNoRawEventButAnalystsSeeEverything() throws Exception {
        String user = "masked-" + UUID.randomUUID().toString().substring(0, 8);
        String id = mapper.readTree(submit(event(user, "very sensitive raw line " + user))).get("eventId").asText();

        mvc.perform(get("/api/v1/events/" + id).with(as(VIEWER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("ma***"))
                .andExpect(jsonPath("$.sourceIp").value("203.0.113.***"))
                .andExpect(jsonPath("$.rawEvent").doesNotExist());
        mvc.perform(get("/api/v1/events/" + id).with(as(ANALYST)))
                .andExpect(jsonPath("$.username").value(user))
                .andExpect(jsonPath("$.rawEvent").value("very sensitive raw line " + user));
        mvc.perform(get("/api/v1/events/does-not-exist").with(as(VIEWER))).andExpect(status().isNotFound());
    }

    @Test
    void viewersCannotUseIdentityFiltersToDiscoverUnmaskedValues() throws Exception {
        String user = "probe-" + UUID.randomUUID().toString().substring(0, 8);
        submit(event(user, "raw probe " + user));
        Integer everything = jdbc.queryForObject("SELECT count(*) FROM security_events", Integer.class);

        mvc.perform(get("/api/v1/events?username=" + user).with(as(VIEWER)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(everything));   // the username filter is ignored for viewers
        mvc.perform(get("/api/v1/events?username=" + user).with(as(ANALYST)))
                .andExpect(jsonPath("$.totalElements").value(1));
        mvc.perform(get("/api/v1/events/search?q=" + user).with(as(VIEWER)))
                .andExpect(jsonPath("$.totalElements").value(0));
        mvc.perform(get("/api/v1/events/search?q=" + user).with(as(ANALYST)))
                .andExpect(jsonPath("$.totalElements").value(1));
    }

    @Test
    void listingPagesAndFiltersOnTheServerAndValidatesParameters() throws Exception {
        mvc.perform(get("/api/v1/events?source=authentication&severity=medium&size=2&page=0&sort=timestamp,asc").with(as(ANALYST)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.size").value(2))
                .andExpect(jsonPath("$.content.length()").value(org.hamcrest.Matchers.lessThanOrEqualTo(2)));
        mvc.perform(get("/api/v1/events?source=bogus").with(as(ANALYST))).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/events?from=yesterday").with(as(ANALYST))).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/events?q=%25%27%3B--").with(as(ANALYST))).andExpect(status().isOk());
        mvc.perform(get("/api/v1/events?size=100000").with(as(ANALYST)))
                .andExpect(jsonPath("$.size").value(100));
    }

    @Test
    void healthEndpointsAreOpen() throws Exception {
        mvc.perform(get("/health/live")).andExpect(status().isOk());
        mvc.perform(get("/health/ready")).andExpect(status().isOk());
    }
}
