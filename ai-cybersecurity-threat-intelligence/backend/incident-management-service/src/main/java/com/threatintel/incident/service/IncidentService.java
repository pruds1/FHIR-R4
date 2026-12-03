package com.threatintel.incident.service;

import com.threatintel.incident.domain.IncidentStatus;
import com.threatintel.incident.domain.Severity;
import com.threatintel.incident.security.CorrelationIdFilter;
import com.threatintel.incident.service.Errors.BadRequestException;
import com.threatintel.incident.service.Errors.ConflictException;
import com.threatintel.incident.service.Errors.ForbiddenException;
import com.threatintel.incident.service.Errors.NotFoundException;
import com.threatintel.incident.service.IncidentRepository.Filter;
import com.threatintel.incident.service.IncidentRepository.HistoryEntry;
import com.threatintel.incident.service.IncidentRepository.Note;
import com.threatintel.incident.service.IncidentRepository.Row;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
public class IncidentService {

    public record Actor(String username, UUID userId, Set<String> permissions) {
        public boolean can(String permission) {
            return permissions.contains(permission);
        }
    }

    public record Detail(Row incident, List<String> eventIds, List<UUID> indicatorIds, List<Note> notes) {}

    public record Page(List<Row> content, int page, int size, long totalElements, int totalPages) {}

    private final IncidentRepository repository;
    private final IncidentEventPublisher publisher;

    public IncidentService(IncidentRepository repository, IncidentEventPublisher publisher) {
        this.repository = repository;
        this.publisher = publisher;
    }

    @Transactional
    public Detail create(String title, String description, String severity, int riskScore, List<String> eventIds, Actor actor) {
        Severity parsed = severity == null ? Severity.fromRiskScore(riskScore)
                : Severity.parse(severity).orElseThrow(() -> new BadRequestException("Unknown severity"));
        UUID id = UUID.randomUUID();
        repository.insert(id, title.trim(), description == null ? "" : description, parsed.name(), riskScore,
                "SUSPICIOUS_ACTIVITY", "manual:" + id, actor.username());
        int linked = repository.linkEvents(id, eventIds);
        repository.addHistory(id, actor.username(), "incident.created", Map.of("linkedEvents", linked, "requestedEvents", eventIds == null ? 0 : eventIds.size()));
        repository.audit(actor.username(), "incident.create", id, Map.of("severity", parsed.name()), MDC.get(CorrelationIdFilter.MDC_KEY));
        publishAfterCommit(id, "CREATED", parsed.name(), riskScore, IncidentStatus.NEW.name());
        return detail(id);
    }

    @Transactional(readOnly = true)
    public Detail detail(UUID id) {
        Row row = repository.findById(id).orElseThrow(() -> new NotFoundException("Incident not found"));
        return new Detail(row, repository.eventIds(id), repository.indicatorIds(id), repository.notes(id));
    }

    @Transactional(readOnly = true)
    public Page list(String status, String severity, UUID assignee, String query, String sort, int page, int size) {
        String normalizedStatus = status == null || status.isBlank() ? null : parseStatus(status).name();
        String normalizedSeverity = severity == null || severity.isBlank() ? null
                : Severity.parse(severity).orElseThrow(() -> new BadRequestException("Unknown severity")).name();
        Filter filter = new Filter(normalizedStatus, normalizedSeverity, assignee, query);
        long total = repository.count(filter);
        return new Page(repository.list(filter, sort, page, size), page, size, total, (int) ((total + size - 1) / size));
    }

    @Transactional
    public Detail changeStatus(UUID id, String requested, String resolutionDetails, Long expectedVersion, Actor actor) {
        Row row = load(id, expectedVersion);
        IncidentStatus current = IncidentStatus.valueOf(row.status());
        IncidentStatus next = parseStatus(requested);
        if (!current.canMoveTo(next)) {
            throw new ConflictException("Cannot move an incident from " + current + " to " + next);
        }
        if (next.needsClosePermission() && !actor.can("incidents:close")) {
            throw new ForbiddenException("Resolving or closing an incident needs the incidents:close permission");
        }
        if (next == IncidentStatus.RESOLVED && (resolutionDetails == null || resolutionDetails.isBlank())) {
            throw new BadRequestException("Resolution details are required to resolve an incident");
        }
        if (!repository.updateStatus(id, row.version(), next.name(), next == IncidentStatus.RESOLVED, next == IncidentStatus.CLOSED,
                next == IncidentStatus.RESOLVED ? resolutionDetails.trim() : null)) {
            throw new ConflictException("The incident was modified by someone else; reload and try again");
        }
        String action = current == IncidentStatus.RESOLVED && next == IncidentStatus.INVESTIGATING ? "incident.reopened" : "incident.status_changed";
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("from", current.name());
        detail.put("to", next.name());
        if (resolutionDetails != null && !resolutionDetails.isBlank()) {
            detail.put("resolutionDetails", resolutionDetails.trim());
        }
        record(id, actor, action, detail);
        publishAfterCommit(id, "STATUS_CHANGED", row.severity(), row.riskScore(), next.name());
        return detail(id);
    }

    @Transactional
    public Detail assign(UUID id, UUID analystId, Long expectedVersion, Actor actor) {
        Row row = load(id, expectedVersion);
        if (IncidentStatus.valueOf(row.status()) == IncidentStatus.CLOSED) {
            throw new ConflictException("A closed incident cannot be reassigned");
        }
        if (!repository.assigneeCanInvestigate(analystId)) {
            throw new BadRequestException("The assignee must be an enabled user who can work incidents");
        }
        if (!repository.assign(id, row.version(), analystId)) {
            throw new ConflictException("The incident was modified by someone else; reload and try again");
        }
        record(id, actor, "incident.assigned", Map.of("assignee", analystId.toString()));
        publishAfterCommit(id, "ASSIGNED", row.severity(), row.riskScore(), row.status());
        return detail(id);
    }

    @Transactional
    public Detail addNote(UUID id, String note, Actor actor) {
        load(id, null);
        UUID noteId = repository.addNote(id, actor.userId(), actor.username(), note.trim());
        record(id, actor, "incident.note_added", Map.of("noteId", noteId.toString()));
        return detail(id);
    }

    /** An analyst confirms the activity. Only this path sets VERIFIED_INCIDENT. */
    @Transactional
    public Detail confirm(UUID id, Long expectedVersion, Actor actor) {
        Row row = load(id, expectedVersion);
        IncidentStatus status = IncidentStatus.valueOf(row.status());
        if (status != IncidentStatus.INVESTIGATING && status != IncidentStatus.ESCALATED) {
            throw new ConflictException("Only an incident under investigation can be confirmed");
        }
        if ("VERIFIED_INCIDENT".equals(row.classification())) {
            return detail(id);
        }
        if (!repository.setClassification(id, row.version(), "VERIFIED_INCIDENT")) {
            throw new ConflictException("The incident was modified by someone else; reload and try again");
        }
        record(id, actor, "incident.verified", Map.of("previous", row.classification()));
        return detail(id);
    }

    @Transactional
    public Detail attachAiSummary(UUID id, String summary, Actor actor) {
        if (!actor.can("agents:approve")) {
            throw new ForbiddenException("Attaching an AI summary needs the agents:approve permission");
        }
        Row row = load(id, null);
        if (!repository.setAiSummary(id, row.version(), summary.trim())) {
            throw new ConflictException("The incident was modified by someone else; reload and try again");
        }
        record(id, actor, "incident.ai_summary_attached", Map.of("approvedBy", actor.username()));
        return detail(id);
    }

    @Transactional(readOnly = true)
    public List<HistoryEntry> timeline(UUID id) {
        load(id, null);
        return repository.timeline(id);
    }

    private Row load(UUID id, Long expectedVersion) {
        Row row = repository.findById(id).orElseThrow(() -> new NotFoundException("Incident not found"));
        if (expectedVersion != null && expectedVersion != row.version()) {
            throw new ConflictException("The incident was modified by someone else; reload and try again");
        }
        return row;
    }

    private void record(UUID id, Actor actor, String action, Map<String, Object> detail) {
        repository.addHistory(id, actor.username(), action, detail);
        repository.audit(actor.username(), action, id, detail, MDC.get(CorrelationIdFilter.MDC_KEY));
    }

    private static IncidentStatus parseStatus(String value) {
        try {
            return IncidentStatus.valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new BadRequestException("Unknown status");
        }
    }

    void publishAfterCommit(UUID id, String event, String severity, int riskScore, String status) {
        Map<String, Object> payload = Map.of(
                "incidentId", id.toString(), "event", event, "status", status, "severity", severity,
                "riskScore", riskScore, "at", Instant.now().toString());
        Runnable send = () -> publisher.publish(id.toString(), payload);
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    send.run();
                }
            });
        } else {
            send.run();
        }
    }
}
