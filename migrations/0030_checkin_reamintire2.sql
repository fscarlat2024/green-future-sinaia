-- A doua reamintire de check-in, cu o zi inainte de sosire, daca oaspetele tot nu l-a facut.
ALTER TABLE bookings ADD COLUMN checkin_sent2_at INTEGER;
