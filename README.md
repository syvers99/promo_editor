# Vibe Venture

Одностраничный лендинг сервиса, который упаковывает ИИ-стартапы для встречи с бизнес-ангелами. Сервис помогает структурировать продукт и историю и выйти на первый инвестиционный раунд. Деньги команде сервис не даёт.

Посетитель читает лендинг, открывает форму «Получить разбор проекта» и отправляет заявку. Заявка проверяется на сервере и сохраняется в SQLite (`data/applications.db`) со статусом `created`. Владелец продукта может выгрузить заявки в CSV и открыть их в Excel.

## Что есть на странице

- Первый экран, карусель партнёров, блок «О нас» с четырьмя шагами, блок «Кому мы полезны».
- FAQ: 10 вопросов в 3 блоках.
- Оверлей «Как мы работаем»: этапы отбора, критерии отказа, команда.
- Форма заявки и экран успешной отправки.
- Страница 404.

## Внутренние страницы (АРМ промоакций)

Вход — ссылка «Редактор JSON» в шапке лендинга и переходы между самими страницами.

- `/promotions` — список промоакций таблицы `promotions`: поиск по `name`/`id`, фильтры по `type` и `active`, сортировка по колонкам, переключение `active` (PATCH), удаление с подтверждением, «Открыть» в редакторе и «Дублировать» (создание по шаблону).
- `/promo-editor` — редактор JSON-документа `settings` и колонок промоакции: экраны по разделам документа, экран «Параметры промоакции», JSON-панель срезов, undo/redo, черновик в localStorage, перестановка блоков drag-and-drop и с клавиатуры, персональный вид экранов (порядок, названия, подписи) сохраняется на сервере.
- Светлая и тёмная темы — переключатель в шапке обеих страниц (см. раздел «Тема»).

## Технологии

Next.js 15 (App Router), React 18, TypeScript, Tailwind CSS 3, lucide-react, Zod, better-sqlite3, ESLint.

## Требования

- Node.js 18+ (проверено на Node 24)
- npm

## Запуск

```
npm install
npm run dev
```

Откройте http://localhost:3000. База `data/applications.db` создаётся сама при первой отправке заявки (или заранее командой `npm run db:seed`).

Подробная инструкция для Windows / PowerShell (включая `npm.cmd`, выбор порта и `NODE_OPTIONS`): [LOCAL_DEVELOPMENT_SETUP.md](docs/LOCAL_DEVELOPMENT_SETUP.md).

## Команды

| Команда | Что делает |
|---|---|
| `npm run dev` | dev-сервер |
| `npm run build` | production-сборка |
| `npm run start` | запуск собранной версии |
| `npm run lint` | проверка ESLint |
| `npm run typecheck` | проверка типов (`tsc --noEmit`) |
| `npm run export:csv` | выгрузка заявок в CSV |
| `npm run db:export` | выгрузка промоакций и вида из базы в JSON-шаблоны `db/seeds/` |
| `npm run db:seed` | накатка шаблонов `db/seeds/` в базу (идемпотентно) |

Не запускайте `npm run build`, пока работает `npm run dev`: сборка портит папку `.next`. Автотесты — `npm test` (нужен Node.js 22.6+, в нём работает `--experimental-strip-types`).

## Структура проекта

```
src/app/                    страницы, layout, стили, API
src/app/api/applications/   POST /api/applications
src/app/api/promotions/     CRUD /api/promotions/:id
src/components/             блоки лендинга, форма, оверлеи
src/lib/applicationSchema.ts  Zod-схема заявки (общая для формы и сервера)
src/lib/promotionSchema.ts  Zod-схема промоакции
src/lib/db.ts               работа с SQLite
public/team/                фото команды
scripts/                    скрипты: CSV-выгрузка, export/seed шаблонов
db/seeds/                   JSON-шаблоны промоакций и вида (в git)
data/                       база SQLite (в .gitignore)
exports/                    CSV-выгрузки (в .gitignore)
```

Подробное описание: [spec.md](public/documents/spec.md). История изменений: [change.md](public/documents/change.md).
Модель таблицы промоакций: [promotions.md](public/documents/promotions.md). Тест-кейсы: [test-cases.md](public/documents/test-cases.md).

## API: приём заявок

`POST /api/applications`, `Content-Type: application/json`.

| Поле | Правила |
|---|---|
| `full_name` | обязательно, до 200 символов |
| `email` | обязательно, формат `x@y.z` |
| `telegram` | необязательно, до 100 символов |
| `pitch_deck_url` | обязательно, начинается с `http://` или `https://` |
| `project_stage` | `idea`, `mvp`, `pilots` или `revenue` |
| `consent` | только `true` |

Ответы:
- `201` — `{"id":"<uuid>","status":"created"}`;
- `400` — `{"error":"Ошибка валидации","fields":{...}}` или `{"error":"Некорректный JSON"}`;
- `500` — `{"error":"Не удалось сохранить заявку"}`.

Пример:

```
curl -X POST http://localhost:3000/api/applications \
  -H "Content-Type: application/json" \
  -d '{"full_name":"Иван Петров","email":"ivan@example.com","pitch_deck_url":"https://example.com/deck","project_stage":"mvp","consent":true}'
```

Статусы заявки: `created`, `in_progress`, `done`, `cancelled`. Сейчас код ставит только `created`, интерфейса для смены статуса нет.

## API: промоакции

CRUD над таблицей `promotions`. Валидация — Zod-схема `src/lib/promotionSchema.ts`, дата-время принимается в ISO 8601 и нормализуется в UTC (`YYYY-MM-DDTHH:MM:SSZ`).

| Метод | Путь | Что делает |
|---|---|---|
| `GET` | `/api/promotions` | Список (по приоритету убыв.), фильтр `?active=true\|false` |
| `POST` | `/api/promotions` | Создать, ответ `201` + объект |
| `GET` | `/api/promotions/:id` | Одна промоакция |
| `PATCH` | `/api/promotions/:id` | Частичное обновление, ответ — обновлённый объект |
| `DELETE` | `/api/promotions/:id` | Удалить, ответ `204` |

Обязательные поля при создании: `type` (≤50), `name` (≤255), `description` (≤255), `channel` (≤10), `settings` (JSON-строка), `class`. Остальные необязательны, дефолты: `active=true`, `priority=0`, `auto_consent=false`, `version=2`. Ошибки в том же формате, что у заявок: `400` — `{"error":"Ошибка валидации","fields":{...}}`, несуществующий `id` — `404 {"error":"Промоакция не найдена"}`.

```
curl -X POST http://localhost:3000/api/promotions \
  -H "Content-Type: application/json" \
  -d '{"type":"cashback","name":"Кэшбэк 10%","description":"Первая промоакция","channel":"app","settings":"{\"screens\":[\"main\"]}","class":"CashbackPromo"}'
```

## База данных

SQLite-файл `data/applications.db`. Таблицы создаются автоматически (`CREATE TABLE IF NOT EXISTS`) при первом обращении к базе в `src/lib/db.ts` — миграции не нужны, новая таблица появится в существующем файле сама.

| Таблица | Назначение |
|---|---|
| `applications` | Заявки с формы: `id` (UUID), `full_name`, `email`, `telegram`, `pitch_deck_url`, `project_stage`, `status`, `created_at` |
| `promotions` | Промоакции: тип, название, описание, активность, даты проведения и присоединения, канал, настройки экранов (JSON-строка в `settings`), приоритет, версия |
| `editor_layout` | Глобальные (на весь редактор) настройки вида экранов: `scope` (`promo-editor:params|name|overview|screens`), `owner`, `payload`, `rev` для оптимистичной блокировки |
| `promotion_layouts` | Собственные настройки вида конкретной промоакции: `(promotion_id, scope)` → `payload`, внешняя ссылка с `ON DELETE CASCADE` |

Полная модель таблицы `promotions` (20 колонок, типы, NOT NULL и дефолты) — в [promotions.md](public/documents/promotions.md). Модель описана для PostgreSQL, в коде адаптирована под SQLite: `bool` → `INTEGER` (0/1), `timestamp` → `TEXT` в UTC (`YYYY-MM-DDTHH:MM:SSZ`), `identity` → `AUTOINCREMENT`, длины `varchar` заданы CHECK-ами.

```
# посмотреть схему таблицы
echo ".schema promotions" | sqlite3 data/applications.db
```

## Шаблоны в базе (`db:export` / `db:seed`)

Промоакции и настройки вида, собранные при разработке, приезжают на сервер из git — их не нужно переносить копированием файла базы. Шаблоны лежат в `db/seeds/`: `promotions.json`, `promotion_layouts.json`, `editor_layout.json`.

```
npm run db:export                    # текущая база → db/seeds/*.json (чтобы обновить шаблоны)
npm run db:seed                      # db/seeds/*.json → база на сервере
npm run db:seed -- --dry-run         # показать эффект, ничего не записывая
npm run db:seed -- --prune           # дополнительно удалить строки, которых нет в шаблонах
npm run db:seed -- --db /tmp/x.db    # другая база или каталог фикстур (--fixtures каталог)
```

Как ведёт себя `db:seed`:

- Промоакции, per-promo вид и глобальный вид **перезаписываются шаблонами всегда**, повторный прогон безопасен (upsert по `id` и `(promotion_id, scope)`). Даты и `rev` берутся из шаблона, а не «сейчас», поэтому два прогона дают идентичную базу.
- **`applications` не читается и не пишется** ни в одном режиме, включая `--prune`: это заявки посетителей.
- Строки, которых в шаблонах нет, по умолчанию остаются — скрипт печатает их список. `--prune` удаляет их, вместе с видом удалённых промоакций (каскад); пустой шаблон prune не включает.
- Строки `AUTOINCREMENT` сохраняют свои `id` (в том числе дыры), а `sqlite_sequence` поднимается до максимального `id`, чтобы следующая созданная промоакция не столкнулась с шаблоном.
- Прогон — одна транзакция: битая фикстура откатывает всё, включая уже вставленные промоакции.
- Код возврата: `0` — успех, `1` — нет фикстур / они невалидны / ошибка БД, `2` — неверные аргументы.

Шаблоны правятся руками только осознанно: источник истины после первого `db:export` — JSON в git, а локальная база. После ручной правки промоакции в редакторе выполните `npm run db:export` и закоммитьте дифф.

## Развёртывание на сервере (пошагово)

Инструкция для обычного Linux-сервера (Ubuntu/Debian) с доступом по SSH. Нужны права `sudo`. Команды выполняются по порядку.

### 1. Подготовьте сервер

Установите Node.js 20 и инструменты для сборки. Они нужны, потому что `better-sqlite3` — нативный модуль, и при установке его иногда приходится компилировать.

```
sudo apt update
sudo apt install -y git build-essential python3 curl
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node -v    # должно быть v20.x или выше
```

Версия Node для проекта записана в файле `.nvmrc`. Если вы используете nvm, достаточно выполнить `nvm install && nvm use`.

### 2. Скачайте код

```
git clone <url-репозитория> vibe-venture3
cd vibe-venture3
```

### 3. Установите зависимости и соберите проект

```
npm ci
npm run build
```

- `npm ci` ставит ровно те версии, что записаны в `package-lock.json` (лучше, чем `npm install`, для серверов).
- Переменные окружения (`.env`) проекту не нужны.
- Если `npm ci` падает с ошибкой про `better-sqlite3` или `node-gyp`, проверьте, что установлены `build-essential` и `python3`.

### 4. Накатите шаблоны промоакций и вида

```
npm run db:seed
```

Скрипт берёт `db/seeds/*.json` и кладёт их в `data/applications.db` (папка и файл создаются сами). Папка `data/` принадлежит тому пользователю, под которым крутится приложение, — **не запускайте сид через `sudo`**, иначе база станет root-owned и приложение перестанет в неё писать.

Промоакции и вид перезаписываются шаблонами, заявки (`applications`) скрипт не трогает. Подробности и флаги — в разделе «Шаблоны в базе». Если хотите сначала посмотреть, что изменится: `npm run db:seed -- --dry-run`.

### 5. Запустите приложение

Проверочный запуск:

```
npm run start
```

Сайт откроется на порту 3000: `http://<ip-сервера>:3000`. Другой порт: `npm run start -- -p 8080`. Остановка — `Ctrl+C`.

Папка `data/` с базой `applications.db` создастся сама при первой заявке. У пользователя, под которым запущено приложение, должны быть права на запись в папку проекта.

### 6. Чтобы приложение работало постоянно (pm2)

Без этого сайт остановится при закрытии SSH-сессии или перезагрузке сервера.

```
sudo npm install -g pm2
pm2 start npm --name vibe-venture -- run start
pm2 save
pm2 startup        # выполните команду, которую выведет pm2
```

Полезные команды: `pm2 status` (состояние), `pm2 logs vibe-venture` (логи), `pm2 restart vibe-venture` (перезапуск).

### 7. Домен и HTTPS (nginx)

Приложение слушает порт 3000, а пользователи заходят на 80/443. Поставьте nginx как прокси:

```
sudo apt install -y nginx
```

Создайте файл `/etc/nginx/sites-available/vibe-venture`:

```
server {
    listen 80;
    server_name example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Включите конфиг и перезапустите nginx:

```
sudo ln -s /etc/nginx/sites-available/vibe-venture /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

HTTPS-сертификат (бесплатный): `sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx -d example.com`.

### 8. Как обновить сайт после изменений

```
cd vibe-venture3
git pull
npm ci
npm run build
npm run db:seed
pm2 restart vibe-venture
```

`npm run db:seed` нужен, только если в `db/seeds/` что-то изменилось; повторный прогон безопасен.

### Важно знать

- **База данных не хранится в git.** При переезде на новый сервер файл `data/applications.db` нужно перенести вручную (например, `scp`). Перед копированием лучше остановить приложение (`pm2 stop vibe-venture`), потому что рядом лежат файлы `-wal` и `-shm`.
- **Промоакции и вид экранов переносить не нужно** — они приезжают из `db/seeds/` командой `npm run db:seed`. Вручную переносится только база с заявками.
- Делайте резервные копии папки `data/`: в ней все заявки.
- Не запускайте `npm run build` одновременно с `npm run dev`.
- Хостинги без постоянного диска (Vercel и другие serverless) не подходят: SQLite-файл там пропадёт.

## Известные ограничения

- Фото команды в `public/team` — стоковые. Чтобы заменить, положите файлы с теми же именами.
- SQLite-файл не сохранится на хостингах без постоянной файловой системы (например, serverless). Для них нужна внешняя БД.

## Выгрузка заявок в CSV

Нужен Node.js 18+ и выполненный `npm install`. Скрипт читает ту же базу `data/applications.db`, в которую пишет форма. Запускайте из корня проекта.

**macOS (Terminal) и Windows (PowerShell или cmd):**

```
npm run export:csv
```

Если в PowerShell ошибка «выполнение сценариев отключено», используйте `npm.cmd run export:csv` или запустите команду в cmd.

Результат: `exports/applications.csv` (UTF-8 с BOM, разделитель — точка с запятой `;`, значения с `;`, кавычками или переносами строк берутся в кавычки; открывается в Excel). Папка `exports/` в `.gitignore`.

Свои пути:

```
npm run export:csv -- --db data/applications.db --out exports/my.csv
```

Колонки: `id`, `created_at`, `status`, `full_name`, `email`, `telegram`, `pitch_deck_url`, `project_stage`. Строки идут от старых заявок к новым.

Поведение в особых случаях:
- Файла базы нет (заявок ещё не было): сообщение об ошибке, код выхода 1, CSV не создаётся.
- База есть, но заявок нет: создаётся CSV только с заголовком, код выхода 0.
- Ячейки, начинающиеся с `=`, `+`, `-`, `@`, получают префикс `'`, чтобы Excel не выполнил их как формулы.
