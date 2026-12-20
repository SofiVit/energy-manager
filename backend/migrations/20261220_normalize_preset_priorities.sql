-- Єдине правило пріоритету пресетів: 5 = критичний (high), 3 = звичайний (medium), 1 = можна відкласти (low).
-- Раніше 65 пресетів мали зворотне правило (1 = критичний); пресети 3, 5, 6, 7 вже правильні.
-- Міграцію можна запускати повторно: вона нічого не робить, якщо правило вже застосовано.
BEGIN;

DO $$
BEGIN
  IF (SELECT priority FROM public.device_presets WHERE id = 8) = 1 THEN
    UPDATE public.device_presets
    SET priority = CASE priority WHEN 1 THEN 5 WHEN 2 THEN 3 WHEN 3 THEN 1 ELSE priority END
    WHERE id NOT IN (3, 5, 6, 7);

    UPDATE public.device_presets SET priority = 1 WHERE id = 31;
  END IF;
END $$;

COMMIT;
