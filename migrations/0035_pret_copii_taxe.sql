-- Persoana in plus: suma (lei) sau procent din pretul noptii; copii: gratuit sub o varsta, alt pret peste ea;
-- taxe suplimentare pe care oaspetele le alege (ex. animal de companie).
ALTER TABLE properties ADD COLUMN extra_guest_mode TEXT NOT NULL DEFAULT 'lei';
ALTER TABLE properties ADD COLUMN child_free_age INTEGER NOT NULL DEFAULT 2;
ALTER TABLE properties ADD COLUMN child_fee INTEGER;
ALTER TABLE properties ADD COLUMN extra_fees TEXT;
ALTER TABLE bookings ADD COLUMN extras TEXT;
ALTER TABLE bookings ADD COLUMN extras_total INTEGER NOT NULL DEFAULT 0;
