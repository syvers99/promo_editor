# Спецификация проекта vibe-venture3

Обновлено: 15.11.2026. Документ описывает фактическое состояние кода. Планы вынесены в раздел 10.

## 1. Обзор

Vibe Venture — одностраничный лендинг сервиса, который упаковывает ИИ-стартапы для встречи с бизнес-ангелами. Сервис помогает структурировать продукт и историю и выйти на первый инвестиционный раунд. Деньги команды сервис не даёт.

Фронтенд отправляет заявку на `POST /api/applications`, сервер валидирует её Zod-схемой и сохраняет в SQLite со статусом `created`.

## 2. Технологический стек

| Слой | Технология | Версия в `../../package.json` |
|---|---|---|
| Фреймворк | Next.js (App Router) | ^15.0.0 |
| UI | React | ^18.3.1 |
| Язык | TypeScript | ^5.5.3 |
| Стили | Tailwind CSS + `globals.css` | ^3.4.1 |
| Иконки | lucide-react | ^0.446.0 |
| Шрифты | `next/font/google`: Rubik и 7 шрифтов для карусели партнёров | — |
| Линтер | ESLint (`eslint-config-next`) | ^9.9.1 |

Менеджер пакетов: `npm`. Скрипты: `dev`, `build`, `start`, `lint`, `typecheck` (`tsc --noEmit`), `test` (`node:test` + type-stripping, автотесты чистых функций `src/lib/promoEditor/__tests__/*.test.ts` — см. раздел 5.5), `export:csv` (выгрузка заявок, см. раздел 11). UI-тестов нет — ручные тест-кейсы `test-cases.md`.

Также используются: Zod (^4.6.7) для валидации и `better-sqlite3` (^13.0.3) для хранения заявок и промоакций. Не используются: Prettier, Vitest, Playwright.

## 3. Структура репозитория

```
/
├─ README.md                 # запуск и выгрузка заявок
├─ spec.md, change.md        # спецификация и журнал изменений
├─ to-do.md                  # рабочие задачи
├─ test-cases.md             # ручные тест-кейсы
├─ promotions.md             # модель таблицы промоакций (PostgreSQL-DDL первоисточник)
├─ data/                     # applications.db (создаётся сам, в .gitignore)
├─ exports/                  # CSV-выгрузки (в .gitignore)
├─ public/team/              # фото команды: alexey.jpg, daria.jpg, igor.jpg
├─ scripts/export-applications.mjs  # выгрузка заявок в CSV
├─ package.json, tsconfig.json, next.config.ts
├─ tailwind.config.ts, postcss.config.mjs, eslint.config.mjs
└─ src/
   ├─ app/
   │  ├─ layout.tsx          # шрифты, metadata, lang="ru"
   │  ├─ page.tsx
   │  ├─ not-found.tsx       # страница 404
   │  ├─ promo-editor/page.tsx # страница «Редактор JSON промоакции» (раздел 5.3; force-dynamic: стартовый вид читается из БД)
   │  ├─ api/applications/route.ts  # POST /api/applications
   │  ├─ api/promotions/route.ts    # GET (список, ?active), POST /api/promotions
   │  ├─ api/promotions/[id]/route.ts # GET, PATCH, DELETE /api/promotions/:id
   │  ├─ api/ui-layout/[scope]/route.ts # GET, PUT /api/ui-layout/:scope — вид экранов (раздел 5.4)
   │  ├─ icon.svg            # иконка вкладки: знак логотипа на плитке
   │  └─ globals.css         # токены, компонентные классы (.pe-* — редактор), анимации
   ├─ components/
   │  ├─ promo-editor/       # редактор JSON промоакции (раздел 5.3)
   │  │  ├─ PromoEditor.tsx  # клиентский корень: экраны, сохранение, черновик, undo/redo
   │  │  ├─ state.ts         # редьюктор состояния редактора
   │  │  ├─ NavRail.tsx, OverviewScreen.tsx, DocScreen.tsx, ParamsScreen.tsx, SaveScreen.tsx
   │  │  ├─ JsonPanel.tsx, JsonView.tsx, EditItemModal.tsx, ChangesModal.tsx, StatusStats.tsx
   │  │  └─ fields/          # Entry, ScalarField, ObjectField, ArrayField, SegmentField, contexts.ts
   │  ├─ LandingPage.tsx     # клиентский корень, состояние оверлеев
   │  ├─ Logo.tsx            # знак-трискель и название
   │  ├─ Header.tsx, Footer.tsx
   │  ├─ Hero.tsx            # первый экран и блоки главной
   │  ├─ PartnersCarousel.tsx
   │  ├─ Faq.tsx, faqData.ts # FAQ: аккордеон и тексты вопросов
   │  ├─ ValueTimeline.tsx   # блок «Не даём деньги»
   │  ├─ DetailOverlay.tsx   # «Подробнее о подходе»
   │  ├─ RejectCriteria.tsx  # «Критерии отказа»
   │  ├─ TeamCard.tsx        # карточка участника команды
   │  ├─ ApplicationForm.tsx # форма первичного отбора
   │  └─ SuccessOverlay.tsx
   ├─ lib/
   │  ├─ applicationSchema.ts # Zod-схема заявки (клиент и сервер)
   │  ├─ promotionSchema.ts  # Zod-схемы создания/обновления промоакции
   │  ├─ db.ts               # SQLite, таблицы applications/promotions/editor_layout, CRUD (только сервер)
   │  └─ promoEditor/        # модель данных редактора: types, docModel, defaultSettings, fieldLabels, fieldMeta, payload; layoutSchema/layoutServer/layoutApi — серверный вид экранов (раздел 5.4)
   └─ types/index.ts         # ProjectStage, ApplicationStatus, Promotion
```

## 4. Архитектура и состояние

- `LandingPage` — клиентский компонент. Он хранит состояние оверлея: `type OverlayState = 'none' | 'detail' | 'form' | 'success'`.
- Переходы: кнопки «Подать заявку» открывают `form`, «Подробнее» открывает `detail`. Успешная отправка формы открывает `success`. Закрытие возвращает `none`.
- Все оверлеи монтируются в `LandingPage` и показываются по пропу `open`. Пока оверлей открыт, прокрутка страницы блокируется (`body.style.overflow`).
- Данные (тексты, команда, список партнёров, вопросы FAQ) лежат в компонентах и `faqData.ts`. Единственный сетевой запрос — отправка формы на `POST /api/applications`.
- Структура главной страницы в `LandingPage`: `Header`, `Hero` (первый экран, партнёры, «О нас», «Кому мы полезны»), `Faq`, `Footer`.

## 5. Форма заявки (`ApplicationForm`)

Поля: имя и фамилия, email, Telegram, ссылка на Pitch Deck, стадия проекта, согласие на обработку данных.

Стадии (`ProjectStage`): `idea` (Идея), `mvp` (MVP), `pilots` (Первые пилоты), `revenue` (Выручка). По умолчанию выбрана `idea`.

Валидация на клиенте идёт по той же Zod-схеме, что и на сервере (`applicationSchema.ts`). Ошибки показываются у полей:
- имя: обязательно;
- email: обязателен, формат `x@y.z`;
- Pitch Deck: обязателен, начинается с `http://` или `https://`;
- согласие: обязательно.

Telegram необязателен. При закрытии форма сбрасывает все поля и ошибки. При отправке форма показывает загрузку и делает `fetch POST /api/applications` (раздел 5.1). Ответ 201 открывает `SuccessOverlay`. Ошибки по полям от сервера показываются у полей, остальные сбои (нет связи, 500) — общим сообщением над кнопкой.

### 5.1 API: приём заявок

`POST /api/applications` — Route Handler `../../src/app/api/applications/route.ts` (runtime `nodejs`). Валидация — общая Zod-схема `src/lib/applicationSchema.ts`, та же, что в форме.

**Заголовки запроса:** `Content-Type: application/json` (обязателен). Ответ всегда `Content-Type: application/json`.

**Тело запроса (JSON):**

| Поле | Тип | Правила |
|---|---|---|
| `full_name` | string | обязательно, после trim 1–200 символов |
| `email` | string | обязательно, формат `x@y.z`, до 320 символов |
| `telegram` | string | необязательно, до 100 символов, по умолчанию `""` |
| `pitch_deck_url` | string | обязательно, начинается с `http://` или `https://`, до 2000 символов |
| `project_stage` | string | `idea` \| `mvp` \| `pilots` \| `revenue` |
| `consent` | boolean | только `true` |

Поле `status` в теле не принимается: сервер всегда ставит `created`.

**Ответы:**

| Код | Когда | Тело |
|---|---|---|
| 201 | заявка сохранена | `{"id":"<uuid>","status":"created"}` |
| 400 | тело не JSON | `{"error":"Некорректный JSON"}` |
| 400 | ошибки валидации | `{"error":"Ошибка валидации","fields":{"<поле>":"<сообщение>"}}` |
| 405 | любой другой метод | выдаёт Next.js |
| 500 | сбой хранилища | `{"error":"Не удалось сохранить заявку"}` |

Пример:

```
curl -X POST http://localhost:3000/api/applications \
  -H "Content-Type: application/json" \
  -d '{"full_name":"Иван Петров","email":"ivan@example.com","telegram":"@ivan","pitch_deck_url":"https://docs.google.com/...","project_stage":"mvp","consent":true}'
→ 201 {"id":"20a36094-8c1a-4ea3-a1ed-6f5a8ce5882a","status":"created"}
```

**Таблица `applications`** (SQLite, `../../data/applications.db`, создаётся при первом обращении):

| Колонка | Тип | Ограничения |
|---|---|---|
| `id` | TEXT | PRIMARY KEY, UUID |
| `full_name` | TEXT | NOT NULL |
| `email` | TEXT | NOT NULL |
| `telegram` | TEXT | NOT NULL, по умолчанию `''` |
| `pitch_deck_url` | TEXT | NOT NULL |
| `project_stage` | TEXT | NOT NULL, CHECK `idea/mvp/pilots/revenue` |
| `status` | TEXT | NOT NULL, по умолчанию `created`, CHECK `created/in_progress/done/cancelled` |
| `created_at` | TEXT | NOT NULL, ISO-время UTC, ставится БД |

Статусы: `created` → `in_progress` → `done` или `cancelled`. Сейчас код ставит только `created`, смены статуса нет.

**Таблица `promotions`** (SQLite, та же база `../../data/applications.db`, создаётся при первом обращении). Модель задана в [promotions.md](promotions.md) для PostgreSQL и адаптирована в `src/lib/db.ts` под SQLite: `bool` → `INTEGER` (0/1), `timestamp` → `TEXT` в UTC (`YYYY-MM-DDTHH:MM:SSZ`), identity → `AUTOINCREMENT`, длины `varchar` — через CHECK по `length()`. Все 20 колонок и дефолты сохранены:

| Колонка | Тип | Ограничения |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY, AUTOINCREMENT |
| `type` | TEXT | NOT NULL, до 50 символов |
| `name` | TEXT | NOT NULL, до 255 символов |
| `description` | TEXT | NOT NULL, до 255 символов |
| `active` | INTEGER | NOT NULL, 0/1, по умолчанию 1 |
| `duration` | INTEGER | NULL, длительность акции в днях |
| `start_datetime`, `end_datetime` | TEXT | NULL, даты начала и окончания |
| `channel` | TEXT | NOT NULL, до 10 символов |
| `settings` | TEXT | NOT NULL, JSON-строка с настройками экранов |
| `priority` | INTEGER | NOT NULL, по умолчанию 0 |
| `campaign` | TEXT | NULL, до 50 символов |
| `class` | TEXT | NOT NULL |
| `technical_description` | TEXT | NULL, до 255 символов |
| `join_start_datetime`, `join_end_datetime` | TEXT | NULL, окно присоединения к акции |
| `extended_description` | TEXT | NULL, до 255 символов |
| `auto_consent` | INTEGER | NOT NULL, 0/1, по умолчанию 0 |
| `update_datetime` | TEXT | по умолчанию текущее время UTC до секунды |
| `version` | INTEGER | NOT NULL, по умолчанию 2 |

API и UI для промоакций: API есть (раздел 5.2), UI есть — редактор `/promo-editor` (раздел 5.3).

### 5.2 API: промоакции

CRUD над таблицей `promotions`. Route Handlers: `src/app/api/promotions/route.ts` (GET, POST) и `src/app/api/promotions/[id]/route.ts` (GET, PATCH, DELETE), runtime `nodejs`. Валидация — Zod-схемы `src/lib/promotionSchema.ts`: `promotionCreateSchema` (обязательны `type`, `name`, `description`, `channel`, `settings`, `class`; длины соответствуют CHECK-ам таблицы) и `promotionUpdateSchema = promotionCreateSchema.partial()` с запретом пустого тела. Дата-время принимается в ISO 8601 (без пояса — считается UTC) и нормализуется до `YYYY-MM-DDTHH:MM:SSZ`. Дефолты при создании: `active=true`, `priority=0`, `auto_consent=false`, `version=2`. `settings` проверяется как парсящаяся JSON-строка. `PATCH` вручную обновляет `update_datetime` (DEFAULT работает только при INSERT). Список отдаётся по `priority DESC, id`.

| Метод / путь | Успех | Ошибки |
|---|---|---|
| `GET /api/promotions[?active=true\|false]` | 200, массив промоакций | 400 — некорректный `active`; 500 |
| `POST /api/promotions` | 201, объект промоакции | 400 — битый JSON или валидация (`fields`); 500 |
| `GET /api/promotions/:id` | 200, объект | 400 — `id` не целое положительное; 404; 500 |
| `PATCH /api/promotions/:id` | 200, обновлённый объект | 400 — битый JSON, валидация или пустое тело; 404; 500 |
| `DELETE /api/promotions/:id` | 204, тело нет | 400 — некорректный `id`; 404; 500 |

Формат ошибок и заголовки — как у `/api/applications` (раздел 5.1).

### 5.3 UI: редактор JSON промоакции (`/promo-editor`)

Страница формирования JSON-документа промоакции (ТЗ `promo.md`, план `plan-promo-service.md`). Перенесена и перезайчена из прототипа JFS 3 в стилистику лендинга; сетевой экран прототипа (endpoint, headers, query, история) заменён сохранением только в нашу базу через API раздела 5.2.

- Вход: ссылка «Редактор JSON» в шапке лендинга (`Header.tsx`) и прямой адрес `/promo-editor`. `?id=N` — режим редактирования: на маунте `GET /api/promotions/N`, колонки и распарсенный `settings` загружаются в редактор; 404 — баннер, работа с новым документом.
- Разделы (NavRail): «Обзор документа» → экраны разделов `settings` («Название акции» — сборный: `name`, `limits`, `startedVersion`, `siWebEnabled`; далее по экрану на ключ: «Настройки бонуса», «Push-уведомления», «Экран обмена бонуса», «Экран „Портфель“» (вкладки «Вид»/«Алерт»), «Экран присоединения», «Экран прогресса») → «Параметры промоакции» (колонки таблицы) → «Сохранение в базу».
- Документ (`src/lib/promoEditor/defaultSettings.ts`, пресет из прототипа) = содержимое колонки `settings`. Обновления только immutable-операциями (`docModel.ts`), состояние — `useReducer` (`state.ts`): undo/redo (снимок на фокусе поля и перед структурными действиями, лимит 60, `⌘Z`/`⌘⇧Z` вне полей ввода), diff с исходным документом (бейджи «изменено», модалка «Изменения» с «перейти»/«вернуть» и «сбросить все»), черновик в `localStorage[vibe:promo-editor-draft:v3]` (debounce 500 мс, только режим создания, кнопка «Сбросить черновик»). `v3` = документ + колонки + мета конструктора + одно поле `orderMode` + раздел `view` (diff-правок вида: `params`/`name`/`screens`/`overviewLabels`); при F5 приоритет у черновика, серверный сид — только начальная точка, эффект записи гейтится начальной загрузкой (медленный `?id=` не затирает черновик); `v2`/`v1` читаются один раз на миграцию и удаляются (ядро `lib/promoEditor/draft.ts`, ТЗ `screen-view-persistence.md` Д-7). Сессионное состояние интерфейса живёт рядом в том же сторе и в черновик не попадает: `collapsed` (свёрнутость блоков, ключ — `pathText`) и `vtabs` (активная вкладка экрана). Справочные поля `type`/`channel`/`class` — свободный ввод с подсказками и счётчиками лимитов.
- Поля: boolean — switch, number — input с единицей (пустое → `null`), `null` — кнопка «→ пустая строка», длинная строка — textarea, пути/коды — моноширинный input; объекты — `<details>`, скалярные массивы — чипы + ввод по Enter, массивы объектов — сворачиваемые карточки + «+ элемент», карты сегментов/состояний (`isSegMap`, кроме исключений `NO_SEG`) — стек сегментных блоков. RU-метаданные полей — `fieldLabels.ts` (порт FD), иконки — lucide-react. Локальные замечания (`fieldIssue`: ISIN, пути картинок) не блокируют сохранение.
- Аккордеоны: сворачивание контролируемое — `open={!closed}` + `onToggle` пишут в `state.collapsed` (полуконтролируемый `open` не дал бы сворачивать программно), состояние читается через `CollapsedContext` (`fields/contexts.ts`), поэтому переживает смену экрана и не хранится в черновике. По умолчанию открыт верхний уровень экрана (вложенные объекты закрыты, сегментные карты открыты). В `<summary>` — шеврон `.pe-tw` (`.pe-tw-open` — поворот на 90°) и `aria-expanded`; в шапке экрана (`DocScreen`) — кнопки «Свернуть всё»/«Развернуть всё» (`collapseAll` по `collapsiblePaths`). «Перейти» из «Изменений» разворачивает предков цели диспатчами, а не правкой DOM.
- Порядок блоков (drag-reorder из прототипа). **Правило «drag = порядок JSON» действует только в режиме «JSON»** — переключатель `Порядок: интерфейс · JSON` один на редактор в его header (Д-15; ТЗ `screen-view-persistence.md`): в режиме «интерфейс» (по умолчанию) дроп на экранах документа и карточках «Названия акции» пишет только порядок отображения в настройки вида, документ, `settings`, тело запроса и счётчик «N измен.» не меняются (Д-16: effect, который применял порядок root-ключей из макета, удалён); drag элементов массива в «интерфейсе» заблокирован с подсказкой «Порядок элементов массива — это данные. Включите режим JSON» (Д-11); на «Параметрах промоакции» макет пишется в обоих режимах (порядка ключей `params` в документе нет). Само перетаскивание: `immutableReorder` (`docModel.ts`) переставляет ключ объекта (пересборка `{}` в новом порядке — значения не меняются) или элемент массива (splice с опорой на ссылку цели); действие `{ t: 'reorder' }` делает один undo-снимок, поэтому `⌘Z` откатывает перестановку целиком. Порядок ключей объекта = порядок в `JSON.stringify`, значит меняются и «Документ settings», и `settings`-строка «Тела запроса». HTML5-drag (`useDragReorder.ts` + `fields/dragContext.ts`, `DragContext`): `draggable` включается только блоку, на грип `.pe-grip` (`GripVertical`) которого опущен указатель; цель дропа — сосед того же родителя, подсветка `.pe-drop-before`/`.pe-drop-after`, клик в течение 140 мс после дропа игнорируется. Переставляются: карточки «Обзора» (ключи верхнего уровня, кроме сборного экрана), поля и группы `ObjectField`, блоки `SegmentField`, скалярные поля `ScalarField`, элементы массивов объектов; ключи «сборного» экрана рендерятся в порядке документа. Ключи-числа в JSON-документе язык ставит первыми — порядка через редактор для них не гарантирует.
- Вид узлов экрана (ТЗ `screen-view-persistence.md`): подписи/пояснения узлов, шаблоны заголовков элементов массива (`{n}`) и порядок отображения — слой **настроек вида**, не документа: per-promo строка `promotion_layouts.scope='screens'` + глобальный `promo-editor:screens`, payload `{v:2, screens:{<screenId>:{labels,hints,templates,order}}}` с относительными путями внутри экрана (цепочка «своя → глобальный → `FIELD_META`»; ядро `screenViews.ts`, хук `useScreensLayout`, магазин `useScreenViewStore`). Карандаша подписи/пояснения у поля **внутри** элемента массива нет (`limits[0].title` — индекс не на конце пути, Д-20), у самой карточки элемента — есть (точечная подпись → шаблон → `k[i]`, Д-18; перенос подписей при `reorder`/`dupNode`/`del` — тем же undo-шагом). Осиротевшие записи снимает `pruneScreenViews` перед PUT с тостом и «Отменить». Состояние всех четырёх источников вида — чип `ViewStatusChip` в header («Вид сохранён» / «Правки вида: N» / `error` + «Повторить» / конфликт 409 / квота с модалкой путей); уход с несохранённым видом — confirm и `beforeunload` (Д-9); «Сбросить вид» — одна операция над всеми scope'ами с категориями в подтверждении (Д-19). В create-режиме вид экранов пишется дебаунсом в глобальный scope и переживает F5 через черновик v3, в edit — автосохраняется в свою строку `screens` с паузой 700 мс (PUT на глобальные scope'ы в edit не отправляется).
- Порядок и вид «Параметров промоакции» (`useParamsLayout.ts`): разделы `PROMO_GROUPS` имеют стабильный `id` — на него привязан порядок, а `title` раздела, `label` и `hint` поля можно переписать своими текстами (карандаши `.pe-params-rename` и `.pe-f-rename-btn`, инлайн-поля `.pe-rename-ctl`, `.pe-f-rename` и `.pe-hint-ctl` в строке `.pe-hint-row`: Enter — сохранить, Esc — отменить, blur — сохранить, потолки 80/60/160 символов, пустое или исходное значение правку снимает, в подсказке карандаша — исходный текст). Грипы `.pe-grip` переставляют разделы (`moveSection`) и переносят поля между разделами (`moveField`), цель подсвечивается `.pe-pgroup-before/after/append`. Всё это — настройка интерфейса: в документ, `settings` и тело запроса не попадает, `⌘Z` её не откатывает; хранится на сервере в таблице `editor_layout` (раздел 5.4), `localStorage[vibe:promo-editor-params-layout:v3]` — кэш и офлайн-фолбэк: `{ sections, labels, hints }` (тексты привязаны к ключу колонки, поэтому переживают перенос поля в другой раздел; старые форматы `…params-layout:v2`, `…params-layout:v1` и `…params-groups:v1` мигрируют (по `id` раздела либо по его названию) и удаляются). Сброс вида — **один** пункт меню в header редактора («Сбросить вид», Д-19/Д-8): одним подтверждением снимает правки всех четырёх источников (порядок секций, подписи и пояснения экранов, шаблоны элементов, имена блоков «Обзора»), в тексте названо количество по каждой категории; на сервер уходит дефолтный payload — сброс у всех операторов. Состояние серверного сохранения тоже общее: чип `ViewStatusChip` в header («Вид сохранён» / «Вид по умолчанию» / «Правки вида: N — не сохранены» / «Сохраняем вид…» / «Вид не сохранён: <причина>» + «Повторить» / «Вид уже обновлён другим редактором» + «Показать серверный»·«Записать мой» / «Нет места в настройках вида» с модалкой путей), `.pe-view-chip*`; прежние per-screen индикаторы `LayoutControls` (`.pe-layout-save`) удалены — они показывали состояние одного scope и молчали про остальные три. Аккордеон разделов: по умолчанию раскрыт только первый раздел текущего порядка, в `openGroups`-карте лежат только override'ы от клика (`open = openGroups[id] ?? index === 0`); свёрнутость — локальное состояние, в payload и кэш не попадает, F5 всегда возвращает исходный аккордеон. Окраска карточки параметра: имя колонки (`.pe-f-key`) — в цвет названия раздела (`brand-700`), пояснение (`.pe-hint`) — серое (`muted-500`); вне «Параметров» эти классы остаются общими для редактора.
- Сохранение (`payload.ts` → `buildPromotionPayload`): плоское тело `promotionCreateSchema`, `settings` — **JSON-строка** документа; пустые опциональные поля не отправляются; `datetime-local` конвертируется локальное → UTC `…Z`. Перед отправкой — клиентская валидация тем же `promotionCreateSchema` + предпросмотр тела; `POST` (201) или `PATCH` по `?id` (200). Ошибки: `400 fields` — у полей на «Параметрах промоакции», остальные — баннером; `catch` — «Нет соединения с сервером». После успеха редактор переходит в режим редактирования (URL `?id=`), в create-режиме черновик удаляется.
- JSON-панель (справа): режимы `doc`/`page`/`tab`/`params`/`payload` — «Документ», «Страница», «Вкладка», «Параметры», «Тело запроса»; доступность зависит от экрана (`availableModes` в `jsonSlices.ts`): «Страница» — на обзоре и экранах разделов (нет на «Параметрах» и «Сохранении»), «Вкладка» — только на экранах с вкладками (`SCREEN_TABS`, сейчас `promotion`), «Параметры» и «Тело запроса» — на любом экране, потому что это не срез документа, а данные промоакции. Срезы считает `jsonSlices.ts` (`pageSlice`/`tabSlice` — порт `sliceFor`); «Параметры» и «Тело запроса» считает `payload.ts` (`promotionColumns` = `buildPromotionPayload` без `settings`), поэтому в JSON попадают только реально заполненные колонки, а даты — в UTC; порядок ключей «Параметров» повторяет экран — макет `useParamsLayout` живёт в `PromoEditor` и проброшен в `ParamsScreen` пропом `order` (один экземпляр хука на редактор: второй бы конкурировал за ту же запись в `localStorage`). Подпись пути — `pathFor`, скачивание — `settings.json` / `page.json` / `tab.json` / `promotion-params.json` / `promotion-payload.json`. Недоступный на новом экране режим не переоткрывает закрытую панель: эффективный режим считается чистым выражением (`effectiveMode`), режим при открытии панели выбирает `defaultMode` — на «Параметрах промоакции» это «Параметры», на остальных экранах «Документ».
- Стили: классы `.pe-*` в `globals.css` на токенах лендинга (brand-500, accent-500, surface-*, скругления 28 px); `.pe-grid` всегда в одну колонку, блоки на `≥1280px` ограничены 880 px для читаемости. Тёмная тема, палитра ⌘K, кастомные подписи полей и переименование экранов из прототипа в MVP не переносились.

### 5.4 Серверное хранение вида экранов (`editor_layout`)

Вид экрана «Параметры промоакции» — порядок разделов и полей, кастомные `title` разделов, подписи и пояснения полей — переживает перезагрузку, очистку `localStorage` и смену браузера/машины. Модель, DDL и формат payload — в `editor-layout.md`; план — `plan-params-layout-persistence.md`. Белый список `LAYOUT_SCOPES` пополнен scope'ом `promo-editor:screens` (вид узлов экранов документа, payload `v:2` с потолком 64 КБ против 32 КБ у остальных — `payloadMaxBytesForScope`, разбор `parseLayoutPut`/`decodeStoredLayout` в server-safe `layoutSchema.ts`; ТЗ `screen-view-persistence.md`).

- **Модель**: `editor_layout (scope PK, owner, payload, rev, updated_at)` — одна строка на экран (`scope = 'promo-editor:params'`), `owner='shared'` — место под пер-профиль после появления авторизации. `payload` — правки поверх схемы (`{v:1, sections:[{id,title,keys}], labels, hints}`), раздел опознаётся по схемному `id`; в `labels`/`hints` только тексты, отличающиеся от `PARAM_META`. Сервер проверяет только формат (`layoutPayloadSchema`, `layoutSchema.ts` — server-safe, его же импортирует хук), привязку к `PROMO_GROUPS`/`PARAM_META` делает клиент — изменение схемы правок данных не требует. Таблица создаётся в `getDb()`, репозиторий — `getEditorLayout`/`saveEditorLayout` (`db.ts`, оптимистичная запись одним подготовленным `UPDATE ... WHERE rev = @baseRev`).
- **API** (роут `api/ui-layout/[scope]/route.ts`, белый список scope):

| Метод / путь | Успех | Ошибки |
|---|---|---|
| `GET /api/ui-layout/promo-editor:params` | 200 `{scope, payload, rev, updatedAt}` | 404 `{error:'Вид не сохранён'}` — штатный «вида ещё нет» (клиент показывает дефолт без ошибки); 400 — неизвестный scope; 500 |
| `PUT /api/ui-layout/promo-editor:params` (`{payload, rev}`, `rev=0` — «строки нет») | 200 `{scope, rev, updatedAt}` | 409 `{error:'Вид уже изменён', rev, payload}` — сервер отдаёт актуальный вид; 400 — битый JSON, payload > 32 КБ или валидация (`fields`); 500 |

- **Чтение** — серверным компонентом страницы (`layoutServer.ts` → проп `initialLayout` → `useParamsLayout`): первый рендер сразу с кастомными настройками, без мигания «дефолт → сохранённое»; страница помечена `force-dynamic`. Бой строки/сбой БД — `null`, экран открывается дефолтом схемы.
- **Запись** — из хука `PUT` с дебаунсом 700 мс на связку `layout + labels + hints` (параллельные правки складываются в очередь, чтобы не ловить 409 собственным сохранением); состояния `saveState: idle/saving/saved/error/conflict`, `retrySave()` после сбоя, `acceptServer()` после 409. Источник истины — сервер; `localStorage[v3]` остаётся кэшем и офлайн-фолбэком: при 404 локальный кастомный вид мигрирует на сервер одним PUT (rev=0), при недоступном API редактор продолжает работать локально с индикатором «Не сохранено».
- **Границы**: вид не влияет на `promotions.settings`, состав и значения колонок и тело запроса; в JSON-панель из вида попадает только порядок (`promotionColumns(..., paramsOrder.layout)`), кастомные тексты в документ не идут. `⌘Z` вид не откатывает — это не данные документа. Свёрнутость аккордеонов — локальное состояние, на сервер не уходит.

### 5.5 Конструктор JSON «с нуля» (JSON Schema Builder)

ТЗ `json-builder.md`, спецификация `newjson.md`, план `plan-json-builder.md`. Создание JSON-документа без промо-шаблона внутри `/promo-editor`: пустой документ с 5 корневыми разделами (`metadata`, `payload`, `settings`, `audit`, `custom`), визуальный конструктор узлов с метаданными, импорт JSON и экспорт JSON Schema. Формат колонки `promotions.settings` **не меняется** — мета в документ не попадает.

- **Вход**: меню «Создать JSON» в шапке (С нуля / По шаблону… / Импорт JSON…), прямой адрес `?new=blank` (обрабатывается раньше `?id`, `?template` и черновика, URL очищается). В режимах «С нуля» и импорта включается флаг `EditorState.blank`.
- **Sidecar-мета** (`src/lib/promoEditor/nodeMeta.ts`, pure): `NodeMeta` (required/default/desc/integer/format/minLen-maxLen/min-max-multipleOf/minItems-maxItems-unique/itemType) хранится в `EditorState.meta: MetaMap` под ключом `metaPath(path)` — путь с индексами массивов, нормализованными в `*` (`settings.servers.1.host` → `settings.servers.*.host`): drag/удаление элементов не требуют переклейки меты. `Snapshot` (undo/redo) и черновик v2 (`vibe:promo-editor-draft:v2`, миграция с v1) хранят мету вместе с документом; `⌘Z` откатывает значения и мету одним шагом. Переименование ключа (`editEntry`) и удаление (`del`) переписывают/вычищают поддерево меты (`remapMeta`); `dupNode` дублирует значение + мету (у элемента массива мета общая `*`). В `settings` и тело запроса мета не попадает; в БД не сохраняется (при возврате на `?id=N` мета пустая — лечится фазой «Шаблоны» из плана).
- **Типы**: 7 типов создания (string/number/integer/boolean/null/object/array); `integer` — флаг числа (в JSON нет integer): значение `number`, валидация `Number.isInteger`, в схеме `"type":"integer"`. Массив при создании спрашивает тип элемента; у `itemType: object` сразу заводится карточка-заготовка `{}`. Смена типа через панель свойств: несовместимые меты чистятся (`pruneMetaForType`), потеря данных — модалка подтверждения («Все вложенные данные будут удалены. Продолжить?» — AC5).
- **Панель свойств узла** (`NodePropsPanel.tsx`, drawer справа; кнопки «Свойства»/«Дублировать» в шапках полей, объектов и карточек; доступны только в blank-режиме): ключ с проверкой дублей («Ключ должен быть уникальным» — AC2), значение примитива (у объекта/массива заблокировано), тип, required, default, формат email/uuid/uri, длины, min/max/multipleOf, тип элементов массива, minItems/maxItems/unique, описание. Правка — `metaSet` (undo-снимок на фокусе, как у полей).
- **Валидация real-time**: блокируются только ломающие структуру действия (пустой/дублирующийся ключ, неподтверждённая потеря); `metaIssues` — некритичные `.pe-issue` у поля (integer-дробь, границы, формат, длина, кратность, required+пусто, minItems/maxItems/unique у массивов) + сводка в «Замечаниях» и сноске. Лимиты NFR (глубина > 10, узлов > 500) — предупреждающий баннер (`docStats`).
- **Blank-гейт промо-эвристик** (решение 10 ТЗ): `BlankContext` — словарь `FIELD_META` заменён на `BLANK_META` (`labelOf(key, blank)`), сборный экран `SCREEN_GROUPS` и вкладки `SCREEN_TABS` не строятся, сегментные карты `isSegMap` и проверки `fieldIssue` (ISIN/пути картинок) молчат — пользовательские ключи не получают чужих подписей и ложных «сегментов».
- **Импорт** (`jsonImport.ts`, `ImportJsonModal.tsx` + drop .json на рабочую область): корень — обязательно объект, лимиты глубина ≤ 32 / узлы ≤ 2000, подтверждение замены непустого, типы из значений, мета пустая (`integer` — руками). Ошибки — текстом парсера, документ не трогается.
- **Экспорт схемы** (`jsonSchema.ts`): режим «Схема» в JSON-панели (только blank-режим) — draft 2020-12 по документу + метаданным; пустые разделы включаются; `required` — из меты в порядке ключей; `additionalProperties: false`; `items` гомогенного массива — из `itemType` (без меты — от первого элемента), объектные элементы — union ключей. Скачивание — `schema.json`, документ в blank-режиме — `document.json`.
- **Дерево-навигация** (`NodeTree.tsx`, кнопка «Дерево» в blank-режиме): только ключи, клик — переход + раскрытие предков + подсветка (паттерн «Перейти» из «Изменений»); a11y: `role=tree/treeitem`, ↑/↓ по узлам, →/← раскрыть/свернуть, Enter — перейти, Esc — закрыть.
- **NFR**: длинные массивы объектов рендерятся порциями по 100 карточек («Показать ещё N · всего M»); предупреждение о выходе за лимиты 10 уровней / 500 узлов.
- **Тесты**: автотесты чистых функций (`src/lib/promoEditor/__tests__/*.test.ts`) на встроенном раннере `node:test` + `--experimental-strip-types` (`npm test`) — Vitest из корпоративного реестра недоступен (403). Покрыто: `metaPath/remapMeta/pruneMetaForType/metaIssues/blankDoc`, генератор схемы (Сценарий 1, пустые разделы, required, массивы, union), импорт (корень-объект, лимиты, битый JSON). Импорт файлов в тестах — с расширением `.ts` (требование type-stripping; `allowImportingTsExtensions` в `tsconfig.json`).

### 5.6 Настройки вида по промоакции (`promotion_layouts`)

ТЗ `layout-per-promo.md`, план `plan-layout-per-promo.md`, кейсы `test-cases.md` LAYOUT-01…LAYOUT-08.
Настройки вида редактора («Параметры промоакции», «Название акции», имена блоков «Обзора») хранятся
**вместе с промоакцией** в отдельной таблице и подтягиваются при её загрузке; глобальный
`editor_layout` (раздел 5.4) остаётся дефолтом для create-режима и fallback для промоакций без своих строк.
Контракт `promotions.settings` и тело POST/PATCH промоакции **не изменились** (FR-12).

- **Таблица** `promotion_layouts (promotion_id REFERENCES promotions(id) ON DELETE CASCADE, scope CHECK IN ('params','name','overview','screens'), payload, updated_at, PK (promotion_id, scope))` — без `rev`: last-write-wins, как у самой промоакции (Д-6). Значение `screens` добавлено идемпотентной миграцией `migratePromotionLayoutScopes` (признак — текст `sql` в `sqlite_master`, пересоздание таблицы в транзакции; тест на копии боевой БД — SV-13). `PRAGMA foreign_keys = ON` включён в `getDb()` (иначе `REFERENCES` молчит и каскад FR-10 не работает); путь каталога БД — `process.env.VIBE_DB_PATH ?? cwd/data` (только тесты/отладка, не product-фича). Реализация БД вынесена в `dbCore.ts` (без `server-only`, чтобы её тестировали unit-тесты `db.test.ts`), `db.ts` — фасад с `server-only`-гардом. Функции: `getPromotionLayouts(id)` (`null` — промо нет, `[]` — своих настроек нет), `upsertPromotionLayouts(id, rows)` (транзакция: проверка существования промо + prepared upsert, `updated_at` вручную), `getEditorLayouts(scopes)` — один SELECT для SSR-сида.
- **Payload'ы**: `params`/`name` — существующая `layoutPayloadSchema`; `overview` — `{v:1, labels}` (`overviewLayoutSchema`: ≤64 записей, подпись ≤80, server-safe `layoutSchema.ts`); `screens` — `{v:2, screens:{<screenId>:{labels,hints,templates,order}}}` (`screensPayloadSchema`: относительные пути узлов, индекс элемента только последним сегментом, шаблоны с `{n}`, списки порядка; лимиты Д-6 — `layoutLimits.ts`). Типы `PromotionLayouts` (ответ GET) и `PromotionLayoutsPatch` (тело PUT); `LAYOUT_SCOPES` пополнился глобальными scope'ами `promo-editor:overview` и `promo-editor:screens` (PUT в них валидируются `overviewLayoutPutSchema`/`screensLayoutPutSchema`).
- **API** `api/promotions/[id]/layout/route.ts` (id — только `/^\d+$/`):

| Метод / путь | Успех | Ошибки |
|---|---|---|
| `GET /api/promotions/:id/layout` | 200 `{layouts:{}}` — своих строк нет; `{layouts:{params:{payload,updatedAt},…}}` — битый payload scope отсутствует в ответе (`console.error`, паттерн `readLayout`) | 400 `Некорректный id`; 404 `Промоакция не найдена`; 500 |
| `PUT /api/promotions/:id/layout` (`{layouts:{params?,name?,overview?,screens?}}`, strict) | 200 `{ok:true, savedAt}` | 400 `Некорректный JSON`, `Ошибка валидации` + `fields` с полным путём записи (`screens.<id>.labels.<путь>`), тело > 256 KiB (4 × 64 KiB, проверка bytes до parse); 404; 500 |

- **Fallback-цепочка (Д-4)** — на клиенте, чистая функция `resolveLayoutFor(own, global)`: своя строка → глобальный `editor_layout` scope'а → дефолты схемы. При загрузке промоакции (единый `loadPromotion` в `PromoEditor.tsx` для `?id=`, модалки, `?template` и «По шаблону») сначала fetch промо, затем `fetchPromotionLayouts`; сбой вида не блокирует работу — баннер «Не удалось загрузить вид — показан глобальный».
- **Матрица поведения**:

| Режим | Вид при входе | Правка вида | Сохранение вида |
|---|---|---|---|
| create (новый / `?template` / «С нуля») | глобальный `editor_layout` → дефолты | дебаунс-PUT на глобальный scope (как раньше, FR-7) | после успеха кнопки: `PUT /api/promotions/:id/layout` |
| edit (`?id=N`, загрузка из модалки) | своя → глобальный → дефолты | только локально, PUT на глобальный scope выключен (`autoSave:false`, Д-3/FR-8) | только кнопка «Сохранить в базу» (Д-2) |
| blank-конструктор | только глобальный (per-promo нет, O-1) | params/name — как create; имена «Обзора» не сеем и не пишем | — |

- **Клиент**: `useParamsLayout` получил `opts.autoSave` (false — ни одного PUT, localStorage-кэш глобального scope не трогается), `opts.serverInitial` (базис rev в create-режиме «по шаблону» — глобальная строка) и reseed-эффект: смена идентификатора `initial`/`serverInitial` пересобирает layout-контекст целиком (FR-6, без remount'а редактора); ключ кэша localStorage выводится из scope (`vibe:promo-editor-layout:{params|name|overview}:v1`, А-4, legacy v3/v2/v1 мигрируют и удаляются). `useOverviewLayout.ts` — имя-хук имён «Обзора» по тому же паттерну (посев сервер→кэш, дебаунс-PUT в create, источник — `EditorState.labels`). Редьюсер `load` принимает `labels` и `views` (вид экранов уже нормализован под загружаемый документ) и выставляет их **до** baseline — применённый вид не рисует ложных «измен.» (FR-5/AC-2). Порядок root-ключей из name-layout в документ больше **не применяется**: эффект, который это делал, удалён (Д-16/FR-21), порядок отображения живёт только в настройках вида (AC-19).
- **Сохранение (FR-1/FR-2, Д-7)**: после успеха POST/PATCH промо `handleSave` шлёт `PUT /api/promotions/:id/layout` всеми тремя настройками (пустой против дефолтов diff шлётся как есть — первое сохранение фиксирует вид за промо). Неудача — промо не откатывается, янтарный баннер «Промоакция сохранена. Вид не сохранён — Повторить» (тот же PUT); 404 — «Промоакция уже удалена — сохранение вида невозможно»; id-гейт: к ответу промоакция другая — результат молча выбрасывается. В edit-режиме на экранах — хинт «Настройки вида сохраняются вместе с промоакцией» (Р-4).

## 6. Дизайн-система

Цвета заданы в `../../tailwind.config.ts`:
- `brand` — фиолетовый, основной `#5144f5` (`brand-500`), шкала 50–900;
- `accent` — оранжевый/жёлтый `#fea20f` (`accent-500`), `#ffb73d` (`accent-400`);
- `sky-400` — голубой `#33a1e4`, `sky-500` — `#085eab`;
- `surface` и `muted` — светлые фоны и серые тексты.

Шрифт: Rubik (латиница и кириллица, веса 400, 500, 700). Названия компаний в карусели партнёров используют отдельные латинские шрифты.

Общий визуальный язык:
- скругления крупные: карточки и формы от 32 до 36 px;
- объёмные круги: `radial-gradient(circle at 35% 28%, #fff, #e3e0ff, #c9c4ff)` и внутренняя тень снизу;
- плавающие шары и кольца: голубой, фиолетовый, жёлтый;
- для hover и анимаций используются отдельные свойства `translate`, `scale`, `rotate`, чтобы не конфликтовать с transform из Tailwind;
- глобальный стиль `h3` задаёт цвет, поэтому цвет заголовка на тёмном фоне задаётся через `!text-...`;
- `prefers-reduced-motion` отключает все анимации шаров, колец и плавающих элементов.

Основные группы классов в `globals.css`: `.logo-*` (шапка и подвал), `.reg-*` и `.form-*` (форма заявки), `.success-*` (экран успешной отправки), `.reject-*` (критерии отказа), `.process-*` (шаги подхода), `.team-*` (команда), `.ball-*` (шары в «Подробнее о подходе»), `.back-btn` (кнопка «Назад»), `.pe-*` (редактор JSON промоакции, раздел 5.3).

## 7. Блоки страницы и оверлеи

Логотип (`Logo`): знак-трискель из трёх закрученных лепестков с градиентом от розового `#f3d0e3` к фиолетовому `#8a6baf` и название `Vibe Venture` капсом. Первые буквы сплошные с градиентом, второе слово набрано параллельными линиями, как в образце `kanban/example/Logo/Logo_2.png`. Тон задаётся пропом `tone` (`light` для тёмного фона, `dark` для светлого), размер — пропом `size` (`md` 34 px со полосками, `sm` 26 px без них). При наведении лепестки доворачиваются на 120°. Тот же знак лежит в `../../src/app/icon.svg` — иконке вкладки.

Шапка (`Header`): логотип, ссылки «О нас» (`#about`), «Для кого» (`#audience`), «Вопросы» (`#faq`), «Редактор JSON» (`/promo-editor`, `next/link`), кнопка «Хочу к ангелам» (открывает форму, класс `.btn-lilac`). На мобильных — бургер-меню. Подвал (`Footer`): логотип, ссылка на Telegram `@vibe_help`, копирайт.

Главная (`Hero`):
- первый экран: заголовок «Упаковываем ИИ-стартапы для встречи с ангелами», кнопки «Получить разбор проекта» (форма) и «Как мы работаем» (`DetailOverlay`);
- карусель партнёров (`PartnersCarousel`);
- «О нас» (`#about`): «Не даём деньги. Даём путь к ним.» и `ValueTimeline` — четыре шага: «Собираем историю», «Репетируем с ангелами», «Знакомим с инвесторами», «Доводим до чека». Круги с иконками на пунктирной линии, номера 01–04 чередуются сверху и снизу, на мобильных шаги идут списком. Под ним кнопка «Получить разбор проекта» и ссылка «Как мы работаем»;
- «Кому мы полезны» (`#audience`): три карточки аудитории.

FAQ (`Faq`, `#faq`): 10 вопросов в 3 блоках: «Процесс и механика» (5), «Условия и экономика» (3), «Критерии отсева» (2). Тексты лежат в `faqData.ts`. Блок раскрывается кликом по заголовку, внутри блока одновременно открыт один ответ. В свёрнутом блоке видны только иконки вопросов. По умолчанию раскрыт блок «Условия и экономика».

«Подробнее о подходе» (`DetailOverlay`):
- шаги отбора с карточками и объёмными иконками;
- «Критерии отказа» (`RejectCriteria`): фиолетовая панель слева с иллюстрацией и правый список. Иллюстрация — SVG `RejectIllustration`: документ, корзина и знак запрета. Критерии: академические пет-проекты без коммерческого применения, ИИ ради ИИ без бизнес-модели. Значки критериев — жёлтые кружки с косой чертой;
- команда из трёх человек (`TeamCard`): фото 4:5 с градиентной подложкой, роль и имя поверх, описание ниже, при ошибке загрузки показываются инициалы;
- фон: большой голубой шар и один жёлтый шар, которые медленно движутся;
- кнопка «Назад» (закрывает оверлей) и итоговый блок «Готовы начать?» с кнопкой «Получить разбор проекта».

Форма заявки (`ApplicationForm`): модальное окно со скруглением 36 px, три подвижных сине-фиолетовых шара внутри. Поля и чипы стадий при наведении приподнимаются и подсвечиваются, при фокусе появляется фиолетовое кольцо. Поля с ошибкой остаются с красной рамкой.

Экран успешной отправки (`SuccessOverlay`): та же карточка, что у формы (`.success-modal`, скругление 36 px, светлый ободок, градиентный фон), три дрейфующих шара (`.success-circle`) и кнопка закрытия формы (`.reg-close`). Галочка — объёмный сине-фиолетовый шар (`.success-badge`), прогресс-бар отсчёта (`.success-progress`), кнопка «Понятно» (`.success-btn`). Автозакрытие через 3 с ставится на паузу при наведении и фокусе внутри карточки и отменяется, когда отсчёт дошёл до конца.

## 8. Известные ограничения

- Фото команды лежат в `../team` (`alexey.jpg`, `daria.jpg`, `igor.jpg`) и подключены в `DetailOverlay.tsx` локальными путями. Это стоковые портреты, подписанные именами и ролями команды. Нужно заменить их реальными фото (достаточно положить файлы с теми же именами).
- Заявки хранятся в локальном SQLite-файле `../../data/applications.db` (в `.gitignore`). На serverless-хостингах с неперсистентной ФС он не сохранится. Нужна внешняя БД. Интерфейса для смены статуса заявки нет.
- Визуальная проверка блоков в браузере выполнялась выборочно (иллюстрация отказа проверена в headless-Chrome). Движение шаров и геометрия таймлайна на реальной странице не проверялись.
- Не запускайте `npm run build`, пока работает `npm run dev`: сборка портит `.next`.
- Служебные файлы `.idea/*`, `../../vibe-venture3.iml`, `*.log`, `data/`, `exports/` перечислены в `.gitignore` и в индексе git не числятся (проверено 26.10.2026). Файла `notes.md` в репозитории нет.
- Многие файлы проекта ещё не закоммичены (`git status`: README, `../../scripts`, `src/lib/`, `src/app/api/`, `public/` и др. — untracked).
- Текст в `about-section-plan.md` — устаревший план раздела «О нас», он уже реализован.

## 9. Процесс работы

- Каждое изменение дизайна записывается в `change.md` в конец файла, с датой и списком затронутых файлов.
- Перед завершением правок запускаются `npm run typecheck` и при необходимости `npm run lint`.
- Тексты лендинга и логика оверлеев и формы при редизайне не меняются.

## 10. Планы

Нужно решить и добавить:
1. Реальные фото команды.
2. (Сделано 24.10.2026) Серверная отправка: `POST /api/applications`, SQLite (`../../src/lib/db.ts`), общая Zod-схема `src/lib/applicationSchema.ts`. Таблица `applications`: id, full_name, email, telegram, pitch_deck_url, project_stage, status (`created`/`in_progress`/`done`/`cancelled`, по умолчанию `created`), created_at.
3. Тесты (юнит и e2e) и CI.
4. Закоммитить текущие изменения.
5. Интерфейс смены статуса заявки и перенос хранилища на внешнюю БД для хостинга.
6. (Сделано 05.11.2026) Таблица `promotions` в SQLite по модели `promotions.md` и CRUD API `/api/promotions` (раздел 5.2). (Сделано 14.11.2026) UI для промоакций — редактор `/promo-editor` (раздел 5.3, план `plan-promo-service.md`). (Сделано 15.11.2026) Серверное хранение вида «Параметров промоакции» — таблица `editor_layout`, API `/api/ui-layout` (раздел 5.4, модель `editor-layout.md`). Осталось: наполнение таблицы данными; решение о защите `/api/promotions` (эндпоинт и редактор публичны, без авторизации); из прототипа не перенесены: палитра ⌘K, переименование экранов, тёмная тема.

## 11. CSV-выгрузка

Локально: `npm run export:csv` (`../../scripts/export-applications.mjs`), подробности в `../../README.md`. Результат: `exports/applications.csv` (UTF-8 BOM, разделитель `;`, защита от формул Excel). Нет базы: код 1, CSV не создаётся. База пуста: CSV только с заголовком.
