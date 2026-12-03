package com.threatintel.ingestion.web;

import com.threatintel.ingestion.model.SecurityEventRequest;
import com.threatintel.ingestion.service.EventRepository.EventView;
import com.threatintel.ingestion.service.IngestionService.Result;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import java.util.List;

public final class Dtos {

    private Dtos() {}

    public record BatchRequest(@NotEmpty List<@Valid SecurityEventRequest> events) {}

    public record BatchResponse(int accepted, int duplicates, int rejected, List<Result> results) {
        public static BatchResponse of(List<Result> results) {
            int accepted = (int) results.stream().filter(r -> r.status().name().equals("ACCEPTED")).count();
            int duplicates = (int) results.stream().filter(r -> r.status().name().equals("DUPLICATE")).count();
            return new BatchResponse(accepted, duplicates, results.size() - accepted - duplicates, results);
        }
    }

    public record PageResponse(List<EventView> content, int page, int size, long totalElements, int totalPages) {}
}
