# Implementation Plan: Страница «Обзор документа» (`OverviewScreen`)

## 1. Обзор и последовательность выполнения

### 1.1. Цели реализации
Перевести редактор промоакций (`promo-editor`) на модель документа с явным списком экранов `screens: DocumentScreenState[]` как единым источником истины, обеспечить независимое хранение структуры экранов и заголовков в SQLite (`promotion_documents`), а также реализовать полноценный пользовательский цикл работы с экранами на странице «Обзор документа» (создание, переименование, сортировка, удаление, редактирование/форматирование/импорт JSON, защита от невалидного JSON и конфликтов корневых ключей).

### 1.2. Порядок этапов и параллельность
```text
[Этап 1: Сервер (БД + API)]           [Этап 2: Доменное ядро]
  TASK-01 (dbCore + seed-db) ──┐         TASK-03 (types + DocumentScreensService + compileDocument)
                               │           │
                               ▼           ▼
                             TASK-02 (promotionSchema + API)     TASK-04 (SessionInitializer + draft v4)
                                           │                       │
                                           └───────────┬───────────┘
                                                       ▼
                                           [Этап 3: Состояние и оркестрация]
                                             TASK-05 (state.ts на screens[])
                                                       │
                                       ┌───────────────┼───────────────┐
                                       ▼               ▼               ▼
                                   TASK-06          TASK-07         TASK-08
                               (PromoEditor +     (NavRail)    (ScreenImportModal +
                                SaveScreen)                      JsonErrorModal)
                                                       │               │
                                                       └───────┬───────┘
                                                               ▼
                                                           TASK-09
                                                 (OverviewScreen + globals.css)
                                                               │
                                                               ▼
                                           [Этап 5: Тестирование и приёмка]
                                             TASK-10 (TD-T01..TD-T11 + AC-1..AC-10)
```

- **Параллельная группа A (старт):** `TASK-01` и `TASK-03` полностью независимы.
- **Параллельная группа B (после `TASK-03`):** `TASK-02` (при завершённой `TASK-01`) и `TASK-04` могут выполняться параллельно.
- **Параллельная группа C (UI-слой после `TASK-05`):** `TASK-06`, `TASK-07`, `TASK-08` могут выполняться параллельно; `TASK-09` может стартовать сразу после `TASK-05` и `TASK-08`.

### 1.3. Контрольные точки (Checkpoints)
- **CP-1 (после Этапа 1 и 2):** Таблица `promotion_documents` создана и синхронизирована с сидером, API принимает/отдаёт `document`, доменное ядро `compileDocument` и `draft v4` покрыты unit-тестами (`npm test` зелёный).
- **CP-2 (после Этапа 3):** `EditorState` работает поверх `screens[]`, не ломая существующие экраны (`DocScreen`, `NameScreen`, `JsonPanel`), `PromoEditor` инициализирует все 4 режима (`?new=blank`, `?new=doc`, `?template=`, `?id=`) и сохраняет `document` в БД.
- **CP-3 (после Этапа 4):** `OverviewScreen`, `NavRail`, `ScreenImportModal` и `JsonErrorModal` полностью соответствуют UX/UI-спецификации; `npm run typecheck`, `npm run lint` и `npm run build` проходят без ошибок.
- **CP-4 (после Этапа 5):** Все тесты `TD-T01`–`TD-T11` проходят, проверены все сценарии `AC-1`–`AC-10`.

---

## 2. Декомпозиция задач

### TASK-01: Таблица `promotion_documents` и транзакционные операции в БД — ✅ Выполнено
- **Цель:** Обеспечить хранение структуры экранов промоакции в SQLite с сохранением обратной совместимости для существующих записей и частичных `PATCH`-запросов.
- **Подробное описание:**
  1. Добавить в `dbCore.ts` DDL таблицы `promotion_documents` (`promotion_id INTEGER PRIMARY KEY REFERENCES promotions(id) ON DELETE CASCADE`, `document_json TEXT NOT NULL`, `updated_at TEXT NOT NULL`).
  2. Синхронизировать тот же DDL в `scripts/seed-db.mjs` (для прохождения `dbSeed.test.ts`).
  3. Расширить `Promotion` / DTO в `src/types.ts` и `dbCore.ts` опциональным полем `document: PromotionDocumentPayload | null` (для `getPromotion`, `createPromotion`, `updatePromotion`; в `listPromotions` поле `document` не возвращать для экономии трафика).
  4. В `createPromotion` и `updatePromotion` выполнять запись в `promotions` и `UPSERT` в `promotion_documents` в рамках одной SQLite-транзакции (`db.transaction(...)`).
  5. Критично: если в `updatePromotion` поле `document` не передано (`undefined`), существующая строка в `promotion_documents` не должна изменяться или удаляться (защита быстрого переключения `active` из `PromotionsTable`).
  6. При отсутствии строки в `promotion_documents` `getPromotion(id)` возвращает `document: null`.
- **Исходные требования и спецификации:** `technical-design-overview.md` (разделы 1, 2.1, 2.2), `solution-architecture-overview.md` (раздел 2.2), `FR-025`.
- **Файлы и модули:**
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/lib/dbCore.ts`
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/scripts/seed-db.mjs`
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/types.ts`
- **Зависимости:** Нет.
- **Ожидаемый результат:** Транзакционное создание, чтение, обновление и каскадное удаление `promotion_documents` в `dbCore.ts` при полной синхронизации со схемой в `scripts/seed-db.mjs`.
- **Definition of Done:**
  - Таблица `promotion_documents` создаётся при инициализации БД и в сидере.
  - `getPromotion` возвращает `document` (или `null` для legacy-записей).
  - Частичный `updatePromotion(id, { active })` не затрагивает `promotion_documents`.
  - Удаление промоакции каскадно удаляет строку из `promotion_documents`.
- **Требования к тестированию:** Расширить `C:/Users/OLEG/JSONtor/Editor/src/lib/promoEditor/__tests__/db.test.ts` (проверка `createPromotion` с `document`, `getPromotion`, `updatePromotion` с `document` и без `document`, `deletePromotion` cascade) и прогнать `dbSeed.test.ts`.
- **Ограничения:** Не использовать `server-only` внутри `dbCore.ts`; не менять сигнатуру `listPromotions` так, чтобы сломать `PromotionsTable.tsx`.

---

### TASK-02: Zod-валидация и обновление API `/api/promotions` — ✅ Выполнено
- **Цель:** Обеспечить строгую серверную валидацию структуры `document` и её консистентности с `settings` на эндпоинтах создания и обновления промоакции.
- **Подробное описание:**
  1. В `promotionSchema.ts` добавить `promotionDocumentScreenSchema` и `promotionDocumentSchema` (v1):
     - `version: z.literal(1)`;
     - `screens: z.array(promotionDocumentScreenSchema)`:
       - `screenId`: непустая строка, соответствующая `/^[\w-]{1,64}$/` (`SAFE_ID`);
       - `title`: обрезанная непустая строка длиной 1–50 символов;
       - `content`: строго JSON-объект (`Record<string, unknown>`, не массив, не примитив) или `null`.
  2. Добавить `superRefine` на `promotionDocumentSchema`:
     - уникальность `title` (case-sensitive);
     - уникальность `screenId`;
     - уникальность корневых ключей между всеми непустыми `content` экранов (`RULE-012`).
  3. Добавить проверку консистентности в `promotionCreateSchema` и `promotionUpdateSchema`:
     - если `document` передан, то `settings` (если также передан, или при создании) должен быть эквивалентен `JSON.stringify(compileDocument(document.screens))` (глубокое сравнение распарсенного `settings` с результатом `compileDocument`).
  4. В `POST /api/promotions` и `PATCH /api/promotions/[id]` передавать `parsed.data.document` в `createPromotion` / `updatePromotion`.
- **Исходные требования и спецификации:** `technical-design-overview.md` (раздел 2.2), `functional-requirements-overview.md` (`RULE-002`, `RULE-004`, `RULE-006`, `RULE-012`, `FR-025`), `AC-10`.
- **Файлы и модули:**
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/lib/promotionSchema.ts`
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/app/api/promotions/route.ts`
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/app/api/promotions/[id]/route.ts`
- **Зависимости:** `TASK-01`, `TASK-03` (использует `compileDocument`).
- **Ожидаемый результат:** Эндпоинты `/api/promotions` и `/api/promotions/[id]` валидируют `document`, отклоняют неконсистентный `settings`, дубликаты заголовков и конфликты корневых ключей с HTTP 400.
- **Definition of Done:**
  - `POST` и `PATCH` возвращают `400` при невалидном `document`, массиве в `content`, дубликате `title`, конфликте корневых ключей или расхождении `settings` и `compileDocument(document.screens)`.
  - `PATCH` с `{ active: false }` без `document` и `settings` продолжает возвращать `200 OK`.
- **Требования к тестированию:** Unit-тесты для `promotionCreateSchema` / `promotionUpdateSchema` (позитивные и негативные кейсы `document`, частичный `PATCH`).
- **Ограничения:** Не нарушать существующий формат ответа `{ error, fields }` функции `toPromotionFieldErrors`.

---

### TASK-03: Доменное ядро `promoEditor`: типы, сервис экранов и `compileDocument` — ✅ Выполнено
- **Цель:** Инкапсулировать чистую бизнес-логику управления экранами, валидации JSON-фрагментов и сборки итогового JSON-документа в тестируемых модулях без зависимостей от React/DOM.
- **Подробное описание:**
  1. В `src/lib/promoEditor/types.ts` определить типы `DocumentScreenState` (`screenId`, `title`, `content: JsonObject | null`) и `PromotionDocumentPayload` (`version: 1`, `screens: DocumentScreenState[]`).
  2. Создать модуль `src/lib/promoEditor/documentScreens.ts` (чистые функции):
     - `generateScreenId(existingIds)` — уникальный ID, совместимый с `SAFE_ID` (`/^[\\w-]{1,64}$/`);
     - `generateUniqueScreenTitle(screens)` — `Экран`, затем `Экран 2`, `Экран 3`, ... без коллизий;
     - `addEmptyScreen(screens)` — добавление пустого экрана в конец списка;
     - `validateScreenTitle(title, screens, currentScreenId)` — проверка: непустой после `trim()`, длина ≤ 50, уникальность `case-sensitive`;
     - `renameScreen(screens, screenId, newTitle)` — переименование с валидацией;
     - `reorderScreens(screens, fromIndex, toIndex)` — перемещение экрана;
     - `removeScreen(screens, screenId)` — удаление любого экрана (вплоть до `[]`);
     - `validateScreenJsonText(rawText)` — пустая строка → `{ ok: true, content: null }`; валидный JSON-объект `{...}` → `{ ok: true, content }`; синтаксическая ошибка или не-объект (массив, примитив, `null`) → `{ ok: false, error }`;
     - `formatScreenJsonText(rawText)` — форматирование с отступом 2 пробела, если валидно;
     - `compileDocument(screens)` — возвращает `{ doc: JsonObject, conflicts: RootKeyConflict[] }` (объединение всех непустых `content` в порядке `screens`, фиксация конфликтующих корневых ключей с указанием конфликтующих экранов).
- **Исходные требования и спецификации:** `domain-model-overview.md`, `technical-design-overview.md` (раздел 3.1), `functional-requirements-overview.md` (`FR-001`–`FR-024`, `RULE-001`–`RULE-012`).
- **Файлы и модули:**
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/lib/promoEditor/types.ts`
  - Создать: `C:/Users/OLEG/JSONtor/Editor/src/lib/promoEditor/documentScreens.ts`
- **Зависимости:** Нет.
- **Ожидаемый результат:** Полный набор чистых, детерминированных функций для работы с `DocumentScreenState[]` и сборки `doc`.
- **Definition of Done:**
  - Все функции чистые, не мутируют входные массивы/объекты.
  - `generateScreenId` гарантирует формат `SAFE_ID`.
  - `compileDocument` детерминированно собирает объект и корректно выявляет все конфликты корневых ключей.
- **Требования к тестированию:** Создать unit-тесты `TD-T01`–`TD-T06` в `src/lib/promoEditor/__tests__/documentScreens.test.ts` (автоименование, валидация заголовка 50 символов и уникальности, `validateScreenJsonText`, `compileDocument` с пустыми экранами и конфликтами ключей, удаление до `[]`).
- **Ограничения:** Никаких импортов React, DOM, `window` или `server-only`.

---

### TASK-04: `SessionInitializer` и обновление черновика `localStorage` до `v4` — ✅ Выполнено
- **Цель:** Обеспечить корректную инициализацию `screens[]` и `baselineScreens[]` для всех 4 режимов входа в редактор и сохранность несохранённой структуры экранов при обновлении страницы.
- **Подробное описание:**
  1. Создать модуль `src/lib/promoEditor/sessionInit.ts` (`initializeEditorSession`):
     - `?new=blank`: `screens` из `blankDoc()` с человекочитаемыми заголовками из `BLANK_META` (каждый ключ — отдельный экран).
     - `?new=doc`: ровно 2 пустых экрана: «Настройки» (`content: null`) и «Базовый экран» (`content: null`), `baselineScreens` соответствует стартовому состоянию (`FR-005`).
     - `?template=...`: разбиение верхнеуровневых элементов шаблона на отдельные экраны с безымянными заголовками `Экран 1`, `Экран 2`, ... (`FR-004`).
     - `?id=...` (существующая промоакция): если `promotion.document` присутствует — восстановление из `promotion.document.screens`; если `promotion.document === null` (legacy-запись) — fallback-генерация экранов из `settings` через `screenList` с присвоением стабильных `screenId` (`FR-002`).
  2. Обновить `C:/Users/OLEG/JSONtor/Editor/src/lib/promoEditor/draft.ts` на ключ/версию `v4`:
     - сохранять `screens`, `baselineScreens`, `meta`, `params`, `mode`, `id`, `blank`;
     - старые черновики `v1`–`v3` безопасно игнорировать (не падать при чтении);
     - в `diff` / определении наличия несохранённых изменений учитывать изменения в `screens` (порядок, заголовки, состав, содержимое) относительно `baselineScreens`.
- **Исходные требования и спецификации:** `technical-design-overview.md` (раздел 3.2), `functional-requirements-overview.md` (`FR-002`–`FR-005`, `RULE-008`, `RULE-011`).
- **Файлы и модули:**
  - Создать: `C:/Users/OLEG/JSONtor/Editor/src/lib/promoEditor/sessionInit.ts`
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/lib/promoEditor/draft.ts`
- **Зависимости:** `TASK-03`.
- **Ожидаемый результат:** Детерминированная инициализация сессии для всех 4 режимов и надёжная персистенция черновика в формате `v4`.
- **Definition of Done:**
  - `?new=doc` создаёт 2 пустых экрана «Настройки» и «Базовый экран».
  - `?template=...` создаёт экраны `Экран 1`, `Экран 2`, ... по верхнеуровневым ключам.
  - Legacy-промоакция с `document: null` открывается без ошибок через fallback.
  - Черновик `v4` сохраняет и восстанавливает `screens[]`, игнорируя `v1`–`v3`.
- **Требования к тестированию:** Тесты `TD-T07`, `TD-T08` в `draft.test.ts` и `sessionInit.test.ts`.
- **Ограничения:** Не использовать `window` напрямую без `typeof window === 'undefined'` гардов (совместимость с Node test runner).

---

### TASK-05: Перевод `EditorState` (`state.ts`) на единый источник истины `screens[]` — ✅ Выполнено
- **Цель:** Заменить плоский `doc` на `screens: DocumentScreenState[]` и `baselineScreens: DocumentScreenState[]` в состоянии редактора, сохранив совместимость с дочерними экранами.
- **Подробное описание:**
  1. Обновить `EditorState` в `src/components/promo-editor/state.ts`:
     - заменить `doc` / `baseDoc` на `screens: DocumentScreenState[]` и `baselineScreens: DocumentScreenState[]` (ADR-02);
     - хранить `views` (настройки вида полей) в привязке к стабильному `screenId` (ADR-03), чтобы переименование и перестановка экранов не теряли кастомные виды;
     - добавить экшены редьюсера: `addScreen`, `renameScreen`, `reorderScreens`, `removeScreen`, `setScreenContent` (для обновления JSON конкретного экрана и импорта);
     - адаптировать существующие экшены мутации значений (`set`, `del`, `renameKey`, `addKey` и др.) так, чтобы они обновляли `content` целевого экрана по пути/активному `screenId`;
     - поддерживать undo/redo для всех операций над `screens`.
  2. Предоставить чистые селекторы / производные геттеры:
     - `selectCompiledDocument(state)` → `{ doc, conflicts }` (через `compileDocument(state.screens)`);
     - `selectScreenContent(state, screenId)` → `JsonObject | null`;
     - `selectChangedScreenIds(state)` → множество `screenId`, отличающихся от `baselineScreens`;
     - `selectIsDirty(state)` → `true` при изменении `screens`, `params` или `meta` относительно baseline (`RULE-011`).
- **Исходные требования и спецификации:** `solution-architecture-overview.md` (ADR-02, ADR-03), `technical-design-overview.md` (раздел 4.1), `functional-requirements-overview.md` (`RULE-010`, `RULE-011`).
- **Файлы и модули:**
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/components/promo-editor/state.ts`
- **Зависимости:** `TASK-03`, `TASK-04`.
- **Ожидаемый результат:** Редьюсер `state.ts` управляет `screens[]` как единым источником истины, поддерживает undo/redo и предоставляет совместимые селекторы для `DocScreen`, `NameScreen`, `JsonPanel`.
- **Definition of Done:**
  - Все операции над экранами (добавление, переименование, сортировка, удаление, правка JSON) отражаются в `screens[]` и поддерживают undo/redo.
  - Привязка `views` сохраняется при переименовании и перестановке экрана.
  - Селектор `selectCompiledDocument` возвращает актуальный `doc` и список конфликтов.
- **Требования к тестированию:** Unit-тесты редьюсера `state.ts` (`TD-T09`: мутации экранов, undo/redo, сохранение `views` при переименовании/перестановке).
- **Ограничения:** Не ломать публичные типы `ScreenId` (`PARAMS`, `OVERVIEW`, `screenId`) и формат URL-навигации.

---

### TASK-06: Интеграция в `PromoEditor.tsx` и `SaveScreen.tsx` — ✅ Выполнено
- **Цель:** Связать новое состояние `screens[]`, инициализацию сессии, черновики `v4`, сохранение `document` на сервер и защитные блокировки при ошибках.
- **Подробное описание:**
  1. В `PromoEditor.tsx`:
     - использовать `initializeEditorSession` для всех 4 режимов входа (`?new=blank`, `?new=doc`, `?template=`, `?id=`);
     - подключить `draft v4`;
     - отслеживать невалидный JSON активного раскрытого экрана на «Обзоре документа», чтобы при попытке переключения на другой экран через `NavRail` или нажатия «Сохранить» показывать `JsonErrorModal` (`AC-8`, `RULE-009`);
     - при наличии конфликтов корневых ключей (`compileDocument(state.screens).conflicts.length > 0`) блокировать сохранение с понятным сообщением (`RULE-012`, `AC-10`);
     - при сохранении (`POST /api/promotions` или `PATCH /api/promotions/[id]`) формировать `settings: JSON.stringify(compiled.doc)` и `document: { version: 1, screens: state.screens }`;
     - после успешного сохранения обновлять `baselineScreens` и очищать черновик.
  2. В `SaveScreen.tsx`:
     - убедиться, что тело запроса и длина `settings` формируются из `compiled.doc`, а ошибки валидации `document` (если придут от сервера) корректно отображаются пользователю.
- **Исходные требования и спецификации:** `technical-design-overview.md` (раздел 4.2), `functional-requirements-overview.md` (`FR-025`, `RULE-009`, `RULE-011`, `RULE-012`), `AC-8`, `AC-10`.
- **Файлы и модули:**
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/components/promo-editor/PromoEditor.tsx`
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/components/promo-editor/SaveScreen.tsx`
- **Зависимости:** `TASK-02`, `TASK-04`, `TASK-05`.
- **Ожидаемый результат:** Полный сквозной поток от открытия редактора до сохранения `settings` + `document` в БД с защитой от невалидного JSON и конфликтов ключей.
- **Definition of Done:**
  - Создание и редактирование промоакции сохраняет и `settings`, и `document`.
  - Попытка уйти с экрана или сохранить при невалидном JSON в раскрытом экране блокируется `JsonErrorModal`.
  - Попытка сохранить при конфликте корневых ключей блокируется с указанием конфликтующих ключей.
- **Требования к тестированию:** Проверка через `npm run typecheck` и сценарное тестирование всех 4 режимов входа и сохранения.
- **Ограничения:** Не менять существующие query-параметры (`id`, `template`, `new=blank`, `new=doc`, `screen`, `panel`, `tab`).

---

### TASK-07: Синхронизация `NavRail.tsx` с `screens[]` — ✅ Выполнено
- **Цель:** Отображать в левой навигационной панели актуальный список всех экранов документа (включая пустые) в пользовательском порядке и с пользовательскими заголовками.
- **Подробное описание:**
  1. Обновить пропсы `NavRail.tsx`: вместо вывода экранов через `screenList(doc, ...)` принимать `screens: DocumentScreenState[]`.
  2. Для каждого элемента `screens` рендерить пункт меню с `id: sc.screenId`, `label: sc.title` (сохраняя порядок массива `screens`).
  3. Для пустых экранов (`sc.content === null`) отображать соответствующий подзаголовок (например, «Пустой экран») и корректную иконку.
  4. Сохранить отображение бейджей ошибок и точки изменений (`changedScreens` по `screenId`).
  5. Учесть блокировку перехода из `PromoEditor` при невалидном JSON на «Обзоре документа» (`onGoto` перехватывается оркестратором).
- **Исходные требования и спецификации:** `functional-requirements-overview.md` (`FR-023`, `FR-024`), `ux-ui-spec-overview-screen.md` (раздел 2.4), `AC-1`, `AC-2`, `AC-3`, `AC-4`, `AC-5`.
- **Файлы и модули:**
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/components/promo-editor/NavRail.tsx`
- **Зависимости:** `TASK-05`.
- **Ожидаемый результат:** `NavRail` мгновенно отражает добавление, переименование, перестановку и удаление экранов, включая пустые экраны.
- **Definition of Done:**
  - Пустые экраны видны в `NavRail` под своими заголовками.
  - Порядок пунктов в `NavRail` всегда совпадает с порядком карточек на «Обзоре документа».
- **Требования к тестированию:** Проверка в составе `npm run typecheck` и визуальная/ручная проверка `AC-2`–`AC-5`.
- **Ограничения:** Сохранить существующую вёрстку `.pe-rail-col`, `.pe-railstep` и карточку объекта (`identity`).

---

### TASK-08: Доработка `ScreenImportModal.tsx` и создание `JsonErrorModal.tsx` — ✅ Выполнено
- **Цель:** Обеспечить строгий импорт JSON-объекта в экран с подтверждением замены и модальное окно блокировки при невалидном JSON.
- **Подробное описание:**
  1. Доработать `ScreenImportModal.tsx`:
     - изменить валидацию так, чтобы принимался **строго JSON-объект** (`typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)`); при массиве или примитиве выводить ошибку «Ожидается JSON-объект `{ ... }`»;
     - адаптировать текст подтверждения при замене непустого экрана (`AC-9`);
     - обновить placeholder на `{ "поле": "значение" }`.
  2. Создать `JsonErrorModal.tsx`:
     - использовать `.pe-modal-overlay`, `.pe-modal`, `useFocusTrap` и обработку `Esc` по аналогии с `ConfirmModal.tsx`;
     - отображать заголовок с иконкой ошибки (`AlertTriangle` / `XCircle`), текст ошибки синтаксиса/типа JSON и **единственную** кнопку «Вернуться к редактированию» (`Q2=A`, `AC-8`).
- **Исходные требования и спецификации:** `ux-ui-spec-overview-screen.md` (разделы 3.2, 3.3), `functional-requirements-overview.md` (`FR-015`, `FR-016`, `FR-021`, `RULE-009`), `AC-8`, `AC-9`.
- **Файлы и модули:**
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/components/promo-editor/ScreenImportModal.tsx`
  - Создать: `C:/Users/OLEG/JSONtor/Editor/src/components/promo-editor/JsonErrorModal.tsx`
- **Зависимости:** `TASK-03` (можно использовать `validateScreenJsonText` или общую логику проверки).
- **Ожидаемый результат:** Строгий импорт только JSON-объектов и готовое модальное окно блокировки `JsonErrorModal`.
- **Definition of Done:**
  - `ScreenImportModal` отклоняет JSON-массивы и примитивы.
  - `JsonErrorModal` закрывается по кнопке «Вернуться к редактированию», `Esc` или клику по оверлею и возвращает фокус к редактированию.
- **Требования к тестированию:** `npm run typecheck`, проверка сценариев `AC-8` и `AC-9`.
- **Ограничения:** Переиспользовать `useFocusTrap` и CSS-классы `.pe-modal*`; не дублировать логику подтверждения удаления из `ConfirmModal.tsx`.

---

### TASK-09: Переработка `OverviewScreen.tsx` и добавление стилей в `globals.css` — ✅ Выполнено
- **Цель:** Реализовать полноценный UI-экран «Обзор документа» в соответствии с UX/UI-спецификацией и всеми Acceptance Criteria.
- **Подробное описание:**
  1. `ScreenHero`: заголовок «Обзор документа», сводка количества экранов (и конфликтов, если есть), кнопка `+ Добавить экран` (`AC-2`).
  2. Баннер конфликта корневых ключей (`RULE-012`, `AC-10`): при наличии `conflicts` отображать `.pe-banner` с перечнем конфликтующих ключей и названий экранов.
  3. Empty State (`screens.length === 0`, `AC-5`): пустое состояние с кнопкой `+ Добавить экран`.
  4. Карточки экранов (одноколоночный список):
     - drag-and-drop перестановка строго за ручку `.pe-icon-grip` (`Q3=A`, `AC-4`), поддержка клавиатурного перемещения при необходимости;
     - заголовок экрана + inline-редактирование названия по клику/кнопке с проверкой `validateScreenTitle` (1–50 симв., уникальность), подтверждение по `Enter`/blur, отмена по `Esc` (`AC-3`);
     - статус-бейдж `пустой` (для `content === null`) или статистика ключей/узлов, индикатор изменений;
     - кнопки действий: раскрыть/свернуть, «Открыть экран» (переход к редактированию формы), «Удалить» (через `ConfirmModal`, `AC-5`).
  5. Раскрытое содержимое карточки:
     - **Для пустого экрана (`content === null`, `AC-6`):** подсказка и две кнопки — «Создать JSON вручную» (переводит в режим редактора `{}`) и «Импортировать JSON» (открывает `ScreenImportModal`);
     - **Для непустого экрана (`AC-7`):** моноширинный `textarea` с кнопкой «Форматировать», кнопкой «Импортировать JSON», счётчиком строк/символов, подсветкой ошибки `.pe-ctl-bad` и `.pe-issue` при невалидном JSON; кнопка «Открыть экран» заблокирована, пока JSON невалиден (`Q1=A`).
  6. Защита от потери невалидного JSON (`AC-8`): попытка свернуть карточку, раскрыть другую или уйти со страницы при невалидном JSON в `textarea` вызывает `JsonErrorModal` и оставляет карточку открытой.
  7. Стили в `src/app/globals.css`: добавить классы для карточек обзора, пустого состояния, ручки drag-and-drop (`.pe-icon-grip`), редактора JSON и состояний ошибок в единой дизайн-системе `.pe-*` (светлая и тёмная темы).
- **Исходные требования и спецификации:** `ux-ui-spec-overview-screen.md` (полностью), `functional-requirements-overview.md` (`FR-001`–`FR-024`), `AC-1`–`AC-10`.
- **Файлы и модули:**
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/components/promo-editor/OverviewScreen.tsx`
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/app/globals.css`
- **Зависимости:** `TASK-05`, `TASK-06`, `TASK-08`.
- **Ожидаемый результат:** Полностью функциональный экран «Обзор документа», покрывающий все UX/UI-состояния (пустой документ, пустой экран, невалидный JSON, конфликт ключей, DnD, inline-переименование, удаление, импорт).
- **Definition of Done:**
  - Реализованы все состояния и интеракции из `ux-ui-spec-overview-screen.md`.
  - Используется существующий `ConfirmModal` для удаления.
  - Нет расхождений в светлой и тёмной темах.
- **Требования к тестированию:** Проверка всех сценариев `AC-1`–`AC-10` в браузере, `npm run lint`, `npm run typecheck`, `npm run build`.
- **Ограничения:** Не создавать дубликаты `ConfirmModal` или `ScreenImportModal`; не выносить бизнес-логику валидации в JSX (использовать `documentScreens.ts`).

---

### TASK-10: Автотесты (`TD-T01`–`TD-T11`) и финальная верификация — ✅ Выполнено
- **Цель:** Гарантировать качество, отсутствие регрессий и полное выполнение всех функциональных требований и критериев приёмки.
- **Подробное описание:**
  1. Написать/обновить unit-тесты в `src/lib/promoEditor/__tests__/`:
     - `documentScreens.test.ts` (`TD-T01`–`TD-T06`): добавление, автоименование, переименование (пустое имя, > 50 симв., дубликат), перестановка, удаление до `0` экранов, `validateScreenJsonText` (объект / массив / синтаксическая ошибка), `compileDocument` (порядок, пустые экраны, конфликт корневых ключей).
     - `sessionInit.test.ts` (`TD-T07`): инициализация `?new=blank`, `?new=doc` (2 пустых экрана), `?template=...`, `?id=...` (с `document` и legacy `document: null`).
     - `draft.test.ts` (`TD-T08`): сохранение/чтение `v4`, игнорирование `v1`–`v3`.
     - `state.test.ts` (`TD-T09`): экшены `EditorState` поверх `screens[]`, undo/redo, сохранность `views` по `screenId`.
     - `db.test.ts` (`TD-T10`, `TD-T11`): CRUD `promotion_documents`, сохранение при частичном `updatePromotion({ active })`, каскадное удаление, валидация `promotionSchema` (консистентность `settings` и `document`).
  2. Выполнить полную проверку сборки и качества кода:
     - `npm test`
     - `npm run typecheck`
     - `npm run lint`
     - `npm run build`
  3. Провести ручную проверку всех Acceptance Criteria `AC-1`–`AC-10` в запущенном приложении.
- **Исходные требования и спецификации:** `technical-design-overview.md` (раздел 5), `functional-requirements-overview.md` (`AC-1`–`AC-10`).
- **Файлы и модули:**
  - Создать: `C:/Users/OLEG/JSONtor/Editor/src/lib/promoEditor/__tests__/documentScreens.test.ts`
  - Создать: `C:/Users/OLEG/JSONtor/Editor/src/lib/promoEditor/__tests__/sessionInit.test.ts`
  - Создать: `C:/Users/OLEG/JSONtor/Editor/src/lib/promoEditor/__tests__/state.test.ts`
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/lib/promoEditor/__tests__/draft.test.ts`
  - Изменить: `C:/Users/OLEG/JSONtor/Editor/src/lib/promoEditor/__tests__/db.test.ts`
- **Зависимости:** `TASK-01`–`TASK-09`.
- **Ожидаемый результат:** Зелёный прогон всех unit-тестов, TypeScript, ESLint, production build и подтверждённые `AC-1`–`AC-10`.
- **Definition of Done:**
  - `npm test` проходит на 100% без пропусков и падений.
  - `dbSeed.test.ts` проходит.
  - `npm run typecheck`, `npm run lint`, `npm run build` завершаются с кодом `0`.
- **Требования к тестированию:** Использовать встроенный `node:test` и `node:assert/strict` в стиле существующих тестов `src/lib/promoEditor/__tests__/*.test.ts`.
- **Ограничения:** Тесты в `src/lib/promoEditor/__tests__/*.test.ts` не должны импортировать модули с `server-only` или браузерные API без моков.

---

## 3. Матрица трассировки (FR / AC → Задачи)

| Требование / AC | Задачи |
|---|---|
| `FR-001`–`FR-005` (инициализация режимов, 2 пустых экрана для `?new=doc`, шаблон) | `TASK-04`, `TASK-06`, `TASK-10` |
| `FR-006`–`FR-010`, `AC-2`, `AC-3`, `AC-4`, `AC-5` (CRUD экранов, автоимя, DnD, удаление до 0) | `TASK-03`, `TASK-05`, `TASK-07`, `TASK-09`, `TASK-10` |
| `FR-011`–`FR-014`, `AC-6`, `AC-7` (пустой экран, редактор JSON, форматирование, блок «Открыть») | `TASK-03`, `TASK-09`, `TASK-10` |
| `FR-015`–`FR-017`, `AC-9` (импорт только JSON-объекта, подтверждение замены) | `TASK-03`, `TASK-08`, `TASK-09` |
| `FR-018`–`FR-022`, `RULE-009`, `AC-8` (блокировка при невалидном JSON, `JsonErrorModal`) | `TASK-06`, `TASK-08`, `TASK-09` |
| `FR-023`–`FR-024`, `AC-1` (синхронизация `NavRail` с `screens[]`, пустые экраны) | `TASK-05`, `TASK-07`, `TASK-09` |
| `FR-025`, `RULE-012`, `AC-10` (хранение `promotion_documents`, конфликт корневых ключей) | `TASK-01`, `TASK-02`, `TASK-03`, `TASK-06`, `TASK-09`, `TASK-10` |
| `RULE-010`, `RULE-011` (черновик `v4`, dirty-state, undo/redo) | `TASK-04`, `TASK-05`, `TASK-06`, `TASK-10` |

---

# Инструкция для AI Coding Agent

Выполняй реализацию строго последовательно по задачам `TASK-01` → `TASK-10` с учётом параллельных веток и контрольных точек из Implementation Plan.

### 1. Порядок работы и правила
1. **Сначала изучи целевые файлы** перед редактированием каждой задачи (`dbCore.ts`, `seed-db.mjs`, `promotionSchema.ts`, `state.ts`, `OverviewScreen.tsx`, `PromoEditor.tsx` и т. д.), чтобы точно соблюдать локальные соглашения и типы.
2. **Соблюдай архитектурные границы:**
   - Никогда не импортируй `server-only`, React или DOM в `src/lib/dbCore.ts` и `src/lib/promoEditor/*.ts` — эти модули напрямую запускаются через `node --test --experimental-strip-types`.
   - При изменении DDL в `src/lib/dbCore.ts` **обязательно** в том же шаге обнови `scripts/seed-db.mjs` и проверь `dbSeed.test.ts`.
   - В `PATCH /api/promotions/[id]` и `updatePromotion` **не трогай** `promotion_documents`, если поле `document` отсутствует (`undefined`) в теле запроса.
3. **Не дублируй существующие компоненты:**
   - Для подтверждения удаления экрана используй `ConfirmModal.tsx`.
   - Для импорта JSON используй и доработай `ScreenImportModal.tsx`.
   - Для модальных окон переиспользуй `useFocusTrap` и CSS-классы `.pe-modal*`.
4. **Идентификаторы экранов:** все генерируемые `screenId` должны соответствовать `/^[\w-]{1,64}$/` (`SAFE_ID` из `sessionUrl.ts`).
5. **Бизнес-правила:**
   - Принимается только JSON-объект `{...}` или пустое содержимое (`null`); массивы и примитивы запрещены.
   - Уникальность заголовков экранов — `case-sensitive`, длина 1–50 символов после `trim()`.
   - При невалидном JSON в раскрытом экране запрещено сворачивать карточку, открывать экран, переключаться в `NavRail` или сохранять документ — показывается `JsonErrorModal` с единственной кнопкой «Вернуться к редактированию».
   - При конфликте корневых ключей между экранами сохранение блокируется, а на «Обзоре документа» отображается предупреждающий баннер.

### 2. Проверка после каждой контрольной точки
- После `TASK-01`–`TASK-04` (**CP-1**): запусти `npm test` и `npm run typecheck`.
- После `TASK-05`–`TASK-06` (**CP-2**): запусти `npm test` и `npm run typecheck`.
- После `TASK-07`–`TASK-09` (**CP-3**): запусти `npm run typecheck`, `npm run lint` и `npm run build`.
- После `TASK-10` (**CP-4**): выполни полный прогон `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` и проверь все сценарии `AC-1`–`AC-10`.

### 3. Формат отчёта о выполнении
По завершении работы предоставь краткий отчёт:
- перечень выполненных задач (`TASK-01`–`TASK-10`) и изменённых/созданных файлов (с абсолютными путями);
- результаты прогона `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`;
- перечень проверенных Acceptance Criteria (`AC-1`–`AC-10`) и любые выявленные нюансы или ограничения.
