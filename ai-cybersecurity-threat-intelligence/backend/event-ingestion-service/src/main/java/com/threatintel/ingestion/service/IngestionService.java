package com.threatintel.ingestion.service;

import com.threatintel.ingestion.model.NormalizedEvent;
import com.threatintel.ingestion.model.SecurityEventRequest;
import com.threatintel.ingestion.service.CsvEventParser.ParsedRow;
import com.threatintel.ingestion.service.EventNormalizer.InvalidEventException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class IngestionService {

    public enum Status { ACCEPTED, DUPLICATE, REJECTED }

    public record Result(Integer index, String eventId, Status status, List<String> errors) {
        static Result accepted(Integer index, String id) {
            return new Result(index, id, Status.ACCEPTED, List.of());
        }

        static Result duplicate(Integer index, String id) {
            return new Result(index, id, Status.DUPLICATE, List.of());
        }

        static Result rejected(Integer index, List<String> errors) {
            return new Result(index, null, Status.REJECTED, errors);
        }
    }

    private final EventNormalizer normalizer;
    private final EventRepository repository;
    private final DedupCache cache;
    private final EventPublisher publisher;
    private final TransactionTemplate transaction;

    public IngestionService(EventNormalizer normalizer, EventRepository repository, DedupCache cache,
                            EventPublisher publisher, PlatformTransactionManager transactionManager) {
        this.normalizer = normalizer;
        this.repository = repository;
        this.cache = cache;
        this.publisher = publisher;
        this.transaction = new TransactionTemplate(transactionManager);
    }

    /** Throws InvalidEventException for a bad event and PublishException when the broker did not accept it. */
    public Result ingest(SecurityEventRequest request, Map<String, Object> extraMetadata) {
        return ingestOne(null, normalizer.normalize(withMetadata(request, extraMetadata)));
    }

    public List<Result> ingestBatch(List<SecurityEventRequest> requests, String channel) {
        List<Result> results = new ArrayList<>(requests.size());
        for (int i = 0; i < requests.size(); i++) {
            results.add(safely(i, requests.get(i), Map.of("ingestChannel", channel)));
        }
        return results;
    }

    public List<Result> ingestCsv(List<ParsedRow> rows) {
        List<Result> results = new ArrayList<>(rows.size());
        for (ParsedRow row : rows) {
            results.add(safely(row.line(), row.request(), Map.of()));
        }
        return results;
    }

    private Result safely(int index, SecurityEventRequest request, Map<String, Object> extraMetadata) {
        try {
            return ingestOne(index, normalizer.normalize(withMetadata(request, extraMetadata)));
        } catch (InvalidEventException ex) {
            return Result.rejected(index, ex.errors());
        } catch (EventPublisher.PublishException ex) {
            return Result.rejected(index, List.of("the event could not be delivered downstream; retry it later"));
        }
    }

    private Result ingestOne(Integer index, NormalizedEvent event) {
        if (cache.seen(event.eventId())) {
            return Result.duplicate(index, event.eventId());
        }
        Boolean inserted = transaction.execute(status -> {
            boolean added = repository.insert(event);
            if (added) {
                publisher.publish(event); // a failure here rolls the insert back
            }
            return added;
        });
        cache.remember(event.eventId());
        return Boolean.TRUE.equals(inserted) ? Result.accepted(index, event.eventId()) : Result.duplicate(index, event.eventId());
    }

    private static SecurityEventRequest withMetadata(SecurityEventRequest request, Map<String, Object> extra) {
        if (extra == null || extra.isEmpty()) {
            return request;
        }
        Map<String, Object> merged = new java.util.LinkedHashMap<>(extra);
        if (request.metadata() != null) {
            merged.putAll(request.metadata());
        }
        return new SecurityEventRequest(request.eventId(), request.sourceEventId(), request.timestamp(), request.source(),
                request.eventType(), request.severity(), request.sourceIp(), request.destinationIp(), request.username(),
                request.deviceId(), request.application(), request.rawEvent(), request.normalizedEvent(), merged);
    }
}
