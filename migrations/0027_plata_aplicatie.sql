-- Plata aplicatiei de catre proprietari: abonament lunar cu cardul, prin Stripe.
-- billing_enabled = butonul e activ pentru acest cont (deocamdata doar proprietarul Studio Dandelion).
ALTER TABLE admins ADD COLUMN billing_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE admins ADD COLUMN billing_status TEXT;      -- active | past_due | canceled
ALTER TABLE admins ADD COLUMN billing_customer TEXT;    -- cus_...
ALTER TABLE admins ADD COLUMN billing_sub TEXT;         -- sub_...
ALTER TABLE admins ADD COLUMN billing_since INTEGER;
UPDATE admins SET billing_enabled = 1 WHERE id IN (SELECT admin_id FROM admin_properties WHERE property_slug = 'studio-dandelion');
