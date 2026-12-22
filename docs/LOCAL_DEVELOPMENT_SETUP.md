# Локальное развёртывание (Windows / PowerShell)

Инструкция описывает локальный запуск проекта **vibe-venture3** на Windows 10/11 с Node.js 24.

## 1. Предварительные требования

- **Node.js 22.6+** (проверено на `v24.21.0`, требуется для запуска тестов через `--experimental-strip-types`).
- **npm** (в PowerShell при политике `Restricted` используйте `npm.cmd` вместо `npm`).
- **Свободная ОЗУ**: рекомендуется не менее 2 ГБ свободной памяти для `npm ci` и `next build` (при нехватке памяти задайте `$env:NODE_OPTIONS="--max-old-space-size=2048"`).
- **better-sqlite3**: версия `12.11.1` поставляется с готовым prebuild-бинарником для Windows x64 / Node 24 (`ABI v137`), поэтому Visual Studio C++ Build Tools не требуются.

## 2. Установка зависимостей

```powershell
$env:NODE_OPTIONS = "--max-old-space-size=2048"
npm.cmd ci --no-audit --no-fund
```

Проверка нативного модуля SQLite:

```powershell
Test-Path "node_modules\better-sqlite3\build\Release\better_sqlite3.node"
```

## 3. Инициализация и сидирование SQLite

```powershell
npm.cmd run db:seed -- --dry-run
npm.cmd run db:seed
```

Команда создаёт `data/applications.db` (в `.gitignore`) и загружает фикстуры из `db/seeds/` (`promotions`, `promotion_layouts`, `editor_layout`). Повторный запуск идемпотентен.

## 4. Проверки качества

```powershell
$env:NODE_OPTIONS = "--max-old-space-size=2048"
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build
```

> Не запускайте `npm.cmd run build` одновременно с работающим `npm.cmd run dev`, чтобы не повредить каталог `.next`.

## 5. Запуск сервера разработки

По умолчанию Next.js использует порт `3000`. Если порт `3000` занят другим процессом, укажите свободный порт (например, `3001`):

```powershell
npm.cmd run dev -- -p 3001
```

Основные маршруты для проверки:

- `http://localhost:3001/` — лендинг и форма заявки
- `http://localhost:3001/promotions` — список промоакций
- `http://localhost:3001/promo-editor` — редактор JSON промоакций
- `http://localhost:3001/api/promotions` — API промоакций (JSON из SQLite)
