-- Autentificare in doi pasi pentru panoul proprietarilor: cod pe email + dispozitive de incredere 30 de zile
CREATE TABLE IF NOT EXISTS admin_login_codes (
  id_hash TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS admin_login_codes_admin ON admin_login_codes(admin_id);
CREATE TABLE IF NOT EXISTS admin_trusted_devices (
  token_hash TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_trusted_devices_admin ON admin_trusted_devices(admin_id);
