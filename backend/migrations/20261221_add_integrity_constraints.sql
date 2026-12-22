BEGIN;

-- 1. device_presets: перевірка потужності та тривалості
ALTER TABLE public.device_presets
  DROP CONSTRAINT IF EXISTS chk_presets_power_positive,
  DROP CONSTRAINT IF EXISTS chk_presets_duration,
  ADD CONSTRAINT chk_presets_power_positive CHECK (power_watts > 0),
  ADD CONSTRAINT chk_presets_duration CHECK (avg_duration_minutes BETWEEN 1 AND 1440);

-- 2. power_sources: перевірка ємності залежно від типу та часу заряджання
ALTER TABLE public.power_sources
  DROP CONSTRAINT IF EXISTS chk_sources_capacity,
  DROP CONSTRAINT IF EXISTS chk_sources_capacity_by_type,
  DROP CONSTRAINT IF EXISTS chk_sources_charge_time,
  ADD CONSTRAINT chk_sources_capacity_by_type CHECK (
    max_output_watts > 0 AND (
      (type IN ('station', 'inverter_battery') AND capacity_wh > 0)
      OR (type = 'generator' AND capacity_wh >= 0)
    )
  ),
  ADD CONSTRAINT chk_sources_charge_time CHECK (
    charge_time_minutes IS NULL OR charge_time_minutes >= 0
  );

-- 3. schedules: перевірка енергії, вартості та типу JSONB
ALTER TABLE public.schedules
  DROP CONSTRAINT IF EXISTS chk_schedules_energy_non_neg,
  DROP CONSTRAINT IF EXISTS chk_schedules_cost_non_neg,
  DROP CONSTRAINT IF EXISTS chk_schedules_data_object,
  ADD CONSTRAINT chk_schedules_energy_non_neg CHECK (total_energy_kwh >= 0),
  ADD CONSTRAINT chk_schedules_cost_non_neg CHECK (total_cost_uah >= 0),
  ADD CONSTRAINT chk_schedules_data_object CHECK (jsonb_typeof(schedule_data) = 'object');

-- 4. users: перевірка тарифів та видалення дубльованого UNIQUE (email)
--    (унікальність без урахування регістру вже гарантує idx_users_email_lower)
ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS chk_base_tariff_positive,
  DROP CONSTRAINT IF EXISTS chk_day_tariff_positive,
  DROP CONSTRAINT IF EXISTS chk_night_tariff_positive,
  DROP CONSTRAINT IF EXISTS users_email_key,
  ADD CONSTRAINT chk_base_tariff_positive CHECK (base_tariff_rate > 0),
  ADD CONSTRAINT chk_day_tariff_positive CHECK (day_tariff IS NULL OR day_tariff > 0),
  ADD CONSTRAINT chk_night_tariff_positive CHECK (night_tariff IS NULL OR night_tariff > 0);

COMMIT;