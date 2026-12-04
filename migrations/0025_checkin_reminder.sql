-- Linkul de check-in trimis automat oaspetelui inainte de sosire.
ALTER TABLE bookings ADD COLUMN checkin_sent_at INTEGER;
ALTER TABLE bookings ADD COLUMN checkin_token_hash TEXT;
