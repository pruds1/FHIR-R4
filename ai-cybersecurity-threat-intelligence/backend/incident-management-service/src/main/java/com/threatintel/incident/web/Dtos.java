package com.threatintel.incident.web;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;

public final class Dtos {

    private Dtos() {}

    public record CreateIncidentRequest(
            @NotBlank @Size(max = 255) String title,
            @Size(max = 10000) String description,
            @Size(max = 16) String severity,
            @NotNull @Min(0) @Max(100) Integer riskScore,
            @Size(max = 500) List<@NotBlank @Size(max = 128) String> eventIds) {}

    public record StatusRequest(
            @NotBlank @Size(max = 16) String status,
            @Size(max = 10000) String resolutionDetails,
            Long expectedVersion) {}

    public record AssignRequest(@NotNull UUID analystId, Long expectedVersion) {}

    public record NoteRequest(@NotBlank @Size(max = 10000) String note) {}

    public record AiSummaryRequest(@NotBlank @Size(max = 10000) String summary) {}

    public record ConfirmRequest(Long expectedVersion) {}
}
