BEGIN;
DELETE FROM public.categories c
WHERE c.name_en = 'Care & Cleaning'
  AND NOT EXISTS (SELECT 1 FROM public.device_presets p WHERE p.category_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM public.user_devices d WHERE d.category_id = c.id);
COMMIT;