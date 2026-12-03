package com.threatintel.incident.web;

import com.threatintel.incident.service.IncidentRepository.HistoryEntry;
import com.threatintel.incident.service.IncidentService;
import com.threatintel.incident.service.IncidentService.Actor;
import com.threatintel.incident.service.IncidentService.Detail;
import com.threatintel.incident.service.IncidentService.Page;
import com.threatintel.incident.service.OverviewService;
import com.threatintel.incident.web.Dtos.AiSummaryRequest;
import com.threatintel.incident.web.Dtos.AssignRequest;
import com.threatintel.incident.web.Dtos.ConfirmRequest;
import com.threatintel.incident.web.Dtos.CreateIncidentRequest;
import com.threatintel.incident.web.Dtos.NoteRequest;
import com.threatintel.incident.web.Dtos.StatusRequest;
import jakarta.validation.Valid;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.context.SecurityContextHolder;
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
public class IncidentController {

    private final IncidentService incidents;
    private final OverviewService overview;

    public IncidentController(IncidentService incidents, OverviewService overview) {
        this.incidents = incidents;
        this.overview = overview;
    }

    @GetMapping("/incidents")
    @PreAuthorize("hasAuthority('incidents:read')")
    public Page list(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String severity,
            @RequestParam(required = false) UUID assignee,
            @RequestParam(required = false, name = "q") String query,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "25") int size) {
        return incidents.list(status, severity, assignee, query, sort, Math.max(page, 0), Math.min(Math.max(size, 1), 100));
    }

    @PostMapping("/incidents")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('incidents:write')")
    public Detail create(@Valid @RequestBody CreateIncidentRequest request, @AuthenticationPrincipal Jwt jwt) {
        return incidents.create(request.title(), request.description(), request.severity(), request.riskScore(), request.eventIds(), actor(jwt));
    }

    @GetMapping("/incidents/{id}")
    @PreAuthorize("hasAuthority('incidents:read')")
    public Detail get(@PathVariable UUID id) {
        return incidents.detail(id);
    }

    @PatchMapping("/incidents/{id}/status")
    @PreAuthorize("hasAuthority('incidents:write')")
    public Detail status(@PathVariable UUID id, @Valid @RequestBody StatusRequest request, @AuthenticationPrincipal Jwt jwt) {
        return incidents.changeStatus(id, request.status(), request.resolutionDetails(), request.expectedVersion(), actor(jwt));
    }

    @PostMapping("/incidents/{id}/assign")
    @PreAuthorize("hasAuthority('incidents:assign')")
    public Detail assign(@PathVariable UUID id, @Valid @RequestBody AssignRequest request, @AuthenticationPrincipal Jwt jwt) {
        return incidents.assign(id, request.analystId(), request.expectedVersion(), actor(jwt));
    }

    @PostMapping("/incidents/{id}/notes")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAuthority('incidents:write')")
    public Detail note(@PathVariable UUID id, @Valid @RequestBody NoteRequest request, @AuthenticationPrincipal Jwt jwt) {
        return incidents.addNote(id, request.note(), actor(jwt));
    }

    @PostMapping("/incidents/{id}/confirm")
    @PreAuthorize("hasAuthority('incidents:write')")
    public Detail confirm(@PathVariable UUID id, @RequestBody(required = false) ConfirmRequest request, @AuthenticationPrincipal Jwt jwt) {
        return incidents.confirm(id, request == null ? null : request.expectedVersion(), actor(jwt));
    }

    @PostMapping("/incidents/{id}/ai-summary")
    @PreAuthorize("hasAuthority('incidents:write')")
    public Detail aiSummary(@PathVariable UUID id, @Valid @RequestBody AiSummaryRequest request, @AuthenticationPrincipal Jwt jwt) {
        return incidents.attachAiSummary(id, request.summary(), actor(jwt));
    }

    @GetMapping("/incidents/{id}/timeline")
    @PreAuthorize("hasAuthority('incidents:read')")
    public List<HistoryEntry> timeline(@PathVariable UUID id) {
        return incidents.timeline(id);
    }

    @GetMapping("/incidents/stats")
    @PreAuthorize("hasAuthority('incidents:read')")
    public Map<String, Object> stats() {
        return overview.incidentStats();
    }

    @GetMapping("/overview/summary")
    @PreAuthorize("hasAuthority('alerts:read')")
    public Map<String, Object> summary() {
        return overview.summary();
    }

    @GetMapping("/overview/timeline")
    @PreAuthorize("hasAuthority('events:read')")
    public List<Map<String, Object>> timeline(@RequestParam(defaultValue = "24") int hours) {
        return overview.timeline(hours);
    }

    @GetMapping("/overview/distribution")
    @PreAuthorize("hasAuthority('alerts:read')")
    public Map<String, Object> distribution() {
        boolean maySeeIdentities = SecurityContextHolder.getContext().getAuthentication().getAuthorities().stream()
                .map(GrantedAuthority::getAuthority).anyMatch("events:raw:read"::equals);
        return overview.distribution(maySeeIdentities);
    }

    private static Actor actor(Jwt jwt) {
        List<String> permissions = jwt.getClaimAsStringList("permissions");
        UUID userId;
        try {
            userId = UUID.fromString(jwt.getSubject());
        } catch (IllegalArgumentException ex) {
            userId = null;
        }
        String username = jwt.getClaimAsString("username");
        return new Actor(username == null ? jwt.getSubject() : username, userId,
                permissions == null ? new HashSet<>() : new HashSet<>(permissions));
    }
}
