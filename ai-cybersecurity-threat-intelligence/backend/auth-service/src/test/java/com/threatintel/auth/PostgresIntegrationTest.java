package com.threatintel.auth;

import io.zonky.test.db.postgres.embedded.EmbeddedPostgres;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * Starts a real PostgreSQL and applies the project's Flyway migrations (V1 and V2).
 * V3 needs the pgvector extension, which the embedded server does not ship, and the auth service does not use it.
 */
@SpringBootTest
@AutoConfigureMockMvc
public abstract class PostgresIntegrationTest {

    private static final EmbeddedPostgres POSTGRES = start();
    private static final String JWT_SECRET = UUID.randomUUID() + "-" + UUID.randomUUID();

    private static EmbeddedPostgres start() {
        try {
            EmbeddedPostgres server = EmbeddedPostgres.builder().start();
            Path migrations = Paths.get("..", "..", "database", "migrations").toAbsolutePath().normalize();
            if (!Files.isDirectory(migrations)) {
                throw new IllegalStateException("migrations directory not found: " + migrations);
            }
            Flyway.configure()
                    .dataSource(server.getPostgresDatabase())
                    .locations("filesystem:" + migrations)
                    .target("2")
                    .load()
                    .migrate();
            Runtime.getRuntime().addShutdownHook(new Thread(() -> {
                try {
                    server.close();
                } catch (IOException ignored) {
                    // best effort on JVM exit
                }
            }));
            return server;
        } catch (IOException ex) {
            throw new IllegalStateException("could not start embedded PostgreSQL", ex);
        }
    }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", () -> POSTGRES.getJdbcUrl("postgres", "postgres"));
        registry.add("spring.datasource.username", () -> "postgres");
        registry.add("spring.datasource.password", () -> "postgres");
        registry.add("app.security.jwt-secret", () -> JWT_SECRET);
        registry.add("management.tracing.enabled", () -> "false");
        registry.add("app.seed.enabled", () -> "false");
    }
}
