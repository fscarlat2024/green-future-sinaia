-- Botul Telegram al bistro-ului: cine primeste comenzile si mesajul trimis fiecaruia pentru o comanda
CREATE TABLE IF NOT EXISTS bistro_tg_chats (
  chat_id TEXT PRIMARY KEY,
  name TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS bistro_tg_msgs (
  order_id INTEGER NOT NULL,
  chat_id TEXT NOT NULL,
  message_id INTEGER NOT NULL,
  PRIMARY KEY (order_id, chat_id)
);
