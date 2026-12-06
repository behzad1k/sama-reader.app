-- Applied automatically by Netlify Database on every deploy (see
-- https://docs.netlify.com/build/data-and-storage/netlify-database/migrations/).

-- Subscriptions known to the system. Until the real subscriber list is
-- imported, any 8-digit number that is not here is answered with the demo
-- subscription (see netlify/functions/api.mts).
CREATE TABLE subscriptions (
  id                    TEXT PRIMARY KEY CHECK (id ~ '^[0-9]{8}$'),
  address               TEXT NOT NULL,
  utility_name          TEXT NOT NULL,
  type                  TEXT NOT NULL,
  period_label          TEXT NOT NULL,
  period_code           TEXT NOT NULL,
  deadline              TEXT NOT NULL,
  previous_reading      TEXT NOT NULL,
  previous_reading_date TEXT NOT NULL,
  meter_digits          SMALLINT NOT NULL DEFAULT 5,
  -- consumption of the last periods (m³), oldest first
  history               INTEGER[] NOT NULL DEFAULT '{}'
);

-- One row per reading a subscriber submits.
CREATE TABLE submissions (
  id                    TEXT PRIMARY KEY,
  subscription_id       TEXT NOT NULL,
  address               TEXT NOT NULL,
  district              TEXT NOT NULL DEFAULT '—',
  type                  TEXT NOT NULL,
  period_code           TEXT NOT NULL,
  period_label          TEXT NOT NULL,
  submitted_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  captured_at           TIMESTAMPTZ,
  digits                SMALLINT NOT NULL,
  previous_reading      TEXT NOT NULL,
  history               INTEGER[] NOT NULL DEFAULT '{}',
  -- cropped meter photo, JPEG data URL
  photo                 TEXT,
  ocr_reading           TEXT,
  ocr_confidence        REAL,
  ocr_engine            TEXT,
  entry                 TEXT NOT NULL CHECK (entry IN ('auto', 'manual')),
  reading               TEXT NOT NULL,
  rollover_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  tracking_code         TEXT NOT NULL UNIQUE
);
CREATE INDEX submissions_subscription_period ON submissions (subscription_id, period_code);
CREATE INDEX submissions_submitted_at ON submissions (submitted_at DESC);

-- Staff decisions. Keyed by submission id as text so the admin panel's demo
-- records (generated in the browser) can be reviewed too.
CREATE TABLE reviews (
  submission_id    TEXT PRIMARY KEY,
  status           TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewer         TEXT,
  reject_reason    TEXT,
  approved_reading TEXT,
  reviewed_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The demo subscription used by the app's «شماره نمونه» shortcut.
INSERT INTO subscriptions (id, address, utility_name, type, period_label, period_code, deadline, previous_reading, previous_reading_date, meter_digits, history)
VALUES ('48271569', 'قم، بلوار امین، کوچه ۲۴، پلاک ۱۸، واحد ۲', 'شرکت آب و فاضلاب (نمونه نمایشی)', 'خانگی', 'مهر و آبان ۱۴۰۵', '1405-05', '۲۰ آبان ۱۴۰۵', '12298', 'شهریور ۱۴۰۵', 5, '{41,38,45,36,43}');
