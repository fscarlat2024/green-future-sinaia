-- Pret dupa numarul de persoane: cate persoane intra in pretul pe noapte si cat costa fiecare persoana in plus, pe noapte.
ALTER TABLE properties ADD COLUMN included_guests INTEGER;
ALTER TABLE properties ADD COLUMN extra_guest_fee INTEGER NOT NULL DEFAULT 0;
