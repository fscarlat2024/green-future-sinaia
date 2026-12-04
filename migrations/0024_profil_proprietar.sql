-- Profilul proprietarului: numele afisat oaspetilor, telefonul (WhatsApp) si o poza.
ALTER TABLE admins ADD COLUMN display_name TEXT;
ALTER TABLE admins ADD COLUMN phone TEXT;
ALTER TABLE admins ADD COLUMN photo BLOB;
ALTER TABLE admins ADD COLUMN photo_at INTEGER;
