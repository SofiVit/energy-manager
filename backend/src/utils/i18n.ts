import type { RequestHandler } from 'express';

export const EN: Record<string, string> = {
  'Тип тарифу має бути custom, single, dual або triple':
    'Tariff type must be custom, single, dual or triple',
  'Некоректний алгоритм оптимізації':
    'Invalid optimization algorithm',
  'Email занадто довгий':
    'Email is too long',
  'Email та пароль є обов’язковими':
    'Email and password are required',
  'Email є обов’язковим':
    'Email is required',
  'allow_backup_power має бути true або false':
    'allow_backup_power must be true or false',
  'is_active має бути true або false':
    'is_active must be true or false',
  'Ємність не може бути від’ємною':
    'Capacity cannot be negative',
  'Ім’я занадто довге':
    'Name is too long',
  'Ім’я є обов’язковим':
    'Name is required',
  'Валюта має бути трибуквеним кодом ISO (наприклад, UAH)':
    'Currency must be a three-letter ISO code (for example, UAH)',
  'Введіть поточний та новий паролі':
    'Enter your current and new passwords',
  'Вкажіть назву джерела живлення':
    'Enter a name for the power source',
  'Внутрішня помилка сервера':
    'Internal server error',
  'Вхід успішний':
    'Signed in successfully',
  'Година відключення має бути у форматі "HH:00"':
    'Outage hour must be in "HH:00" format',
  'Графік відключень має бути масивом':
    'Outage schedule must be an array',
  'Джерело живлення не знайдено або немає прав на видалення':
    'Power source not found or you are not allowed to delete it',
  'Джерело живлення не знайдено':
    'Power source not found',
  'Джерело живлення успішно видалено':
    'Power source deleted',
  'Для зарядної станції або інвертора ємність (capacity_wh) має бути більшою за 0':
    'A power station or inverter needs a capacity (capacity_wh) greater than 0',
  'Забагато елементів у графіку відключень':
    'Too many items in the outage schedule',
  'Забагато спроб. Будь ласка, спробуйте пізніше через 15 хвилин.':
    'Too many attempts. Please try again in 15 minutes.',
  'Користувач з таким email вже існує':
    'A user with this email already exists',
  'Користувача не знайдено':
    'User not found',
  'Кінець має бути у форматі "HH:MM"':
    'End time must be in "HH:MM" format',
  'Ліміт потужності має бути більше 0':
    'Power limit must be greater than 0',
  'Ліміт потужності має бути числом':
    'Power limit must be a number',
  'Ліміт потужності не може перевищувати 99.99 кВт':
    'Power limit cannot exceed 99.99 kW',
  'Маршрут не знайдено':
    'Route not found',
  'Мова має бути uk або en':
    'Language must be uk or en',
  'Назва занадто довга':
    'Name is too long',
  'Назва приладу обов’язкова':
    'Device name is required',
  'Налаштування збережено':
    'Settings saved',
  'Не передано жодного поля для оновлення':
    'No fields to update',
  'Невірний email або пароль':
    'Incorrect email or password',
  'Невірний поточний пароль':
    'Current password is incorrect',
  'Недійсний або прострочений токен відновлення пароля':
    'Invalid or expired password reset token',
  'Недійсний або прострочений токен':
    'Invalid or expired token',
  'Некоректний JSON у тілі запиту':
    'Invalid JSON in request body',
  'Некоректний email':
    'Invalid email',
  'Некоректний ідентифікатор':
    'Invalid identifier',
  'Некоректні дані запиту':
    'Invalid request data',
  'Некоректні дані':
    'Invalid data',
  'Новий пароль має відрізнятися від поточного':
    'New password must differ from the current one',
  'Пароль занадто довгий (максимум 72 байти)':
    'Password is too long (72 bytes maximum)',
  'Пароль має містити щонайменше 8 символів':
    'Password must be at least 8 characters',
  'Пароль успішно відновлено. Тепер ви можете увійти з новим паролем.':
    'Password reset. You can now sign in with your new password.',
  'Пароль успішно змінено':
    'Password changed',
  'Пароль є обов’язковим':
    'Password is required',
  'Передайте хоча б одне поле для оновлення':
    'Provide at least one field to update',
  'Пов’язаний запис (категорія або пресет) не знайдено':
    'Related record (category or preset) not found',
  'Потрібен токен авторизації':
    'Authorization token required',
  'Потрібна автентифікація':
    'Authentication required',
  'Потужність занадто велика':
    'Power is too high',
  'Потужність має бути більше 0':
    'Power must be greater than 0',
  'Потужність має бути більшою за 0':
    'Power must be greater than 0',
  'Потужність має бути цілим числом (Вт)':
    'Power must be a whole number (W)',
  'Потужність має бути числом':
    'Power must be a number',
  'Початок має бути у форматі "HH:MM"':
    'Start time must be in "HH:MM" format',
  'Початок і кінець відключення не можуть збігатися':
    'Outage start and end cannot be the same',
  'Прилад не знайдено або немає прав на видалення':
    'Device not found or you are not allowed to delete it',
  'Прилад не знайдено':
    'Device not found',
  'Прилад успішно видалено':
    'Device deleted',
  'Пріоритет має бути low, medium або high':
    'Priority must be low, medium or high',
  'Режим роботи має бути continuous, scheduled або flexible':
    'Operating mode must be continuous, scheduled or flexible',
  'Реєстрація успішна':
    'Registration successful',
  'Такий запис уже існує':
    'This record already exists',
  'Тариф не може бути від’ємним':
    'Tariff cannot be negative',
  'Тариф занадто великий':
    'Tariff is too high',
  'Тариф має бути більше 0':
    'Tariff must be greater than 0',
  'Тариф має бути числом':
    'Tariff must be a number',
  'Тип тарифу має бути single, dual або triple':
    'Tariff type must be single, dual or triple',
  'Токен відновлення є обов’язковим':
    'Reset token is required',
  'Тривалість має бути не менше 1 хвилини':
    'Duration must be at least 1 minute',
  'Тривалість має бути числом':
    'Duration must be a number',
  'Тривалість не може перевищувати 24 години':
    'Duration cannot exceed 24 hours',
  'Тривалість у хвилинах має бути цілим числом':
    'Duration in minutes must be a whole number',
  'Черга відключень занадто довга':
    'Outage group is too long',
  'Якщо акаунт із таким email існує, інструкції для відновлення пароля надіслано':
    'If an account with this email exists, reset instructions have been sent',
  'Тіло запиту занадто велике':
    'Request body is too large',
  'Тип джерела має бути station, inverter_battery або generator':
    'Source type must be station, inverter_battery or generator',
  'Ємність має бути цілим числом (Вт·год) до 1000000':
    'Capacity must be a whole number (Wh) up to 1000000',
  'Потужність джерела має бути цілим числом від 1 до 100000 Вт':
    'Source power must be a whole number from 1 to 100000 W',
  'Час заряджання має бути цілим числом від 1 до 10080 хвилин':
    'Charge time must be a whole number from 1 to 10080 minutes',
  'Ідентифікатор категорії має бути додатним цілим числом':
    'Category ID must be a positive integer',
  'Ідентифікатор пресета має бути додатним цілим числом':
    'Preset ID must be a positive integer',
  'Неполный объём выполнения между Baseline и Optimized: экономия за 30 дней скрыта.':
    'Incomplete execution volume between Baseline and Optimized: 30-day savings are hidden.',
  'Incomplete execution volume between Baseline and Optimized: savings are hidden.':
    'Incomplete execution volume between Baseline and Optimized: savings are hidden.',
  'Different remaining battery charge between Baseline and Optimized: savings comparison is invalid.':
    'Different remaining battery charge between Baseline and Optimized: savings comparison is invalid.',
};

const translate = (text: unknown): unknown => (typeof text === 'string' ? (EN[text] ?? text) : text);

/** ?lang має пріоритет над заголовком Accept-Language; за замовчуванням uk. */
export const localizeMessages: RequestHandler = (req, res, next) => {
  const lang = req.query.lang ?? req.acceptsLanguages('uk', 'en');
  if (lang !== 'en') return next();

  const json = res.json.bind(res);
  res.json = (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json(body);
    const out = { ...body };
    if ('message' in out) out.message = translate(out.message);
    if (Array.isArray(out.errors)) {
      out.errors = out.errors.map((e: { message?: unknown }) => ({
        ...e,
        message: translate(e.message),
      }));
    }
    return json(out);
  };
  next();
};