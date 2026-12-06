-- Subscriptions without a real record no longer get the demo details: their
-- previous reading (and address/type) are unknown, and their first reading
-- is shown as a new record.
ALTER TABLE subscriptions ALTER COLUMN previous_reading DROP NOT NULL;
ALTER TABLE subscriptions ALTER COLUMN previous_reading_date DROP NOT NULL;
ALTER TABLE submissions ALTER COLUMN previous_reading DROP NOT NULL;

-- Readings saved earlier with the demo defaults: drop the made-up values.
UPDATE submissions
SET previous_reading = NULL, history = '{}', address = '', type = ''
WHERE subscription_id NOT IN (SELECT id FROM subscriptions);
