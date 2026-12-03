package com.threatintel.auth.repo;

import com.threatintel.auth.domain.RefreshTokenEntity;
import com.threatintel.auth.domain.RoleEntity;
import com.threatintel.auth.domain.UserEntity;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public final class Repositories {

    private Repositories() {}

    public interface UserRepository extends JpaRepository<UserEntity, UUID> {
        Optional<UserEntity> findByUsername(String username);

        boolean existsByUsername(String username);

        boolean existsByEmailIgnoreCase(String email);
    }

    public interface RoleRepository extends JpaRepository<RoleEntity, UUID> {
        List<RoleEntity> findByNameIn(Collection<String> names);
    }

    public interface RefreshTokenRepository extends JpaRepository<RefreshTokenEntity, UUID> {
        Optional<RefreshTokenEntity> findByTokenHash(String tokenHash);

        @Modifying
        @Query("update RefreshTokenEntity t set t.revokedAt = :now where t.userId = :userId and t.revokedAt is null")
        int revokeAllForUser(UUID userId, Instant now);
    }
}
