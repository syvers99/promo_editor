# Implementation Plan: Редизайн экрана «Параметры промоакции» (`ParamsScreen`) с загрузкой из шаблона и JSON

**Статус:** Выполнено (`TASK-01`–`TASK-11`)  
**Источники:**
- `` (архитектура интерфейса, `layoutEditMode`, карточки `.pe-field`, стили, светлая/тёмная темы)
- `` (`FR-006`–`FR-014`, `BRL-001`–`BRL-005`: загрузка из шаблона, импорт JSON, ранняя проверка дат, подтверждение перезаписи, `Undo`)
- ``

---

## 1. Зафиксированные границы и решения

1. **Состав полей (`PromoParams`):** строго **17 существующих полей** (`PARAM_META`, `PROMO_GROUPS`). Поле `settings` (18-е поле БД) является JSON-документом редактора и при загрузке параметров из шаблона или JSON **не изменяется** (`BRL-001`, `FR-012`).
2. **Сетка:** 2 колонки (`repeat(2, minmax(0, 1fr))`) на десктопе и 1 колонка на экранах `< 720px` (согласно `promo-params-technical-design.md`).
3. **`ScreenHero.tsx`:** остаётся **без изменений**; кнопки «Загрузить из промоакции» и «Загрузить JSON» размещаются в тулбаре `ParamsScreen`.
4. **Серверные API и БД:** не изменяются; используется существующий `GET /api/promotions` и маппер `promotionToState`.

---

## 2. Поэтапный план задач

### Фаза 1. Чистое ядро: макет, фильтрация и импорт/валидация параметров (без UI-зависимостей)

#### [x] TASK-01 — Удаление пустого пользовательского раздела в `layoutView.ts`
- **Файл:** `src/lib/promoEditor/layoutView.ts`
- **Изменения:**
  - Убедиться в экспорте `isCustomSection(id: string): boolean`.
  - Добавить чистую функцию `removeSection(list: readonly LayoutSection[], id: string): LayoutSection[]`, которая удаляет раздел только при условии `isCustomSection(id) && sec.keys.length === 0`; в остальных случаях возвращает `list` без изменений.
- **Зависимости:** нет.
- **Критерии приёмки:** системные и непустые `custom-` секции не удаляются; пустая `custom-` секция удаляется корректно.

#### [x] TASK-02 — Хелпер поиска и фильтрации секций/полей `paramsFilter.ts`
- **Файл:** `src/lib/promoEditor/paramsFilter.ts` *(новый)*
- **Изменения:**
  - Экспортировать `filterPromoSections(sections, options)` с регистронезависимым поиском по `label`, `key`, `hint` и `section.title`.
  - При совпадении `section.title` показывать все поля этой секции.
  - Скрывать пустые секции, если `showEmptySections === false` и `layoutEditMode === false` (в `layoutEditMode === true` пустые секции всегда отображаются).
- **Зависимости:** нет.
- **Критерии приёмки:** корректная фильтрация по всем 4 источникам текста; видимость пустых секций соответствует `showEmptySections` и `layoutEditMode`.

#### [x] TASK-03 — Чистый модуль валидации, импорта JSON и проверки диапазона дат `paramsImport.ts`
- **Файл:** `src/lib/promoEditor/paramsImport.ts` *(новый)*
- **Опора на существующий код:** `PARAM_META` (`fieldMeta.ts`), `emptyParams` / `toLocalInput` (`payload.ts`), ограничения `promotionCreateSchema` (`promotionSchema.ts`).
- **Изменения:**
  - `validateDateRanges(params: PromoParams): Partial<Record<keyof PromoParams, string>>` (`BRL-004`):
    - если заполнены `start_datetime` и `end_datetime` и `end < start` → ошибка на `end_datetime` («Дата окончания не может быть раньше даты начала»);
    - если заполнены `join_start_datetime` и `join_end_datetime` и `join_end < join_start` → ошибка на `join_end_datetime` («Дата окончания приёма заявок не может быть раньше даты начала приёма заявок»).
  - `parseAndValidateParamsJson(rawText: string): { ok: true; params: PromoParams } | { ok: false; error: string }` (`BRL-002`, `BRL-003`, `BRL-005`):
    - парсинг JSON, проверка, что корень — plain object (не массив, не `null`, не примитив);
    - валидация известных ключей `PromoParams`: строковые поля (тип `string`, длина ≤ `PARAM_META[key].max` при наличии), числовые строковые поля (`priority`, `duration`, `version` — целое число или числовая строка), булевые (`active`, `auto_consent` — `boolean`), датовые (`start_datetime`, `end_datetime`, `join_start_datetime`, `join_end_datetime` — валидная ISO-дата или `YYYY-MM-DDTHH:mm`, приводится через `toLocalInput`);
    - значения `null` / отсутствующие ключи для необязательных полей очищаются (`''`), для булевых полей сбрасываются в `false` (`BRL-002`, `ASM-001`);
    - проверка диапазонов дат `validateDateRanges(nextParams)` — при нарушении импорт блокируется с понятным сообщением на русском.
  - `hasUnsavedParamChanges(current: PromoParams, baseline: PromoParams): boolean` — проверка наличия несохранённых изменений перед перезаписью (`FR-013`).
- **Зависимости:** нет.
- **Критерии приёмки:** синтаксическая ошибка, неверный тип, превышение `max` или `end < start` блокируют импорт; валидный частичный JSON заполняет известные поля и очищает остальные.

#### [x] TASK-04 — Unit-тесты чистого ядра
- **Файл:** `src/lib/promoEditor/__tests__/paramsRedesign.test.ts` *(новый)*
- **Покрытие:**
  - `PROMO_GROUPS` + `PARAM_META`: ровно 17 уникальных ключей `PromoParams`.
  - `removeSection`: удаление пустой `custom-`, отказ для системной и непустой секций.
  - `filterPromoSections`: поиск по `label`, `key`, `hint`, `section.title`, регистронезависимость, `showEmptySections`, `layoutEditMode`.
  - `parseAndValidateParamsJson` и `validateDateRanges`: валидный полный/частичный JSON, очистка отсутствующих полей, ошибки синтаксиса/типа/длины/даты.
- **Зависимости:** `TASK-01`, `TASK-02`, `TASK-03`.

---

### Фаза 2. Состояние редактора, хук макета и стили

#### [x] TASK-05 — Поддержка массовой замены параметров с `Undo` в `state.ts`
- **Файл:** `src/components/promo-editor/state.ts`
- **Изменения:**
  - Добавить в `EditorAction` действие `{ t: 'setParams'; params: PromoParams }`.
  - В `editorReducer`: при `case 'setParams'` возвращать `{ ...state, ...withUndo(state), params: a.params }` (сохраняет снимок в `past`, очищает `future`, не изменяет `screens` / `doc`).
- **Зависимости:** нет.
- **Критерии приёмки:** после загрузки из шаблона или JSON кнопка «Отменить» (`Undo`) в шапке редактора откатывает все 17 параметров к предыдущему состоянию.

#### [x] TASK-06 — Поддержка `removeSection` в `useParamsLayout.ts`
- **Файл:** `src/components/promo-editor/useParamsLayout.ts`
- **Изменения:**
  - Добавить `removeSection: (id: string) => void` в `ParamsLayoutApi` (вызывает `removeSection(layoutRef.current, id)` и `commit(next)`).
  - Реэкспортировать `isCustomSection`.
- **Зависимости:** `TASK-01`.

#### [x] TASK-07 — CSS-стили редизайна `ParamsScreen` (светлая и тёмная темы)
- **Файл:** `src/app/globals.css`
- **Изменения:**
  - Стили `.pe-params-toolbar`, `.pe-field`, `.pe-field::before`, `.pe-switch`, `.pe-hint` (показ по `:focus-within` и `.pe-layout-edit-on`), `.pe-char-count` / `.over`, `.pe-empty-section`, `.pe-req-tag`.
  - Стили для модальных окон выбора шаблона и импорта JSON (`.pe-template-list`, `.pe-json-import-box`, блок ошибки).
  - Адаптив `2 → 1` колонка на `@media (max-width: 720px)` и контрастные токены для `html.dark`.
- **Зависимости:** нет (выполняется параллельно с Фазой 1).

---

### Фаза 3. UI-компоненты и интеграция экранов

#### [x] TASK-08 — Модальное окно загрузки параметров из существующей промоакции `ParamsTemplateModal.tsx`
- **Файл:** `src/components/promo-editor/ParamsTemplateModal.tsx` *(новый)*
- **Изменения:**
  - При открытии запрашивать `GET /api/promotions` (`Promotion[]`).
  - Поиск по названию/типу/каналу; состояния загрузки, ошибки сети с повтором, пустого списка.
  - Маппинг выбранной промоакции через `promotionToState(promotion).params` (без изменения `settings` / `screens`).
- **Зависимости:** `TASK-07`.

#### [x] TASK-09 — Модальное окно ручного импорта JSON `ParamsJsonImportModal.tsx`
- **Файл:** `src/components/promo-editor/ParamsJsonImportModal.tsx` *(новый)*
- **Изменения:**
  - Поле ввода JSON-текста + выбор локального `.json`-файла (`<input type="file" accept=".json,application/json">`).
  - Валидация через `parseAndValidateParamsJson(rawText)`; при ошибке — показ сообщения в модалке без закрытия и без изменения формы.
- **Зависимости:** `TASK-03`, `TASK-07`.

#### [x] TASK-10 — Редизайн `ParamsScreen.tsx` и интеграция с `PromoEditor.tsx`
- **Файлы:**
  - `src/components/promo-editor/ParamsScreen.tsx`
  - `src/components/promo-editor/PromoEditor.tsx`
- **Изменения:**
  - **Тулбар:** поиск, «Пустые разделы» (`showEmptySections`), «Настройка вида» (`layoutEditMode`), «Развернуть все» / «Свернуть все», «Загрузить из промоакции», «Загрузить JSON», и (в `layoutEditMode`) «+ Раздел» и «Сбросить вид» через `ConfirmModal`.
  - **Карточки и валидация:** 17 полей `.pe-field`, 5 обязательных (`*` + `.pe-req-tag`), `.pe-switch` для `active` и `auto_consent`, счётчик `len/max`, серверные ошибки + ранняя валидация дат (`validateDateRanges`).
  - **Режим `layoutEditMode`:** drag-and-drop (при пустом поиске), `✎` для заголовка секции, названия поля и подсказки (`order.renameHint`), удаление пустого `custom-` раздела (`order.removeSection`).
  - **Подтверждение и `Undo`:** при `hasUnsavedParamChanges` перед применением шаблона/JSON показывать `ConfirmModal`; применять через `dispatch({ t: 'setParams', params })`.
  - **Навигация (`gotoParamField`):** сохранить якоря `id="param-${key}"` / `data-param-key` и авто-раскрытие свёрнутой секции.
- **Зависимости:** `TASK-02`, `TASK-03`, `TASK-05`, `TASK-06`, `TASK-07`, `TASK-08`, `TASK-09`.

---

### Фаза 4. Верификация и приёмка

#### [x] TASK-11 — Автопроверки и ручной чек-лист
- **Команды:** `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.
- **Ручной чек-лист:**
  1. Рабочий режим vs `layoutEditMode` (грипы, `✎`, редактирование `hint`, добавление и удаление пустого `custom-` раздела).
  2. Поиск, «Свернуть/Развернуть все», «Сбросить вид» через `ConfirmModal`.
  3. Счётчики `len/max`, `.pe-switch`, ранняя ошибка для `end_datetime < start_datetime` и `join_end_datetime < join_start_datetime`.
  4. Переход `gotoParamField` с раскрытием свёрнутой секции.
  5. Загрузка из существующей промоакции (`settings` не меняется) и импорт JSON (полный/частичный, очистка отсутствующих полей, блокировка при ошибках).
  6. Подтверждение перезаписи при несохранённых изменениях и откат одним нажатием «Отменить» (`Undo`).
  7. Светлая и тёмная (`html.dark`) темы, адаптив `2 → 1` колонка (`< 720px`).
- **Зависимости:** `TASK-10`.

---

## 3. Инструкция для AI Coding Agent

1. **Порядок выполнения и параллелизм:**
   - Параллельно выполни **TASK-01**, **TASK-02**, **TASK-03**, **TASK-05**, **TASK-07**.
   - Далее выполни **TASK-04** и **TASK-06**, прогони **Checkpoint 1** (`npm test` и `npm run typecheck`).
   - Затем выполни **TASK-08**, **TASK-09** и интегрируй в **TASK-10**.
   - Заверши задачей **TASK-11** (**Checkpoint 2**: `npm run typecheck && npm run lint && npm test && npm run build`).
2. **Инварианты:**
   - Не изменяй состав 17 полей `PromoParams`, серверные API, схему БД и `ScreenHero.tsx`.
   - Не изменяй `screens` / `doc` (`settings`) при загрузке параметров из шаблона или JSON.
   - Используй существующие `ConfirmModal.tsx`, `promotionToState` (`payload.ts`) и `withUndo` (`state.ts`).
   - Сохрани якоря `id="param-${key}"` / `data-param-key` для `gotoParamField`.
   - Все тексты UI и ошибок — на русском языке, с поддержкой светлой и тёмной (`html.dark`) тем.

