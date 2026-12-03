package com.threatintel.auth.service;

import com.threatintel.auth.config.AppProperties;
import com.threatintel.auth.domain.RoleEntity;
import com.threatintel.auth.domain.UserEntity;
import com.threatintel.auth.repo.Repositories.RoleRepository;
import com.threatintel.auth.repo.Repositories.UserRepository;
import java.time.Clock;
import java.util.List;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Creates the first administrator only when SEED_ADMIN=true and ADMIN_PASSWORD has at least 12 characters. */
@Component
public class SeedAdminRunner implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(SeedAdminRunner.class);

    private final AppProperties properties;
    private final UserRepository users;
    private final RoleRepository roles;
    private final PasswordEncoder encoder;
    private final Clock clock;

    public SeedAdminRunner(AppProperties properties, UserRepository users, RoleRepository roles, PasswordEncoder encoder, Clock clock) {
        this.properties = properties;
        this.users = users;
        this.roles = roles;
        this.encoder = encoder;
        this.clock = clock;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        AppProperties.Seed seed = properties.seed();
        if (!seed.enabled()) {
            return;
        }
        String password = seed.password();
        if (password == null || password.length() < 12) {
            throw new IllegalStateException("ADMIN_PASSWORD must be at least 12 characters when SEED_ADMIN=true");
        }
        String username = AuthService.normalize(seed.username());
        if (users.existsByUsername(username)) {
            log.info("seed admin already exists, leaving it unchanged");
            return;
        }
        List<RoleEntity> admin = roles.findByNameIn(Set.of("ADMIN"));
        if (admin.isEmpty()) {
            throw new IllegalStateException("ADMIN role is missing; run the database migrations first");
        }
        users.save(new UserEntity(username, seed.email(), encoder.encode(password), Set.copyOf(admin), clock.instant()));
        log.info("seed admin created");
    }
}
