# План локального развёртывания проекта `vibe-venture3` (Windows 11)

Документ подготовлен по результатам исследования проекта `C:\Users\OLEG\JSONtor\Editor` и локального окружения Windows 11 без изменения кода и системных настроек.

---

## A. Общая информация о проекте

- **Назначение:**
  Веб-приложение `vibe-venture3` («Vibe Venture / TOPGEAR») — одностраничный лендинг сервиса упаковки ИИ-стартапов для встречи с бизнес-ангелами с формой приёма заявок и внутренним АРМ управления промоакциями (`/promotions` и `/promo-editor` для редактирования JSON-документов `settings` и настройки представления экранов).
- **Технологический стек:**
  - **Язык:** TypeScript `^5.5.3` (`strict: true`, `allowJs: false`), скрипты обслуживания БД на ESM JavaScript (`.mjs`).
  - **Фреймворк:** Next.js `15.5.28` (`^15.0.0`, App Router), React `18.3.1`, React DOM `18.3.1`.
  - **Стилизация и UI:** Tailwind CSS `^3.4.1`, PostCSS `^8.4.35`, Autoprefixer `^10.4.18`, `lucide-react ^0.446.0`, локальные шрифты `@fontsource/*` (`rubik`, `playfair-display`, `poppins`, `space-grotesk`, `space-mono`, `sora`, `nunito`, `outfit`).
  - **Валидация:** Zod `4.6.7`.
  - **База данных:** SQLite через нативный драйвер `better-sqlite3` `13.0.3` (`@types/better-sqlite3 ^9.6.0`).
  - **Линтинг и тесты:** ESLint `^9.9.1` (`eslint-config-next ^15.0.0`), встроенный `node --test` с `--experimental-strip-types`.
  - **Docker / CI/CD:** отсутствуют (`Dockerfile`, `docker-compose.yml`, `.github/` в проекте нет).
- **Архитектура:**
  Монолитное full-stack приложение на Next.js App Router: SSR/Client UI + серверные Route Handlers (`src/app/api/**`), работающие напрямую с локальным файлом SQLite (`data/applications.db`) в режиме `WAL` с включённым `PRAGMA foreign_keys = ON`.
- **Основные модули:**
  - `C:\Users\OLEG\JSONtor\Editor\src\app\page.tsx` — лендинг (компоненты `Hero`, `PartnersCarousel`, `ValueTimeline`, `Faq`, `DetailOverlay`, `ApplicationForm`, `SuccessOverlay`, `Footer`).
  - `C:\Users\OLEG\JSONtor\Editor\src\app\promotions\page.tsx` — список промоакций, фильтрация, сортировка, переключение активности, удаление, дублирование.
  - `C:\Users\OLEG\JSONtor\Editor\src\app\promo-editor\page.tsx` — визуальный редактор JSON-документа `settings` и параметров промоакции с сохранением глобального (`editor_layout`) и per-promo (`promotion_layouts`) вида.
  - `C:\Users\OLEG\JSONtor\Editor\src\app\api\applications\route.ts` — приём заявок (`POST /api/applications`).
  - `C:\Users\OLEG\JSONtor\Editor\src\app\api\promotions\**` — CRUD промоакций и per-promo layout'ов.
  - `C:\Users\OLEG\JSONtor\Editor\src\app\api\ui-layout\[scope]\route.ts` — глобальные настройки вида редактора.
  - `C:\Users\OLEG\JSONtor\Editor\src\lib\db.ts` и `C:\Users\OLEG\JSONtor\Editor\src\lib\dbCore.ts` — слой работы с SQLite, автоинициализация схемы и идемпотентная миграция `migratePromotionLayoutScopes`.
  - `C:\Users\OLEG\JSONtor\Editor\scripts\seed-db.mjs`, `export-seed.mjs`, `export-applications.mjs` — утилиты сидирования/экспорта БД и выгрузки заявок в CSV.
  - `C:\Users\OLEG\JSONtor\Editor\src\lib\promoEditor\__tests__\*.test.ts` — 16 файлов автотестов (`node --test`).

---

## B. Состояние локального окружения

| Инструмент | Требуемая версия | Установленная версия | Статус |
|---|---|---|---|
| **PowerShell** | 5.1+ | `5.1.26100.9818` (`pwsh` отсутствует) | Установлен, совместим |
| **Git** | Любая актуальная (опц.) | `2.47.1.windows.1` (`.git` в папке нет) | Установлен, совместим |
| **Node.js** | `>=22.6` (для `better-sqlite3@13.0.3` и `npm test`; в `.nvmrc` указано `20`) | `v24.21.0` (`x64`, ABI `137`) | Установлен, совместим |
| **npm** | В составе Node.js | `11.19.0` (через `npm.cmd`; `npm` блокируется ExecutionPolicy) | Требуется дополнительная проверка (`npm.cmd` или `ExecutionPolicy`) |
| **Python** | 3.x (нужен только при fallback-сборке `node-gyp`) | `3.13.2` | Установлен, совместим |
| **VS C++ Build Tools (`cl.exe`)** | Нужен только если не скачается prebuild `better-sqlite3` | Отсутствует (`cl.exe` и `vswhere.exe` не найдены) | Отсутствует (условно не требуется при наличии prebuild) |
| **Docker Desktop** | Не требуется | `28.0.1` | Не требуется проекту |
| **WSL 2** | Не требуется | Установлен (Ubuntu, v2) | Не требуется проекту |
| **Внешняя СУБД (PostgreSQL и др.)** | Не требуется (используется SQLite) | Не проверялась | Не требуется проекту |

**Выявленные несовместимости и особенности:**
1. В Windows PowerShell 5.1 политика выполнения сценариев `Undefined` (по умолчанию `Restricted`), из-за чего вызов `npm` (`npm.ps1`) завершается ошибкой `UnauthorizedAccess`. Необходимо использовать `npm.cmd` (или сменить политику для `CurrentUser` на `RemoteSigned`).
2. Папка `node_modules` отсутствует — зависимости ещё не установлены.
3. Порт `3000` **занят** другим процессом Node.js (`PID 430216`: `C:\Users\OLEG\vibe-projects\CRM-VV\node_modules\next\dist\server\lib\start-server.js`). Порт `3001` свободен.

---

## C. Необходимые настройки

- **Конфигурационные файлы:**
  - `.env` / `.env.local` **не требуются** (подтверждено в `README.md` и коде). Отсутствие `.env.example` — штатно для проекта.
  - Файлы `package.json`, `package-lock.json`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `tailwind.config.ts`, `postcss.config.mjs` уже присутствуют.
- **Переменные окружения:**
  - Единственная переменная в коде: `VIBE_DB_PATH` (каталог для `applications.db`). Для обычного локального запуска **не задаётся** — по умолчанию используется `C:\Users\OLEG\JSONtor\Editor\data` (в тестах задаётся автоматически во временную папку `os.tmpdir()`).
  - При запуске на альтернативном порту используется флаг `-p 3001` (или переменная `PORT=3001`).
  - Внешних API-ключей и секретов нет. Шрифты самохостятся через `@fontsource/*`.
- **База данных:**
  - Тип СУБД: встроенная **SQLite** (`better-sqlite3` `13.0.3`), файл `C:\Users\OLEG\JSONtor\Editor\data\applications.db`.
  - Миграции: не требуются отдельно; таблицы (`applications`, `promotions`, `editor_layout`, `promotion_layouts`) создаются автоматически в `getDb()`, а изменение `CHECK`-ограничения `promotion_layouts` выполняется идемпотентной функцией `migratePromotionLayoutScopes()`.
  - Начальные данные (сиды): лежат в `C:\Users\OLEG\JSONtor\Editor\db\seeds\` (`promotions.json`, `promotion_layouts.json`, `editor_layout.json`). Заливаются командой `npm.cmd run db:seed`.
- **Инфраструктура:**
  - Контейнеры и фоновые службы не нужны.
  - Порты: по умолчанию Next.js использует `3000` (сейчас занят другим проектом), рекомендуется запускать на `3001` либо остановить процесс `PID 430216`.

---

## D. План развёртывания

Рабочая директория для всех шагов: `C:\Users\OLEG\JSONtor\Editor`.

### Шаг 1. Проверка и выбор способа вызова `npm` в PowerShell
- **Что сделать:** Убедиться, что `npm.cmd` работает корректно (либо разрешить локальные скрипты для текущего пользователя).
- **Почему это необходимо:** Стандартная команда `npm` в PowerShell вызывает `npm.ps1`, который заблокирован текущей `ExecutionPolicy`.
- **Инструмент:** PowerShell.
- **Команда PowerShell:**
  ```powershell
  npm.cmd -v
  ```
  *(Опционально, с подтверждением пользователя, если хочется использовать `npm` без `.cmd`: `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned -Force`)*
- **Ожидаемый результат:** Вывод версии `11.19.0` без ошибок безопасности.
- **Как проверить:** Код возврата `$LASTEXITCODE -eq 0`.
- **Риски:** Нет при использовании `npm.cmd`.

### Шаг 2. Установка зависимостей проекта
- **Что сделать:** Установить точные версии пакетов из `package-lock.json`, включая бинарный модуль `better-sqlite3`.
- **Почему это необходимо:** Папка `node_modules` отсутствует; без неё невозможны сидирование БД, тесты, сборка и запуск.
- **Инструмент:** `npm.cmd`.
- **Команда PowerShell:**
  ```powershell
  Set-Location "C:\Users\OLEG\JSONtor\Editor"
  npm.cmd ci
  ```
- **Ожидаемый результат:** Создана папка `node_modules`, `better-sqlite3` получил prebuild-бинарник для `win32-x64` (ABI 137) и установился без ошибок.
- **Как проверить:**
  ```powershell
  Test-Path "C:\Users\OLEG\JSONtor\Editor\node_modules\better-sqlite3\build\Release\better_sqlite3.node"
  ```
- **Риски:** Отсутствие VS C++ Build Tools при недоступности prebuild с GitHub Releases (см. раздел E).

### Шаг 3. Инициализация и сидирование локальной базы данных SQLite
- **Что сделать:** Проверить план сидирования (`--dry-run`), затем накатить шаблоны из `db/seeds/*.json` в `data/applications.db`.
- **Почему это необходимо:** Создаёт каталог `data/`, файл БД `applications.db`, все таблицы и наполняет справочники промоакций и настроек редактора (`/promotions` и `/promo-editor`).
- **Инструмент:** `npm.cmd` + Node.js (`scripts/seed-db.mjs`).
- **Команда PowerShell:**
  ```powershell
  npm.cmd run db:seed -- --dry-run
  npm.cmd run db:seed
  ```
- **Ожидаемый результат:** Вывод статистики вставленных строк по таблицам `promotions`, `promotion_layouts`, `editor_layout`; файл `C:\Users\OLEG\JSONtor\Editor\data\applications.db` создан.
- **Как проверить:**
  ```powershell
  Test-Path "C:\Users\OLEG\JSONtor\Editor\data\applications.db"
  ```
- **Риски:** Минимальные (операция идемпотентна и выполняется в одной транзакции).

### Шаг 4. Проверка типов, линтера и автотестов
- **Что сделать:** Прогнать TypeScript typecheck, ESLint и все 16 unit-тестов.
- **Почему это необходимо:** Подтверждает целостность кода, корректность работы `better-sqlite3` и совместимость с Node `v24.21.0` до запуска приложения.
- **Инструмент:** `npm.cmd` (`tsc`, `eslint`, `node --test`).
- **Команда PowerShell:**
  ```powershell
  npm.cmd run typecheck
  npm.cmd run lint
  npm.cmd test
  ```
- **Ожидаемый результат:** Все три команды завершаются с кодом `0` без ошибок.
- **Как проверить:** Проверка `$LASTEXITCODE -eq 0` после каждой команды.
- **Риски:** Если `better-sqlite3` установился некорректно, упадут `db.test.ts` и `dbSeed.test.ts`.

### Шаг 5. Проверка production-сборки (`next build`)
- **Что сделать:** Выполнить тестовую сборку Next.js (до запуска `npm run dev`).
- **Почему это необходимо:** Валидирует сборку страниц, `next/font/local` (`@fontsource/*`) и серверных маршрутов. Нельзя запускать параллельно с `next dev` (сборка портит `.next`).
- **Инструмент:** `npm.cmd` (`next build`).
- **Команда PowerShell:**
  ```powershell
  npm.cmd run build
  ```
- **Ожидаемый результат:** Каталог `.next` собран успешно, exit code `0`.
- **Как проверить:**
  ```powershell
  Test-Path "C:\Users\OLEG\JSONtor\Editor\.next\BUILD_ID"
  ```
- **Риски:** Длительность первой компиляции; при наличии антивируса возможна кратковременная блокировка файлов в `.next`.

### Шаг 6. Разрешение конфликта порта 3000 и запуск приложения
- **Что сделать:** Запустить приложение в режиме разработки на свободном порту `3001` (либо предварительно остановить сторонний процесс `CRM-VV` с `PID 430216` на порту `3000` по решению пользователя).
- **Почему это необходимо:** Порт `3000` сейчас занят процессом `C:\Users\OLEG\vibe-projects\CRM-VV`.
- **Инструмент:** `npm.cmd` (`next dev`).
- **Команда PowerShell (безопасный вариант на порту 3001):**
  ```powershell
  npm.cmd run dev -- -p 3001
  ```
- **Ожидаемый результат:** Сервер Next.js стартует и слушает `http://localhost:3001`.
- **Как проверить:** В другом окне PowerShell выполнить:
  ```powershell
  Invoke-WebRequest -Uri "http://localhost:3001" -UseBasicParsing | Select-Object StatusCode
  Invoke-WebRequest -Uri "http://localhost:3001/api/promotions" -UseBasicParsing | Select-Object StatusCode
  ```
  Ожидается `StatusCode : 200` для лендинга, `/promotions`, `/promo-editor` и `/api/promotions`.
- **Риски:** Конфликт порта при попытке запуска без `-p 3001`, если `PID 430216` не остановлен.

---

## E. Выявленные проблемы и риски

- **Критические:**
  1. **Конфликт порта 3000:** На `:3000` уже работает другой Next.js-сервер (`C:\Users\OLEG\vibe-projects\CRM-VV`, PID `430216`). Запуск `npm.cmd run dev` без `-p 3001` не сможет занять порт `3000`.
- **Средние:**
  2. **Блокировка `npm.ps1` в PowerShell:** Политика выполнения скриптов не даёт запускать `npm` напрямую — необходимо использовать `npm.cmd` или разрешить `RemoteSigned`.
  3. **Отсутствие C++ Build Tools при установке `better-sqlite3`:** Если `prebuild-install` не сможет скачать готовый бинарник для Windows x64 / Node 24 ABI 137 (например, из-за сети/прокси к GitHub), `node-gyp` упадёт, так как Visual Studio C++ Build Tools (`cl.exe`) не установлены.
- **Незначительные:**
  4. **Расхождение `.nvmrc` и реальных требований:** В `.nvmrc` указана версия `20`, тогда как `better-sqlite3@13.0.3` требует `node >= 22`, а `npm test` — `node >= 22.6`. Локально установлен `Node v24.21.0`, поэтому проблем при выполнении не будет.
  5. **Отсутствие `.git` в каталоге проекта:** В `C:\Users\OLEG\JSONtor\Editor` нет директории `.git`, поэтому Git-операции (проверка диффа, откат через git) в этой папке недоступны.
  6. **Одновременный запуск `dev` и `build`:** Запуск `npm run build` при работающем `npm run dev` повреждает `.next`.

---

## F. Действия, требующие участия пользователя

1. **Подтверждение начала выполнения плана** (установка зависимостей `npm.cmd ci`, создание БД `data/applications.db`, сборка `.next` и запуск сервера).
2. **Решение по порту 3000:**
   - Запускать проект на свободном порту `3001` (`http://localhost:3001`), **или**
   - Остановить работающий на порту `3000` процесс `CRM-VV` (PID `430216`).
3. **Политика PowerShell (опционально):** Подтвердить, если нужно выполнить `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` для работы обычной команды `npm` вместо `npm.cmd`.
4. **Установка Visual Studio C++ Build Tools (только в случае сбоя `npm.cmd ci`):** Потребуется только если `better-sqlite3` не сможет скачать готовый prebuild-бинарник.

---

## G. Критерии успешного завершения

1. Зависимости установлены (`node_modules` создан, `better_sqlite3.node` присутствует и загружается).
2. База `C:\Users\OLEG\JSONtor\Editor\data\applications.db` создана и заполнена сидами (`npm.cmd run db:seed` завершился с кодом `0`).
3. Проверки `npm.cmd run typecheck`, `npm.cmd run lint` и `npm.cmd test` пройдены без ошибок.
4. Production-сборка `npm.cmd run build` выполнена успешно.
5. Dev-сервер запущен и отвечает `HTTP 200` на `/`, `/promotions`, `/promo-editor` и `/api/promotions`.

