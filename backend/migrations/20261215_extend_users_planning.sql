
BEGIN;

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS day_tariff NUMERIC(12,4),
    ADD COLUMN IF NOT EXISTS night_tariff NUMERIC(12,4),
    ADD COLUMN IF NOT EXISTS planning_scenario VARCHAR(10)
        NOT NULL DEFAULT 'cost';

ALTER TABLE public.users
    DROP CONSTRAINT IF EXISTS users_tariff_type_check;

ALTER TABLE public.users
    ADD CONSTRAINT users_tariff_type_check
    CHECK (
        tariff_type IN ('custom', 'single', 'dual', 'triple')
    );

ALTER TABLE public.users
    DROP CONSTRAINT IF EXISTS users_planning_scenario_check;

ALTER TABLE public.users
    ADD CONSTRAINT users_planning_scenario_check
    CHECK (
        planning_scenario IN ('cost', 'peak', 'balanced')
    );

COMMIT;
