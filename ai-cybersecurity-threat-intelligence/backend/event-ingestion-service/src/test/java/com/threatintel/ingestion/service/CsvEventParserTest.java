package com.threatintel.ingestion.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.threatintel.ingestion.service.CsvEventParser.CsvException;
import com.threatintel.ingestion.service.CsvEventParser.ParsedRow;
import java.util.List;
import org.junit.jupiter.api.Test;

class CsvEventParserTest {

    private static final String HEADER = "timestamp,source,eventType,severity,sourceIp,username,rawEvent,team\n";

    @Test
    void parsesRowsAndMapsColumnsCaseInsensitively() {
        String csv = "Timestamp,SOURCE,EventType,Username\n2026-12-01T10:15:00Z,FIREWALL,FIREWALL_DENY,synthetic.user02\n";
        List<ParsedRow> rows = CsvEventParser.parse(csv, 10);
        assertThat(rows).hasSize(1);
        assertThat(rows.get(0).line()).isEqualTo(2);
        assertThat(rows.get(0).request().source()).isEqualTo("FIREWALL");
        assertThat(rows.get(0).request().username()).isEqualTo("synthetic.user02");
    }

    @Test
    void quotedFieldsKeepCommasQuotesAndLineBreaks() {
        String csv = HEADER + "2026-12-01T10:15:00Z,APPLICATION,RESOURCE_ACCESS,LOW,198.51.100.4,synthetic.user03,\"GET /a,b \"\"x\"\"\nsecond line\",blue\n";
        ParsedRow row = CsvEventParser.parse(csv, 10).get(0);
        assertThat(row.request().rawEvent()).isEqualTo("GET /a,b \"x\"\nsecond line");
        assertThat(row.request().metadata()).containsEntry("team", "blue").containsEntry("ingestChannel", "csv");
    }

    @Test
    void windowsLineEndingsAndBlankLinesAreHandled() {
        String csv = "timestamp,source,eventType\r\n2026-12-01T10:15:00Z,NETWORK,NETWORK_CONNECTION\r\n\r\n2026-12-01T10:16:00Z,NETWORK,NETWORK_CONNECTION\r\n";
        assertThat(CsvEventParser.parse(csv, 10)).hasSize(2);
    }

    @Test
    void missingRequiredColumnsAreRejected() {
        assertThatThrownBy(() -> CsvEventParser.parse("timestamp,source\n2026-12-01T10:15:00Z,NETWORK\n", 10))
                .isInstanceOf(CsvException.class).hasMessageContaining("eventtype");
    }

    @Test
    void emptyBodiesAndUnterminatedQuotesAreRejected() {
        assertThatThrownBy(() -> CsvEventParser.parse("", 10)).isInstanceOf(CsvException.class);
        assertThatThrownBy(() -> CsvEventParser.parse(HEADER + "2026-12-01T10:15:00Z,NETWORK,X,LOW,1.1.1.1,u,\"open", 10))
                .isInstanceOf(CsvException.class).hasMessageContaining("unterminated");
    }

    @Test
    void theRowLimitIsEnforced() {
        StringBuilder csv = new StringBuilder("timestamp,source,eventType\n");
        for (int i = 0; i < 6; i++) {
            csv.append("2026-12-01T10:15:00Z,NETWORK,NETWORK_CONNECTION\n");
        }
        assertThatThrownBy(() -> CsvEventParser.parse(csv.toString(), 5)).isInstanceOf(CsvException.class).hasMessageContaining("more than 5");
        assertThat(CsvEventParser.parse(csv.toString(), 6)).hasSize(6);
    }
}
