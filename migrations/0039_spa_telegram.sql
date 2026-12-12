-- Botul Telegram al piscinei: cine primeste anunturile (personalul care a intrat cu codul de acces)
CREATE TABLE IF NOT EXISTS spa_tg_chats (
  chat_id TEXT PRIMARY KEY,
  name TEXT,
  created_at INTEGER NOT NULL
);
-- mesajul trimis fiecarui om pentru o programare, ca dupa Confirma/Refuza sa se actualizeze la toti
CREATE TABLE IF NOT EXISTS spa_tg_msgs (
  booking_id INTEGER NOT NULL,
  chat_id TEXT NOT NULL,
  message_id INTEGER NOT NULL,
  PRIMARY KEY (booking_id, chat_id)
);
