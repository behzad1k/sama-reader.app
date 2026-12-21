-- The manager dashboard («داشبورد مدیریت»): a manager role that sees verified
-- readings only, reading cycles per subscriber type, the cost of one reading,
-- final readings for subscribers moving out, readings the allowed-range rule
-- refused, and when each link was first opened.
-- Same model as the ASP.NET Core backend (repo sama.reader.api).

ALTER TABLE staff_users DROP CONSTRAINT IF EXISTS staff_users_role_check;
ALTER TABLE staff_users ADD CONSTRAINT staff_users_role_check CHECK (role IN ('admin', 'reviewer', 'operator', 'viewer', 'manager'));

-- How often each subscriber type is read: 15, 30 or 60 days (e.g. apartments
-- monthly, production units every 15 days). cycle_days_by_type is a JSON
-- object { "<type>": days }; other types use default_cycle_days.
-- Costs (Rial) of one reading by an agent and of one reading through the app,
-- for the savings report. NULL = not set.
ALTER TABLE app_settings
  ADD COLUMN IF NOT EXISTS default_cycle_days   INTEGER NOT NULL DEFAULT 30 CHECK (default_cycle_days IN (15, 30, 60)),
  ADD COLUMN IF NOT EXISTS cycle_days_by_type   TEXT NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS field_reading_cost   INTEGER,
  ADD COLUMN IF NOT EXISTS digital_reading_cost INTEGER;

-- purpose: 'cycle' (the period's reading) or 'final' (a subscriber moving out).
-- period_label: what the subscriber is shown. opened_at: first time the link was opened.
ALTER TABLE reading_links
  ADD COLUMN IF NOT EXISTS purpose      TEXT NOT NULL DEFAULT 'cycle',
  ADD COLUMN IF NOT EXISTS period_label TEXT,
  ADD COLUMN IF NOT EXISTS opened_at    TIMESTAMPTZ;

-- «ثبت درخواست کنتورخوانی پایانی»: a subscriber is moving out; their link's
-- period is F-{id}, so the final reading is separate from the cycle's.
CREATE TABLE IF NOT EXISTS final_requests (
  id              BIGSERIAL PRIMARY KEY,
  subscription_id TEXT NOT NULL,
  note            TEXT,
  requested_by    TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  link_token      TEXT,
  sent_at         TIMESTAMPTZ,
  cancelled_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS final_requests_subscription ON final_requests (subscription_id);

-- Readings refused by «شرط جلوگیری» (consumption outside the allowed range).
CREATE TABLE IF NOT EXISTS blocked_readings (
  id               BIGSERIAL PRIMARY KEY,
  subscription_id  TEXT NOT NULL,
  period_code      TEXT NOT NULL,
  reading          TEXT NOT NULL,
  previous_reading TEXT,
  digits           SMALLINT NOT NULL,
  consumption      INTEGER NOT NULL,
  min_consumption  INTEGER,
  max_consumption  INTEGER,
  photo_id         TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS blocked_readings_created ON blocked_readings (created_at);
