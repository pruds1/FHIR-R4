-- Core relational schema. Contract: docs/architecture/CONTRACT.md

CREATE TABLE permissions (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        varchar(64)  NOT NULL UNIQUE,
    description varchar(255) NOT NULL
);

CREATE TABLE roles (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        varchar(32)  NOT NULL UNIQUE,
    description varchar(255) NOT NULL
);

CREATE TABLE role_permissions (
    role_id       uuid NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
    permission_id uuid NOT NULL REFERENCES permissions (id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE users (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username               varchar(64)  NOT NULL UNIQUE,
    email                  varchar(255) NOT NULL UNIQUE,
    password_hash          varchar(100) NOT NULL,
    enabled                boolean      NOT NULL DEFAULT true,
    failed_login_attempts  integer      NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
    locked_until           timestamptz,
    last_login_at          timestamptz,
    created_at             timestamptz  NOT NULL DEFAULT now(),
    updated_at             timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE user_roles (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role_id uuid NOT NULL REFERENCES roles (id) ON DELETE RESTRICT,
    PRIMARY KEY (user_id, role_id)
);
CREATE INDEX idx_user_roles_role ON user_roles (role_id);

CREATE TABLE refresh_tokens (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash varchar(64) NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_refresh_tokens_user ON refresh_tokens (user_id);
CREATE INDEX idx_refresh_tokens_expiry ON refresh_tokens (expires_at);

CREATE TABLE security_events (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id         varchar(128) NOT NULL,
    "timestamp"      timestamptz  NOT NULL,
    source           varchar(32)  NOT NULL
        CHECK (source IN ('APPLICATION', 'AUTHENTICATION', 'NETWORK', 'FIREWALL', 'ENDPOINT', 'CLOUD_AUDIT')),
    event_type       varchar(64)  NOT NULL,
    severity         varchar(16)  NOT NULL
        CHECK (severity IN ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    source_ip        varchar(45),
    destination_ip   varchar(45),
    username         varchar(128),
    device_id        varchar(128),
    application      varchar(128),
    raw_event        text,
    normalized_event jsonb        NOT NULL DEFAULT '{}'::jsonb,
    metadata         jsonb        NOT NULL DEFAULT '{}'::jsonb,
    ingested_at      timestamptz  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_security_events_event_id ON security_events (event_id);
CREATE INDEX idx_security_events_timestamp ON security_events ("timestamp" DESC);
CREATE INDEX idx_security_events_user_time ON security_events (username, "timestamp" DESC);
CREATE INDEX idx_security_events_ip_time ON security_events (source_ip, "timestamp" DESC);
CREATE INDEX idx_security_events_source_severity ON security_events (source, severity, "timestamp" DESC);

CREATE TABLE detection_rules (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        varchar(128) NOT NULL UNIQUE,
    description text         NOT NULL,
    rule_type   varchar(48)  NOT NULL,
    severity    varchar(16)  NOT NULL
        CHECK (severity IN ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    enabled     boolean      NOT NULL DEFAULT true,
    definition  jsonb        NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    updated_at  timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE model_versions (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name          varchar(64)  NOT NULL,
    version       varchar(32)  NOT NULL,
    algorithm     varchar(64)  NOT NULL,
    status        varchar(16)  NOT NULL DEFAULT 'TRAINED'
        CHECK (status IN ('TRAINED', 'ACTIVE', 'RETIRED')),
    dataset_hash  varchar(64),
    seed          integer,
    metrics       jsonb        NOT NULL DEFAULT '{}'::jsonb,
    artifact_path varchar(512),
    trained_at    timestamptz  NOT NULL DEFAULT now(),
    created_at    timestamptz  NOT NULL DEFAULT now(),
    UNIQUE (name, version)
);

CREATE TABLE threat_alerts (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    detector         varchar(24)  NOT NULL
        CHECK (detector IN ('RULE', 'ISOLATION_FOREST', 'XGBOOST', 'ANOMALY')),
    rule_id          uuid REFERENCES detection_rules (id) ON DELETE SET NULL,
    model_version_id uuid REFERENCES model_versions (id) ON DELETE SET NULL,
    classification   varchar(24)  NOT NULL DEFAULT 'ALERT'
        CHECK (classification IN ('ALERT', 'SUSPICIOUS_ACTIVITY', 'VERIFIED_INCIDENT')),
    severity         varchar(16)  NOT NULL
        CHECK (severity IN ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    risk_score       integer      NOT NULL CHECK (risk_score BETWEEN 0 AND 100),
    confidence       numeric(4,3) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
    title            varchar(255) NOT NULL,
    factors          jsonb        NOT NULL DEFAULT '[]'::jsonb,
    event_ids        text[]       NOT NULL DEFAULT '{}',
    created_at       timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX idx_threat_alerts_created ON threat_alerts (created_at DESC);
CREATE INDEX idx_threat_alerts_severity ON threat_alerts (severity, created_at DESC);
CREATE INDEX idx_threat_alerts_classification ON threat_alerts (classification, created_at DESC);
CREATE INDEX idx_threat_alerts_event_ids ON threat_alerts USING gin (event_ids);

CREATE TABLE threat_indicators (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    type       varchar(16)  NOT NULL CHECK (type IN ('IP', 'DOMAIN', 'FILE_HASH')),
    value      varchar(512) NOT NULL,
    reputation integer      NOT NULL DEFAULT 0 CHECK (reputation BETWEEN 0 AND 100),
    confidence numeric(4,3) NOT NULL DEFAULT 0 CHECK (confidence BETWEEN 0 AND 1),
    category   varchar(64),
    source     varchar(64)  NOT NULL,
    active     boolean      NOT NULL DEFAULT true,
    first_seen timestamptz  NOT NULL DEFAULT now(),
    last_seen  timestamptz  NOT NULL DEFAULT now(),
    expires_at timestamptz,
    history    jsonb        NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamptz  NOT NULL DEFAULT now(),
    updated_at timestamptz  NOT NULL DEFAULT now(),
    UNIQUE (type, value)
);
CREATE INDEX idx_threat_indicators_expiry ON threat_indicators (expires_at) WHERE expires_at IS NOT NULL;
CREATE INDEX idx_threat_indicators_category ON threat_indicators (category);

CREATE TABLE incidents (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title               varchar(255) NOT NULL,
    description         text         NOT NULL DEFAULT '',
    severity            varchar(16)  NOT NULL
        CHECK (severity IN ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    risk_score          integer      NOT NULL DEFAULT 0 CHECK (risk_score BETWEEN 0 AND 100),
    status              varchar(16)  NOT NULL DEFAULT 'NEW'
        CHECK (status IN ('NEW', 'INVESTIGATING', 'ESCALATED', 'RESOLVED', 'CLOSED')),
    classification      varchar(24)  NOT NULL DEFAULT 'ALERT'
        CHECK (classification IN ('ALERT', 'SUSPICIOUS_ACTIVITY', 'VERIFIED_INCIDENT')),
    assigned_analyst_id uuid REFERENCES users (id) ON DELETE SET NULL,
    correlation_id      varchar(128) UNIQUE,
    ai_summary          text,
    resolution_details  text,
    version             bigint       NOT NULL DEFAULT 0,
    created_by          varchar(128) NOT NULL,
    created_at          timestamptz  NOT NULL DEFAULT now(),
    updated_at          timestamptz  NOT NULL DEFAULT now(),
    resolved_at         timestamptz,
    closed_at           timestamptz
);
CREATE INDEX idx_incidents_status_created ON incidents (status, created_at DESC);
CREATE INDEX idx_incidents_assignee ON incidents (assigned_analyst_id, status);
CREATE INDEX idx_incidents_priority ON incidents (severity, risk_score DESC, created_at);

CREATE TABLE incident_events (
    incident_id uuid         NOT NULL REFERENCES incidents (id) ON DELETE CASCADE,
    event_id    varchar(128) NOT NULL REFERENCES security_events (event_id) ON DELETE RESTRICT,
    added_at    timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (incident_id, event_id)
);
CREATE INDEX idx_incident_events_event ON incident_events (event_id);

CREATE TABLE incident_indicators (
    incident_id  uuid        NOT NULL REFERENCES incidents (id) ON DELETE CASCADE,
    indicator_id uuid        NOT NULL REFERENCES threat_indicators (id) ON DELETE RESTRICT,
    added_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (incident_id, indicator_id)
);

CREATE TABLE incident_notes (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_id uuid        NOT NULL REFERENCES incidents (id) ON DELETE CASCADE,
    author_id   uuid        REFERENCES users (id) ON DELETE SET NULL,
    author_name varchar(128) NOT NULL,
    note        text        NOT NULL CHECK (length(note) BETWEEN 1 AND 10000),
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_incident_notes_incident ON incident_notes (incident_id, created_at);

CREATE TABLE investigation_history (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_id uuid         NOT NULL REFERENCES incidents (id) ON DELETE CASCADE,
    actor       varchar(128) NOT NULL,
    action      varchar(64)  NOT NULL,
    detail      jsonb        NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX idx_investigation_history_incident ON investigation_history (incident_id, created_at);

CREATE TABLE ai_analysis (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    subject_type varchar(24)  NOT NULL CHECK (subject_type IN ('EVENT', 'ALERT', 'INCIDENT', 'INDICATOR', 'REPORT')),
    subject_id   varchar(128) NOT NULL,
    summary      text         NOT NULL,
    provider     varchar(32)  NOT NULL,
    model        varchar(64)  NOT NULL,
    sources      jsonb        NOT NULL DEFAULT '[]'::jsonb,
    reviewed     boolean      NOT NULL DEFAULT false,
    created_by   varchar(128) NOT NULL,
    created_at   timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_analysis_subject ON ai_analysis (subject_type, subject_id);

CREATE TABLE ai_agent_executions (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id          uuid         NOT NULL,
    agent           varchar(48)  NOT NULL,
    step            integer      NOT NULL CHECK (step >= 0),
    status          varchar(24)  NOT NULL
        CHECK (status IN ('PENDING', 'RUNNING', 'AWAITING_APPROVAL', 'COMPLETED', 'FAILED', 'REJECTED')),
    input           jsonb        NOT NULL DEFAULT '{}'::jsonb,
    output          jsonb        NOT NULL DEFAULT '{}'::jsonb,
    approval_status varchar(16)  NOT NULL DEFAULT 'NOT_REQUIRED'
        CHECK (approval_status IN ('NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED')),
    requested_by    varchar(128) NOT NULL,
    approved_by     varchar(128),
    created_at      timestamptz  NOT NULL DEFAULT now(),
    updated_at      timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX idx_agent_exec_run ON ai_agent_executions (run_id, step);
CREATE INDEX idx_agent_exec_created ON ai_agent_executions (created_at DESC);

CREATE TABLE audit_logs (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor          varchar(128) NOT NULL,
    action         varchar(96)  NOT NULL,
    resource_type  varchar(64)  NOT NULL,
    resource_id    varchar(128),
    correlation_id varchar(128),
    client_ip      varchar(45),
    metadata       jsonb        NOT NULL DEFAULT '{}'::jsonb,
    created_at     timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_logs_created ON audit_logs (created_at DESC);
CREATE INDEX idx_audit_logs_actor ON audit_logs (actor, created_at DESC);
CREATE INDEX idx_audit_logs_resource ON audit_logs (resource_type, resource_id);

CREATE FUNCTION audit_logs_block_mutation() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_no_update
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION audit_logs_block_mutation();

CREATE TABLE notifications (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        uuid        REFERENCES users (id) ON DELETE CASCADE,
    role_name      varchar(32),
    type           varchar(32) NOT NULL,
    title          varchar(255) NOT NULL,
    body           text        NOT NULL DEFAULT '',
    severity       varchar(16) NOT NULL DEFAULT 'INFO'
        CHECK (severity IN ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    reference_type varchar(32),
    reference_id   varchar(128),
    read_at        timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now(),
    CHECK (user_id IS NOT NULL OR role_name IS NOT NULL)
);
CREATE INDEX idx_notifications_user_read ON notifications (user_id, read_at, created_at DESC);
CREATE INDEX idx_notifications_role ON notifications (role_name, created_at DESC);
