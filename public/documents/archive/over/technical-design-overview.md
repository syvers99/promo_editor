# Техническая спецификация: Страница «Обзор документа»

**Статус:** Approved (согласована)  
**Технологический стек:** Next.js 15 (App Router), React 18, TypeScript 5, Zod 4, SQLite (`better-sqlite3`).  
**Основания:** `business-requirements-overview.md`, `functional-requirements-overview.md`, `domain-model-overview.md`, `solution-architecture-overview.md`.

---

## 1. Выявленные расхождения и особенности существующей кодовой базы

1. **БД и ORM:** В проекте используется `better-sqlite3` с ручным DDL в `src/lib/dbCore.ts` (без Prisma и PostgreSQL).
2. **Синхронизация DDL с сидером:** `scripts/seed-db.mjs` дублирует DDL, а тест `src/lib/promoEditor/__tests__/dbSeed.test.ts` проверяет совместимость схемы приложения и сида. Изменение схемы БД должно отражаться в обоих местах.
3. **Частичные обновления `PATCH /api/promotions/[id]`:** Компонент `src/components/promotions/PromotionsTable.tsx` вызывает `PATCH /api/promotions/:id` с телом `{ active }` без поля `settings`. Новая логика сохранения структуры экранов не должна затирать `promotion_documents` при частичном `PATCH`, где `document` не передан.
4. **Ограничение URL-параметра `?screen=`:** В `src/lib/promoEditor/sessionUrl.ts` действует регулярное выражение `SAFE_ID = /^[\w-]{1,64}$/`. Идентификатор экрана `screenId` должен удовлетворять этому формату.
5. **Ограничение тестового раннера:** `npm test` запускает только `src/lib/promoEditor/__tests__/*.test.ts` через `node --test --experimental-strip-types`. Вся тестируемая бизнес-логика и функции БД должны быть изолированы от React/DOM и `server-only` (по паттерну `dbCore.ts`).

---

## 2. Database Design (SQLite)

### 2.1. Новая таблица `promotion_documents`

Хранит структуру документа промоакции (упорядоченный список экранов, их `screenId`, названия, содержимое или пустое состояние) отдельно от скомпилированного `promotions.settings` (ADR-01).

```sql
CREATE TABLE IF NOT EXISTS promotion_documents (
  promotion_id INTEGER PRIMARY KEY REFERENCES promotions(id) ON DELETE CASCADE,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
```

- **Первичный ключ и связь:** `promotion_id` — `INTEGER PRIMARY KEY`, внешний ключ на `promotions(id)` с `ON DELETE CASCADE` (связь `1:0..1`: у legacy-записей строка может отсутствовать до первого сохранения через редактор).
- **Формат `payload` (JSON-строка):**
  ```ts
  type PromotionDocumentPayload = {
    v: 1;
    screens: Array<{
      screenId: string;           // 1..64 символов, /^[A-Za-z0-9_-]{1,64}$/
      title: string;              // 1..50 символов (trimmed), уникален в пределах документа
      content: JsonObject | null; // null = пустое состояние экрана; JsonObject = объект {...}
    }>;
  };
  ```
- **Порядок экранов:** определяется позицией элемента в массиве `screens` (индекс `0..N-1`).
- **Индексы:** отдельный индекс не требуется, так как `promotion_id` является `PRIMARY KEY` (B-Tree ROWID в SQLite).
- **PRAGMA:** `foreign_keys = ON` уже включён в `getDb()` (`src/lib/dbCore.ts:80`).

### 2.2. Миграция и обратная совместимость

- **Автоматическая миграция при старте:** `CREATE TABLE IF NOT EXISTS promotion_documents (...)` добавляется в `getDb()` в `src/lib/dbCore.ts` и в `scripts/seed-db.mjs`.
- **Исторические данные (legacy):** Backfill не требуется (ADR-05). При отсутствии строки в `promotion_documents` чтение возвращает `document: null`, а клиентский `SessionInitializer` применяет fallback-разбивку `promotions.settings` через `screenList(...)`. При последующем сохранении промоакции строка в `promotion_documents` создаётся автоматически (UPSERT).

---

## 3. API Specification

### 3.1. Изменения существующих эндпоинтов

#### 1) `GET /api/promotions` (`src/app/api/promotions/route.ts`)
- **Без изменений.** Возвращает `Promotion[]` без `promotion_documents` (минимизация трафика для таблицы `/promotions`).

#### 2) `GET /api/promotions/[id]` (`src/app/api/promotions/[id]/route.ts`)
- **Response `200 OK`:**
  ```ts
  Promotion & {
    document: PromotionDocumentPayload | null;
  }
  ```
  - Если строка в `promotion_documents` существует и проходит Zod-валидацию — возвращается распарсенный объект `PromotionDocumentPayload`.
  - Если строки нет (legacy) или JSON в БД повреждён (`console.error`) — возвращается `document: null`.
- **Ошибки:** `400` (некорректный `id`), `404` (`Промоакция не найдена`), `500`.

#### 3) `POST /api/promotions` (`src/app/api/promotions/route.ts`)
- **Request Body:** существующие поля `promotionCreateSchema` + опциональное поле `document?: PromotionDocumentPayload`.
- **Серверная транзакция (`createPromotion` в `dbCore.ts`):**
  1. `BEGIN IMMEDIATE` (через `db.transaction(...)`).
  2. `INSERT INTO promotions (...) VALUES (...)` → получаем `id`.
  3. Если `input.document` передан: `INSERT INTO promotion_documents (promotion_id, payload) VALUES (@id, @payload)`.
  4. `COMMIT`.
- **Response `201 Created`:** `Promotion & { document: PromotionDocumentPayload | null }`.
- **Ошибки `400`:** стандартный формат `{ error: 'Ошибка валидации', fields: Record<string, string> }` (при дублировании `title`, `screenId`, корневых ключей между экранами или несоответствии `settings` скомпилированному `document`).

#### 4) `PATCH /api/promotions/[id]` (`src/app/api/promotions/[id]/route.ts`)
- **Request Body:** существующие поля `promotionUpdateSchema` + опциональное поле `document?: PromotionDocumentPayload`.
  - Уточнение для `promotionUpdateSchema`: допускает обновление при наличии хотя бы одного поля (включая `document`).
- **Серверная транзакция (`updatePromotion` в `dbCore.ts`):**
  1. Проверка существования записи `promotions` с `id`. Если нет → `null` (API вернёт `404`).
  2. `UPDATE promotions SET ... WHERE id = @id` (если есть поля таблицы `promotions`).
  3. Если `'document' in patch && patch.document !== undefined`:
     ```sql
     INSERT INTO promotion_documents (promotion_id, payload, updated_at)
     VALUES (@id, @payload, strftime('%Y-%m-%dT%H:%M:%SZ','now'))
     ON CONFLICT(promotion_id) DO UPDATE SET
       payload = excluded.payload,
       updated_at = excluded.updated_at;
     ```
  4. Если `document` не передан (например, быстрое переключение `active` из `PromotionsTable`) — таблица `promotion_documents` не изменяется.
- **Response `200 OK`:** `Promotion & { document: PromotionDocumentPayload | null }`.

#### 5) `DELETE /api/promotions/[id]`
- **Без изменений в роуте:** каскадное удаление строки `promotion_documents` обеспечивается внешним ключом `ON DELETE CASCADE`.

---

## 4. Business Logic Specification

### 4.1. Модель `DocumentScreenState` и `EditorState` (ADR-02)

В `src/lib/promoEditor/types.ts` и `src/components/promo-editor/state.ts`:

```ts
export type DocumentScreenState = {
  screenId: string;             // Неизменяемый ID (/^[\w-]{1,64}$/)
  title: string;                // 1..50 символов (trimmed), уникальное (case-sensitive)
  content: JsonObject | null;   // null = пустой экран; {...} = JSON-объект (может быть {})
  isPredefined?: boolean;       // true для стартовых «Настройки» и «Базовый экран» (не блокирует удаление)
};
```

- **Единый источник истины:** `EditorState.screens: DocumentScreenState[]` и `EditorState.baselineScreens: DocumentScreenState[]`.
- **Производный документ:** `compileDocument(screens): JsonObject` — объединяет корневые ключи всех экранов с `content !== null` в порядке массива `screens`.
  - Конфликт ключей: если ключ уже встречался на предыдущем экране, возвращается ошибка с указанием ключа и обоих экранов (блокирует сохранение, `FR-020`, `DOM-BR-010`).
- **Совместимость с дочерними компонентами (`RSK-01`):**
  - `DocScreen` / `NameScreen` работают с фрагментом `screen.content ?? {}` выбранного `screenId`.
  - При изменении поля в `DocScreen` (действия `set`, `del`, `addKey`, `renameKey`, `moveKeys`, `reorder`, `dupNode`) мутируется `content` конкретного `screenId` (если `content === null`, инициализируется `{}` при добавлении первого ключа).
  - `screenViews` в `EditorState.views` индексируется по `screenId` (ADR-03).

### 4.2. Основные алгоритмы и сценарии

#### Алгоритм A: Инициализация сессии (`SessionInitializer`)
1. **`?new=blank` или `?new=doc` (без черновика `v4`):**
   - Создаёт 2 пустых экрана (ADR-05, `FR-001`, `FR-002`):
     - `{ screenId: 'scr_settings', title: 'Настройки', content: null, isPredefined: true }`
     - `{ screenId: 'scr_base', title: 'Базовый экран', content: null, isPredefined: true }`
2. **`?template={id}` (`FR-003`):**
   - Если у источника есть `promotion.document`: клонируются `screens` источника с сохранением названий и порядка.
   - Если у источника `document === null` (legacy): для каждого верхнеуровневого ключа `k` из `JSON.parse(promotion.settings)` создаётся экран:
     - Если ключ `k` имеет человекочитаемое имя в `FIELD_META` (или `overviewLabels[k]`), берётся оно (нормализуется до уникальности 1..50 симв.); иначе — `Экран 1`, `Экран 2`, ... (`FR-003`).
     - `content` = `{ [k]: value }`, `screenId` = `k` (если соответствует `SAFE_ID`, иначе сгенерированный).
3. **`?id={id}` (редактирование):**
   - Если `promotion.document !== null`: используется `promotion.document.screens`.
   - Если `promotion.document === null` (legacy, ADR-05): fallback-нарезка через `screenList(doc, overviewLabels, blank)` — каждый `ScreenDef` преобразуется в `DocumentScreenState` с `screenId = sc.id`, `title = sc.label`, `content = pickKeys(doc, sc.keys)`.
4. **Восстановление из черновика `localStorage` (`v4`):**
   - Черновик `v4` хранит `screens: DocumentScreenState[]` и `baselineScreens?: DocumentScreenState[]`.
   - Старые черновики `v1`–`v3` игнорируются (согласовано): при отсутствии `v4` сессия инициализируется с чистого листа или из серверной записи.

#### Алгоритм B: Валидация JSON в аккордеоне и переходы (`OverviewScreen` + `ScreenJsonValidator`)
1. При раскрытии экрана `screenId`: `draftText` инициализируется как `screen.content ? JSON.stringify(screen.content, null, 2) : ''`.
2. При вводе текста в редактор аккордеона обновляется только локальный `draftText` и `draftError` в `OverviewScreen` (ADR-04).
3. При попытке **свернуть** аккордеон, **переключиться** на другой экран аккордеона, **перейти на другой раздел** (`NavRail`) или **сохранить** промоакцию:
   - Вызывается `validateScreenJson(draftText)`:
     - Если `draftText.trim() === ''` → валидно, результат `content: null` (пустое состояние).
     - Иначе `JSON.parse(draftText)`:
       - Ошибка синтаксиса → `{ ok: false, error: 'Невалидный JSON: ...' }`.
       - Результат не является plain-объектом (`Array.isArray(v) || v === null || typeof v !== 'object'`) → `{ ok: false, error: 'Содержимое экрана должно быть JSON-объектом {...}' }`.
       - Иначе → `{ ok: true, content: parsed }`.
   - Если `{ ok: false }`: действие **блокируется**, открывается `ValidationErrorModal` с причиной, аккордеон остаётся раскрытым (`DOM-BR-008`).
   - Если `{ ok: true }`: вызывается `dispatch({ t: 'setScreenContent', screenId, content })`, обновляется `EditorState`, действие выполняется.


#### Алгоритм C: Управление экранами (`DocumentScreensService`)
- **Добавление экрана (`addScreen`):** генерирует уникальный `screenId` (`scr_${...}`), подбирает уникальное имя (`«Экран»`, если занято — `«Экран 2»`, `«Экран 3»`, ... с контролем длины `<= 50`), добавляет `{ screenId, title, content: null }` в конец списка (`FR-005`).
- **Переименование (`renameScreen`):** обрезает пробелы (`trim`), проверяет длину `1..50` и уникальность среди остальных экранов (регистрозависимо: `"Экран" !== "экран"`, согласовано). При ошибке — блокировка/inline-ошибка, состояние не меняется.
- **Переупорядочивание (`reorderScreens`):** перестановка элементов массива `screens` (D&D и/или кнопки вверх/вниз). `screenId` и `screenViews` не меняются.
- **Удаление (`deleteScreen`):** после `ConfirmModal` удаляет экран с `screenId` из `screens` (включая предустановленные и последний экран — список может стать `[]`, `FR-009`, `BRL-002`). Чистит осиротевшую запись в `views[screenId]` (в одном undo-шаге `Snapshot`).
- **Импорт JSON на экран (`importScreenJson`):**
  1. Парсит файл через `validateScreenJson(fileText)` (строго JSON-объект `{...}`, пустой файл/не-объект отклоняется).
  2. Если `screen.content !== null` (экран непуст) — запрашивает `ConfirmModal` о замене (`FR-014`, `BRL-010`).
  3. После подтверждения обновляет `screen.content`.

#### Алгоритм D: Сборка и сохранение промоакции
1. Если в `OverviewScreen` открыт аккордеон с невалидным `draftText` → блокировка + `ValidationErrorModal` (`FR-019`).
2. Вызов `compileDocument(state.screens)`:
   - Проверяет уникальность корневых ключей между всеми экранами (`FR-020`).
   - При конфликте → блокировка сохранения + `ValidationErrorModal` со списком конфликтующих ключей и экранов.
   - При пустом списке экранов или всех пустых экранах → `{}` (`BRL-006`).
3. Формирование `POST /api/promotions` или `PATCH /api/promotions/:id`:
   - `settings: JSON.stringify(compiledDoc)`
   - `document: { v: 1, screens: state.screens.map(({ screenId, title, content }) => ({ screenId, title, content })) }`
4. После успешного ответа (`201` / `200`) — сохранение `promotion_layouts` (как сейчас) и обновление `baselineScreens = state.screens`, сброс черновика `v4`.

---

## 5. Module Specification

### 5.1. Новые модули (`src/lib/promoEditor/` и `src/components/promo-editor/`)

| Модуль / файл | Назначение |
|---|---|
| `src/lib/promoEditor/documentScreens.ts` | Чистое доменное ядро (`DocumentScreensService`): `validateScreenTitle`, `generateUniqueTitle`, `generateScreenId`, `compileDocument`, `findDuplicateRootKeys`, CRUD-операции над `DocumentScreenState[]`. |
| `src/lib/promoEditor/screenJsonValidator.ts` | Чистый валидатор JSON экрана (`ScreenJsonValidator`): `validateScreenJson(raw: string)` (проверка синтаксиса, strict `{...}` object, поддержка пустого ввода как `null`), валидация импортируемого файла. |
| `src/lib/promoEditor/sessionInitializer.ts` | Чистая функция `initializeDocumentScreens(params)` (`SessionInitializer`): ветки `blank`/`doc`, `template`, `edit` (с `document` и legacy fallback через `screenList`). |
| `src/lib/promoEditor/documentSchema.ts` | Zod-схемы `promotionDocumentSchema` (для API и `dbCore.ts`), проверка уникальности `screenId`, `title` (case-sensitive после `trim()`), корневых ключей и консистентности с `settings`. |
| `src/components/promo-editor/ValidationErrorModal.tsx` | Модальное окно блокировки (ошибки JSON в аккордеоне, не-объект при импорте, конфликт корневых ключей при сохранении). |

### 5.2. Изменяемые модули

| Модуль / файл | Изменения |
|---|---|
| `src/lib/dbCore.ts` | DDL `promotion_documents`; обновление `getPromotion`, `createPromotion`, `updatePromotion` (транзакционная запись `promotions` + `promotion_documents`). |
| `scripts/seed-db.mjs` | Добавить `CREATE TABLE IF NOT EXISTS promotion_documents (...)` для консистентности с `dbCore.ts`. |
| `src/lib/promotionSchema.ts` | Подключить опциональное поле `document: promotionDocumentSchema.optional()` в `promotionCreateSchema` и `promotionUpdateSchema`; добавить `superRefine` на уникальность корневых ключей и соответствие `settings` при наличии `document`. |
| `src/types/index.ts` | Добавить `PromotionDocumentPayload` и опциональное/nullable поле `document?: PromotionDocumentPayload \| null` в `Promotion`. |
| `src/app/api/promotions/route.ts` | Поддержка `document` в `POST` (валидация + передача в `createPromotion`). |
| `src/app/api/promotions/[id]/route.ts` | Поддержка `document` в `GET` (возврат) и `PATCH` (валидация + транзакционный upsert). |
| `src/lib/promoEditor/types.ts` | Добавить `DocumentScreenState`, `PromotionDocumentPayload`. |
| `src/lib/promoEditor/draft.ts` | Повысить версию ключа черновика до `v4` (`vibe:promo-editor-draft:v4:...`), хранить `screens` и `baselineScreens`, игнорировать старые `v1`–`v3`. |
| `src/lib/promoEditor/sessionUrl.ts` | Обновить `DRAFT_PREFIX` под `v4`. |
| `src/components/promo-editor/state.ts` | Перевести `EditorState` на `screens: DocumentScreenState[]` и `baselineScreens: DocumentScreenState[]`; добавить actions `addScreen`, `renameScreen`, `reorderScreens`, `deleteScreen`, `setScreenContent`; обновить `Snapshot` для undo/redo. |
| `src/components/promo-editor/OverviewScreen.tsx` | Переход на `screens[]`, inline-редактирование заголовка экрана, D&D/перестановка экранов, кнопка удаления с `ConfirmModal`, раскрытие аккордеона с локальным `draftText` + редактирование JSON + импорт JSON, блокировка сворачивания/переключения при ошибке. |
| `src/components/promo-editor/NavRail.tsx` | Рендер пунктов навигации из `EditorState.screens` (включая пустые экраны), синхронизация порядка и названий. |
| `src/components/promo-editor/PromoEditor.tsx` | Интеграция `SessionInitializer`, `compileDocument`, блокировки навигации/сохранения при невалидном `draftText` в `OverviewScreen`, обновление payload сохранения и `beforeunload` / `needsLeaveConfirm`. |
| `src/components/promo-editor/DocScreen.tsx` / `JsonPanel.tsx` | Чтение и запись данных конкретного экрана по `screenId` из `screens[]`, отображение `compiledDoc` в панели JSON. |

---

## 6. Validation, Error Handling & Concurrency

| Операция / Поле | Уровень | Правило / Граничное условие | Ошибка / Поведение при сбое |
|---|---|---|---|
| Название экрана (`title`) | UI + Service + Zod (API/DB) | `trim()`, длина `1..50` символов, уникально (case-sensitive) в пределах документа | UI: inline-ошибка, откат/блокировка коммита; API: `400`, `fields['document.screens']` |
| `screenId` | Service + Zod | `/^[\w-]{1,64}$/`, уникален в пределах документа | Service: автогенерация; API: `400` при дубликате или невалидном формате |
| JSON экрана в аккордеоне | UI (`ScreenJsonValidator`) | Пустая строка `""` → `null`; иначе валидный JSON, строго plain-объект `{...}` (не массив, не скаляр, не `null`) | Блокировка сворачивания, переключения и сохранения; показ `ValidationErrorModal` с причиной |
| Импорт JSON на экран | UI (`ScreenJsonValidator`) | Файл UTF-8, валидный JSON-объект `{...}`; при непустом экране — обязательное подтверждение (`ConfirmModal`) | При ошибке парсинга / не-объекте — `ValidationErrorModal`, содержимое экрана не меняется |
| Уникальность корневых ключей | Service (`compileDocument`) + Zod (API) | Корневые ключи не должны пересекаться между разными экранами | UI: блокировка сохранения + `ValidationErrorModal` со списком ключей и экранов; API: `400` |
| Консистентность `settings` и `document` | Zod (`superRefine` на API) | Если переданы оба поля, `JSON.parse(settings)` должен совпадать с `compileDocument(document.screens)` | API: `400 Ошибка валидации` |
| Повреждённый `payload` в `promotion_documents` | DB (`getPromotion`) | `safeParse` падает при чтении из БД | Логирование `console.error`, возврат `document: null` (fallback на `settings`) |

**Конкурентные сценарии и транзакции:**
- **Атомарность сохранения:** Запись в `promotions` и `promotion_documents` выполняется внутри единой SQLite-транзакции (`db.transaction(...)`). При сбое вставки/обновления `promotion_documents` откатывается и запись в `promotions`.
- **Двойная отправка формы:** Существующий флаг `saving` в `PromoEditor.tsx` блокирует повторную отправку `POST`/`PATCH` до завершения запроса.
- **Частичный `PATCH` (без `document`):** Таблица `promotion_documents` не модифицируется, если поле `document` отсутствует в теле `PATCH`.


---

## 7. Security Specification

| Точка входа / Операция | Аутентификация | Авторизация / Scope | Аудит / Логирование |
|---|---|---|---|
| `GET/POST /api/promotions`, `GET/PATCH/DELETE /api/promotions/[id]` | Отсутствует в текущей системе (внутренний редактор) | Полный доступ для `ACT-01` (по `FR-7.2`) | Ошибки БД и парсинга логируются через `console.error` без утечки чувствительных данных в HTTP-ответ |
| Валидация входного JSON | — | Защита от прототипного загрязнения и некорректных типов через `Zod` (`z.strictObject` / `safeParse`) и ограничение размеров | `400` с безопасным описанием поля |

---

## 8. Testing Specification

Все unit- и DB-тесты размещаются в `src/lib/promoEditor/__tests__/` и запускаются через `npm test` (`node --test`).

| ID | Тип | Сценарий и ожидаемый результат | Требование / ADR |
|---|---|---|---|
| **TD-T01** | Unit | `SessionInitializer`: `?new=blank` и `?new=doc` создают ровно 2 пустых экрана («Настройки», «Базовый экран») | FR-001, FR-002, ADR-05 |
| **TD-T02** | Unit | `SessionInitializer`: `?template=...` создаёт экран на каждый верхнеуровневый элемент, безымянным даёт «Экран 1», «Экран 2» | FR-003, ADR-05 |
| **TD-T03** | Unit | `SessionInitializer`: legacy-запись без `document` нарезается через `screenList`, с `document` — берёт сохранённую структуру | FR-023, ADR-05 |
| **TD-T04** | Unit | `DocumentScreensService`: добавление пустого экрана («Экран», «Экран 2»), валидация длины `1..50` и уникальности названия (case-sensitive) | FR-005, FR-006 |
| **TD-T05** | Unit | `DocumentScreensService`: перестановка экранов, удаление любого экрана (вкл. предустановленные и последний → `[]`) | FR-007, FR-008, FR-009 |
| **TD-T06** | Unit | `ScreenJsonValidator`: пустой текст → `null`; валидный `{...}` → `ok`; массив/строка/число/битый JSON → ошибка | FR-012, FR-015, DOM-BR-007 |
| **TD-T07** | Unit | `compileDocument`: объединение ключей в порядке экранов; пустые экраны → `{}`; дублирующийся корневой ключ → ошибка со списком экранов | FR-017, FR-020, DOM-BR-010 |
| **TD-T08** | Unit | `draft v4`: сериализация и парсинг `screens[]` и `baselineScreens[]`, игнорирование устаревших `v1`–`v3` | RSK-03 |
| **TD-T09** | Integration (DB) | `dbCore`: создание `promotion_documents`, транзакционный `createPromotion` и `updatePromotion` с `document` и без `document` (частичный PATCH не затирает `promotion_documents`), `ON DELETE CASCADE` | FR-022, FR-023, ADR-01 |
| **TD-T10** | Integration (Schema) | `promotionSchema`: валидация `document`, отказ при дубле `title`, дубле корневых ключей, несовпадении `settings` и `compileDocument(document)` | FR-020, FR-022 |
| **TD-T11** | Integration (Seed) | `dbSeed.test.ts`: накатка фикстур поверх схемы с `promotion_documents` проходит без ошибок `foreign_key_check` | Совместимость проекта |

---

## 9. Согласованные решения по открытым вопросам

1. **Уникальность названий экранов (`title`):** регистрозависимое сравнение после `trim()` (`"Экран" !== "экран"`).
2. **Клиентский черновик `v1`–`v3`:** устаревшие черновики игнорируются; при отсутствии `v4` сессия инициализируется с чистого листа или из серверной версии.
3. **Консистентность `settings` и `document` на сервере:** при передаче `document` сервер проверяет равенство `JSON.parse(settings)` и `compileDocument(document.screens)` и возвращает `400` при расхождении.

