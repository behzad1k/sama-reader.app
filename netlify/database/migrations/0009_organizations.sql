-- Organizations («حساب مدیریتی»): each customer with its own manager dashboard,
-- e.g. a city's water company (آب و فاضلاب قم) or a region (مناطق تهران).
-- Its plan runs from starts_at to ends_at (a year, a month or less) with at
-- most reading_limit readings (NULL = no limit). A reading is one
-- subscription's reading of one period, submitted while the plan runs.
-- Subscribers and managers belong to one organization; a manager may be
-- limited to some of its districts. The organization's own reading cycles and
-- costs override app_settings' (NULL = use app_settings').
-- Same model as the ASP.NET Core backend (repo sama.reader.api).

CREATE TABLE IF NOT EXISTS organizations (
  id                   BIGSERIAL PRIMARY KEY,
  name                 TEXT NOT NULL,
  starts_at            TIMESTAMPTZ NOT NULL,
  ends_at              TIMESTAMPTZ NOT NULL,
  reading_limit        INTEGER CHECK (reading_limit IS NULL OR reading_limit >= 0),
  active               BOOLEAN NOT NULL DEFAULT TRUE,
  note                 TEXT,
  default_cycle_days   INTEGER CHECK (default_cycle_days IS NULL OR default_cycle_days IN (15, 30, 60)),
  -- JSON { "<type>": days }
  cycle_days_by_type   TEXT,
  field_reading_cost   INTEGER,
  digital_reading_cost INTEGER,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT organizations_dates CHECK (ends_at > starts_at)
);

ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS org_id BIGINT REFERENCES organizations (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS subscriptions_org ON subscriptions (org_id);

ALTER TABLE staff_users
  ADD COLUMN IF NOT EXISTS org_id    BIGINT REFERENCES organizations (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS districts TEXT[] NOT NULL DEFAULT '{}';
