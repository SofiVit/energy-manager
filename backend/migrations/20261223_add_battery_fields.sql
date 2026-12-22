-- Поля для розрахунку заряджання, роботи від батареї та часу "до оптимізації".
-- Міграцію можна запускати повторно.
BEGIN;

ALTER TABLE public.user_devices
    ADD COLUMN IF NOT EXISTS usual_start_time TIME,
    ADD COLUMN IF NOT EXISTS surge_watts INTEGER;

ALTER TABLE public.device_presets
    ADD COLUMN IF NOT EXISTS surge_watts INTEGER;

ALTER TABLE public.power_sources
    ADD COLUMN IF NOT EXISTS peak_output_watts INTEGER,
    ADD COLUMN IF NOT EXISTS charge_efficiency_percent SMALLINT NOT NULL DEFAULT 90,
    ADD COLUMN IF NOT EXISTS discharge_efficiency_percent SMALLINT NOT NULL DEFAULT 85,
    ADD COLUMN IF NOT EXISTS min_charge_percent SMALLINT NOT NULL DEFAULT 10;

-- Значення NULL у surge_watts і peak_output_watts означає "невідомо"
ALTER TABLE public.user_devices DROP CONSTRAINT IF EXISTS chk_devices_surge;
ALTER TABLE public.user_devices ADD CONSTRAINT chk_devices_surge CHECK (surge_watts > 0);

ALTER TABLE public.device_presets DROP CONSTRAINT IF EXISTS chk_presets_surge;
ALTER TABLE public.device_presets ADD CONSTRAINT chk_presets_surge CHECK (surge_watts > 0);

ALTER TABLE public.power_sources DROP CONSTRAINT IF EXISTS chk_sources_peak;
ALTER TABLE public.power_sources ADD CONSTRAINT chk_sources_peak
    CHECK (peak_output_watts >= max_output_watts);

ALTER TABLE public.power_sources DROP CONSTRAINT IF EXISTS chk_sources_efficiency;
ALTER TABLE public.power_sources ADD CONSTRAINT chk_sources_efficiency
    CHECK (charge_efficiency_percent BETWEEN 50 AND 100
       AND discharge_efficiency_percent BETWEEN 50 AND 100);

ALTER TABLE public.power_sources DROP CONSTRAINT IF EXISTS chk_sources_min_charge;
ALTER TABLE public.power_sources ADD CONSTRAINT chk_sources_min_charge
    CHECK (min_charge_percent BETWEEN 0 AND 90);

-- Орієнтовні пускові потужності приладів із двигуном (не паспортні дані)
UPDATE public.device_presets SET surge_watts = power_watts * 3
WHERE surge_watts IS NULL
  AND (title IN ('Холодильник (NoFrost)', 'Морозильна скриня / камера',
                 'Пральна машина (режим прання/віджиму)', 'Кондиціонер (режим охолодження)'));

UPDATE public.device_presets SET surge_watts = power_watts * 2
WHERE surge_watts IS NULL AND title = 'Газовий котел (автоматика + насос)';

UPDATE public.device_presets SET surge_watts = power_watts * 3 / 2
WHERE surge_watts IS NULL
  AND title IN ('Холодильник (NoFrost, інверторний)', 'Кондиціонер (інверторний обігрів)');

COMMIT;
