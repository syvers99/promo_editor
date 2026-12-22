# Таблица `editor_layout` — сохранение вида экранов редактора

Вид экранов редактора («Параметры промоакции», «Название акции», имена блоков «Обзора», экраны
dокумента — подписи, пояснения, шаблоны элементов и порядок отображения) хранится на сервере и переживает
перезагрузку, очистку `localStorage` и смену браузера/машины. На содержимое промоакции
(`promotions.settings`, состав колонок, тело запроса) вид не влияет. План фичи:
`plan-params-layout-persistence.md`; вид экранов документов добавлен планом
`plan-screen-view-persistence.md` (ТЗ `screen-view-persistence.md`) и лежит уже в двух таблицах —
глобальный `editor_layout` (эта страница) и своя строка промоакции `promotion_layouts` (`spec.md` §5.6).

## Конструктор: переименование полей и добавление пояснений (Р-5 — закрыто 28.11.2026)

Закрыто доработкой `screen-view-persistence.md` / `plan-screen-view-persistence.md` (фаза C). Аффорданс
сохранился (карандаш у названия = подпись, карандаш под полем = пояснение, своё название подсвечивается
`pe-f-renamed`, tooltip показывает исходное), но сменилось **хранилище** и появились **два ограничения**:

- Карандаш есть у скаляра, объекта, карты сегментов, шапки массива и **карточки элемента массива**; у поля
  **внутри** элемента (`limits[0].title`) его нет вовсе — путь с индексом не на конце закрыт и схемой,
  и рендером (Д-20).
- Подписи/пояснения/порядок экранов документа больше **не пишутся** в `promo-editor:name` (Д-4): их дом —
  `promotion_layouts.scope='screens'` с fallback на глобальный `promo-editor:screens` (payload `v:2`).
- Заголовок карточки элемента = точечная подпись (`labels.<путь массива>.<индекс>`) → шаблон массива
  (`templates.<путь массива>` с `{n}`, отсчёт от 1) → служебное `k[i]` (Д-18). У скалярного массива
  (чипсы) доступна только шапка с шаблоном.
- Порядок отображения правится drag'ом только в режиме `Порядок: интерфейс` (переключатель один на
  редактор, в его header, Д-15); в режиме `JSON` дроп по-прежнему меняет порядок ключей в `settings`
  (Д-1, Д-16). В «интерфейсе» документ, `settings`, тело запроса и счётчик «N измен.» не меняются.
- `editEntry` (переименование ключа) и `reorder`/`dupNode`/`del` элемента массива переносят записи вида
  **тем же** действием редактора — `⌘Z` откатывает документ и вид одним шагом (Д-13, Д-18); осиротевшие
  записи снимает `pruneScreenViews` перед PUT с тостом и «Отменить» (Д-10).

### Механизм (актуальный)

| Компонент | Роль |
|---|---|
| `useParamsLayout(PROMO_GROUPS)` | макет колонок promotions, scope `params` (`ParamsLayoutApi<PromoParams>`) |
| `useParamsLayout(nameGroups)` | макет сборного экрана «Название акции», scope `name` — только секции и их тексты, без вложенных путей экранов |
| `useScreensLayout.ts` | граница с сервером для вида экранов: diff, дебаунс 700 мс, `dirty`/`saveState`/`retrySave`/`acceptServer`, localStorage-кэш scope'а |
| `screenViews.ts` | чистое ядро: `normalizeScreenViews`, `pruneScreenViews`, `renameViewRecord`, `shiftArrayViewRecords`, миграционное чтение старой формы |
| `useScreenViews.ts` (`useScreenViewStore`) | единый ответ «что показывает узел и можно ли его править»: адреса записей, тексты, порядок детей, шаблоны, заголовки элементов |
| `fields/contexts.ts` → `ScreenViewContext`, `NodeTextContext`, `OrderModeContext` | доступ потомков `DocScreen` к магазину вида и режиму перестановки (прежний `OrderContext<string>` удалён) |
| `fields/{NodeTextProvider,NodeHint}.tsx` | рендер подписи/пояснения по правилу «индекс не на конце пути» (Д-20) |
| `useLabelEdit.tsx` | Хук переименования: `renaming`, `draft`, `commitRename`, `editText`, `editButtons` |
| `fields/{ScalarField,ObjectField,SegmentField,ArrayField}.tsx` | карандаши через магазин вида; у `ArrayField` — карандаш карточки элемента и карандаш шаблона в шапке |

### Сохранение

Правки вида экранов уходят в scope `screens`: в edit-режиме — своя строка `promotion_layouts`
(PUT вместе с «Сохранить в базу»), в create — глобальный `editor_layout` дебаунсом (FR-6/FR-7).
`promo-editor:name` остался ответственным только за сборный экран «Название акции». Как и раньше,
правки вида не влияют на содержимое `promotions.settings` — это только настройка интерфейса (FR-18).

### История (создано 2026-11-26, закрыто 28.11.2026)

1. Создан хук `src/components/promo-editor/fields/useLabelEdit.tsx` — живёт, используется и сейчас
2. Добавлен `OrderContext<string>` в `contexts.ts` — **удалён** фазой C, его место заняли
   `ScreenViewContext`/`NodeTextContext`
3–5. Wrapper `docLabels` над `nameOrder`, `<OrderContext.Provider>` над `DocScreen`, карандаши в
   `ScalarField` — **заменены** магазином `useScreenViewStore` поверх вида экранов (шаг C2): у сборного
   экрана «Название акции» свои тексты живут в макете scope `name`, у экранов документа — в scope `screens`
6. Рефакторинг `NameScreen` (`fieldHead`, `hintNode`) — сделан шагом C10: маршрутизация дропа по режиму,
   effect порядка root-ключей удалён (Д-16)

## Модель

- Одна строка = один экран: `scope` — ключ экрана; белый список — `LAYOUT_SCOPES`
  (`layoutSchema.ts`, константы — `layoutLimits.ts`): `promo-editor:params`, `promo-editor:name`,
  `promo-editor:overview` и `promo-editor:screens` (ключи экрана — `id` секций `PROMO_GROUPS` и имена
  ключей документа; `overview` — имена блоков «Обзора», `screens` — подписи/пояснения/шаблоны/порядок
  экранов документа, payload `v:2`, ТЗ `screen-view-persistence.md`).
  Добавление вида для нового экрана = новый scope, новая таблица не нужна.
- `owner` — место под будущий пер-профиль; авторизации в проекте нет, все работают с `shared`
  (вид глобальный на редактор: два оператора меняют названия друг у друга).
- `rev` — счётчик версий для оптимистичной записи (`PUT` с чужим `rev` → 409), растёт сервером.
- `payload` — JSON-строка: правки поверх схемы, не слепок экрана. Сервер проверяет только формат
  (`src/lib/promoEditor/layoutSchema.ts`), семантику знает клиент: незнакомые `id` разделов и
  ключи полей он срезает при чтении (`normalizeLayout`/`normalizeTexts`), поэтому изменение
  состава `PROMO_GROUPS`/`PARAM_META` не требует миграции данных. Мусор от битых клиентов
  переживает PUT, но следующий корректный PUT присылает уже нормализованный payload.

## Структура

| # | Колонка | Тип | NOT NULL | Default | Описание |
|---|---------|-----|----------|---------|----------|
| 1 | `scope` | `TEXT` | ✅ (PK) | — | Ключ экрана (`promo-editor:params`) |
| 2 | `owner` | `TEXT` | ✅ | `'shared'` | Владелец вида (пер-профиль — после авторизации) |
| 3 | `payload` | `TEXT` | ✅ | — | JSON вида, ≤ 32 КБ (для `promo-editor:screens` — ≤ 64 КБ, `payloadMaxBytesForScope`), формат — ниже |
| 4 | `rev` | `INTEGER` | ✅ | `1` | Версия для оптимистичной записи (409 при несовпадении) |
| 5 | `updated_at` | `TEXT` | ✅ | `strftime(...now)` | UTC, проставляется при каждой записи |

## DDL

```sql
CREATE TABLE IF NOT EXISTS editor_layout (
    scope      TEXT PRIMARY KEY,
    owner      TEXT NOT NULL DEFAULT 'shared',
    payload    TEXT NOT NULL,
    rev        INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
```

Создаётся вместе с остальными таблицами внутри `getDb()` (`src/lib/db.ts`), отдельных миграций нет.

## Формат payload (`v: 1`)

Формат `v: 1` описывает макет одного экрана («Параметры промоакции», «Название акции»). Для
`promo-editor:screens` используется `v: 2` — словарь по экранам документа с относительными путями узлов
(`{v:2, screens:{<screenId>:{labels,hints,templates,order}}}`); он описан в `screen-view-persistence.md` §6.1
и в `spec.md` §5.3, здесь — только общий для обоих механизм.

```json
{
  "v": 1,
  "sections": [
    { "id": "periods",  "title": "Сроки",                "keys": ["duration", "start_datetime", "end_datetime", "join_start_datetime", "join_end_datetime"] },
    { "id": "identity", "title": "Идентификатор и статус", "keys": ["active", "auto_consent", "priority", "version"] },
    { "id": "main",     "title": "Основное",              "keys": ["type", "name", "description", "extended_description", "campaign", "technical_description", "class", "channel"] }
  ],
  "labels": { "name": "Название на экране", "priority": "Вес показа" },
  "hints":  { "priority": "Чем больше, тем раньше клиент увидит акцию" }
}
```

- Раздел опознаётся по схемному `id` (`PROMO_GROUPS`), а не по названию — переименование порядок не ломает.
- `labels`/`hints` содержат **только** тексты, отличающиеся от `PARAM_META` (клиентские
  `sectionTitle`/`fieldText` возвращают `null` при совпадении с исходным) — «исходный вид» = payload без правок.
- Разделы вне порядка и поля без правок едут в `sections` как есть, с схемными `title`.
- Ограничения входа: payload ≤ 32 КБ, разделов ≤ 32, полей в разделе ≤ 64, `id`/ключ ≤ 64,
  `title` ≤ 80, подписи ≤ 60, пояснения ≤ 160, записей в `labels`/`hints` ≤ 64
  (константы — `layoutLimits.ts`, их же использует клиент при вводе и в квоте).
  Для `screens` (Д-6) те же классы потолков, но другие числа: payload ≤ 64 КБ, ключ узла ≤ 96,
  ≤ 128 подписей, ≤ 128 пояснений и ≤ 32 шаблона на экран, ≤ 64 узла с порядком, ≤ 64 ключа в списке.

## API

Роут `src/app/api/ui-layout/[scope]/route.ts` (runtime `nodejs`, `force-dynamic`).
`scope` сверяется по белому списку `LAYOUT_SCOPES` — произвольные ключи писать нельзя.

Тот же контракт для всех экранов редактора: `promo-editor:params`, `promo-editor:name`,
`promo-editor:overview` и `promo-editor:screens`. Ветка разбора payload (`layoutPayloadSchemaFor` /
`parseLayoutPut`) и потолок байт (`payloadMaxBytesForScope`) выбираются по scope, `rev`/409 — общий;
разбор вынесен в server-safe `layoutSchema.ts`, поэтому покрыт unit-тестами (`layoutSchema.test.ts`).

| Метод / путь | Успех | Ошибки |
|---|---|---|
| `GET /api/ui-layout/promo-editor:params` | 200 `{ scope, payload, rev, updatedAt }` | 404 `{error:'Вид не сохранён'}` — штатный «вида ещё нет»; 400 — неизвестный scope; 500 |
| `PUT /api/ui-layout/promo-editor:params` | 200 `{ scope, rev, updatedAt }` | 409 `{error:'Вид уже изменён', rev, payload}` — `rev` клиента устарел; 400 `{error:'Ошибка валидации', fields}` с полным путём записи (`screens.<id>.labels.<путь>`); 400 — битый JSON / payload сверх потолка scope'а (32 КБ, для `screens` — 64 КБ, байты проверяются до parse); 500 |

Тело `PUT` — `{ payload, rev }`, где `rev` клиента = 0 означает «строки на сервере нет»
(первый PUT вставляет строку; если строку успели создать — 409 с чужим payload).

## Клиентское поведение

- Стартовый вид читает серверный компонент страницы: `readAllLayouts()` — **один** SELECT на четыре
  scope'а (`params`, `name`, `overview`, `screens`) и один проп `initialLayouts` на `PromoEditor`;
  первый рендер сразу с кастомными настройками, без мигания «дефолт → сохранённое». GET глобального
  `screens` клиентом не вызывается, поэтому SSR-сид — единственный канал глобального вида экранов.
- Каждый экран — свой экземпляр хука со своим scope и localStorage-ключом (`storageKeyFor(scope)` →
  `vibe:promo-editor-layout:{params|name|overview|screens}:v1`); серверная механика общая.
- Запись — `PUT` с дебаунсом 700 мс на связку `layout + labels + hints` (для `screens` — на весь diff
  вида экранов); в очереди не один снимок, а летящий запрос + догоняющий его более свежий diff.
- Состояние показывает **один чип в header редактора** (`ViewStatusChip`) на все четыре источника вида,
  он работает и при `autoSave:false` (edit-режим): «Вид сохранён» / «Правки вида: N — не сохранены» /
  «Сохраняем вид…» / «Вид не сохранён: <причина>» + «Повторить» / 409 «Вид уже обновлён другим
  редактором» + «Показать серверный»·«Записать мой» / квота с модалкой путей. Прежний per-screen
  `LayoutControls` удалён (Д-8, Д-19).
- Правки вида не теряются молча: уход с `dirty`-видом (`Назад`, `Новая`, `Загрузить…`, импорт) — confirm
  «Сохранить и выйти / Выйти без сохранения / Отмена», закрытие вкладки — `beforeunload` (Д-9).
- `localStorage[vibe:promo-editor-params-layout:v3]` (для «Названия акции» —
  `vibe:promo-editor-name-layout:v1`) остаётся кэшем и офлайн-фолбэком; при
  первом запуске после включения серверного хранения локальный вид мигрирует на сервер одним PUT.
- Отказ API не блокирует работу: вид меняется локально, чип показывает причину, повтор — по кнопке.
- Сброс — одна операция «Сбросить вид» в header (Д-19): отправляет на сервер дефолтный payload по всем
  scope'ам вида сразу, включая имена блоков «Обзора», — сброс у всех операторов.
- В edit-режиме (`?id=`) PUT на глобальные scope'ы не отправляется вовсе: правки вида уходят вместе с
  «Сохранить в базу» в свою строку `promotion_layouts` (`spec.md` §5.6).
- Свёрнутость аккордеонов раздела (по умолчанию раскрыт только первый раздел текущего порядка) —
  локальное состояние, в payload и кэш не попадает. Режим `Порядок: интерфейс · JSON` — тоже сессия
  и черновик create (`orderMode`), а не настройка вида.

## Примечания

- `payload` сервер не интерпретирует: состав разделов/полей эволюционирует на клиенте.
- 404 — не ошибка: при первом заходе клиент показывает дефолт схемы и не показывает баннер.
- `updated_at` проставляется вручную при каждой записи (DEFAULT работает только при INSERT).
- История правок не ведётся: сервер хранит только текущее состояние вида.
