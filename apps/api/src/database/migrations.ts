export type Migration = {
  id: string;
  sql: string;
};

export const MIGRATIONS: Migration[] = [
  {
    id: '001_create_news_articles',
    sql: `
      CREATE TABLE IF NOT EXISTS news_articles (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        provider VARCHAR(40) NOT NULL,
        external_id VARCHAR(255) NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        summary TEXT,
        source_name VARCHAR(255),
        source_url TEXT,
        canonical_url TEXT,
        image_url TEXT,
        language VARCHAR(16),
        published_at TIMESTAMPTZ NOT NULL,
        category VARCHAR(24) NOT NULL DEFAULT 'OTHER'
          CHECK (category IN ('FED', 'INFLATION', 'EMPLOYMENT', 'USD', 'GEOPOLITICS', 'GOLD', 'ECONOMY', 'OTHER')),
        sentiment VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN'
          CHECK (sentiment IN ('POSITIVE', 'NEGATIVE', 'NEUTRAL', 'UNKNOWN')),
        gold_relevance DOUBLE PRECISION,
        gold_impact VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN'
          CHECK (gold_impact IN ('BULLISH', 'BEARISH', 'NEUTRAL', 'UNKNOWN')),
        impact_level VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN'
          CHECK (impact_level IN ('LOW', 'MEDIUM', 'HIGH', 'UNKNOWN')),
        raw_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT news_articles_provider_external_id_key UNIQUE (provider, external_id)
      );

      CREATE INDEX IF NOT EXISTS idx_news_articles_published_at ON news_articles (published_at DESC);
      CREATE INDEX IF NOT EXISTS idx_news_articles_category ON news_articles (category);
      CREATE INDEX IF NOT EXISTS idx_news_articles_sentiment ON news_articles (sentiment);
      CREATE INDEX IF NOT EXISTS idx_news_articles_gold_impact ON news_articles (gold_impact);
      CREATE INDEX IF NOT EXISTS idx_news_articles_impact_level ON news_articles (impact_level);
      CREATE INDEX IF NOT EXISTS idx_news_articles_provider ON news_articles (provider);
      CREATE INDEX IF NOT EXISTS idx_news_articles_source_url ON news_articles (source_url);
      CREATE UNIQUE INDEX IF NOT EXISTS ux_news_articles_canonical_url
        ON news_articles (canonical_url)
        WHERE canonical_url IS NOT NULL;
    `,
  },
  {
    id: '002_create_news_sync_runs',
    sql: `
      CREATE TABLE IF NOT EXISTS news_sync_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        trigger_source VARCHAR(16) NOT NULL
          CHECK (trigger_source IN ('STARTUP', 'SCHEDULED', 'MANUAL')),
        status VARCHAR(16) NOT NULL
          CHECK (status IN ('RUNNING', 'SUCCESS', 'PARTIAL', 'SKIPPED', 'FAILED')),
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        finished_at TIMESTAMPTZ,
        duration_ms INTEGER,
        providers JSONB NOT NULL DEFAULT '[]'::jsonb,
        articles_fetched INTEGER NOT NULL DEFAULT 0,
        articles_inserted INTEGER NOT NULL DEFAULT 0,
        articles_updated INTEGER NOT NULL DEFAULT 0,
        duplicates_skipped INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        triggered_by UUID
      );

      CREATE INDEX IF NOT EXISTS idx_news_sync_runs_started_at ON news_sync_runs (started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_news_sync_runs_status ON news_sync_runs (status);
    `,
  },
  {
    id: '003_create_fundamental_analyses',
    sql: `
      CREATE TABLE IF NOT EXISTS fundamental_analyses (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        news_article_id UUID NOT NULL REFERENCES news_articles(id) ON DELETE CASCADE,
        status VARCHAR(16) NOT NULL DEFAULT 'PENDING'
          CHECK (status IN ('PENDING', 'RUNNING', 'SUCCESS', 'FAILED', 'SKIPPED')),
        sentiment VARCHAR(16)
          CHECK (sentiment IN ('POSITIVE', 'NEGATIVE', 'NEUTRAL')),
        gold_impact VARCHAR(16)
          CHECK (gold_impact IN ('BULLISH', 'BEARISH', 'NEUTRAL')),
        impact_level VARCHAR(16)
          CHECK (impact_level IN ('LOW', 'MEDIUM', 'HIGH')),
        confidence SMALLINT
          CHECK (confidence BETWEEN 0 AND 100),
        confidence_explanation TEXT,
        economic_explanation TEXT,
        uncertainty TEXT,
        key_factors JSONB NOT NULL DEFAULT '[]'::jsonb,
        model VARCHAR(64) NOT NULL,
        provider VARCHAR(32) NOT NULL DEFAULT 'gemini',
        prompt_version VARCHAR(32) NOT NULL,
        latency_ms INTEGER,
        usage JSONB NOT NULL DEFAULT '{}'::jsonb,
        attempt_count SMALLINT NOT NULL DEFAULT 0
          CHECK (attempt_count >= 0),
        error_code VARCHAR(48),
        error_message TEXT,
        analyzed_at TIMESTAMPTZ,
        next_attempt_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_fundamental_analyses_news_version
          UNIQUE (news_article_id, prompt_version, model)
      );

      CREATE INDEX IF NOT EXISTS idx_fundamental_analyses_news_article_id
        ON fundamental_analyses (news_article_id);
      CREATE INDEX IF NOT EXISTS idx_fundamental_analyses_status_next_attempt
        ON fundamental_analyses (status, next_attempt_at);
      CREATE INDEX IF NOT EXISTS idx_fundamental_analyses_gold_impact
        ON fundamental_analyses (gold_impact);
      CREATE INDEX IF NOT EXISTS idx_fundamental_analyses_sentiment
        ON fundamental_analyses (sentiment);
      CREATE INDEX IF NOT EXISTS idx_fundamental_analyses_analyzed_at
        ON fundamental_analyses (analyzed_at DESC);
    `,
  },
  {
    id: '004_add_fundamental_analysis_lease_token',
    sql: `
      ALTER TABLE fundamental_analyses
        ADD COLUMN IF NOT EXISTS lease_token VARCHAR(64);

      CREATE INDEX IF NOT EXISTS idx_fundamental_analyses_lease_token
        ON fundamental_analyses (lease_token)
        WHERE lease_token IS NOT NULL;
    `,
  },
  {
    id: '005_create_market_predictions',
    sql: `
      CREATE TABLE IF NOT EXISTS market_predictions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        session VARCHAR(16) NOT NULL
          CHECK (session IN ('ASIAN', 'LONDON', 'NEW_YORK')),
        direction VARCHAR(16)
          CHECK (direction IN ('BULLISH', 'BEARISH', 'NEUTRAL')),
        status VARCHAR(24) NOT NULL DEFAULT 'GENERATED'
          CHECK (status IN ('GENERATED', 'INSUFFICIENT_DATA', 'SUPERSEDED')),
        reference_date TIMESTAMPTZ NOT NULL,
        data_cutoff_at TIMESTAMPTZ NOT NULL,
        window_start TIMESTAMPTZ NOT NULL,
        window_end TIMESTAMPTZ NOT NULL,
        evidence_count INTEGER NOT NULL DEFAULT 0
          CHECK (evidence_count >= 0),
        bullish_weight DOUBLE PRECISION NOT NULL DEFAULT 0
          CHECK (bullish_weight >= 0),
        bearish_weight DOUBLE PRECISION NOT NULL DEFAULT 0
          CHECK (bearish_weight >= 0),
        neutral_weight DOUBLE PRECISION NOT NULL DEFAULT 0
          CHECK (neutral_weight >= 0),
        total_weight DOUBLE PRECISION NOT NULL DEFAULT 0
          CHECK (total_weight >= 0),
        net_score DOUBLE PRECISION NOT NULL DEFAULT 0,
        normalized_score DOUBLE PRECISION NOT NULL DEFAULT 0
          CHECK (normalized_score >= -1 AND normalized_score <= 1),
        agreement DOUBLE PRECISION NOT NULL DEFAULT 0
          CHECK (agreement >= 0 AND agreement <= 1),
        freshness DOUBLE PRECISION NOT NULL DEFAULT 0
          CHECK (freshness >= 0 AND freshness <= 1),
        diversity DOUBLE PRECISION NOT NULL DEFAULT 0
          CHECK (diversity >= 0 AND diversity <= 1),
        confidence SMALLINT NOT NULL DEFAULT 0
          CHECK (confidence BETWEEN 0 AND 100),
        probabilities JSONB
          CHECK (probabilities IS NULL OR jsonb_typeof(probabilities) = 'object'),
        factors JSONB NOT NULL DEFAULT '[]'::jsonb
          CHECK (jsonb_typeof(factors) = 'array'),
        explanation TEXT NOT NULL,
        insufficient_reasons JSONB NOT NULL DEFAULT '[]'::jsonb
          CHECK (jsonb_typeof(insufficient_reasons) = 'array'),
        engine_version VARCHAR(64) NOT NULL,
        config JSONB NOT NULL DEFAULT '{}'::jsonb
          CHECK (jsonb_typeof(config) = 'object'),
        idempotency_key VARCHAR(160) NOT NULL,
        generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_market_predictions_idempotency_key UNIQUE (idempotency_key),
        CONSTRAINT market_predictions_window_order
          CHECK (window_end >= window_start),
        CONSTRAINT market_predictions_status_coherence CHECK (
          (status = 'GENERATED' AND direction IS NOT NULL)
          OR (status = 'INSUFFICIENT_DATA' AND direction IS NULL)
          OR status = 'SUPERSEDED'
        ),
        CONSTRAINT market_predictions_probabilities_coherence CHECK (
          (status = 'GENERATED' AND probabilities IS NOT NULL)
          OR (status = 'INSUFFICIENT_DATA' AND probabilities IS NULL)
          OR status = 'SUPERSEDED'
        )
      );

      CREATE INDEX IF NOT EXISTS idx_market_predictions_session_reference_date
        ON market_predictions (session, reference_date DESC, generated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_market_predictions_reference_date
        ON market_predictions (reference_date DESC);
      CREATE INDEX IF NOT EXISTS idx_market_predictions_status
        ON market_predictions (status);
      CREATE INDEX IF NOT EXISTS idx_market_predictions_session_status
        ON market_predictions (session, status);
      CREATE INDEX IF NOT EXISTS idx_market_predictions_engine_version
        ON market_predictions (engine_version);
    `,
  },
  {
    id: '006_enforce_finite_market_prediction_metrics',
    sql: `
      ALTER TABLE market_predictions
        ADD CONSTRAINT market_predictions_bullish_weight_finite
          CHECK (bullish_weight::text NOT IN ('NaN', 'Infinity', '-Infinity')),
        ADD CONSTRAINT market_predictions_bearish_weight_finite
          CHECK (bearish_weight::text NOT IN ('NaN', 'Infinity', '-Infinity')),
        ADD CONSTRAINT market_predictions_neutral_weight_finite
          CHECK (neutral_weight::text NOT IN ('NaN', 'Infinity', '-Infinity')),
        ADD CONSTRAINT market_predictions_total_weight_finite
          CHECK (total_weight::text NOT IN ('NaN', 'Infinity', '-Infinity')),
        ADD CONSTRAINT market_predictions_net_score_finite
          CHECK (net_score::text NOT IN ('NaN', 'Infinity', '-Infinity')),
        ADD CONSTRAINT market_predictions_normalized_score_finite
          CHECK (normalized_score::text NOT IN ('NaN', 'Infinity', '-Infinity')),
        ADD CONSTRAINT market_predictions_agreement_finite
          CHECK (agreement::text NOT IN ('NaN', 'Infinity', '-Infinity')),
        ADD CONSTRAINT market_predictions_freshness_finite
          CHECK (freshness::text NOT IN ('NaN', 'Infinity', '-Infinity')),
        ADD CONSTRAINT market_predictions_diversity_finite
          CHECK (diversity::text NOT IN ('NaN', 'Infinity', '-Infinity'));
    `,
  },
  {
    id: '007_create_economic_calendar',
    sql: `
      CREATE TABLE IF NOT EXISTS economic_events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        external_id VARCHAR(191),
        provider VARCHAR(40),
        event_name TEXT NOT NULL,
        country_code CHAR(2),
        currency CHAR(3),
        category VARCHAR(48),
        impact VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN'
          CHECK (impact IN ('LOW', 'MEDIUM', 'HIGH', 'UNKNOWN')),
        event_datetime_utc TIMESTAMPTZ,
        event_timezone VARCHAR(64),
        event_local_datetime TIMESTAMP,
        actual_value NUMERIC(18,6),
        forecast_value NUMERIC(18,6),
        previous_value NUMERIC(18,6),
        revised_previous_value NUMERIC(18,6),
        actual_value_text VARCHAR(64),
        forecast_value_text VARCHAR(64),
        previous_value_text VARCHAR(64),
        revised_previous_value_text VARCHAR(64),
        unit VARCHAR(32),
        status VARCHAR(16) NOT NULL DEFAULT 'SCHEDULED'
          CHECK (status IN ('SCHEDULED', 'RELEASED', 'CANCELLED', 'UNKNOWN')),
        source_url TEXT,
        raw_data JSONB NOT NULL DEFAULT '{}'::jsonb,
        source_published_at TIMESTAMPTZ,
        provider_updated_at TIMESTAMPTZ,
        first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_synced_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT economic_events_country_code_iso2
          CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
        CONSTRAINT economic_events_currency_iso3
          CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$')
      );

      CREATE UNIQUE INDEX IF NOT EXISTS ux_economic_events_provider_external_id
        ON economic_events (provider, external_id)
        WHERE provider IS NOT NULL AND external_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_economic_events_event_datetime_utc
        ON economic_events (event_datetime_utc DESC);
      CREATE INDEX IF NOT EXISTS idx_economic_events_country_datetime
        ON economic_events (country_code, event_datetime_utc DESC);
      CREATE INDEX IF NOT EXISTS idx_economic_events_currency_datetime
        ON economic_events (currency, event_datetime_utc DESC);
      CREATE INDEX IF NOT EXISTS idx_economic_events_impact_datetime
        ON economic_events (impact, event_datetime_utc DESC);
      CREATE INDEX IF NOT EXISTS idx_economic_events_status_datetime
        ON economic_events (status, event_datetime_utc DESC);
      CREATE INDEX IF NOT EXISTS idx_economic_events_category
        ON economic_events (category);
      CREATE INDEX IF NOT EXISTS idx_economic_events_provider
        ON economic_events (provider);
      CREATE INDEX IF NOT EXISTS idx_economic_events_last_seen_at
        ON economic_events (last_seen_at DESC);

      CREATE TABLE IF NOT EXISTS economic_calendar_sync_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        provider VARCHAR(40),
        trigger_type VARCHAR(16) NOT NULL
          CHECK (trigger_type IN ('STARTUP', 'SCHEDULED', 'MANUAL')),
        status VARCHAR(16) NOT NULL
          CHECK (status IN ('RUNNING', 'SUCCESS', 'PARTIAL', 'SKIPPED', 'FAILED')),
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ,
        duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
        fetched_count INTEGER NOT NULL DEFAULT 0 CHECK (fetched_count >= 0),
        inserted_count INTEGER NOT NULL DEFAULT 0 CHECK (inserted_count >= 0),
        updated_count INTEGER NOT NULL DEFAULT 0 CHECK (updated_count >= 0),
        unchanged_count INTEGER NOT NULL DEFAULT 0 CHECK (unchanged_count >= 0),
        failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
        error_message TEXT,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT economic_calendar_sync_runs_completed_after_start
          CHECK (completed_at IS NULL OR completed_at >= started_at)
      );

      CREATE INDEX IF NOT EXISTS idx_economic_calendar_sync_runs_started_at
        ON economic_calendar_sync_runs (started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_economic_calendar_sync_runs_status
        ON economic_calendar_sync_runs (status);
      CREATE INDEX IF NOT EXISTS idx_economic_calendar_sync_runs_provider
        ON economic_calendar_sync_runs (provider);

      CREATE TABLE IF NOT EXISTS economic_event_revisions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        event_id UUID NOT NULL REFERENCES economic_events(id) ON DELETE CASCADE,
        provider VARCHAR(40),
        external_id VARCHAR(191),
        revision_type VARCHAR(32) NOT NULL
          CHECK (revision_type IN ('CREATE', 'INGESTED', 'VALUE_UPDATE', 'SCHEDULE_UPDATE', 'STATUS_UPDATE', 'IMPACT_UPDATE', 'ACTUAL_RELEASED', 'REVISION', 'CANCELLED', 'UNKNOWN')),
        changed_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
        previous_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
        new_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
        source_updated_at TIMESTAMPTZ,
        detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        sync_run_id UUID,
        raw_data JSONB NOT NULL DEFAULT '{}'::jsonb
      );

      CREATE INDEX IF NOT EXISTS idx_economic_event_revisions_event_detected
        ON economic_event_revisions (event_id, detected_at DESC);
      CREATE INDEX IF NOT EXISTS idx_economic_event_revisions_provider_external_id
        ON economic_event_revisions (provider, external_id);

      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conname = 'fk_economic_event_revisions_sync_run'
        ) THEN
          ALTER TABLE economic_event_revisions
            ADD CONSTRAINT fk_economic_event_revisions_sync_run
            FOREIGN KEY (sync_run_id)
            REFERENCES economic_calendar_sync_runs(id)
            ON DELETE SET NULL;
        END IF;
      END
      $$;
    `,
  },
];
