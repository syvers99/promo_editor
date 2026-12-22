# Предварительная техническая спецификация: Унификация экранов документов в редакторе промоакций

**Статус:** Предварительный черновик (для согласования перед подготовкой финальной версии для Implementation Planner)  
**Основания:**
- Бизнес-требования: `C:/Users/OLEG/JSONtor/Editor/public/documents/change/doc-screens-unification-business-requirements-draft.md`
- SRS: `C:/Users/OLEG/JSONtor/Editor/public/documents/change/doc-screens-unification-srs-draft.md`
- Целевой визуальный прототип: `C:/Users/OLEG/JSONtor/Editor/public/documents/archive/params/promo-progress-redesign-sidebar-preview.html`
- Задача: `C:/Users/OLEG/JSONtor/Editor/public/documents/change/to-do-TD.md`

---

## 1. Общие положения и визуальное соответствие прототипу

Настоящая спецификация описывает техническую реализацию унификации экранов документов (`DocScreen` и вложенных компонентов полей) с визуальным языком экрана «Параметры промоакции» (`ParamsScreen`) и целевого прототипа `promo-progress-redesign-sidebar-preview.html`.

### 1.1. Ключевые элементы дизайна из прототипа
1. **Hero-блок экрана (`.pe-hero`)**:
   - Светлая тема: градиентный фон (`#1a1550` -> `#261e8a` -> `#5144f5` с радиальными бликами), скругление `20px`, тень `0 18px 42px rgba(26, 21, 80, 0.22)`.
   - Тёмная тема (`html.dark`): плоская поверхность `var(--pe-surface)`, рамка `1px solid var(--pe-border)`, скругление `14px`.
   - Структура:
     - `.pe-hero-top`: иконка экрана в контейнере `.pe-hero-icon` (`52x52px`, `border-radius: 16px`), заголовок экрана `<h1>`, правый блок действий `.pe-hero-primary-actions` (пилюля-переключатель режима `.mode-toggle-btn` «Обычный» / «Конструктор» с `aria-pressed`).
     - Блок описания/подзаголовка `.pe-hero-desc` и монотипной строки `keyline` (путь узла и сводка).
     - Строка метрик и статуса `.pe-status-metrics`: бейджи `.pe-stat-badge` (`.pe-stat-ok`, `.pe-stat-warn`, `.pe-stat-err`) и кликабельные чипы ошибок `.pe-error-chip` (переход к полю с ошибкой).
     - Вторичная панель управления экраном: кнопки «Свернуть всё» / «Развернуть всё» (`CollapseControls`), «+ поле», «Импорт» (в режиме конструктора).
2. **Карточки и группы полей**:
   - Группы верхнего уровня (`.pe-grp`, `ObjectField` при `depth === 0`): градиентный фон `--pe-grad-group`, скругление `20px`, рамка и тень, заголовок-аккордеон `.pe-grp-summary` с иконкой сворачивания, переименованием в режиме конструктора, бейджем типа/количества (`obj · N`) и инструментами.
   - Вложенные поля и карточки элементов (`.pe-f`, `.pe-cond-card`, `.pe-item`): фон `--pe-grad-field`, фокус `--pe-grad-field-focus`, тень `--pe-shadow-field`, скругление `16-18px`.
   - Сегментные чипсы и бейджи (`.pe-seg-chip`, `.pe-mini-pill`, `.pe-badge`).
   - Вкладки экрана (`.pe-tab`, `.pe-tab-on`, `.pe-tab-n`) для экранов с `SCREEN_TABS`.
3. **Режим «Обычный» vs «Конструктор»**:
   - В режиме **«Обычный»** (`builder === false`): отображается унифицированный интерфейс (чистые карточки, человекочитаемые подписи из `FIELD_META` и `screenViews`, эвристика сегментных карт `SegmentField`, вкладки `SCREEN_TABS`), без визуального шума технических ключей/инструментов перестройки структуры.
   - В режиме **«Конструктор»** (`builder === true`): активируется класс `.pe-builder-tree`, отключается `SCREEN_TABS` и эвристика `SegmentField`, отображается честное JSON-дерево, технические ключи `.pe-f-key`, кнопки редактирования подписей/пояснений (через `useScreenViewStore`), панель свойств узла (`NodePropsPanel`), перетаскивание (`DragHandle`), дублирование/удаление узлов, импорт JSON-фрагмента (`ScreenImportModal`).

---

## 2. Database Design

Изменения схемы базы данных **не требуются**. Используется существующая схема SQLite (`src/lib/dbCore.ts`):

1. **`promotions`**:
   - Хранит основные параметры промоакции (`id`, `type`, `name`, `description`, `active`, `duration`, `start_datetime`, `end_datetime`, `channel`, `settings`, `priority`, `campaign`, `class`, `technical_description`, `join_start_datetime`, `join_end_datetime`, `extended_description`, `auto_consent`, `update_datetime`, `version`).
2. **`promotion_documents`**:
   - `promotion_id INTEGER PRIMARY KEY REFERENCES promotions(id) ON DELETE CASCADE`
   - `payload TEXT NOT NULL` — JSON-структура `{ v: 1, screens: [...] }`.
   - `updated_at TEXT NOT NULL`
3. **`editor_layout`**:
   - `scope TEXT PRIMARY KEY` (допустимые значения: `'promo-editor:params'`, `'promo-editor:name'`, `'promo-editor:overview'`, `'promo-editor:screens'`).
   - `owner TEXT NOT NULL DEFAULT 'shared'`
   - `payload TEXT NOT NULL` — для `'promo-editor:screens'` хранит `ScreensPayload` (`{ v: 2, screens: Record<string, ScreenView> }`).
   - `rev INTEGER NOT NULL DEFAULT 1` — ревизия для оптимистичной блокировки.
   - `updated_at TEXT NOT NULL`
4. **`promotion_layouts`**:
   - `promotion_id INTEGER NOT NULL REFERENCES promotions(id) ON DELETE CASCADE`
   - `scope TEXT NOT NULL CHECK (scope IN ('params','name','overview','screens'))`
   - `payload TEXT NOT NULL`
   - `updated_at TEXT NOT NULL`
   - `PRIMARY KEY (promotion_id, scope)`

> Миграции БД не требуются: scope `'screens'` уже поддержан функцией `migratePromotionLayoutScopes` в `src/lib/dbCore.ts`.

---

## 3. API Specification

Изменения существующих API-эндпоинтов **не требуются**. Унификация UI использует действующие контракты:

1. **`GET /api/promotions/[id]`**, **`PATCH /api/promotions/[id]`**, **`POST /api/promotions`**:
   - Загрузка и сохранение промоакции и её `document` (`{ v: 1, screens }`).
2. **`GET /api/ui-layout/[scope]`** и **`PUT /api/ui-layout/[scope]`** (где `scope = 'promo-editor:screens'`):
   - `GET`: возвращает `{ scope, payload: ScreensPayload, rev, updatedAt }` или `404` если глобальный вид ещё не сохранён.
   - `PUT`: принимает `{ payload: ScreensPayload, rev: number }`. Лимит тела для `screens` — `SCREENS_PAYLOAD_MAX_BYTES` (64 КБ). При несовпадении `rev` возвращает `409 Conflict` с актуальными `{ error, rev, payload }`.
3. **`GET /api/promotions/[id]/layout`** и **`PUT /api/promotions/[id]/layout`**:
   - `GET`: возвращает `{ layouts: Record<string, { payload, updatedAt }> }` для собственных настроек промоакции (fallback-цепочка «своя -> глобальный -> дефолты» выполняется на клиенте).
   - `PUT`: принимает `{ layouts: { ... } }` с лимитом `PROMOTION_LAYOUTS_BODY_MAX_BYTES`, атомарно обновляет строки в `promotion_layouts`.

---

## 4. Business Logic Specification

### 4.1. Режимы отображения экрана документа («Обычный» и «Конструктор»)
- Каждый экран документа (`DocScreen`) поддерживает два режима работы:
  1. **Обычный режим** (`builder === false`, значение по умолчанию для сохранённых промоакций и пресетов):
     - Использует унифицированный визуальный шаблон (Hero `.pe-hero`, аккордеоны `.pe-grp`, поля `.pe-f`).
     - Если для экрана определены вкладки в `SCREEN_TABS[screen.id]` и корневое значение — объект, отображается панель вкладок (`.pe-tab`), фильтрующая ключи верхнего уровня экрана.
     - Эвристика сегментных карт (`isSegMap(value) && !NO_SEG.has(k)`) активна и рендерит `SegmentField`.
     - Тексты подписей/пояснений и порядок ключей берутся из `useScreenViewStore` (при `orderMode === 'view'`).
  2. **Режим «Конструктор»** (`builder === true`, или `blank === true` — режим создания с нуля):
     - Включается/выключается переключателем `.mode-toggle-btn` в Hero (для не-`blank` и не-`group` экранов).
     - Активирует CSS-неймспейс `.pe-builder-tree` (градиентное оформление карточек конструктора в светлой теме и расширенные инструменты узлов).
     - Отключает `SCREEN_TABS` и эвристику `SegmentField` (`useBuilderLike() === true`) — структура отображается как честное JSON-дерево.
     - Открывает доступ к импорту JSON-фрагмента на экран (`onImportJson`), свойствам узла (`NodePropsPanel`), инлайн-редактированию подписей/пояснений (`useLabelEdit`) и изменению порядка ключей.

### 4.2. Навигация к ошибкам и сводка состояния экрана
- В Hero отображается сводка состояния текущего экрана (`.pe-status-metrics`):
  - Подсчёт заполненности / наличия ошибок валидации по узлам текущего экрана (через `fieldIssue` из `src/lib/promoEditor/docModel.ts`).
  - При наличии ошибок валидации в Hero выводятся кликабельные чипы `.pe-error-chip` (с ограничением количества видимых чипов, чтобы не перегружать шапку), клик по которым раскрывает родительские аккордеоны и прокручивает/фокусирует целевое поле (`goto` / `pe-focus`).

### 4.3. Сворачивание / разворачивание блоков
- Кнопки «Свернуть всё» и «Развернуть всё» (`CollapseControls`) в Hero управляют состоянием `EditorState.collapsed` для всех вложенных объектов и массивов текущего экрана, синхронизируясь с `useCollapsed()`.

### 4.4. Сохранение целостности данных документа
- Переключение между режимами «Обычный» и «Конструктор», сворачивание/разворачивание и смена вкладок (`vtabs`) не должны мутировать JSON-данные документа (`doc`).
- Операции над данными (изменение значений, добавление/удаление/дублирование полей, reorder элементов массива) выполняются исключительно через `dispatch` в `editorReducer` (`src/components/promo-editor/state.ts`) с поддержкой Undo (`snapshot`).


---

## 5. Module Specification

### 5.1. Затрагиваемые модули UI (`src/components/promo-editor/`)
1. **`ScreenHero.tsx`**:
   - Обновление структуры и классов в соответствии с `.pe-hero` из прототипа: `.pe-hero-top`, `.pe-hero-icon`, заголовок, `.pe-hero-primary-actions`, `.pe-hero-desc`, `.pe-status-metrics` (бейджи статуса и чипы ошибок), вторичная панель действий.
   - Сохранение обратной совместимости пропсов (использование также в `NameScreen.tsx`, `OverviewScreen.tsx`), расширение опциональными пропсами для метрик/ошибок/первичных действий.
2. **`DocScreen.tsx`**:
   - Интеграция обновлённого `ScreenHero` с переключателем `.mode-toggle-btn` («Обычный» / «Конструктор», `aria-pressed={builder}`).
   - Подсчёт/вывод метрик и ошибок текущего экрана в Hero.
   - Унификация панели вкладок (`.pe-tab`, `.pe-tab-on`, `.pe-tab-n`) и панели управления (`CollapseControls`, «+ поле», «Импорт»).
   - Сохранение прокидывания `pe-builder-tree` при `builder === true`.
3. **`fields/ObjectField.tsx`, `fields/ArrayField.tsx`, `fields/ScalarField.tsx`, `fields/SegmentField.tsx`**:
   - Приведение визуального оформления карточек, заголовков аккордеонов (`.pe-grp`, `.pe-grp-summary`), вложенных полей (`.pe-f`, `.pe-cond-card`), бейджей (`.pe-badge`, `.pe-mini-pill`) и кнопок действий (`.pe-icon-btn`, `.pe-tbtn`) к стилям прототипа в обоих режимах (обычный и конструктор) и для обеих тем (светлая и `.dark`).
4. **`CollapseControls.tsx`**:
   - Приведение кнопок сворачивания/разворачивания к компактному стилю Hero-кнопок прототипа.

### 5.2. Стили (`src/app/globals.css`)
- Актуализация/добавление CSS-переменных и классов из `promo-progress-redesign-sidebar-preview.html` (`.pe-hero`, `.pe-hero-icon`, `.mode-toggle-btn`, `.pe-status-metrics`, `.pe-stat-badge`, `.pe-error-chip`, `.pe-grp`, `.pe-f`, `.pe-cond-card`, `.pe-mini-pill` и т.д.) с обязательной поддержкой светлой темы и тёмной темы (`.dark .pe-root` / `html.dark`).
- Обеспечение отсутствия регрессий для `ParamsScreen`, `OverviewScreen`, `NameScreen`, `SaveScreen` и `NavRail`.

### 5.3. Чистая логика (`src/lib/promoEditor/`)
- Изменение `docModel.ts`, `screenViews.ts`, `layoutSchema.ts`, `layoutLimits.ts`, `screens.ts` **не планируется** (за исключением возможной вспомогательной функции подсчёта ошибок экрана, если она не дублирует уже существующую логику в `docModel.ts` / `PromoEditor.tsx`).

---

## 6. Validation & Error Handling

1. **Валидация полей документа**:
   - Используется существующая функция `fieldIssue` и валидация схемы (`jsonSchema.ts`).
   - Ошибки отображаются как локально на карточке поля (`.has-error` / `.pe-err`), так и агрегируются в `.pe-status-metrics` / `.pe-error-chip` в `ScreenHero`.
2. **Валидация настроек вида (`screenViews`)**:
   - Все квоты и регулярные выражения из `src/lib/promoEditor/layoutLimits.ts` и `layoutSchema.ts` остаются без изменений:
     - `FIELD_LABEL_MAX = 60`, `FIELD_HINT_MAX = 160`, `SCREEN_NODE_KEY_MAX = 96`
     - `SCREEN_LABELS_MAX = 128`, `SCREEN_HINTS_MAX = 128`, `SCREEN_TEMPLATES_MAX = 32`, `SCREEN_ORDER_NODES_MAX = 64`
     - `SCREENS_PAYLOAD_MAX_BYTES = 65536` (64 КБ).
   - При превышении квоты в режиме конструктора UI показывает сообщение об ошибке, возвращённое `useScreenViewStore.setText` / `setTemplate`.
3. **Обработка граничных случаев в UI**:
   - Пустой экран (`!hasRootKey && groupKeys.length === 0`): отображается empty-state с кнопками «Добавить поле» и (при наличии) «Импортировать JSON».
   - Скалярное значение в корне экрана (`!isObjValue && !Array.isArray(value)`): рендерится `ScalarField` без панели вкладок.
   - Отсутствие ошибок на экране: отображается позитивный бейдж статуса (`.pe-stat-ok`), чипы ошибок не рендерятся.

---

## 7. Security Specification

1. **XSS-безопасность**:
   - Все пользовательские строки (названия экранов, подписи полей, пояснения, значения скалярных полей, тексты ошибок) рендерятся исключительно через стандартный JSX-экранированный вывод React (без `dangerouslySetInnerHTML`).
2. **Авторизация и изоляция данных**:
   - API-роуты `/api/ui-layout/[scope]` и `/api/promotions/[id]/layout` сохраняют существующий whitelist scope'ов (`LAYOUT_SCOPES`) и строгую валидацию числового `id` промоакции.
3. **Защита от переполнения payload**:
   - Размер тела запросов ограничен до парсинга JSON (`payloadMaxBytesForScope`), валидация выполняется Zod-схемами (`strictObject`) на сервере.


---

## 8. Testing Specification

1. **Юнит-тесты (`npm test` / `node --test`)**:
   - Проверка существующих наборов тестов в `src/lib/promoEditor/__tests__/` (`documentScreens.test.ts`, `screenViews.test.ts`, `layoutSchema.test.ts`, `editorState.test.ts`, `viewContract.test.ts`) — должны проходить без регрессий.
   - При добавлении вспомогательной функции сбора ошибок/метрик экрана — покрыть её unit-тестами на пустой экран, экран с ошибками на вложенных уровнях, экран без ошибок.
2. **Сборка и типизация**:
   - `npm run build` / `tsc --noEmit` — отсутствие ошибок TypeScript и сборки Next.js.
   - `npm run lint` — отсутствие ошибок линтера.
3. **Визуальное и функциональное тестирование (ручное / E2E)**:
   - Проверка `DocScreen` в светлой и тёмной (`html.dark`) темах:
     - Соответствие Hero (`.pe-hero`), иконки, переключателя `.mode-toggle-btn`, вкладок `.pe-tab`, аккордеонов `.pe-grp` и карточек `.pe-f` прототипу `promo-progress-redesign-sidebar-preview.html`.
     - Переключение «Обычный» <-> «Конструктор» сохраняет данные документа и корректно переключает `SCREEN_TABS`, `SegmentField`, `pe-builder-tree` и инструменты конструктора.
     - Клик по `.pe-error-chip` в Hero раскрывает свёрнутую группу и переводит фокус на поле с ошибкой.
     - Проверка отсутствия регрессий на `ParamsScreen`, `OverviewScreen`, `NameScreen`.
     - Проверка адаптивности на ширинах `< 1024px` и `>= 1024px`.

---

## 9. Выявленные противоречия и открытые вопросы (для согласования)

В ходе анализа требований (`doc-screens-unification-srs-draft.md`), целевого прототипа (`promo-progress-redesign-sidebar-preview.html`) и текущей архитектуры зафиксированы следующие расхождения:

1. **Превью телефона в правой колонке прототипа** *(Согласовано)*:
   - *Решение*: блок превью телефона из прототипа **не переносится** в `DocScreen`; используется только визуальная система Hero, карточек, аккордеонов, вкладок и контролов.
2. **Редактирование заголовка экрана и подзаголовка прямо в Hero** *(Согласовано)*:
   - *Решение*: редактирование заголовка экрана остаётся в `OverviewScreen` (в соответствии с текущей архитектурой `screenViews.ts`), а редактирование пояснения экрана выполняется через `useScreenViewStore` в режиме конструктора.
3. **Кнопка «Сохранить» и «Отменить» в Hero** *(Согласовано)*:
   - *Решение*: кнопки «Сохранить» и «Отменить» дублируются в `.pe-hero-primary-actions` Hero `DocScreen` (как в прототипе) наряду с переключателем «Обычный / Конструктор». Для этого `PromoEditor` передаёт в `DocScreen` (и `ScreenHero`) пропсы сохранения/отмены (`onSave`, `saving`, `dirty`, `onUndo`, `canUndo`).
4. **Согласование `builder` (per-screen) и `orderMode` (`view` / `json`)** *(Согласовано)*:
   - *Решение*: сохраняется текущая семантика `builderScreens[screen.id]` для переключателя «Обычный / Конструктор» в Hero без изменения `EditorState` и `orderMode`.

