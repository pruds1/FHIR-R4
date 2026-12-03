package com.threatintel.ingestion.web;

import com.threatintel.ingestion.config.AppProperties;
import com.threatintel.ingestion.model.SecurityEventRequest;
import com.threatintel.ingestion.service.CsvEventParser;
import com.threatintel.ingestion.service.CsvEventParser.CsvException;
import com.threatintel.ingestion.service.EventMasking;
import com.threatintel.ingestion.service.EventNormalizer;
import com.threatintel.ingestion.service.EventRepository;
import com.threatintel.ingestion.service.EventRepository.EventView;
import com.threatintel.ingestion.service.EventRepository.Filter;
import com.threatintel.ingestion.service.IngestionService;
import com.threatintel.ingestion.service.IngestionService.Result;
import com.threatintel.ingestion.web.Dtos.BatchRequest;
import com.threatintel.ingestion.web.Dtos.BatchResponse;
import com.threatintel.ingestion.web.Dtos.PageResponse;
import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/events")
public class EventController {

    private final IngestionService ingestion;
    private final EventRepository repository;
    private final AppProperties.Limits limits;

    public EventController(IngestionService ingestion, EventRepository repository, AppProperties properties) {
        this.ingestion = ingestion;
        this.repository = repository;
        this.limits = properties.limits();
    }

    @PostMapping
    @PreAuthorize("hasAuthority('events:ingest')")
    public ResponseEntity<Result> ingest(@Valid @RequestBody SecurityEventRequest request) {
        Result result = ingestion.ingest(request, Map.of("ingestChannel", "rest"));
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(result);
    }

    @PostMapping("/batch")
    @PreAuthorize("hasAuthority('events:ingest')")
    public BatchResponse batch(@Valid @RequestBody BatchRequest request) {
        if (request.events().size() > limits.maxBatchSize()) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "A batch can contain at most " + limits.maxBatchSize() + " events");
        }
        return BatchResponse.of(ingestion.ingestBatch(request.events(), "batch"));
    }

    @PostMapping(value = "/csv", consumes = "text/csv")
    @PreAuthorize("hasAuthority('events:ingest')")
    public BatchResponse csv(@RequestBody String body) {
        if (body.getBytes(StandardCharsets.UTF_8).length > limits.maxCsvBytes()) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "The CSV body is too large");
        }
        try {
            return BatchResponse.of(ingestion.ingestCsv(CsvEventParser.parse(body, limits.maxCsvRows())));
        } catch (CsvException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, ex.getMessage());
        }
    }

    @GetMapping
    @PreAuthorize("hasAuthority('events:read')")
    public PageResponse list(
            @RequestParam(required = false) String source,
            @RequestParam(required = false) String severity,
            @RequestParam(required = false) String username,
            @RequestParam(required = false) String sourceIp,
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to,
            @RequestParam(required = false, name = "q") String query,
            @RequestParam(required = false) String sort,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "25") int size,
            Authentication authentication) {
        boolean raw = mayReadRaw(authentication);
        return search(source, severity, raw ? username : null, raw ? sourceIp : null, from, to, query, sort, page, size, raw);
    }

    @GetMapping("/search")
    @PreAuthorize("hasAuthority('events:read')")
    public PageResponse search(@RequestParam(name = "q") String query, @RequestParam(defaultValue = "0") int page,
                               @RequestParam(defaultValue = "25") int size, Authentication authentication) {
        return search(null, null, null, null, null, null, query, null, page, size, mayReadRaw(authentication));
    }

    @GetMapping("/{eventId}")
    @PreAuthorize("hasAuthority('events:read')")
    public EventView get(@PathVariable String eventId, Authentication authentication) {
        EventView view = repository.find(eventId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Event not found"));
        return EventMasking.apply(view, mayReadRaw(authentication));
    }

    private PageResponse search(String source, String severity, String username, String sourceIp, String from, String to,
                                String query, String sort, int page, int size, boolean raw) {
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), 100);
        String normalizedSource = source == null || source.isBlank() ? null : source.trim().toUpperCase(Locale.ROOT);
        String normalizedSeverity = severity == null || severity.isBlank() ? null : severity.trim().toUpperCase(Locale.ROOT);
        if (normalizedSource != null && !EventNormalizer.SOURCES.contains(normalizedSource)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown source");
        }
        if (normalizedSeverity != null && !EventNormalizer.SEVERITIES.contains(normalizedSeverity)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown severity");
        }
        Filter filter = new Filter(normalizedSource, normalizedSeverity, blank(username), blank(sourceIp), instant(from), instant(to), query, raw);
        long total = repository.count(filter);
        var content = repository.list(filter, sort, safePage, safeSize).stream().map(event -> EventMasking.apply(event, raw)).toList();
        return new PageResponse(content, safePage, safeSize, total, (int) ((total + safeSize - 1) / safeSize));
    }

    private static boolean mayReadRaw(Authentication authentication) {
        return authentication.getAuthorities().stream().anyMatch(a -> "events:raw:read".equals(a.getAuthority()));
    }

    private static String blank(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static Instant instant(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return Instant.parse(value.trim());
        } catch (DateTimeParseException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Dates must be ISO-8601 instants such as 2026-12-01T10:15:00Z");
        }
    }
}
