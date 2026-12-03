package com.threatintel.auth.service;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

import com.threatintel.auth.config.AppProperties;
import com.threatintel.auth.repo.Repositories.RoleRepository;
import com.threatintel.auth.repo.Repositories.UserRepository;
import java.time.Clock;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.password.PasswordEncoder;

class SeedAdminRunnerTest {

    private static AppProperties props(boolean enabled, String password) {
        return new AppProperties(
                new AppProperties.Security("x".repeat(40), "threatintel-auth", Duration.ofMinutes(30), Duration.ofHours(8), Duration.ofMinutes(15), 5),
                new AppProperties.Seed(enabled, "admin", "admin@example.org", password));
    }

    @Test
    void doesNothingWhenSeedingIsDisabled() {
        UserRepository users = mock(UserRepository.class);
        new SeedAdminRunner(props(false, ""), users, mock(RoleRepository.class), mock(PasswordEncoder.class), Clock.systemUTC()).run(null);
        verifyNoInteractions(users);
    }

    @Test
    void refusesAShortAdminPassword() {
        SeedAdminRunner runner = new SeedAdminRunner(
                props(true, "short"), mock(UserRepository.class), mock(RoleRepository.class), mock(PasswordEncoder.class), Clock.systemUTC());
        assertThatThrownBy(() -> runner.run(null)).isInstanceOf(IllegalStateException.class).hasMessageContaining("12");
    }
}
