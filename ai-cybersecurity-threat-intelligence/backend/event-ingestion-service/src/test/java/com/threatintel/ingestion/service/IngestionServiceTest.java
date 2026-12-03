package com.threatintel.ingestion.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.threatintel.ingestion.model.NormalizedEvent;
import com.threatintel.ingestion.model.SecurityEventRequest;
import com.threatintel.ingestion.service.EventNormalizer.InvalidEventException;
import com.threatintel.ingestion.service.IngestionService.Result;
import com.threatintel.ingestion.service.IngestionService.Status;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;

class IngestionServiceTest {

    private final EventNormalizer normalizer = new EventNormalizer(Clock.fixed(Instant.parse("2026-12-01T12:00:00Z"), ZoneOffset.UTC), 1000);
    private EventRepository repository;
    private DedupCache cache;
    private EventPublisher publisher;
    private IngestionService service;

    @BeforeEach
    void setUp() {
        repository = mock(EventRepository.class);
        cache = mock(DedupCache.class);
        publisher = mock(EventPublisher.class);
        service = new IngestionService(normalizer, repository, cache, publisher, mock(PlatformTransactionManager.class));
    }

    private static SecurityEventRequest event(String user) {
        return new SecurityEventRequest(null, null, "2026-12-01T10:15:00Z", "AUTHENTICATION", "LOGIN_FAILURE", "LOW", "203.0.113.5",
                null, user, null, "sso-portal", "raw " + user, null, null);
    }

    @Test
    void aNewEventIsStoredPublishedAndRemembered() {
        when(cache.seen(any())).thenReturn(false);
        when(repository.insert(any())).thenReturn(true);

        Result result = service.ingest(event("alice"), Map.of());

        assertThat(result.status()).isEqualTo(Status.ACCEPTED);
        verify(publisher).publish(any(NormalizedEvent.class));
        verify(cache).remember(result.eventId());
    }

    @Test
    void anEventSeenInTheCacheIsADuplicateAndTouchesNothing() {
        when(cache.seen(any())).thenReturn(true);

        Result result = service.ingest(event("alice"), Map.of());

        assertThat(result.status()).isEqualTo(Status.DUPLICATE);
        verify(repository, never()).insert(any());
        verify(publisher, never()).publish(any());
    }

    @Test
    void aDatabaseConflictIsADuplicateAndIsNotPublishedAgain() {
        when(cache.seen(any())).thenReturn(false);
        when(repository.insert(any())).thenReturn(false);

        Result result = service.ingest(event("alice"), Map.of());

        assertThat(result.status()).isEqualTo(Status.DUPLICATE);
        verify(publisher, never()).publish(any());
    }

    @Test
    void aPublishFailurePropagatesAndTheEventIsNotRemembered() {
        when(cache.seen(any())).thenReturn(false);
        when(repository.insert(any())).thenReturn(true);
        doThrow(new EventPublisher.PublishException("down", new RuntimeException())).when(publisher).publish(any());

        assertThatThrownBy(() -> service.ingest(event("alice"), Map.of())).isInstanceOf(EventPublisher.PublishException.class);
        verify(cache, never()).remember(any());
    }

    @Test
    void anInvalidEventNeverReachesTheDatabase() {
        SecurityEventRequest bad = new SecurityEventRequest(null, null, "nope", "AUTHENTICATION", "LOGIN_FAILURE", null, null, null, null, null, null, null, null, null);
        assertThatThrownBy(() -> service.ingest(bad, Map.of())).isInstanceOf(InvalidEventException.class);
        verify(repository, never()).insert(any());
    }

    @Test
    void aBatchReportsEachEventSeparately() {
        when(cache.seen(any())).thenReturn(false);
        when(repository.insert(any())).thenReturn(true, false);
        SecurityEventRequest bad = new SecurityEventRequest(null, null, "nope", "AUTHENTICATION", "LOGIN_FAILURE", null, null, null, null, null, null, null, null, null);

        List<Result> results = service.ingestBatch(List.of(event("alice"), bad, event("bob")), "batch");

        assertThat(results).extracting(Result::status).containsExactly(Status.ACCEPTED, Status.REJECTED, Status.DUPLICATE);
        assertThat(results.get(1).errors()).isNotEmpty();
        assertThat(results.get(1).index()).isEqualTo(1);
    }

    @Test
    void aBatchEntryThatCannotBeDeliveredIsRejectedWithoutFailingTheRest() {
        when(cache.seen(any())).thenReturn(false);
        when(repository.insert(any())).thenReturn(true);
        doThrow(new EventPublisher.PublishException("down", new RuntimeException())).doNothing().when(publisher).publish(any());

        List<Result> results = service.ingestBatch(List.of(event("alice"), event("bob")), "batch");

        assertThat(results).extracting(Result::status).containsExactly(Status.REJECTED, Status.ACCEPTED);
    }
}
