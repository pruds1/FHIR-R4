package com.threatintel.ingestion.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.threatintel.ingestion.service.EventRepository.EventView;
import java.time.OffsetDateTime;
import java.util.Map;
import org.junit.jupiter.api.Test;

class EventMaskingTest {

    private static EventView sample() {
        return new EventView("evt-12345678", OffsetDateTime.parse("2026-12-01T10:15:00Z"), "AUTHENTICATION", "LOGIN_FAILURE", "HIGH",
                "203.0.113.10", "2001:db8::5", "synthetic.user01", "dev-0001", "sso-portal", "raw secret line",
                Map.of("outcome", "failure"), Map.of(), OffsetDateTime.parse("2026-12-01T10:15:01Z"));
    }

    @Test
    void callersWithRawAccessSeeEverything() {
        assertThat(EventMasking.apply(sample(), true)).isEqualTo(sample());
    }

    @Test
    void otherCallersGetMaskedIdentifiersAndNoRawEvent() {
        EventView masked = EventMasking.apply(sample(), false);
        assertThat(masked.rawEvent()).isNull();
        assertThat(masked.username()).isEqualTo("sy***");
        assertThat(masked.sourceIp()).isEqualTo("203.0.113.***");
        assertThat(masked.destinationIp()).isEqualTo("2001:****");
        assertThat(masked.deviceId()).isEqualTo("dev***");
        assertThat(masked.eventType()).isEqualTo("LOGIN_FAILURE");
        assertThat(masked.application()).isEqualTo("sso-portal");
    }

    @Test
    void nullFieldsStayNullAndShortValuesAreFullyHidden() {
        EventView base = sample();
        EventView sparse = new EventView(base.eventId(), base.timestamp(), base.source(), base.eventType(), base.severity(),
                null, null, "ab", null, null, null, Map.of(), Map.of(), base.ingestedAt());
        EventView masked = EventMasking.apply(sparse, false);
        assertThat(masked.sourceIp()).isNull();
        assertThat(masked.deviceId()).isNull();
        assertThat(masked.username()).isEqualTo("***");
    }
}
