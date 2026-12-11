-- Pozele apartamentelor cu pagina fixa (Studio Dandelion) se pot schimba din panou.
-- src = poza din site (assets); randurile incarcate din panou au data si src NULL.
ALTER TABLE property_photos ADD COLUMN src TEXT;
INSERT INTO property_photos (property_slug, position, data, created_at, src)
SELECT * FROM (VALUES
  ('studio-dandelion', 0, X'', 0, '/assets/img/apartments/studio-dandelion/living-full.jpg'),
  ('studio-dandelion', 1, X'', 0, '/assets/img/apartments/studio-dandelion/living-cozy.jpg'),
  ('studio-dandelion', 2, X'', 0, '/assets/img/apartments/studio-dandelion/dandelion-detail.jpg'),
  ('studio-dandelion', 3, X'', 0, '/assets/img/apartments/studio-dandelion/fireplace-hd.jpg'),
  ('studio-dandelion', 4, X'', 0, '/assets/img/apartments/studio-dandelion/bedroom-hd.jpg'),
  ('studio-dandelion', 5, X'', 0, '/assets/img/apartments/studio-dandelion/overview-1.jpg'),
  ('studio-dandelion', 6, X'', 0, '/assets/img/apartments/studio-dandelion/bedroom-curtains.jpg'),
  ('studio-dandelion', 7, X'', 0, '/assets/img/apartments/studio-dandelion/bathroom.jpg'),
  ('studio-dandelion', 8, X'', 0, '/assets/img/apartments/studio-dandelion/kitchen-detail.jpg'),
  ('studio-dandelion', 9, X'', 0, '/assets/img/apartments/studio-dandelion/studio-wide.jpg'),
  ('studio-dandelion', 10, X'', 0, '/assets/img/apartments/studio-dandelion/overview-2.jpg'),
  ('studio-dandelion', 11, X'', 0, '/assets/img/apartments/studio-dandelion/mountain-view.jpg'),
  ('studio-dandelion', 12, X'', 0, '/assets/img/apartments/studio-dandelion/overview-3.jpg'),
  ('studio-dandelion', 13, X'', 0, '/assets/img/apartments/studio-dandelion/balcony.jpg')
) WHERE NOT EXISTS (SELECT 1 FROM property_photos WHERE property_slug = 'studio-dandelion');
