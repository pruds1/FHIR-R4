package com.threatintel.auth.web;

import com.threatintel.auth.service.AuthService;
import com.threatintel.auth.service.AuthService.Tokens;
import com.threatintel.auth.web.Dtos.LoginRequest;
import com.threatintel.auth.web.Dtos.RefreshRequest;
import com.threatintel.auth.web.Dtos.TokenResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthService auth;

    public AuthController(AuthService auth) {
        this.auth = auth;
    }

    @PostMapping("/login")
    public TokenResponse login(@Valid @RequestBody LoginRequest request, HttpServletRequest http) {
        return toResponse(auth.login(request.username(), request.password(), http.getRemoteAddr()));
    }

    @PostMapping("/refresh")
    public TokenResponse refresh(@Valid @RequestBody RefreshRequest request, HttpServletRequest http) {
        return toResponse(auth.refresh(request.refreshToken(), http.getRemoteAddr()));
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(@Valid @RequestBody RefreshRequest request, HttpServletRequest http) {
        auth.logout(request.refreshToken(), http.getRemoteAddr());
    }

    @GetMapping("/me")
    public Map<String, Object> me(@AuthenticationPrincipal Jwt jwt) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("id", jwt.getSubject());
        body.put("username", jwt.getClaimAsString("username"));
        List<String> roles = jwt.getClaimAsStringList("roles");
        List<String> permissions = jwt.getClaimAsStringList("permissions");
        body.put("roles", roles == null ? List.of() : roles);
        body.put("permissions", permissions == null ? List.of() : permissions);
        body.put("expiresAt", jwt.getExpiresAt());
        return body;
    }

    private static TokenResponse toResponse(Tokens tokens) {
        return new TokenResponse(tokens.accessToken(), tokens.refreshToken(), "Bearer", tokens.expiresIn(), tokens.user());
    }
}
