# План реализации ТЗ: сервис формирования JSON-документа промоакции (`/promo-editor`)

> ТЗ: `public/documents/promo.md`. Прототип: `/Users/19831040/work/prototype-3/index.html` («JFS 3 · эргономичный редактор JSON акции», vanilla JS, 1759 строк).
> Дата: 2026-11-14.

## 1. Цель и принятые решения

Добавить к лендингу страницу сервиса формирования JSON-документа промоакции, отредактированного в стилистике лендинга, с сохранением результата только в нашу базу (таблица `promotions`).

Согласованные решения:

1. **Маршрут** — отдельная страница Next.js `/promo-editor` со ссылкой «Редактор JSON» из шапки лендинга (десктоп + бургер-меню), в визуальном языке лендинга.
2. **Экран отправки упрощён** — вместо «Отправка запроса» (endpoint, headers, query params, выбор окружения, демо/реальный fetch, история) остаётся одно действие **«Сохранить в базу»** → `POST /api/promotions` + показ результата валидации/успеха/ошибки.
3. **Режим редактирования** — `/promo-editor?id=N` загружает существующую промоакцию (`GET /api/promotions/N`), сохранение идёт через `PATCH /api/promotions/N`.
4. **MVP**: обзор документа + редактор `settings` + форма колонок `promotions` + JSON-панель (копирование/скачивание) + diff «изменено» + undo/redo + черновик в `localStorage` + сохранение/редактирование. **Отложены**: палитра ⌘K, drag-reorder ключей, кастомные подписи полей (ⓘ), переименование экранов, тёмная тема.
5. Справочные поля `type` / `channel` / `class` — свободный ввод с плейсхолдерами и подсказками.
6. Не меняем API и схемы (`src/lib/promotionSchema.ts`, `src/lib/db.ts`, `src/app/api/**` — как есть). Только существующие зависимости (`next`, `react`, `zod`, `lucide-react`, Tailwind). RU-интерфейс.

## 2. Ключевой контекст

### 2.1 Контракт API (уже существует, менять не нужно)

`POST /api/promotions` (`src/app/api/promotions/route.ts`), тело — **плоский** объект по `promotionCreateSchema`:

| Поле | Правила |
|---|---|
| `type` | обяз., ≤50 |
| `name` | обяз., ≤255 |
| `description` | обяз., ≤255 |
| `channel` | обяз., ≤10 |
| `settings` | обяз., **JSON-строка** (содержимое документа редактора) |
| `class` | обяз. |
| `active`, `auto_consent` | bool, опц. (дефолты БД: `true`, `false`) |
| `duration` | int ≥1, nullable, опц. |
| `start_datetime`, `end_datetime`, `join_start_datetime`, `join_end_datetime` | ISO-8601, нормализуется к `YYYY-MM-DDTHH:MM:SSZ` |
| `priority` | int, опц. (`null` НЕ проходит) |
| `campaign` ≤50, `technical_description` ≤255, `extended_description` ≤255 | опц. |
| `version` | int, опц. (дефолт 2) |

Ответы: `201` — объект промоакции; `400 {"error":"Некорректный JSON"}`; `400 {"error":"Ошибка валидации","fields":{...}}`; `500 {"error":"Не удалось сохранить промоакцию"}`.

`GET /api/promotions/[id]` — объект или `404 {"error":"Промоакция не найдена"}`; `PATCH /api/promotions/[id]` — partial по `promotionUpdateSchema`, успех `200` + объект.

### 2.2 Модель данных

JSON-документ редактора (пресет `DEFAULT_FORM` из прототипа) = **содержимое колонки `settings`**, ключи верхнего уровня: `siWebEnabled`, `name`, `startedVersion`, `defaultSettings`, `pushNotifications`, `checkReward`, `promotion`, `connection`, `progress`, `limits`. Обёртка `{promotion: {...}}` из прототипа НЕ используется.

Отправка = `POST /api/promotions` с телом `{...колонки, settings: JSON.stringify(документ)}`.

Gap-правила:
- обязательные `name`/`description` — отдельное поле формы; `name` автозаполняется из `doc.name` при старте (без двусторонней синхронизации, это поясняется в UI);
- пустые опциональные поля в payload **не попадают** (`""` в датах и `null` в `priority` валят валидацию);
- `id`, `update_datetime` — серверные, не редактируются.

### 2.3 Стистика лендинга (редизайн прототипа)

| Токен прототипа | Лендинг |
|---|---|
| акцент зелёный `#1d8f3f` | `brand-500 #5144f5` |
| warn | `accent-500 #fea20f` |
| error | `#ff0000` (как `.form-input-invalid`) |
| фон/поверхности | `surface-100 #f0f3f5` / `#ffffff` / border `surface-300 #dbe7f1` |
| текст | `#000` / `muted-500` / `muted-400` |
| шрифты Golos/Unbounded/JetBrains Mono | Rubik (`--font-rubik`); код — системный `font-mono` (не `--font-mono`: Space Mono без кириллицы) |
| радиусы 14/20 px | карточки `rounded-[28px]`, поля `.form-input` (24px), кнопки `.btn-lilac` |
| hover `transform` | свойства `translate`/`scale`; `prefers-reduced-motion` отключает декор |

Готовые классы: `.shell`, `.btn-lilac`, `.btn-small`, `.form-input(-invalid|-alert|-hint)`, `.form-chip`, `.section-title`, `.nav-link`; карусель/карточки — паттерн `.team-card`.

## 3. Пошаговые шаги

### Шаг 1. Извлечение данных прототипа (read-only)

`DEFAULT_FORM` (строка 595), `PROMO_SCHEMA` (≈611–629), `FD` (≈649–742), `ICONS`/`SCREEN_GROUPS`/`SCREEN_TABS`. Прототип не правится.

### Шаг 2. Модель и метаданные: `src/lib/promoEditor/`

- `types.ts` — `JsonValue/JsonObject/JsonPath`, `PromoParams` (редактируемые колонки; даты/числа строками, `''` = не задано).
- `docModel.ts` — портированные чистые функции: `getByPath`, иммутабельные `immutableSet/immutableDel` (React-обновления по пути), `typeOf`, `isSegMap` + `NO_SEG`, `diffPaths`/`changedPaths`, `fieldIssue` (ISIN, пути `imgUrl*/link`), `summarizeVal`, `screenList`.
- `defaultSettings.ts` — `DEFAULT_PROMO_SETTINGS` (пресет из шага 1).
- `fieldMeta.ts` — `FIELD_META` (label/hint/placeholder/unit из `FD`), `FIELD_ICONS` (lucide-react, fallback `Box`), `SCREEN_GROUPS` («Название акции» = `name, limits, startedVersion, siWebEnabled`), `SCREEN_TABS` (`promotion`: «Вид»/«Алерт»), `PROMO_GROUPS` + `PARAM_META` (группы/подсказки/лимиты колонок).
- `payload.ts` — `buildPromotionPayload(params, doc)`: `settings = JSON.stringify(doc)`; пустые опциональные не отправляются; `datetime-local` → `YYYY-MM-DDTHH:MM:00Z`.

### Шаг 3. Состояние редактора

`useReducer` + `useMemo` без внешних библиотек: `{ doc, baseline, params, screen, jsonMode, past, future, mode: 'create'|'edit', id?, saving, saveResult }`. Undo — снимок на фокусе поля и перед структурными действиями (лимит 60). Diff — `useMemo` `Set` путей. Черновик — `localStorage["vibe:promo-editor-draft:v1"]`, debounce 500 мс, чтение в `useEffect` (гидратация), только в create-режиме.

### Шаг 4. Компоненты `src/components/promo-editor/`

| Файл | Назначение |
|---|---|
| `src/app/promo-editor/page.tsx` | серверный компонент + `metadata`, рендер `<PromoEditor/>` |
| `PromoEditor.tsx` | `'use client'`: шапка (лого→`/`, заголовок, ↶/↷, «{ } JSON», «Сбросить черновик», «Сохранить в базу»), rail, экраны, статус-бар, reducer/undo/persist |
| `NavRail.tsx` | «Обзор документа», экраны разделов, «Параметры промоакции», «Сохранение в базу» |
| `OverviewScreen.tsx` | скаляры верха + карточки-переходы со счётчиками и точкой «изменено» |
| `DocScreen.tsx` | один корневой ключ (для `promotion` — вкладки «Вид»/«Алерт»), «+ поле» |
| `fields/ScalarField/ObjectField/ArrayField/SegmentField.tsx` | рекурсивный рендер: bool→switch, number→input+единица, null→«→ пустая строка», длинная строка→textarea; объекты — `<details>`; скалярные массивы — чипы + Enter; массивы объектов — карточки + «+ элемент»; сегментные карты (`mas/mvs/vip`, коды состояний) — стек блоков с градиентами лендинга |
| `ParamsScreen.tsx` | форма колонок `promotions` по группам, свободный ввод + лимиты |
| `SaveScreen.tsx` | предпросмотр payload (плашка «settings — JSON-строка»), клиентская валидация `promotionCreateSchema`, отправка, баннеры |
| `JsonPanel.tsx`, `JsonView.tsx` | выезжающая панель «Документ settings» / «Тело запроса», Copy/Download, подсветка |
| `AddFieldModal.tsx` | модалка «Новое поле» (запрет `. [ ]`, дублей) |
| `ChangesModal.tsx` | список отличий от baseline: «перейти» / «вернуть» |
| `StatusStats.tsx` | размер payload, экраны, замечания, время черновика |

### Шаг 5. Режим редактирования по id

`?id=N` → `GET /api/promotions/N`: колонки → `params`, `JSON.parse(settings)` → `doc`, baseline = загруженное. `404` → баннер, работа как create. Создание: `POST` (201 → баннер с `id`, «Открыть в редакторе» → edit). Правка: `PATCH` (200 → «Изменения сохранены», новый baseline). Ошибки `fields` → подсветка полей + переход на «Параметры промоакции».

### Шаг 6. Ссылка из лендинга

`src/components/Header.tsx`: пункт «Редактор JSON» (`next/link`) в десктоп-навигации и мобильном меню, класс `nav-link`; якоря остаются `<a>`.

### Шаг 7. Стили

`src/app/globals.css`: блок `.pe-*` в `@layer components` на токенах лендинга (см. таблицу 2.3), подсветка JSON в палитре brand/sky/accent, адаптив (rail → иконки/скролл), `prefers-reduced-motion`.

### Шаг 8. Документация

`spec.md` — структура (новые файлы), раздел UI `/promo-editor`; `test-cases.md` — раздел `PROMO` (переход, редактирование, валидация, 201/400/500, edit по id, скачивание JSON, черновик).

## 4. Проверка

```bash
npm run typecheck
npm run lint
npm run build   # только при остановленном npm run dev
```

Ручной E2E: переход из шапки (десктоп/мобайл) → правка поля (бейдж «изменено», ⌘Z) → замечания ISIN/путей → заполнение колонок → «Сохранить в базу» → 201 + строка в `promotions` (`sqlite3 data/applications.db ...`); невалидный `channel` → ошибка у поля; `/promo-editor?id=N` → загрузка и `PATCH`; перезагрузка → черновик восстановлен; адаптив 390–1920 px; регресс лендинга не сломан.

## 5. Риски

1. Двойная сериализация `settings` (объект вместо JSON-строки) → 400; контролируется предпросмотром payload.
2. Пустые опциональные поля — правило «пустое не отправляем» в `buildPromotionPayload`.
3. `doc.name` (настройка экрана) ≠ колонка `name` (обязательная) — пояснить в UI.
4. Производительность рекурсивного рендера — `useMemo`/`React.memo`/debounce.
5. Гидратация — без `localStorage`/`window` при первом рендере.
6. `/api/promotions` публичен без защиты — принять риск или закрывать отдельно.
