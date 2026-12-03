-- Requires the pgvector extension (image pgvector/pgvector:pg16, or RDS / Cloud SQL with pgvector enabled).

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE ai_documents (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_type       varchar(24)  NOT NULL CHECK (source_type IN ('event', 'alert', 'incident', 'indicator')),
    source_id         varchar(128) NOT NULL,
    content           text         NOT NULL,
    access_permission varchar(48)  NOT NULL DEFAULT 'alerts:read',
    contains_raw      boolean      NOT NULL DEFAULT false,
    embedding         vector(384)  NOT NULL,
    embedding_provider varchar(48) NOT NULL,
    created_at        timestamptz  NOT NULL DEFAULT now(),
    UNIQUE (source_type, source_id)
);
CREATE INDEX idx_ai_documents_embedding ON ai_documents USING hnsw (embedding vector_cosine_ops);
CREATE INDEX idx_ai_documents_source ON ai_documents (source_type, source_id);
