-- Programarile la spa asteapta acceptul piscinei (status 'pending'); fitness se programeaza direct, pe zi.
-- area: 'spa' sau 'gym'; pay_method: 'cash' sau 'card' (cardul inca inactiv).
ALTER TABLE spa_bookings ADD COLUMN area TEXT NOT NULL DEFAULT 'spa';
ALTER TABLE spa_bookings ADD COLUMN pay_method TEXT;
