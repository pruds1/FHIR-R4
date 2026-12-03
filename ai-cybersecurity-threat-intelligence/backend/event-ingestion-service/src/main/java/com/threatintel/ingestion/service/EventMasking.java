package com.threatintel.ingestion.service;

import com.threatintel.ingestion.service.EventRepository.EventView;

/** Hides identifying fields and the raw payload from callers without events:raw:read. */
public final class EventMasking {

    private EventMasking() {}

    public static EventView apply(EventView event, boolean mayReadRaw) {
        if (mayReadRaw) {
            return event;
        }
        return new EventView(event.eventId(), event.timestamp(), event.source(), event.eventType(), event.severity(),
                maskIp(event.sourceIp()), maskIp(event.destinationIp()), maskName(event.username()),
                maskDevice(event.deviceId()), event.application(), null, event.normalizedEvent(), event.metadata(), event.ingestedAt());
    }

    static String maskName(String value) {
        if (value == null) {
            return null;
        }
        return value.length() <= 2 ? "***" : value.substring(0, 2) + "***";
    }

    static String maskDevice(String value) {
        if (value == null) {
            return null;
        }
        return value.length() <= 3 ? "***" : value.substring(0, 3) + "***";
    }

    static String maskIp(String value) {
        if (value == null) {
            return null;
        }
        int dot = value.lastIndexOf('.');
        if (!value.contains(":") && dot > 0) {
            return value.substring(0, dot) + ".***";
        }
        int colon = value.indexOf(':');
        return colon > 0 ? value.substring(0, colon) + ":****" : "****";
    }
}
