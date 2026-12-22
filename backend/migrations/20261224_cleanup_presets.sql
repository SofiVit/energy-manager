-- Прибирає дублікати пресетів і виправляє режими короткочасних приладів.
-- Міграцію можна запускати повторно.
BEGIN;

-- Прилади користувачів перепривʼязуються на пресет, що залишається
UPDATE public.user_devices SET preset_id = CASE preset_id
    WHEN 32 THEN 5 WHEN 42 THEN 6 WHEN 31 THEN 2 WHEN 17 THEN 4 END
WHERE preset_id IN (32, 42, 31, 17);

DELETE FROM public.device_presets WHERE id IN (32, 42, 31, 17);

-- continuous означає роботу з 00:00, тому короткочасні прилади стають scheduled
UPDATE public.device_presets SET operating_mode = 'scheduled'
WHERE id IN (18, 20, 21, 22, 23, 24, 25, 28, 60, 62, 63, 64) AND operating_mode = 'continuous';
UPDATE public.device_presets SET operating_mode = 'flexible'
WHERE id = 61 AND operating_mode = 'continuous';

UPDATE public.user_devices SET operating_mode = 'scheduled'
WHERE preset_id IN (18, 20, 21, 22, 23, 24, 25, 28, 60, 62, 63, 64) AND operating_mode = 'continuous';
UPDATE public.user_devices SET operating_mode = 'flexible'
WHERE preset_id = 61 AND operating_mode = 'continuous';

-- Захист від повторної появи пресета з тією самою назвою
CREATE UNIQUE INDEX IF NOT EXISTS idx_presets_title_unique
    ON public.device_presets (lower(title));

COMMIT;
