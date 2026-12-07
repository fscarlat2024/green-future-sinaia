-- Numerele proprii ale fiecarui proprietar (femeia de serviciu, tehnician, spalatorie).
-- Daca un proprietar nu si-a pus un numar, pe pagina Acasa apare numarul complexului din staff_contacts.
CREATE TABLE owner_contacts (
  admin_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  phone TEXT NOT NULL,
  PRIMARY KEY (admin_id, key)
);
