-- Support tables and reference data. No user accounts and no passwords are seeded here.

CREATE TABLE reports (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    report_type  varchar(48)  NOT NULL
        CHECK (report_type IN ('DAILY_SECURITY', 'WEEKLY_THREAT_SUMMARY', 'INCIDENT_INVESTIGATION',
                               'THREAT_INTELLIGENCE', 'ANOMALY_DETECTION', 'EXECUTIVE_SUMMARY')),
    title        varchar(255) NOT NULL,
    parameters   jsonb        NOT NULL DEFAULT '{}'::jsonb,
    content      jsonb        NOT NULL DEFAULT '{}'::jsonb,
    ai_generated boolean      NOT NULL DEFAULT false,
    evidence     jsonb        NOT NULL DEFAULT '[]'::jsonb,
    status       varchar(16)  NOT NULL DEFAULT 'COMPLETED'
        CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED')),
    created_by   varchar(128) NOT NULL,
    created_at   timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX idx_reports_created ON reports (created_at DESC);

CREATE TABLE system_config (
    key         varchar(96)  PRIMARY KEY,
    value       jsonb        NOT NULL,
    description varchar(255) NOT NULL,
    updated_by  varchar(128),
    updated_at  timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE ai_conversations (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title      varchar(255) NOT NULL DEFAULT 'New conversation',
    created_at timestamptz  NOT NULL DEFAULT now(),
    updated_at timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_conversations_user ON ai_conversations (user_id, updated_at DESC);

CREATE TABLE ai_messages (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id uuid        NOT NULL REFERENCES ai_conversations (id) ON DELETE CASCADE,
    role            varchar(16) NOT NULL CHECK (role IN ('user', 'assistant')),
    content         text        NOT NULL,
    sources         jsonb       NOT NULL DEFAULT '[]'::jsonb,
    refused         boolean     NOT NULL DEFAULT false,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_messages_conversation ON ai_messages (conversation_id, created_at);

INSERT INTO permissions (name, description) VALUES
    ('events:read',       'Read security events (identifiers are masked without events:raw:read)'),
    ('events:raw:read',   'Read raw event payloads and unmasked identifiers'),
    ('events:ingest',     'Submit security events'),
    ('alerts:read',       'Read threat alerts'),
    ('incidents:read',    'Read incidents'),
    ('incidents:write',   'Create and update incidents, add notes'),
    ('incidents:assign',  'Assign incidents to analysts'),
    ('incidents:close',   'Resolve and close incidents'),
    ('intel:read',        'Read threat indicators'),
    ('intel:write',       'Create and update threat indicators'),
    ('ai:use',            'Use the AI security assistant'),
    ('agents:run',        'Start AI investigation agent runs'),
    ('agents:approve',    'Approve or reject agent checkpoints'),
    ('reports:read',      'Read and download reports'),
    ('reports:generate',  'Generate reports'),
    ('users:manage',      'Manage users and roles'),
    ('config:manage',     'Change system configuration'),
    ('audit:read',        'Read audit logs');

INSERT INTO roles (name, description) VALUES
    ('ADMIN',            'Full platform administration'),
    ('SOC_MANAGER',      'Manages the security operations team and incident lifecycle'),
    ('SECURITY_ANALYST', 'Investigates events, alerts and incidents'),
    ('VIEWER',           'Read-only access with masked identifiers');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.name = 'ADMIN';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.name = 'SOC_MANAGER'
  AND p.name NOT IN ('users:manage', 'config:manage');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.name IN (
    'events:read', 'events:raw:read', 'events:ingest', 'alerts:read',
    'incidents:read', 'incidents:write', 'intel:read', 'intel:write',
    'ai:use', 'agents:run', 'reports:read')
WHERE r.name = 'SECURITY_ANALYST';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.name IN (
    'events:read', 'alerts:read', 'incidents:read', 'intel:read', 'reports:read')
WHERE r.name = 'VIEWER';

INSERT INTO detection_rules (name, description, rule_type, severity, definition) VALUES
    ('failed-login-burst',
     'Many failed logins for one user or source address inside a short window',
     'FAILED_LOGIN_BURST', 'HIGH',
     '{"eventType":"LOGIN_FAILURE","threshold":8,"windowSeconds":300,"groupBy":["username","sourceIp"]}'),
    ('suspicious-privilege-change',
     'A privilege or role change outside the expected administrative pattern',
     'PRIVILEGE_CHANGE', 'HIGH',
     '{"eventType":"PRIVILEGE_CHANGE","flagWhenActorNotInAdminGroup":true}'),
    ('unusual-account-activity',
     'Account activity at hours or from places not seen in the user baseline',
     'UNUSUAL_ACCOUNT_ACTIVITY', 'MEDIUM',
     '{"eventTypes":["LOGIN_SUCCESS","RESOURCE_ACCESS"],"baselineDays":14,"minBaselineEvents":20}'),
    ('abnormal-access-pattern',
     'Access frequency or distinct resource count far above the user baseline',
     'ABNORMAL_ACCESS', 'MEDIUM',
     '{"eventType":"RESOURCE_ACCESS","zScoreThreshold":4.0,"windowSeconds":900}'),
    ('unexpected-configuration-change',
     'A configuration change on a protected application outside a change window',
     'CONFIG_CHANGE', 'HIGH',
     '{"eventType":"CONFIG_CHANGE","protectedApplications":["sso-portal","payments-api"]}');

INSERT INTO system_config (key, value, description) VALUES
    ('retention.events.days',        '90',   'Days to keep security events'),
    ('detection.alert.minRiskScore', '40',   'Minimum risk score that creates an alert'),
    ('detection.suspicious.minDetectors', '2', 'Detectors that must agree before an alert is SUSPICIOUS_ACTIVITY'),
    ('agents.maxIterations',         '6',    'Maximum iterations per agent run'),
    ('ai.provider',                  '"local-extractive"', 'Default assistant LLM provider');
