package com.threatintel.auth.web;

import com.threatintel.auth.domain.PermissionEntity;
import com.threatintel.auth.service.AuthService.UserView;
import com.threatintel.auth.service.UserService;
import com.threatintel.auth.web.Dtos.CreateUserRequest;
import com.threatintel.auth.web.Dtos.PageResponse;
import com.threatintel.auth.web.Dtos.RoleView;
import com.threatintel.auth.web.Dtos.UpdateUserRequest;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
@PreAuthorize("hasAuthority('users:manage')")
public class UserController {

    private static final List<String> SORTABLE = List.of("username", "email", "createdAt", "lastLoginAt");

    private final UserService users;

    public UserController(UserService users) {
        this.users = users;
    }

    @GetMapping("/users")
    public PageResponse<UserView> list(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "25") int size,
            @RequestParam(defaultValue = "username,asc") String sort) {
        String[] parts = sort.split(",");
        String field = SORTABLE.contains(parts[0]) ? parts[0] : "username";
        Sort.Direction direction = parts.length > 1 && "desc".equalsIgnoreCase(parts[1]) ? Sort.Direction.DESC : Sort.Direction.ASC;
        Page<UserView> result = users.list(PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(direction, field)));
        return new PageResponse<>(result.getContent(), result.getNumber(), result.getSize(), result.getTotalElements(), result.getTotalPages());
    }

    @PostMapping("/users")
    @ResponseStatus(HttpStatus.CREATED)
    public UserView create(@Valid @RequestBody CreateUserRequest request, @AuthenticationPrincipal Jwt jwt) {
        return users.create(request.username(), request.email(), request.password(), request.roles(), jwt.getClaimAsString("username"));
    }

    @PatchMapping("/users/{id}")
    public UserView update(@PathVariable UUID id, @Valid @RequestBody UpdateUserRequest request, @AuthenticationPrincipal Jwt jwt) {
        return users.update(id, request.email(), request.enabled(), request.roles(), request.password(), jwt.getClaimAsString("username"));
    }

    @GetMapping("/roles")
    public List<RoleView> roles() {
        return users.allRoles().stream()
                .map(role -> new RoleView(
                        role.getName(),
                        role.getDescription(),
                        role.getPermissions().stream().map(PermissionEntity::getName).sorted().toList()))
                .sorted((a, b) -> a.name().compareTo(b.name()))
                .toList();
    }
}
