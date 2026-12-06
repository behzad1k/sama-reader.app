-- Meter photos are uploaded as image files and kept in Netlify Blobs
-- (store "meter-photos"); the row only keeps the blob key and its type.
-- The old `photo` column (data URL text) stays for rows saved before this.
ALTER TABLE submissions ADD COLUMN photo_key TEXT;
ALTER TABLE submissions ADD COLUMN photo_type TEXT;
