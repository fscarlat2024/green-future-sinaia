-- Notificari de la proprietari programate la o data si ora (ora Romaniei), o data sau repetat.
CREATE TABLE owner_push_schedules (
  id INTEGER PRIMARY KEY,
  admin_id INTEGER NOT NULL,
  property_slug TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  send_date TEXT NOT NULL,          -- urmatoarea trimitere, YYYY-MM-DD
  send_time TEXT NOT NULL,          -- HH:MM
  anchor_day INTEGER NOT NULL,      -- ziua din luna aleasa initial (pentru lunar/anual)
  repeat TEXT NOT NULL DEFAULT 'none', -- none | weekly | monthly | yearly
  next_at INTEGER NOT NULL,
  last_sent_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX owner_push_schedules_due ON owner_push_schedules(next_at);
