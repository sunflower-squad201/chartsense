BEGIN;

-- Running upgrade 0001_learner_state -> 0002_learning_loop

CREATE TABLE chartsense.lesson_recommendations (
    id UUID NOT NULL, 
    learner_id UUID NOT NULL, 
    recommended_lesson VARCHAR(40) NOT NULL, 
    practice_concepts JSONB DEFAULT '[]'::jsonb NOT NULL, 
    topics_discussed JSONB DEFAULT '[]'::jsonb NOT NULL, 
    learner_proficiency VARCHAR(12) DEFAULT 'unknown' NOT NULL, 
    confidence VARCHAR(8) NOT NULL, 
    detected_language VARCHAR(16), 
    reason VARCHAR(160) DEFAULT '' NOT NULL, 
    source VARCHAR(16) NOT NULL, 
    accepted BOOLEAN NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT ck_rec_lesson CHECK (recommended_lesson IN ('first', 'support-resistance', 'role-reversal', 'failed-breakout', 'insufficient-evidence', 'waiting')), 
    CONSTRAINT ck_rec_proficiency CHECK (learner_proficiency IN ('new', 'beginner', 'developing', 'unknown')), 
    CONSTRAINT ck_rec_confidence CHECK (confidence IN ('low', 'medium', 'high')), 
    CONSTRAINT ck_rec_source CHECK (source IN ('sarita_voice', 'instructor')), 
    CONSTRAINT uq_rec_learner_id UNIQUE (learner_id, id), 
    FOREIGN KEY(learner_id) REFERENCES chartsense.learner_profiles (id) ON DELETE CASCADE
);

CREATE INDEX ix_chartsense_rec_learner_created ON chartsense.lesson_recommendations (learner_id, created_at);

CREATE TABLE chartsense.learning_sessions (
    id UUID NOT NULL, 
    learner_id UUID NOT NULL, 
    lesson_id VARCHAR(40) NOT NULL, 
    source VARCHAR(16) NOT NULL, 
    recommendation_id UUID, 
    status VARCHAR(12) DEFAULT 'started' NOT NULL, 
    started_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
    ended_at TIMESTAMP WITH TIME ZONE, 
    PRIMARY KEY (id), 
    CONSTRAINT ck_session_lesson CHECK (lesson_id IN ('first', 'support-resistance', 'role-reversal', 'failed-breakout', 'insufficient-evidence', 'waiting')), 
    CONSTRAINT ck_session_source CHECK (source IN ('home', 'sarita_voice', 'sarita_phone', 'lesson_list', 'market')), 
    CONSTRAINT ck_session_status CHECK (status IN ('started', 'completed', 'abandoned')), 
    CONSTRAINT uq_session_learner_id UNIQUE (learner_id, id), 
    CONSTRAINT fk_session_rec_same_learner FOREIGN KEY(learner_id, recommendation_id) REFERENCES chartsense.lesson_recommendations (learner_id, id) ON DELETE CASCADE, 
    FOREIGN KEY(learner_id) REFERENCES chartsense.learner_profiles (id) ON DELETE CASCADE
);

CREATE INDEX ix_chartsense_sessions_learner_started ON chartsense.learning_sessions (learner_id, started_at);

ALTER TABLE chartsense.practice_attempts ADD COLUMN session_id UUID;

ALTER TABLE chartsense.practice_attempts ADD COLUMN concept_ids JSONB DEFAULT '[]'::jsonb NOT NULL;

ALTER TABLE chartsense.practice_attempts ADD COLUMN assessment VARCHAR(12);

ALTER TABLE chartsense.practice_attempts ADD COLUMN client_attempt_id UUID;

ALTER TABLE chartsense.practice_attempts ADD CONSTRAINT ck_attempt_assessment CHECK (assessment IN ('sound', 'partial', 'unsupported'));

ALTER TABLE chartsense.practice_attempts ADD CONSTRAINT uq_attempt_client_id UNIQUE (learner_id, client_attempt_id);

ALTER TABLE chartsense.practice_attempts ADD CONSTRAINT fk_attempt_session_same_learner FOREIGN KEY(learner_id, session_id) REFERENCES chartsense.learning_sessions (learner_id, id) ON DELETE CASCADE;

CREATE TABLE chartsense.concept_mastery (
    learner_id UUID NOT NULL, 
    concept_id VARCHAR(32) NOT NULL, 
    status VARCHAR(16) NOT NULL, 
    attempt_count INTEGER DEFAULT '0' NOT NULL, 
    sound_scenario_count INTEGER DEFAULT '0' NOT NULL, 
    hints_used INTEGER DEFAULT '0' NOT NULL, 
    evidence VARCHAR(240) NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
    PRIMARY KEY (learner_id, concept_id), 
    CONSTRAINT ck_mastery_concept CHECK (concept_id IN ('candle_reading', 'support', 'resistance', 'role_reversal', 'failed_breakout', 'insufficient_evidence', 'waiting')), 
    CONSTRAINT ck_mastery_status CHECK (status IN ('not_started', 'practising', 'developing', 'demonstrated')), 
    FOREIGN KEY(learner_id) REFERENCES chartsense.learner_profiles (id) ON DELETE CASCADE
);

CREATE TABLE chartsense.sarita_conversations (
    id UUID NOT NULL, 
    learner_id UUID NOT NULL, 
    summary VARCHAR(300) NOT NULL, 
    topics JSONB DEFAULT '[]'::jsonb NOT NULL, 
    recommended_lesson VARCHAR(40), 
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT ck_conversation_lesson CHECK (recommended_lesson IN ('first', 'support-resistance', 'role-reversal', 'failed-breakout', 'insufficient-evidence', 'waiting')), 
    FOREIGN KEY(learner_id) REFERENCES chartsense.learner_profiles (id) ON DELETE CASCADE
);

CREATE INDEX ix_chartsense_conversations_learner_created ON chartsense.sarita_conversations (learner_id, created_at);

CREATE INDEX ix_chartsense_conversations_created ON chartsense.sarita_conversations (created_at);

CREATE TABLE chartsense.voice_sessions (
    id UUID NOT NULL, 
    identity_hash VARCHAR(128) NOT NULL, 
    reference_hash VARCHAR(128), 
    day DATE NOT NULL, 
    status VARCHAR(8) DEFAULT 'pending' NOT NULL, 
    learner_id UUID, 
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT ck_voice_status CHECK (status IN ('pending', 'issued', 'failed')), 
    UNIQUE (reference_hash), 
    FOREIGN KEY(learner_id) REFERENCES chartsense.learner_profiles (id) ON DELETE SET NULL
);

CREATE INDEX ix_chartsense_voice_day_identity ON chartsense.voice_sessions (day, identity_hash);

CREATE INDEX ix_chartsense_voice_created ON chartsense.voice_sessions (created_at);

CREATE TABLE chartsense.recommend_usage (
    identity_hash VARCHAR(128) NOT NULL, 
    day DATE NOT NULL, 
    count INTEGER DEFAULT '0' NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
    PRIMARY KEY (identity_hash, day), 
    CONSTRAINT ck_recommend_usage_count CHECK (count >= 0)
);

CREATE INDEX ix_chartsense_recommend_usage_updated ON chartsense.recommend_usage (updated_at);

CREATE TABLE chartsense.webhook_events (
    dedup_hash VARCHAR(128) NOT NULL, 
    status VARCHAR(12) DEFAULT 'received' NOT NULL, 
    received_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
    PRIMARY KEY (dedup_hash), 
    CONSTRAINT ck_webhook_status CHECK (status IN ('received', 'processed', 'rejected'))
);

CREATE INDEX ix_chartsense_webhook_received ON chartsense.webhook_events (received_at);

CREATE TABLE chartsense.analytics_events (
    id UUID NOT NULL, 
    install_id UUID NOT NULL, 
    name VARCHAR(48) NOT NULL, 
    schema_version SMALLINT NOT NULL, 
    occurred_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    props JSONB DEFAULT '{}'::jsonb NOT NULL, 
    received_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
    PRIMARY KEY (id)
);

CREATE INDEX ix_chartsense_analytics_received ON chartsense.analytics_events (received_at);

CREATE INDEX ix_chartsense_analytics_name_occurred ON chartsense.analytics_events (name, occurred_at);

REVOKE ALL ON TABLE chartsense.lesson_recommendations FROM PUBLIC, anon, authenticated;

ALTER TABLE chartsense.lesson_recommendations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE chartsense.learning_sessions FROM PUBLIC, anon, authenticated;

ALTER TABLE chartsense.learning_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE chartsense.concept_mastery FROM PUBLIC, anon, authenticated;

ALTER TABLE chartsense.concept_mastery ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE chartsense.sarita_conversations FROM PUBLIC, anon, authenticated;

ALTER TABLE chartsense.sarita_conversations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE chartsense.voice_sessions FROM PUBLIC, anon, authenticated;

ALTER TABLE chartsense.voice_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE chartsense.recommend_usage FROM PUBLIC, anon, authenticated;

ALTER TABLE chartsense.recommend_usage ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE chartsense.webhook_events FROM PUBLIC, anon, authenticated;

ALTER TABLE chartsense.webhook_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE chartsense.analytics_events FROM PUBLIC, anon, authenticated;

ALTER TABLE chartsense.analytics_events ENABLE ROW LEVEL SECURITY;

UPDATE public.chartsense_alembic_version SET version_num='0002_learning_loop' WHERE public.chartsense_alembic_version.version_num = '0001_learner_state';

COMMIT;

