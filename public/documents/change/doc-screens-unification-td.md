# Техническая спецификация: Унификация экранов документов в редакторе промоакций

**Статус:** Утверждена для Implementation Planner  
**Основания:**
- Бизнес-требования: `C:/Users/OLEG/JSONtor/Editor/public/documents/change/doc-screens-unification-business-requirements-draft.md`
- SRS: `C:/Users/OLEG/JSONtor/Editor/public/documents/change/doc-screens-unification-srs-draft.md`
- Целевой визуальный прототип: `C:/Users/OLEG/JSONtor/Editor/public/documents/archive/params/promo-progress-redesign-sidebar-preview.html`
- Предварительная спецификация: `C:/Users/OLEG/JSONtor/Editor/public/documents/change/doc-screens-unification-td-draft.md`

---

## 1. Архитектурные решения (согласованные)

1. **Визуальный охват**: превью телефона из правой колонки прототипа **не переносится** в `DocScreen`; переносится только визуальная система Hero, карточек, аккордеонов, вкладок, метрик и контролов.
2. **Заголовок и описание экрана**: редактирование заголовка экрана остаётся в `OverviewScreen` (согласно архитектуре `screenViews.ts`), а редактирование пояснения экрана выполняется через `useScreenViewStore` в режиме конструктора.
3. **Первичные действия в Hero `DocScreen`**: кнопки «Сохранить» и «Отменить» (Undo) **дублируются** в `.pe-hero-primary-actions` Hero `DocScreen` (как в прототипе) наряду с переключателем «Обычный / Конструктор». `PromoEditor` пробрасывает соответствующие колбэки и флаги состояния в `DocScreen` -> `ScreenHero`.
4. **Режим «Обычный / Конструктор»**: переключатель в Hero привязан к `state.builderScreens[screen.id]` без изменения `EditorState` и `orderMode`.

---

## 2. Database Design

Изменения схемы базы данных **не требуются**. Используется существующая схема SQLite (`src/lib/dbCore.ts`):
- `promotions` — параметры промоакции.
- `promotion_documents` — `payload` (`{ v: 1, screens: [...] }`).
- `editor_layout` — глобальные настройки видов (`scope = 'promo-editor:screens'`, `ScreensPayload`, оптимистичная блокировка через `rev`).
- `promotion_layouts` — переопределения видов конкретной промоакции (`scope IN ('params','name','overview','screens')`).

---

## 3. API Specification

Изменения API-эндпоинтов **не требуются**. Используются действующие маршруты:
- `GET / PATCH /api/promotions/[id]`, `POST /api/promotions` — загрузка и сохранение документа промоакции.
- `GET / PUT /api/ui-layout/[scope]` (`promo-editor:screens`) — глобальный вид экранов (`SCREENS_PAYLOAD_MAX_BYTES = 65536`, `409 Conflict` при рассинхронизации `rev`).
- `GET / PUT /api/promotions/[id]/layout` — персональный вид промоакции.

---

## 4. Business Logic Specification

1. **Режим «Обычный» (`builder === false`)**:
   - Отображает унифицированный интерфейс в стиле прототипа `promo-progress-redesign-sidebar-preview.html`: Hero `.pe-hero`, аккордеоны `.pe-grp`, поля `.pe-f`, чипсы `.pe-mini-pill` / `.pe-seg-chip`.
   - Активны вкладки `SCREEN_TABS[screen.id]` (`.pe-tab`, `.pe-tab-on`, `.pe-tab-n`) и эвристика `SegmentField`.
   - Подписи, пояснения и порядок ключей берутся из `useScreenViewStore` (при `orderMode === 'view'`).
2. **Режим «Конструктор» (`builder === true` или `blank === true`)**:
   - Переключается кнопкой `.mode-toggle-btn` (`aria-pressed={builder}`) в Hero (для не-`blank` и не-`group` экранов).
   - Устанавливает класс `.pe-builder-tree` на дерево полей, отключает `SCREEN_TABS` и эвристику `SegmentField`, показывает честное JSON-дерево, технические ключи `.pe-f-key`, `NodePropsPanel`, `DragHandle`, инлайн-редактирование подписей/пояснений (`useLabelEdit`) и импорт JSON-фрагмента.
3. **Метрики и навигация к ошибкам в Hero**:
   - Для текущего экрана собираются ошибки валидации (`fieldIssue` из `src/lib/promoEditor/docModel.ts`) и статистика узлов.
   - В `.pe-status-metrics` отображаются бейджи состояния (`.pe-stat-badge`, `.pe-stat-ok` / `.pe-stat-err`) и кликабельные чипы ошибок `.pe-error-chip`. Клик по чипу раскрывает родительские узлы (`collapsed`) и переводит фокус на поле (`goto`).
4. **Сохранение, Отмена и Сворачивание в Hero**:
   - Кнопки «Сохранить» и «Отменить» в `.pe-hero-primary-actions` вызывают переданные из `PromoEditor` `onSave` и `onUndo` (с учётом `saving`, `dirty`, `canUndo`).
   - `CollapseControls` («Свернуть всё» / «Развернуть всё») управляет `EditorState.collapsed` для всех составных узлов экрана.
5. **Неизменность данных**:
   - Переключение режимов «Обычный» / «Конструктор», вкладок и аккордеонов не мутирует `doc`. Все изменения данных идут через `dispatch` в `editorReducer` с `snapshot`.

---

## 5. Module Specification

### 5.1. `src/components/promo-editor/PromoEditor.tsx`
- Проброс в `DocScreen` пропсов для первичных действий Hero: `onSave`, `saving`, `dirty`, `onUndo`, `canUndo` (и при необходимости `onFocusPath` / `goto`, если навигация к ошибке переиспользует существующий механизм).

### 5.2. `src/components/promo-editor/ScreenHero.tsx`
- Реализация структуры `.pe-hero` по прототипу:
  - `.pe-hero-top`: `.pe-hero-icon` (`52x52px`, `border-radius: 16px`), заголовок, `.pe-hero-primary-actions` (переключатель `.mode-toggle-btn`, кнопки «Отменить» и «Сохранить»).
  - `.pe-hero-desc` и `keyline`.
  - `.pe-status-metrics` (бейджи `.pe-stat-badge` и кликабельные чипы `.pe-error-chip`).
  - Вторичная панель действий (`children` / `actions`: `CollapseControls`, «+ поле», «Импорт»).
- Сохранение обратной совместимости с `NameScreen.tsx` и `OverviewScreen.tsx` (все новые пропсы опциональны).

### 5.3. `src/components/promo-editor/DocScreen.tsx`
- Сбор ошибок и метрик текущего экрана из `doc` / `screen` (через `fieldIssue`).
- Передача в `ScreenHero` переключателя режима «Обычный / Конструктор» (`builder`), кнопок «Сохранить» / «Отменить», метрик и чипов ошибок.
- Унификация панели вкладок (`.pe-tab`, `.pe-tab-on`, `.pe-tab-n`) и панели управления.
- Сохранение класса `pe-builder-tree` при `builder === true`.

### 5.4. Поля и контролы (`src/components/promo-editor/`)
- `fields/ObjectField.tsx`: оформление групп верхнего уровня `.pe-grp` / `.pe-grp-summary` и вложенных объектов по прототипу.
- `fields/ArrayField.tsx`, `fields/ScalarField.tsx`, `fields/SegmentField.tsx`: приведение карточек (`.pe-f`, `.pe-cond-card`, `.pe-item`), бейджей (`.pe-badge`, `.pe-mini-pill`), чипов и кнопок действий к стилям прототипа в светлой и тёмной (`html.dark`) темах.
- `CollapseControls.tsx`: компактные кнопки сворачивания/разворачивания в стиле `.pe-hero`.

### 5.5. Стили (`src/app/globals.css`)
- Добавление/актуализация CSS-переменных и классов из `promo-progress-redesign-sidebar-preview.html` (`.pe-hero`, `.pe-hero-icon`, `.mode-toggle-btn`, `.pe-status-metrics`, `.pe-stat-badge`, `.pe-error-chip`, `.pe-grp`, `.pe-f`, `.pe-cond-card`, `.pe-mini-pill` и др.) с полной поддержкой `html:not(.dark)` и `.dark .pe-root`.
- Отсутствие регрессий для `ParamsScreen`, `OverviewScreen`, `NameScreen`, `SaveScreen`, `NavRail`.

---

## 6. Validation & Error Handling

- **Валидация документа**: `fieldIssue` + `jsonSchema.ts`; ошибки отображаются локально в полях и агрегируются в `.pe-status-metrics` / `.pe-error-chip` в `ScreenHero`.
- **Квоты и лимиты `screenViews`**: без изменений (`layoutLimits.ts`, `layoutSchema.ts`). Ошибки квот в конструкторе выводятся в UI через `useScreenViewStore`.
- **Граничные случаи**:
  - Пустой экран: empty-state с «Добавить поле» и «Импортировать JSON».
  - Скалярный корень экрана: `ScalarField` без вкладок.
  - Отсутствие ошибок: позитивный бейдж `.pe-stat-ok`, чипы ошибок не выводятся.

---

## 7. Security Specification

- **XSS**: весь вывод пользовательских данных и текстов ошибок только через JSX-экранирование React.
- **API и валидация**: сохраняются whitelist `LAYOUT_SCOPES`, проверка числового `id` и Zod `strictObject` с лимитом `SCREENS_PAYLOAD_MAX_BYTES`.

---

## 8. Testing Specification

1. **Юнит-тесты**: `npm test` (все тесты `src/lib/promoEditor/__tests__/` проходят без регрессий; новая логика подсчёта метрик/ошибок экрана покрыта unit-тестами).
2. **Типизация, сборка и линт**: `npx tsc --noEmit`, `npm run build`, `npm run lint` — без ошибок.
3. **Функциональное и визуальное тестирование**:
   - Светлая и тёмная (`html.dark`) темы соответствуют прототипу `promo-progress-redesign-sidebar-preview.html`.
   - Переключение «Обычный» <-> «Конструктор» сохраняет данные, переключает `SCREEN_TABS`, `SegmentField`, `pe-builder-tree`.
   - Кнопки «Сохранить» и «Отменить» в Hero `DocScreen` синхронны с глобальной шапкой `PromoEditor`.
   - Клик по `.pe-error-chip` раскрывает группу и фокусирует поле с ошибкой.
   - Нет регрессий на `ParamsScreen`, `OverviewScreen`, `NameScreen`, адаптивность `< 1024px` и `>= 1024px`.

