-- Staff accounts with roles, the reading rules staff can change, and the
-- meter size (4 or 5 black digits) of each subscription.
-- Same model as the ASP.NET Core backend (repo sama.reader.api).

-- Panel users. The ADMIN_PASSWORD environment variable stays a built-in
-- «مدیر سیستم» (username admin) so the first accounts can be created.
CREATE TABLE IF NOT EXISTS staff_users (
  id            BIGSERIAL PRIMARY KEY,
  -- lower case, 3–32 of a-z 0-9 . _ -
  username      TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  -- pbkdf2-sha256$iterations$salt$hash (base64)
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin', 'reviewer', 'operator', 'viewer')),
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  -- bumped on password change / deactivation: older sign-ins stop working
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ
);

-- One row: the allowed consumption between two readings («شرط جلوگیری») and
-- the high-usage line of the dashboard. NULL = no limit on that side.
CREATE TABLE IF NOT EXISTS app_settings (
  id              SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  min_consumption INTEGER,
  max_consumption INTEGER,
  high_usage_m3   INTEGER NOT NULL DEFAULT 60,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by      TEXT
);
INSERT INTO app_settings (id, min_consumption, max_consumption, high_usage_m3) VALUES (1, 0, 200, 60) ON CONFLICT (id) DO NOTHING;

-- Meters have 4 or 5 black digits (4-digit meters show 3 red drums after them).
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_meter_digits;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_meter_digits CHECK (meter_digits IN (4, 5));
