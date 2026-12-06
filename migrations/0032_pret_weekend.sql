-- Pret de weekend (noptile de vineri si sambata), aplicat automat in afara perioadelor cu pret setat.
ALTER TABLE properties ADD COLUMN weekend_price INTEGER;
