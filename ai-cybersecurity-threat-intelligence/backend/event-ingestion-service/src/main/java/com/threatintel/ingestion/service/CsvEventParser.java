package com.threatintel.ingestion.service;

import com.threatintel.ingestion.model.SecurityEventRequest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** RFC 4180 style parser: quoted fields, escaped quotes, and line breaks inside quotes. */
public final class CsvEventParser {

    public record ParsedRow(int line, SecurityEventRequest request) {}

    public static class CsvException extends RuntimeException {
        public CsvException(String message) {
            super(message);
        }
    }

    private static final Set<String> REQUIRED = Set.of("timestamp", "source", "eventtype");

    private CsvEventParser() {}

    public static List<ParsedRow> parse(String body, int maxRows) {
        List<List<String>> records = records(body, maxRows + 1);
        if (records.isEmpty()) {
            throw new CsvException("The CSV body is empty");
        }
        List<String> header = records.get(0).stream().map(h -> h.trim().toLowerCase(Locale.ROOT)).toList();
        for (String required : REQUIRED) {
            if (!header.contains(required)) {
                throw new CsvException("Missing required column: " + required);
            }
        }
        if (records.size() - 1 > maxRows) {
            throw new CsvException("The CSV has more than " + maxRows + " rows");
        }
        List<ParsedRow> rows = new ArrayList<>();
        for (int i = 1; i < records.size(); i++) {
            List<String> values = records.get(i);
            if (values.size() == 1 && values.get(0).isBlank()) {
                continue;
            }
            Map<String, String> byName = new LinkedHashMap<>();
            Map<String, Object> extra = new LinkedHashMap<>();
            for (int c = 0; c < header.size(); c++) {
                String value = c < values.size() ? values.get(c) : "";
                switch (header.get(c)) {
                    case "eventid", "sourceeventid", "timestamp", "source", "eventtype", "severity", "sourceip", "destinationip",
                         "username", "deviceid", "application", "rawevent" -> byName.put(header.get(c), value);
                    default -> {
                        if (!value.isBlank()) {
                            extra.put(header.get(c), value);
                        }
                    }
                }
            }
            extra.put("ingestChannel", "csv");
            rows.add(new ParsedRow(i + 1, new SecurityEventRequest(
                    byName.get("eventid"), byName.get("sourceeventid"), byName.getOrDefault("timestamp", ""),
                    byName.getOrDefault("source", ""), byName.getOrDefault("eventtype", ""), byName.get("severity"),
                    byName.get("sourceip"), byName.get("destinationip"), byName.get("username"), byName.get("deviceid"),
                    byName.get("application"), byName.get("rawevent"), null, extra)));
        }
        return rows;
    }

    static List<List<String>> records(String body, int maxRecords) {
        List<List<String>> records = new ArrayList<>();
        List<String> fields = new ArrayList<>();
        StringBuilder field = new StringBuilder();
        boolean quoted = false;
        for (int i = 0; i < body.length(); i++) {
            char ch = body.charAt(i);
            if (quoted) {
                if (ch == '"') {
                    if (i + 1 < body.length() && body.charAt(i + 1) == '"') {
                        field.append('"');
                        i++;
                    } else {
                        quoted = false;
                    }
                } else {
                    field.append(ch);
                }
            } else if (ch == '"' && field.length() == 0) {
                quoted = true;
            } else if (ch == ',') {
                fields.add(field.toString());
                field.setLength(0);
            } else if (ch == '\n' || ch == '\r') {
                if (ch == '\r' && i + 1 < body.length() && body.charAt(i + 1) == '\n') {
                    i++;
                }
                fields.add(field.toString());
                field.setLength(0);
                records.add(fields);
                fields = new ArrayList<>();
                if (records.size() > maxRecords) {
                    return records;
                }
            } else {
                field.append(ch);
            }
        }
        if (quoted) {
            throw new CsvException("The CSV has an unterminated quoted field");
        }
        if (field.length() > 0 || !fields.isEmpty()) {
            fields.add(field.toString());
            records.add(fields);
        }
        return records;
    }
}
