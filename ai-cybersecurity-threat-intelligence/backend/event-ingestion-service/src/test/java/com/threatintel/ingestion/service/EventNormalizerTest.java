package com.threatintel.ingestion.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.threatintel.ingestion.model.NormalizedEvent;
import com.threatintel.ingestion.model.SecurityEventRequest;
import com.threatintel.ingestion.service.EventNormalizer.InvalidEventException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class EventNormalizerTest {

    private static final Instant NOW = Instant.parse("2026-12-01T12:00:00Z");
    private final EventNormalizer normalizer = new EventNormalizer(Clock.fixed(NOW, ZoneOffset.UTC), 1000);

    private static SecurityEventRequest request(String timestamp) {
        return new SecurityEventRequest(null, null, timestamp, "authentication", "login_failure", "medium", "203.0.113.10",
                "198.51.100.20", "synthetic.user01", "dev-0001", "sso-portal", "raw line", null, null);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "2026-12-01T10:15:00Z|2026-12-01T10:15:00Z",
            "2026-12-01T03:15:00-07:00|2026-12-01T10:15:00Z",
            "2026-12-01T10:15:00|2026-12-01T10:15:00Z",
            "2026-12-01 10:15:00|2026-12-01T10:15:00Z",
            "Tue, 1 Dec 2026 10:15:00 GMT|2026-12-01T10:15:00Z",
            "1796120100|2026-12-01T10:15:00Z",
            "1796120100000|2026-12-01T10:15:00Z"})
    void timestampsInManyFormatsBecomeUtcInstants(String input, String expected) {
        assertThat(normalizer.parseTimestamp(input)).isEqualTo(Instant.parse(expected));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "yesterday", "2026-13-45T00:00:00Z", "2026-12-05T10:00:00Z", "1999-12-31T23:59:59Z", "99999999999999"})
    void badTimestampsAreRejected(String input) {
        assertThatThrownBy(() -> normalizer.parseTimestamp(input)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void fieldsAreNormalizedToTheCommonSchema() {
        NormalizedEvent event = normalizer.normalize(request("2026-12-01T10:15:00Z"));
        assertThat(event.source()).isEqualTo("AUTHENTICATION");
        assertThat(event.eventType()).isEqualTo("LOGIN_FAILURE");
        assertThat(event.severity()).isEqualTo("MEDIUM");
        assertThat(event.normalizedEvent()).containsEntry("outcome", "failure").containsEntry("action", "login_failure");
        assertThat(event.metadata()).containsEntry("schemaVersion", "1");
        assertThat(event.eventId()).hasSize(64).matches("[0-9a-f]+");
    }

    @Test
    void theGeneratedEventIdIsDeterministicAndDependsOnTheContent() {
        NormalizedEvent first = normalizer.normalize(request("2026-12-01T10:15:00Z"));
        NormalizedEvent again = normalizer.normalize(request("2026-12-01T10:15:00Z"));
        NormalizedEvent later = normalizer.normalize(request("2026-12-01T10:15:01Z"));
        assertThat(again.eventId()).isEqualTo(first.eventId());
        assertThat(later.eventId()).isNotEqualTo(first.eventId());
    }

    @Test
    void aSuppliedEventIdIsKept() {
        SecurityEventRequest base = request("2026-12-01T10:15:00Z");
        SecurityEventRequest withId = new SecurityEventRequest("evt-12345678", null, base.timestamp(), base.source(), base.eventType(),
                base.severity(), base.sourceIp(), base.destinationIp(), base.username(), base.deviceId(), base.application(),
                base.rawEvent(), null, null);
        assertThat(normalizer.normalize(withId).eventId()).isEqualTo("evt-12345678");
    }

    @Test
    void severityDefaultsToInfo() {
        SecurityEventRequest base = request("2026-12-01T10:15:00Z");
        SecurityEventRequest noSeverity = new SecurityEventRequest(null, null, base.timestamp(), base.source(), base.eventType(), null,
                null, null, null, null, null, null, null, null);
        assertThat(normalizer.normalize(noSeverity).severity()).isEqualTo("INFO");
    }

    @Test
    void invalidFieldsAreAllReportedTogether() {
        SecurityEventRequest bad = new SecurityEventRequest("x", null, "nope", "WHATEVER", "1bad", "SEVERE", "999.1.1.1", "not-an-ip",
                "a\u0000b", null, null, "x".repeat(2000), null, null);
        assertThatThrownBy(() -> normalizer.normalize(bad))
                .isInstanceOf(InvalidEventException.class)
                .satisfies(error -> assertThat(((InvalidEventException) error).errors()).hasSizeGreaterThanOrEqualTo(8));
    }

    @ParameterizedTest
    @ValueSource(strings = {"203.0.113.10", "0.0.0.0", "255.255.255.255", "2001:db8::1", "::1", "fe80::1ff:fe23:4567:890a"})
    void validIpLiteralsAreAccepted(String ip) {
        assertThat(EventNormalizer.isIpLiteral(ip)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"256.1.1.1", "1.2.3", "1.2.3.4.5", "example.com", "gggg::1", "1.2.3.4; rm", "::1::2"})
    void invalidIpLiteralsAreRejectedWithoutAnyDnsLookup(String ip) {
        assertThat(EventNormalizer.isIpLiteral(ip)).isFalse();
    }

    @Test
    void suppliedNormalizedFieldsAreMergedOverTheDerivedOnes() {
        SecurityEventRequest base = request("2026-12-01T10:15:00Z");
        SecurityEventRequest withGeo = new SecurityEventRequest(null, null, base.timestamp(), base.source(), base.eventType(), base.severity(),
                base.sourceIp(), base.destinationIp(), base.username(), base.deviceId(), base.application(), base.rawEvent(),
                Map.of("geo", Map.of("country", "ZZ")), Map.of("batchId", "b1"));
        NormalizedEvent event = normalizer.normalize(withGeo);
        assertThat(event.normalizedEvent()).containsKey("geo").containsEntry("outcome", "failure");
        assertThat(event.metadata()).containsEntry("batchId", "b1").containsEntry("schemaVersion", "1");
    }
}
