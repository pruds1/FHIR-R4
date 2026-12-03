package com.threatintel.ingestion.service;

import com.threatintel.ingestion.config.AppProperties;
import com.threatintel.ingestion.model.NormalizedEvent;
import com.threatintel.ingestion.model.SecurityEventRequest;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;

/** Validates an inbound event and converts it to the common schema. Pure logic, no I/O. */
@Component
public class EventNormalizer {

    public static final Set<String> SOURCES = Set.of("APPLICATION", "AUTHENTICATION", "NETWORK", "FIREWALL", "ENDPOINT", "CLOUD_AUDIT");
    public static final Set<String> SEVERITIES = Set.of("INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL");
    private static final Set<String> FAILURE_TYPES = Set.of("LOGIN_FAILURE", "FIREWALL_DENY", "ACCOUNT_LOCKED");
    private static final Pattern EVENT_TYPE = Pattern.compile("^[A-Z][A-Z0-9_]{2,63}$");
    private static final Pattern EVENT_ID = Pattern.compile("^[A-Za-z0-9_-]{8,128}$");
    private static final Pattern IPV4 = Pattern.compile("^((25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(25[0-5]|2[0-4]\\d|1?\\d?\\d)$");
    private static final Pattern IPV6_CHARS = Pattern.compile("^[0-9A-Fa-f:.]+$");
    private static final Pattern CONTROL = Pattern.compile("[\\p{Cntrl}&&[^\\t]]");
    private static final DateTimeFormatter SPACE_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final int MAX_MAP_ENTRIES = 50;

    private final Clock clock;
    private final int maxRawChars;

    public EventNormalizer(AppProperties properties) {
        this(Clock.systemUTC(), properties.limits().maxRawEventChars());
    }

    public EventNormalizer(Clock clock, int maxRawChars) {
        this.clock = clock;
        this.maxRawChars = maxRawChars;
    }

    public static class InvalidEventException extends RuntimeException {
        private final List<String> errors;

        public InvalidEventException(List<String> errors) {
            super(String.join("; ", errors));
            this.errors = List.copyOf(errors);
        }

        public List<String> errors() {
            return errors;
        }
    }

    public NormalizedEvent normalize(SecurityEventRequest request) {
        List<String> errors = new ArrayList<>();

        Instant timestamp = null;
        try {
            timestamp = parseTimestamp(request.timestamp());
        } catch (IllegalArgumentException ex) {
            errors.add("timestamp: " + ex.getMessage());
        }

        String source = upper(request.source());
        if (!SOURCES.contains(source)) {
            errors.add("source must be one of " + new java.util.TreeSet<>(SOURCES));
        }
        String eventType = upper(request.eventType());
        if (!EVENT_TYPE.matcher(eventType).matches()) {
            errors.add("eventType must be 3-64 characters of A-Z, digits and underscore, starting with a letter");
        }
        String severity = request.severity() == null || request.severity().isBlank() ? "INFO" : upper(request.severity());
        if (!SEVERITIES.contains(severity)) {
            errors.add("severity must be one of " + new java.util.TreeSet<>(SEVERITIES));
        }
        String sourceIp = blankToNull(request.sourceIp());
        String destinationIp = blankToNull(request.destinationIp());
        if (sourceIp != null && !isIpLiteral(sourceIp)) {
            errors.add("sourceIp is not a valid IP address");
        }
        if (destinationIp != null && !isIpLiteral(destinationIp)) {
            errors.add("destinationIp is not a valid IP address");
        }
        for (var field : Map.of("username", String.valueOf(request.username()), "deviceId", String.valueOf(request.deviceId()),
                "application", String.valueOf(request.application())).entrySet()) {
            if (CONTROL.matcher(field.getValue()).find()) {
                errors.add(field.getKey() + " contains control characters");
            }
        }
        if (request.rawEvent() != null && request.rawEvent().length() > maxRawChars) {
            errors.add("rawEvent is longer than " + maxRawChars + " characters");
        }
        if (request.eventId() != null && !request.eventId().isBlank() && !EVENT_ID.matcher(request.eventId()).matches()) {
            errors.add("eventId must be 8-128 characters of letters, digits, underscore or dash");
        }
        if (size(request.metadata()) > MAX_MAP_ENTRIES || size(request.normalizedEvent()) > MAX_MAP_ENTRIES) {
            errors.add("metadata and normalizedEvent can have at most " + MAX_MAP_ENTRIES + " entries");
        }
        if (!errors.isEmpty()) {
            throw new InvalidEventException(errors);
        }

        String username = blankToNull(request.username());
        String application = blankToNull(request.application());
        String eventId = request.eventId() != null && !request.eventId().isBlank()
                ? request.eventId()
                : deterministicId(source, request, timestamp, eventType, username, sourceIp, destinationIp, application);

        Map<String, Object> normalized = new LinkedHashMap<>();
        normalized.put("action", eventType.toLowerCase(Locale.ROOT));
        normalized.put("outcome", FAILURE_TYPES.contains(eventType) ? "failure" : "success");
        if (application != null) {
            normalized.put("resource", application);
        }
        if (request.normalizedEvent() != null) {
            normalized.putAll(request.normalizedEvent());
        }
        Map<String, Object> metadata = new LinkedHashMap<>();
        metadata.put("schemaVersion", "1");
        if (request.metadata() != null) {
            metadata.putAll(request.metadata());
        }
        return new NormalizedEvent(eventId, timestamp, source, eventType, severity, sourceIp, destinationIp, username,
                blankToNull(request.deviceId()), application, request.rawEvent(), normalized, metadata);
    }

    /** Accepts ISO-8601 with or without offset, "yyyy-MM-dd HH:mm:ss" (UTC), RFC 1123, and epoch seconds or milliseconds. */
    public Instant parseTimestamp(String value) {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("is required");
        }
        String text = value.trim();
        Instant parsed;
        if (text.chars().allMatch(Character::isDigit)) {
            if (text.length() > 13) {
                throw new IllegalArgumentException("epoch value is too long");
            }
            long number = Long.parseLong(text);
            parsed = number > 100_000_000_000L ? Instant.ofEpochMilli(number) : Instant.ofEpochSecond(number);
        } else {
            parsed = parseText(text);
        }
        Instant now = clock.instant();
        if (parsed.isAfter(now.plus(Duration.ofDays(1)))) {
            throw new IllegalArgumentException("is more than a day in the future");
        }
        if (parsed.isBefore(Instant.parse("2000-01-01T00:00:00Z"))) {
            throw new IllegalArgumentException("is before the year 2000");
        }
        return parsed;
    }

    private static Instant parseText(String text) {
        try {
            return OffsetDateTime.parse(text).toInstant();
        } catch (DateTimeParseException ignored) {
            // try the next format
        }
        try {
            return LocalDateTime.parse(text).toInstant(ZoneOffset.UTC);
        } catch (DateTimeParseException ignored) {
            // try the next format
        }
        try {
            return LocalDateTime.parse(text, SPACE_FORMAT).toInstant(ZoneOffset.UTC);
        } catch (DateTimeParseException ignored) {
            // try the next format
        }
        try {
            return ZonedDateTime.parse(text, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant();
        } catch (DateTimeParseException ex) {
            throw new IllegalArgumentException("is not a recognised date-time format");
        }
    }

    public static boolean isIpLiteral(String value) {
        if (IPV4.matcher(value).matches()) {
            return true;
        }
        if (value.contains(":") && IPV6_CHARS.matcher(value).matches()) {
            try {
                return InetAddress.getByName(value) != null; // literal only, no DNS lookup is possible here
            } catch (UnknownHostException ex) {
                return false;
            }
        }
        return false;
    }

    private static String deterministicId(String source, SecurityEventRequest request, Instant timestamp, String eventType,
                                          String username, String sourceIp, String destinationIp, String application) {
        String identity = request.sourceEventId() != null && !request.sourceEventId().isBlank()
                ? request.sourceEventId()
                : request.rawEvent() != null && !request.rawEvent().isBlank()
                        ? request.rawEvent()
                        : String.join("|", eventType, String.valueOf(username), String.valueOf(sourceIp),
                                String.valueOf(destinationIp), String.valueOf(application));
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest((source + "|" + identity + "|" + timestamp).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static int size(Map<String, Object> map) {
        return map == null ? 0 : map.size();
    }

    private static String upper(String value) {
        return value == null ? "" : value.trim().toUpperCase(Locale.ROOT);
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
