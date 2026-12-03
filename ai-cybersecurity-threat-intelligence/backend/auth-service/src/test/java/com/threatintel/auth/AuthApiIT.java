package com.threatintel.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.threatintel.auth.domain.RoleEntity;
import com.threatintel.auth.domain.UserEntity;
import com.threatintel.auth.repo.Repositories.RoleRepository;
import com.threatintel.auth.repo.Repositories.UserRepository;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

class AuthApiIT extends PostgresIntegrationTest {

    private static final String PASSWORD = "Correct-Horse-Battery-9";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired UserRepository users;
    @Autowired RoleRepository roles;
    @Autowired PasswordEncoder encoder;
    @Autowired JdbcTemplate jdbc;

    private String newUser(String role) {
        String username = "user-" + UUID.randomUUID().toString().substring(0, 8);
        RoleEntity entity = roles.findByNameIn(Set.of(role)).get(0);
        users.save(new UserEntity(username, username + "@example.org", encoder.encode(PASSWORD), Set.of(entity), Instant.now()));
        return username;
    }

    private MvcResult login(String username, String password) throws Exception {
        return mvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(java.util.Map.of("username", username, "password", password))))
                .andReturn();
    }

    private JsonNode body(MvcResult result) throws Exception {
        return mapper.readTree(result.getResponse().getContentAsString());
    }

    @Test
    void migrationsSeedTheContractPermissionMatrix() {
        Integer viewerPermissions = jdbc.queryForObject(
                "SELECT count(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.name = 'VIEWER'", Integer.class);
        Integer adminPermissions = jdbc.queryForObject(
                "SELECT count(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.name = 'ADMIN'", Integer.class);
        Integer viewerRaw = jdbc.queryForObject(
                "SELECT count(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id "
                        + "WHERE r.name = 'VIEWER' AND p.name = 'events:raw:read'", Integer.class);
        assertThat(viewerPermissions).isEqualTo(5);
        assertThat(adminPermissions).isEqualTo(18);
        assertThat(viewerRaw).isZero();
    }

    @Test
    void loginIssuesTokenWithContractClaims() throws Exception {
        String username = newUser("SECURITY_ANALYST");
        MvcResult result = login(username, PASSWORD);
        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        JsonNode json = body(result);
        assertThat(json.get("tokenType").asText()).isEqualTo("Bearer");
        assertThat(json.get("refreshToken").asText()).isNotBlank();

        mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + json.get("accessToken").asText()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value(username))
                .andExpect(jsonPath("$.roles[0]").value("SECURITY_ANALYST"))
                .andExpect(jsonPath("$.permissions[?(@ == 'incidents:write')]").exists())
                .andExpect(jsonPath("$.permissions[?(@ == 'users:manage')]").doesNotExist());
    }

    @Test
    void wrongPasswordAndUnknownUserGetTheSameProblemResponse() throws Exception {
        String username = newUser("VIEWER");
        MvcResult wrong = login(username, "not-the-password-1");
        MvcResult unknown = login("nobody-" + UUID.randomUUID(), "not-the-password-1");
        assertThat(wrong.getResponse().getStatus()).isEqualTo(401);
        assertThat(unknown.getResponse().getStatus()).isEqualTo(401);
        assertThat(wrong.getResponse().getContentType()).contains("application/problem+json");
        assertThat(body(wrong).get("detail").asText()).isEqualTo(body(unknown).get("detail").asText());
        assertThat(body(wrong).has("correlationId")).isTrue();
    }

    @Test
    void accountLocksAfterRepeatedFailuresAndRejectsTheCorrectPasswordWhileLocked() throws Exception {
        String username = newUser("VIEWER");
        for (int i = 0; i < 5; i++) {
            assertThat(login(username, "wrong-password-" + i).getResponse().getStatus()).isEqualTo(401);
        }
        assertThat(login(username, PASSWORD).getResponse().getStatus()).isEqualTo(401);
        Integer locked = jdbc.queryForObject(
                "SELECT count(*) FROM audit_logs WHERE actor = ? AND action = 'auth.account.locked'", Integer.class, username);
        assertThat(locked).isEqualTo(1);
    }

    @Test
    void failedLoginsAreAudited() throws Exception {
        String username = newUser("VIEWER");
        login(username, "wrong-password-x");
        Integer failures = jdbc.queryForObject(
                "SELECT count(*) FROM audit_logs WHERE actor = ? AND action = 'auth.login.failure'", Integer.class, username);
        assertThat(failures).isEqualTo(1);
    }

    @Test
    void requestsWithoutOrWithTamperedTokensAreRejected() throws Exception {
        mvc.perform(get("/api/v1/auth/me")).andExpect(status().isUnauthorized())
                .andExpect(content().contentTypeCompatibleWith("application/problem+json"));
        String username = newUser("VIEWER");
        String token = body(login(username, PASSWORD)).get("accessToken").asText();
        String tampered = token.substring(0, token.length() - 4) + (token.endsWith("AAAA") ? "BBBB" : "AAAA");
        mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + tampered)).andExpect(status().isUnauthorized());
    }

    @Test
    void viewerCannotManageUsersButAdminCan() throws Exception {
        String viewer = body(login(newUser("VIEWER"), PASSWORD)).get("accessToken").asText();
        mvc.perform(get("/api/v1/users").header("Authorization", "Bearer " + viewer)).andExpect(status().isForbidden());

        String admin = body(login(newUser("ADMIN"), PASSWORD)).get("accessToken").asText();
        String created = "new-" + UUID.randomUUID().toString().substring(0, 8);
        String payload = mapper.writeValueAsString(java.util.Map.of(
                "username", created, "email", created + "@example.org", "password", PASSWORD, "roles", java.util.List.of("VIEWER")));
        mvc.perform(post("/api/v1/users").header("Authorization", "Bearer " + admin)
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.username").value(created))
                .andExpect(jsonPath("$.roles[0]").value("VIEWER"));
        mvc.perform(post("/api/v1/users").header("Authorization", "Bearer " + admin)
                        .contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isConflict());
        mvc.perform(get("/api/v1/users?size=5&sort=username,asc").header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isArray())
                .andExpect(jsonPath("$.totalElements").isNumber());
        mvc.perform(get("/api/v1/roles").header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(4));
    }

    @Test
    void shortPasswordsAndUnknownRolesAreRejected() throws Exception {
        String admin = body(login(newUser("ADMIN"), PASSWORD)).get("accessToken").asText();
        String shortPassword = mapper.writeValueAsString(java.util.Map.of(
                "username", "short-pw-user", "email", "short@example.org", "password", "short", "roles", java.util.List.of("VIEWER")));
        mvc.perform(post("/api/v1/users").header("Authorization", "Bearer " + admin)
                        .contentType(MediaType.APPLICATION_JSON).content(shortPassword))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("password"));
        String badRole = mapper.writeValueAsString(java.util.Map.of(
                "username", "bad-role-user", "email", "role@example.org", "password", PASSWORD, "roles", java.util.List.of("ROOT")));
        mvc.perform(post("/api/v1/users").header("Authorization", "Bearer " + admin)
                        .contentType(MediaType.APPLICATION_JSON).content(badRole))
                .andExpect(status().isBadRequest());
    }

    @Test
    void refreshRotatesTokensAndReplayRevokesTheSession() throws Exception {
        String username = newUser("SECURITY_ANALYST");
        JsonNode first = body(login(username, PASSWORD));
        String firstRefresh = first.get("refreshToken").asText();

        MvcResult rotated = mvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(java.util.Map.of("refreshToken", firstRefresh))))
                .andExpect(status().isOk()).andReturn();
        String secondRefresh = body(rotated).get("refreshToken").asText();
        assertThat(secondRefresh).isNotEqualTo(firstRefresh);

        mvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(java.util.Map.of("refreshToken", firstRefresh))))
                .andExpect(status().isUnauthorized());
        // replaying the old token ended every session, so the newer token no longer works either
        mvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(java.util.Map.of("refreshToken", secondRefresh))))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void logoutRevokesTheRefreshToken() throws Exception {
        String username = newUser("VIEWER");
        String refresh = body(login(username, PASSWORD)).get("refreshToken").asText();
        mvc.perform(post("/api/v1/auth/logout").contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(java.util.Map.of("refreshToken", refresh))))
                .andExpect(status().isNoContent());
        mvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(java.util.Map.of("refreshToken", refresh))))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void disablingAUserEndsTheirSessions() throws Exception {
        String username = newUser("VIEWER");
        UUID id = users.findByUsername(username).orElseThrow().getId();
        String refresh = body(login(username, PASSWORD)).get("refreshToken").asText();
        String admin = body(login(newUser("ADMIN"), PASSWORD)).get("accessToken").asText();
        mvc.perform(patch("/api/v1/users/" + id).header("Authorization", "Bearer " + admin)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false}"))
                .andExpect(status().isOk());
        mvc.perform(post("/api/v1/auth/refresh").contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(java.util.Map.of("refreshToken", refresh))))
                .andExpect(status().isUnauthorized());
        assertThat(login(username, PASSWORD).getResponse().getStatus()).isEqualTo(401);
    }

    @Test
    void auditLogsCannotBeModified() {
        jdbc.update("INSERT INTO audit_logs (actor, action, resource_type) VALUES ('t', 'test.append', 'Test')");
        org.junit.jupiter.api.Assertions.assertThrows(
                org.springframework.dao.DataAccessException.class,
                () -> jdbc.update("UPDATE audit_logs SET actor = 'changed' WHERE actor = 't'"));
        org.junit.jupiter.api.Assertions.assertThrows(
                org.springframework.dao.DataAccessException.class,
                () -> jdbc.update("DELETE FROM audit_logs WHERE actor = 't'"));
    }

    @Test
    void healthEndpointsAreOpenAndReadyChecksTheDatabase() throws Exception {
        mvc.perform(get("/health/live")).andExpect(status().isOk());
        mvc.perform(get("/health/ready")).andExpect(status().isOk()).andExpect(jsonPath("$.database").value("UP"));
    }
}
