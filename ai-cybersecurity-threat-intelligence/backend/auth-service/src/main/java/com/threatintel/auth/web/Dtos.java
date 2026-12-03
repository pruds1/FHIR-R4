package com.threatintel.auth.web;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Set;

public final class Dtos {

    private Dtos() {}

    public record LoginRequest(
            @NotBlank @Size(max = 128) String username,
            @NotBlank @Size(max = 256) String password) {}

    public record RefreshRequest(@NotBlank @Size(max = 256) String refreshToken) {}

    public record TokenResponse(String accessToken, String refreshToken, String tokenType, long expiresIn, Object user) {}

    public record CreateUserRequest(
            @NotBlank @Pattern(regexp = "^[A-Za-z0-9._-]{3,64}$", message = "must be 3-64 letters, digits, dot, underscore or dash") String username,
            @NotBlank @Email @Size(max = 255) String email,
            @NotBlank @Size(min = 12, max = 128) String password,
            @NotEmpty @Size(max = 8) Set<@NotBlank @Size(max = 32) String> roles) {}

    public record UpdateUserRequest(
            @Email @Size(max = 255) String email,
            Boolean enabled,
            @Size(max = 8) Set<@NotBlank @Size(max = 32) String> roles,
            @Size(min = 12, max = 128) String password) {}

    public record PageResponse<T>(List<T> content, int page, int size, long totalElements, int totalPages) {}

    public record RoleView(String name, String description, List<String> permissions) {}
}
