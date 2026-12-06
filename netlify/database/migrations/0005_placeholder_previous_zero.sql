-- Until the real subscriber list is imported, every subscription's previous
-- reading is zero (the API also gives each one a made-up Qom address).
UPDATE subscriptions SET previous_reading = '00000', previous_reading_date = NULL, history = '{}';

-- Readings saved without a previous reading (first record): treat it as zero too.
UPDATE submissions SET previous_reading = '00000' WHERE previous_reading IS NULL;
