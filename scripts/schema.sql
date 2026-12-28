-- ClearPath compliance: database schema (Postgres 16)
-- Ticket F1 copies this file to scripts/schema.sql. Change it here first.

-- Affiliates that submit content through a private link.
CREATE TABLE partners (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text NOT NULL UNIQUE,
  contact_email text NOT NULL,
  -- 32 random bytes, base64url. Anyone holding it can act as this partner.
  access_token  text NOT NULL UNIQUE CHECK (length(access_token) >= 43),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- One row per ad, however many times it is revised.
CREATE TABLE assets (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title           text NOT NULL CHECK (length(title) BETWEEN 3 AND 140),
  product         text NOT NULL CHECK (product IN ('personal_loan', 'credit_card', 'mortgage_prequal')),
  channel         text NOT NULL CHECK (channel IN ('web', 'email', 'sms', 'social', 'search', 'display', 'direct_mail', 'affiliate_page')),
  -- NULL partner means the asset came from ClearPath's own marketing team.
  partner_id      bigint REFERENCES partners (id),
  submitter_name  text NOT NULL,
  launch_date     date NOT NULL,
  status          text NOT NULL DEFAULT 'in_review'
                  CHECK (status IN ('in_review', 'changes_requested', 'approved', 'needs_rereview', 'withdrawn')),
  assigned_to     text,                         -- staff id from src/lib/core/actors.ts
  submitted_at    timestamptz NOT NULL DEFAULT now(),
  -- When the asset last entered a compliance queue. Drives "waiting" time.
  queued_at       timestamptz NOT NULL DEFAULT now(),
  approved_at     timestamptz,                  -- latest approval, NULL if never approved
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assets_status_idx  ON assets (status, launch_date);
CREATE INDEX assets_partner_idx ON assets (partner_id) WHERE partner_id IS NOT NULL;

-- The exact content submitted. Content never changes after insert.
CREATE TABLE versions (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  asset_id      bigint NOT NULL REFERENCES assets (id),
  number        int NOT NULL CHECK (number >= 1),
  body          text NOT NULL CHECK (length(body) BETWEEN 1 AND 20000),
  disclosures   text NOT NULL DEFAULT '' CHECK (length(disclosures) <= 20000),
  image         bytea CHECK (image IS NULL OR octet_length(image) <= 3145728),
  image_type    text CHECK (image_type IN ('image/png', 'image/jpeg', 'image/webp')),
  change_note   text NOT NULL DEFAULT '',
  -- pending: AI still running. complete: rules and AI ran. rules_only: AI failed or was capped.
  check_status  text NOT NULL DEFAULT 'pending' CHECK (check_status IN ('pending', 'complete', 'rules_only')),
  check_note    text,                           -- why it is rules_only
  check_started_at timestamptz NOT NULL DEFAULT now(),
  created_by    text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (asset_id, number),
  CHECK ((image IS NULL) = (image_type IS NULL))
);

CREATE TABLE findings (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  version_id    bigint NOT NULL REFERENCES versions (id),
  rule_id       text NOT NULL,                  -- id from src/lib/core/catalogue.ts
  origin        text NOT NULL CHECK (origin IN ('rule', 'ai')),
  severity      text NOT NULL CHECK (severity IN ('high', 'medium', 'low')),
  location      text NOT NULL CHECK (location IN ('body', 'disclosures', 'image', 'whole')),
  -- Exact text flagged. Empty only when something is missing or the finding is about an image.
  quote         text NOT NULL DEFAULT '',
  explanation   text NOT NULL,
  suggested_fix text NOT NULL,
  decision      text NOT NULL DEFAULT 'open' CHECK (decision IN ('open', 'accepted', 'dismissed')),
  decision_reason text,
  decided_by    text,
  decided_at    timestamptz,
  -- Same problem dismissed on an earlier version. Shown to the reviewer, never applied for them.
  prior_finding_id bigint REFERENCES findings (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (decision = 'open' OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  CHECK (decision <> 'dismissed' OR length(trim(coalesce(decision_reason, ''))) >= 5),
  -- Running the same check twice must not duplicate a finding.
  UNIQUE (version_id, rule_id, location, quote)
);
CREATE INDEX findings_open_idx ON findings (version_id) WHERE decision = 'open';

-- The audit trail. Rows can only be added.
CREATE TABLE events (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  asset_id    bigint REFERENCES assets (id),    -- NULL for rate and partner changes
  version_id  bigint REFERENCES versions (id),
  actor_kind  text NOT NULL CHECK (actor_kind IN ('staff', 'partner', 'system')),
  actor_name  text NOT NULL,                    -- copied, so later renames do not rewrite history
  actor_role  text NOT NULL,
  type        text NOT NULL,                    -- EventType in src/lib/core/types.ts
  detail      jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_asset_idx ON events (asset_id, id);
CREATE INDEX events_time_idx  ON events (created_at DESC, id DESC);

-- Current rates and offers that ads are allowed to quote.
CREATE TABLE rates (
  id          text PRIMARY KEY,                 -- e.g. 'loan_apr'
  product     text NOT NULL CHECK (product IN ('personal_loan', 'credit_card', 'mortgage_prequal')),
  label       text NOT NULL,
  -- Percentages an ad may state for this rate, e.g. {8.99,29.99}. A range is its two ends.
  percents    numeric(6,3)[] NOT NULL CHECK (cardinality(percents) >= 1),
  display     text NOT NULL,                    -- approved wording, e.g. '8.99% to 29.99% APR'
  updated_by  text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Which rates the current version of an asset quotes.
CREATE TABLE asset_rates (
  asset_id    bigint NOT NULL REFERENCES assets (id),
  rate_id     text NOT NULL REFERENCES rates (id),
  PRIMARY KEY (asset_id, rate_id)
);
CREATE INDEX asset_rates_rate_idx ON asset_rates (rate_id);

-- Finished AI results by content, so the same draft is never paid for twice.
CREATE TABLE check_cache (
  content_hash text PRIMARY KEY,                -- sha256, see contentHash()
  findings     jsonb NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Daily count of AI calls, for the spending cap.
CREATE TABLE ai_usage (
  day    date PRIMARY KEY,
  calls  int NOT NULL DEFAULT 0
);

-- Guards -------------------------------------------------------------------

CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows cannot be changed or deleted', TG_TABLE_NAME;
END $$;

CREATE TRIGGER events_append_only BEFORE UPDATE OR DELETE ON events
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER events_no_truncate BEFORE TRUNCATE ON events
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TRIGGER versions_no_delete BEFORE DELETE ON versions
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
-- Only the three check_ columns of a version may change.
CREATE TRIGGER versions_content_locked
  BEFORE UPDATE OF id, asset_id, number, body, disclosures, image, image_type, change_note, created_by, created_at
  ON versions FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- Small settings, such as the last demo reset that was applied.
CREATE TABLE meta (key text PRIMARY KEY, value text NOT NULL);
