# Локальное развёртывание (macOS Tahoe 26.7.3 / zsh)

Инструкция описывает локальный запуск проекта **vibe-venture3** на **macOS Tahoe 26.7.3** (Apple Silicon `arm64` и Intel `x86_64`) в стандартной оболочке `zsh`.

## 1. Предварительные требования

- **Node.js 22.6+** (рекомендуется Node.js 24; требуется для запуска автотестов через `--experimental-strip-types`).
  > В файле `.nvmrc` указана версия `20` (для совместимости с продакшн-сервером), поэтому при использовании `nvm` / `fnm` для локального запуска тестов переключитесь на Node 22.6+ или 24.
- **npm** (устанавливается вместе с Node.js).
- **Xcode Command Line Tools** (желательно, если потребуется сборка нативного модуля `better-sqlite3` при отсутствии prebuild под вашу связку Node/архитектуры):
  ```zsh
  xcode-select -p || xcode-select --install
  ```
- **Свободная ОЗУ**: рекомендуется не менее 2 ГБ свободной памяти для `npm ci` и `next build` (при нехватке памяти задайте `export NODE_OPTIONS="--max-old-space-size=2048"`).

### Установка Node.js на macOS (через Homebrew или nvm)

Через Homebrew:
```zsh
brew install node@24
```

Или через `nvm`:
```zsh
nvm install 24
nvm use 24
node -v
```

## 2. Установка зависимостей

```zsh
export NODE_OPTIONS="--max-old-space-size=2048"
npm ci --no-audit --no-fund
```

Проверка нативного модуля SQLite (`better-sqlite3` `12.11.1`):

```zsh
test -f node_modules/better-sqlite3/build/Release/better_sqlite3.node && echo "OK" || echo "NOT FOUND"
```

## 3. Инициализация и сидирование SQLite

```zsh
npm run db:seed -- --dry-run
npm run db:seed
```

Команда создаёт `data/applications.db` (в `.gitignore`) и загружает фикстуры из `db/seeds/` (`promotions`, `promotion_layouts`, `editor_layout`). Повторный запуск идемпотентен и не затрагивает таблицу заявок `applications`.

При необходимости можно указать другой каталог БД через переменную окружения `VIBE_DB_PATH` или флаг `--db <путь>`.

## 4. Проверки качества

```zsh
export NODE_OPTIONS="--max-old-space-size=2048"
npm run typecheck
npm run lint
npm test
npm run build
```

> Не запускайте `npm run build` одновременно с работающим `npm run dev`, чтобы не повредить каталог `.next`.

## 5. Запуск сервера разработки

По умолчанию Next.js использует порт `3000`. Проверить, свободен ли порт на macOS:

```zsh
lsof -i :3000
```

Если порт `3000` занят, укажите свободный порт (например, `3001`):

```zsh
npm run dev -- -p 3001
```

Основные маршруты для проверки (при использовании порта `3001`):

- `http://localhost:3001/` — лендинг и форма заявки
- `http://localhost:3001/promotions` — список промоакций
- `http://localhost:3001/promo-editor` — редактор JSON промоакций
- `http://localhost:3001/api/promotions` — API промоакций (JSON из SQLite)

## 6. Полезные скрипты данных

- `npm run db:export` — выгрузка промоакций и настроек вида из `data/applications.db` обратно в `db/seeds/*.json`
- `npm run export:csv` — выгрузка заявок из `data/applications.db` в `exports/applications.csv` (каталог `exports/` в `.gitignore`)
