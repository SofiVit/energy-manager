# Energy Manager: бекенд

Node.js, Express 5, TypeScript, PostgreSQL.

## Запуск

З кореня репозиторію: `cp .env.example .env`, задайте `POSTGRES_PASSWORD` і `JWT_SECRET` (від 32 символів), потім `docker compose up --build`. API: http://localhost:5000.

Схема з `migrations/init_full_db.sql` застосовується лише до порожньої бази.

Локально: `npm ci`, `DATABASE_URL` і `JWT_SECRET` у `backend/.env`, далі `npm run dev`. Перевірки: `npm run typecheck`, `npm test` (інтеграційні тести потребують `DATABASE_URL`).

## API

Захищені маршрути (JWT) вимагають `Authorization: Bearer <token>`.

| Маршрут | JWT |
|---|---|
| `GET /api/health` | ні |
| `POST /api/auth/register`, `login`, `forgot-password`, `reset-password` | ні |
| `GET /api/auth/me`, `PATCH /api/auth/settings`, `password` | так |
| `GET /api/devices/categories`, `presets` | ні |
| `GET, POST /api/devices/my`, `PATCH, DELETE /api/devices/my/:id` | так |
| `GET, POST /api/sources`, `PATCH, DELETE /api/sources/:id` | так |
| `GET /api/dashboard/summary`, `notifications` ([деталі](docs/dashboard-api.md)) | так |

`PATCH /api/auth/password` повертає новий `token`; попередні токени перестають діяти.

Мова повідомлень і довідників: `?lang=en` або `?lang=uk` (за замовчуванням uk). Повідомлення також враховують `Accept-Language`, довідники лише `?lang`. Нові повідомлення додавайте в `src/utils/i18n.ts`.

Листи для відновлення пароля поки не надсилаються (поза production токен повертається у відповіді).
