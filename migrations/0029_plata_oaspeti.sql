-- Datele de plata ale proprietarului (transfer bancar, Revolut), aratate oaspetelui la rezervarea confirmata.
ALTER TABLE admins ADD COLUMN pay_holder TEXT;
ALTER TABLE admins ADD COLUMN pay_iban TEXT;
ALTER TABLE admins ADD COLUMN pay_bank TEXT;
ALTER TABLE admins ADD COLUMN pay_revolut TEXT;
ALTER TABLE admins ADD COLUMN pay_note TEXT;
ALTER TABLE admins ADD COLUMN pay_qr BLOB;
ALTER TABLE admins ADD COLUMN pay_qr_at INTEGER;
