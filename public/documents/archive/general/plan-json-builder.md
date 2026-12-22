# План реализации: конструктор JSON «с нуля» (JSON Schema Builder)

> Дата: 2026-11-21. Связанные документы: ТЗ [json-builder.md](json-builder.md), спецификация [newjson.md](newjson.md), `spec.md` §5.3–5.4, `promo.md`, `test-cases.md`.
> Реализация — расширение `/promo-editor`; объём — вся спецификация `newjson.md`, шаги сгруппированы в фазы A–G (+ опциональная фаза «Шаблоны»). Шаги зависят только последовательно внутри фазы, между фазами — по номерам.

## 1. Цель

Создание JSON-документа с нуля (пустой документ с 5 корневыми разделами), полный CRUD узлов с 7 типами, панель свойств узла (required/default/валидация/description) в sidecar-метаданных, дерево-навигация, импорт JSON, экспорт JSON/JSON Schema, NFR и AC1–AC5. Контракт `promotions.settings` не меняется. Решения и обоснование — ТЗ §2; здесь — порядок работ.

## 2. Ключевой контекст (что уже есть в коде)

| Факт | Где |
|---|---|
| `createInitialState()` жёстко берёт шаблон `defaultDoc()` | `src/components/promo-editor/state.ts:92–93`; `load` пересоздаёт состояние через него (`:239`) |
| Экшены CRUD: `addItem`/`addChild`/`arrPush`/`editEntry`/`del`/`arrAdd`/`reorder` + undo-снимки `withUndo`, `Snapshot = { doc, params }` | `state.ts:57–90` |
| `?template=N` и «Создать JSON» → `LoadRecordModal mode="template"` → `createFromTemplate` | `PromoEditor.tsx:237–258`, `:412`, `:631`, `:709`; `LoadRecordModal.tsx:74–163` |
| Экспорт: `copyText` (clipboard + `execCommand`-фолбэк), `download` (`Blob`+`createObjectURL`), имена `fileNameFor(mode)` | `JsonPanel.tsx:21`, `:42`; `jsonSlices.ts` (`SliceMode = 'doc'|'page'|'tab'|'params'|'payload'`) |
| Импорта файлов нет; единственный ввод JSON — `JSON.parse` промоакции (фолбэк на шаблон!) и черновик | `payload.ts:129–135` |
| Метаданные узлов отсутствуют; типы значений — `typeOf` | `docModel.ts:181` |
| Ключ путей для UI-состояния — `pathText` (сегменты через `.`, индексы как есть) | `docModel.ts:239–243`, используется в `collapsed`, diff |
| Некритичные замечания у полей — `fieldIssue` (паттерн для новых проверок) | `docModel.ts:255` |
| Подписи/иконки экранов — словарь по имени ключа, фолбэк `labelOf(k) → k`; сборный экран и вкладки захардкожены под промо | `fieldLabels.ts` (`FIELD_META`), `fieldMeta.ts` (`screenList`, `SCREEN_GROUPS`) |
| Сегментные карты — эвристика `isSegMap` + исключений-сторож `NO_SEG` | `docModel.ts:200` |
| Черновик `vibe:promo-editor-draft:v1` (debounce 500 мс, только create-режим) | `PromoEditor.tsx:165–176` |
| Панель-«ящик» справа, фокус-трап модалок, HTML5-drag элементов | `JsonPanel.tsx`, `useFocusTrap.ts`, `useDragReorder.ts` |
| Тип в модалке редактирования: 6 типов, без integer; смена типа = «значение как есть» | `EditItemModal.tsx` (`EditType`) |
| Тестов нет; гейты: `npm run typecheck`, `npm run lint`, `npm run build` | `package.json`, README |

## 3. Новые файлы и точки изменений

```
src/lib/promoEditor/
  nodeMeta.ts            # НОВЫЙ (pure): NodeMeta, MetaMap, metaPath, remapMeta,
                         # pruneMetaForType, metaIssues, BLANK_META, потолки
  jsonSchema.ts          # НОВЫЙ (pure): generateJsonSchema(doc, meta)
  jsonImport.ts          # НОВЫЙ (pure): parseImport(text) → {doc} | {error}, лимиты, blankDoc()
src/lib/promoEditor/__tests__/
  nodeMeta.test.ts, jsonSchema.test.ts, jsonImport.test.ts   # НОВЫЕ (vitest)
src/components/promo-editor/
  NodePropsPanel.tsx     # НОВЫЙ: панель свойств узла
  NodeTree.tsx           # НОВЫЙ: дерево-навигация
  ImportJsonModal.tsx    # НОВЫЙ: выбор файла + разбор + подтверждение замены
  ConfirmModal.tsx       # НОВЫЙ: подтверждение потери данных (AC5)
  state.ts               # meta в EditorState/Snapshot, экшены metaSet/dupNode,
                         # remap в editEntry/del, blank во «load»
  PromoEditor.tsx        # меню создания, ?new=blank, черновик v2, wiring панелей, dnd-импорт
  AddFieldModal.tsx, EditItemModal.tsx   # integer, тип элементов массива, ConfirmModal
  JsonPanel.tsx, jsonSlices.ts           # режим 'schema'
  fields/Entry.tsx, fields/ArrayField.tsx, fields/ScalarField.tsx  # кнопка «…» → панель,
                         # inline-замечания metaIssues, порционный рендер, blank-гейт isSegMap
  fields/contexts.ts     # blank-флаг в контекстах
src/app/globals.css      # .pe-tree-*, .pe-props-*, .pe-menu-*, .pe-chunk-*
```

## 4. Пошаговые шаги

### Фаза A. Модель метаданных и вход «С нуля»

**Шаг 1. Библиотека мет и тестовая инфраструктура.**
`nodeMeta.ts` — типы и pure-функции по ТЗ §4: `metaPath` (числовые сегменты → `*`), `remapMeta(meta, from, to|null)` — префиксное переписывание/вычистка подпути, `pruneMetaForType(meta, type)` — сброс несовместимых полей (матрица ТЗ §6), `metaIssues(path, value, meta)` — массив замечаний для §7 ТЗ, `BLANK_META` (RU-подписи 5 разделов), потолки (`DESC_MAX=500` и т. п.).
Туда же `blankDoc()` (или в `jsonImport.ts`): `{metadata:{},payload:{},settings:{},audit:{},custom:{}}`.
Vitest: `npm i -D vitest`, скрипт `"test": "vitest run"`, `vitest.config.ts` (alias `@` → `src`), первые тесты на `metaPath`/`remapMeta`.

**Шаг 2. Состояние: meta + undo + черновик.**
`state.ts`: `EditorState.meta: MetaMap`; `Snapshot` дополнить `meta` (undo/redo катает мету вместе с doc); экшены `{t:'metaSet'; path; patch|null}` (undo-снимок, `patch:null` — удаление ключа карты) и `{t:'dupNode'; path}` (клон значения + префикса меты, ключ `X copy`/`X copy N`, элемент массива — вставка после источника); в `editEntry` — вызов `remapMeta` при переименовании, в `del` — вычистка поддерева. `load` принимает `meta` (по умолчанию `{}`) и `blank: boolean`.
`PromoEditor.tsx`: черновик `vibe:promo-editor-draft:v2` = `{doc, params, meta, blank}`; чтение v1 → миграция `meta={}, blank=false`, удаление v1 (паттерн миграций — `useParamsLayout`).
Гейт: `npm run typecheck && npm run lint && npm test`.

**Шаг 3. Вход «С нуля».**
`PromoEditor.tsx:631`: кнопка «Создать JSON» → меню (`pe-menu`, свои useFocusTrap/Esc; пункты «С нуля», «По шаблону»): «С нуля» → `dispatch({t:'load', snap:{doc:blankDoc(), params:initialParams, meta:{}}, mode:'create', id:null, blank:true})`.
URL `?new=blank` — обработка раньше `?template` и черновика, затем чистка URL (`history.replaceState`).
Blank-гейт промо-эвристик (решение 10 ТЗ): `blank` во `FieldLabelsContext` (`labelOf(key, blank)` → `BLANK_META[key] ?? key`); `screenList`/`SCREEN_GROUPS` — сборный экран не строить при `blank`; `Entry.tsx` — `isSegMap` не применять при `blank` (гейт через контекст).
Проверка: `?new=blank` → 5 пустых разделов, RU-подписи из `BLANK_META`, свои ключи не получают промо-подписей, черновик переживает F5.

### Фаза B. Типы, создание, смена типа, дублирование

**Шаг 4. Семь типов в модалках.**
`AddFieldModal`/`EditItemModal`: список типов `string/number/integer/boolean/null/object/array`; `integer` → значение `number` + `metaSet(path,{integer:true})`; при выборе `array` — обязательный выбор типа элемента → `metaSet(path,{itemType})`, создание `[]`, у `itemType:'object'` — первая карточка-заготовка `{}` («+ элемент» клонирует её — существующий `arrAdd`).

**Шаг 5. Смена типа с подтверждением (AC5) + дублирование.**
`ConfirmModal.tsx` (overlay + focus trap, заголовок «Все вложенные данные будут удалены. Продолжить?»). В `EditItemModal`: при смене структуры на примитив (непустая) / примитива в структуру / неприменимой конвертации примитивов — перед `editEntry` показ ConfirmModal; после `editEntry` — `metaSet(pruneMetaForType)`. Кнопка «Дублировать» в меню узла → `{t:'dupNode'}`.

### Фаза C. Панель свойств узла

**Шаг 6. NodePropsPanel.**
Кнопка «…» в шапке каждого узла (`Entry/ObjectField/ArrayField/ScalarField`; переезд существующих «✎/✕») → открывает `NodePropsPanel` (в состоянии редактора — `propsPanelPath: JsonPath | null`). Состав полей — матрица ТЗ §6, запись `metaSet`, переименование ключа — через существующий `editEntry` (валидация дублей — там же). Раскладка: `xl:` (≥1280px) — третья колонка, ниже — drawer по образцу `JsonPanel` (scrim, Esc). Стилизация `.pe-props-*` на токенах `--pe-*` + тёмная тема.
Для узлов внутри массивов панель показывает мету `[*]`-пути (общую для элементов).

### Фаза D. Валидация в реальном времени

**Шаг 7. metaIssues в UI.**
`ScalarField` — после существующего `fieldIssue` дописываются замечания `metaIssues` (integer/границы/длина/format/multipleOf) в `.pe-issue`; шапка `ArrayField` — minItems/maxItems/unique; required + пустое значение — `.pe-issue` у поля + сводка в баннере «Обзор» и на «Сохранении» (`SaveScreen`). Тексты RU: «Ключ должен быть уникальным» — привести строки модалок к этой формулировке (AC2). Лимиты NFR (глубина > 10, узлов > 500) — баннер на «Обзоре» (счётчик узлов есть — `StatusStats`).

### Фаза E. Дерево-навигация

**Шаг 8. NodeTree.**
Кнопка «Дерево» в NavRail → `NodeTree` (колонка `xl:` / drawer): рекурсивная выдача ключей из `doc` (структура — только ключи; значения не показываем), узлы-массивы — `имя [N]`. Клик → `goto` раздела + диспатчи `collapse` на раскрытие предков (паттерн «Перейти» из `ChangesModal`) + подсветка `pe-tree-target` на секунду. A11y: `role="tree"/"treeitem"`, обход ↑/↓/→/←/Enter, Tab вне дерева, Esc закрывает drawer.

### Фаза F. Импорт и JSON Schema

**Шаг 9. Импорт JSON.**
`jsonImport.ts`: `parseImport(text): {ok:true, doc} | {ok:false, error}` — корень-объект, глубина ≤ 32, узлов ≤ 2000, сообщения об ошибках RU. `ImportJsonModal.tsx`: input-файл + текстовая вставка, предпросмотр «N разделов, M узлов», подтверждение замены при непустом документе; способ загрузки — `dispatch load (blank:true, meta:{})`. Вход — третий пункт меню создания («Импорт JSON») + drop-зона на всей рабочей области (`onDragOver/onDrop`, подсказка при перетаскивании). Проверка AC4 на сложном файле (вложенность 6+, все типы, unicode-ключи).

**Шаг 10. Экспорт схемы.**
`jsonSchema.ts`: `generateJsonSchema(doc, meta)` по правилам ТЗ §9.3 + тесты (Сценарий 1 → схема `newjson.md` §6 за вычетом пустых разделов; integer/format/required/uniqueItems/mixed array). `jsonSlices.ts`: `SliceMode += 'schema'`, `fileNameFor → 'schema.json'|'document.json'` (blank-режим — `document.json`). `JsonPanel`: таб/кнопка «Схема», предпросмотр через `JsonView` (подсветка — уже есть), «Копировать»/«Скачать» — существующие `copyText`/`download`. Проверка AC3: скачанный файл проходит jsonlint.

### Фаза G. Производительность и NFR

**Шаг 11. Порционный рендер и memo.**
`ArrayField`: > 100 элементов — рендер первых 100 + кнопка «Показать ещё 100» (счётчик в шапке «показано 100 из 432»); сворачивание массива не считает скрытые карточки. `Entry` — `React.memo` (пропсы стабильны: контексты уже вынесены). Прогон профилировщиком на генераторе 500 узлов/10 уровней; результат — в заметках тест-кейса.

### Фаза Н (опционально, по запросу). Шаблоны на сервере (RACI «Сохранение шаблонов»)

**Шаг 12.** Таблица `json_templates(id, name, doc, meta, created_at, updated_at)` в `getDb()` (`db.ts`, `IF NOT EXISTS` — образец `editor_layout`); роуты `GET/POST/DELETE /api/json-templates` (валидация Zod: `name` ≤ 128, `doc` ≤ 1 МБ, `meta` ≤ 512 КБ); кнопка «Сохранить как шаблон» в редакторе; вкладка «Мои шаблоны» в `LoadRecordModal` (загрузка = `load {doc, meta, blank:true}`). Мета шаблона **не** уезжает в `promotions.settings` — база шаблонов отделена от промоакций.

### Шаг 13. Документация (после каждой фазы — точечно, финал — целиком)

`spec.md` — раздел «Конструктор с нуля» (вход, meta-модель, черновик v2, импорт, схема-экспорт, blank-гейт эвристик); `test-cases.md` — кейсы BLD-01… (маппинг AC1–AC5, импорт/экспорт, панель свойств, дерево, дублирование, порционный рендер, F5/черновик, тёмная тема, 1366×768); `to-do.md` — закрыть пункт; ссылка на `json-builder.md` из `promo.md`.

## 5. Проверка

- Каждый шаг: `npm run typecheck && npm run lint` + `npm test` (с шага 1). В конце фаз и финально: `npm run build`.
- Ручной чек-лист (детали — BLD-xx в `test-cases.md`):
  1. «С нуля» → 5 пустых разделов; переименовал/удалил/добавил раздел; F5 → документ и мета в черновике целы; подписи пользовательских ключей — сырые ключи, не промо-словарь;
  2. Сценарий 1 спецификации мышью без ввода кода (AC1); дубликат ключа блокируется с текстом «Ключ должен быть уникальным» (AC2);
  3. `age` как integer + `id` string/uuid/required → в панели свойств видно, в скачанной `schema.json` — `"type":"integer"`, `"format":"uuid"`, `"required":["id"]` (решение 5: пустые разделы включены);
  4. Object→String на непустом объекте — модалка подтверждения; «Отмена» ничего не меняет (AC5);
  5. Сценарий 2: массив объектов, два элемента, drag-перестановка элементов → мета `[*]` не поехала;
  6. Импорт файла Сценария 1 → дерево идентично, типы определены; импорт `[1,2]` → «Ожидается JSON-объект верхнего уровня»; скачанный `document.json` валиден на jsonlint (AC3);
  7. ⌘Z после смены типа и после правки панели свойств откатывает значения и мету одним шагом;
  8. Дерево: клик по глубокому ключу → переход + раскрытие + подсветка; стрелки/Enter/Esc работают;
  9. Массив 150 элементов → «Показать ещё», скролл не подвисает; документ 500 узлов — баннер NFR;
  10. Обычный флоу промоакции (`?template`, `?id`, сохранение) — регрессия не затронута: `settings` без меты, diff/undo как раньше.

## 6. Риски и открытые вопросы

1. **Ключи с точкой** (`{"a.b":1}`) ломают однозначность `metaPath` — та же граница, что у `pathText` в сворачивании/diff (известно, принимается; лечение — ключ-массив сегментов, отдельной задачей при жалобах).
2. **Мета не переживает сохранение промоакции в БД** (в `settings` не кладём — решение 6 ТЗ): при возврате на `?id=N` мета восстанавливается пустой. Лечится фазой Н (шаблоны) или полем меты рядом с записью — по запросу.
3. **Разношёрстные элементы массива**: схема `items` строит union ключей (ТЗ §9.3) — пользователь, добавивший в «гомогенный» массив объект с другими ключами, получит широкую схему. Фиксируем как осознанное упрощение.
4. **Blank-гейт эвристик** должен покрывать все места (`isSegMap`, `SCREEN_GROUPS`, `FIELD_META`, `SCREEN_TABS`) — промах = промо-подпись на пользовательском ключе; чек-лист BLD и grep по использованиям.
5. **Черновик v2**: не потерять миграцию — пользователи с открытой v1-вкладкой после деплоя не должны потерять документ (миграция v1 → v2 при чтении, удаление ключа v1 только после успешной записи v2).
6. `isSegMap`/`fieldIssue(ISIN, пути картинок)` — промо-специфичные проверки в blank-режиме молчат; это правильно, не «чинить» их под конструктор.
7. **Производительность re-render'ов** на 500 узлах до memo-оптимизаций шага 11 — если профиль покажет деградацию раньше, шаг 11 поднять в начало фазы G.
8. Дерево и панель свойств — новые интерактивные зоны: не забыть Escape-иерархию (модалка > drawer панели > drawer дерева),Esc глобально слушается в `PromoEditor` и модалки стопят всплытие — новый drawer должен так же.

## 7. Готовность

**Готово**, когда: шаги 1–13 зелёные (typecheck/lint/test/build), чек-лист §5 пройден, `spec.md`/`test-cases.md` обновлены; AC1–AC5 закрыты кейсами BLD; фаза Н — по отдельному запросу.
