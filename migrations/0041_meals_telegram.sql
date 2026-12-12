-- mesele alese la rezervare (mic dejun, demipensiune) anuntate pe botul bistroului
ALTER TABLE bookings ADD COLUMN meals_tg_at INTEGER;
ALTER TABLE bookings ADD COLUMN meals_tg_cancel_at INTEGER;
