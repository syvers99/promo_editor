# План реализации: настройки экранов редактора — по промоакции

> Дата: 2026-11-24. Связанные документы: ТЗ [layout-per-promo.md](layout-per-promo.md) (решения Д-1…Д-9, FR-1…FR-12, AC-1…AC-10), `spec.md` §5.3–5.4, [test-cases.md](test-cases.md) PROMO-18…PROMO-22.
> Объём — §1–§13 ТЗ; Приложение А (редизайн глобального вида) **не** в скоупе, кроме А-4 (шаг 5) и FR-5 (шаг 6). Шаги зависят последовательно внутри фазы, между фазами — по номерам.

## 1. Цель

Настройки вида редактора (layout «Параметров промоакции», «Названия акции», имена блоков «Обзора») сохраняются в отдельную таблицу `promotion_layouts` вместе с промоакцией (кнопка «Сохранить в базу») и подтягиваются при её загрузке (`?id=`, модалка, «По шаблону»). Create-режим продолжает писать вид в глобальный `editor_layout`. `promotions.settings` не меняется.

## 2. Ключевой контекст (что уже есть в коде)

| Факт | Где |
|---|---|
| `editor_layout(scope PK, owner='shared', payload, rev)`; `getEditorLayout`, `saveEditorLayout(baseRev)` → `saved/conflict/missing`; **`PRAGMA foreign_keys` не включён** — FK молчат | `db.ts:51–57, 172–201`, `getDb()` `:15–16` |
| `deletePromotion` — layout-строки не трогает (сироты) | `db.ts:203–205` |
| Zod-модель вида: `layoutPayloadSchema` (`v:1`, sections/labels/hints, лимиты 32 KiB/32/64), `layoutPutSchema`, `toLayoutFieldErrors`; белый список `LAYOUT_SCOPES` | `layoutSchema.ts:9–86` |
| `/api/ui-layout/[scope]`: GET (SSR-путём мёртвый `fetchLayout`), PUT с rev/409; проверка длины bytes до parse | `api/ui-layout/[scope]/route.ts`, `layoutApi.ts`, `layoutServer.ts` |
| `useParamsLayout(groups, metaOf, initial, {scope, storageKey})`: дебаунс 700 мс, `serverRevRef` из `initial` **один раз при монтировании**, `untouched`-гейт первого PUT, 409→`acceptServer`; reseed по `?id` невозможен — только ремаунт | `useParamsLayout.ts:224–390` |
| Два экземпляра хука: `paramsOrder` (`PromoEditor.tsx:149`), `nameOrder` (`:184–187`); **`nameKeyOrder`-эффект пишет порядок ключей в `doc`** (`:190–195`) | `PromoEditor.tsx` |
| «Обзор»: имена блоков — `state.labels`, сессия; стираются `load`-редьюсером (`labels:{}`), в черновик/БД не попадают | `state.ts:46,134–143,265–272,281–292`, `OverviewScreen.tsx:69–106` |
| Пути загрузки промоакции: `?id=` (mount-эффект `:281–307`), `loadRecord` из модалки (`:473–490`), `?template` (`:310–329`) и `createFromTemplate` (`:493–501`) — все `dispatch({t:'load'})` | `PromoEditor.tsx` |
| `handleSave`: POST/PATCH промо → `dispatch({t:'saved'})` + `replaceState(?id=N)`; layout не затрагивается | `PromoEditor.tsx:435–471` |
| SSR сидит глобальный вид: `page.tsx` → `readLayout(scope)` ×2, `?id` не видит | `page.tsx:15–20` |
| Тесты: node-test в `src/lib/promoEditor/__tests__/*.test.ts` (`npm test`); гейты `typecheck`/`lint`/`build`; путь к БД зашит `process.cwd()/data` | `package.json`, `db.ts:14` |

## 3. Новые файлы и точки изменений

```
src/lib/db.ts                      # PRAGMA foreign_keys, env-путь БД (тесты),
                                   # promotion_layouts, getPromotionLayouts, upsertPromotionLayouts
src/lib/promoEditor/layoutSchema.ts# overviewLayoutSchema, promotionLayoutsPutSchema,
                                   # LAYOUT_SCOPES += 'promo-editor:overview', типы
src/lib/promoEditor/layoutApi.ts   # fetchPromotionLayouts / savePromotionLayouts
src/lib/promoEditor/layoutServer.ts# readAllLayouts (объединённое чтение, без ?id)
src/app/api/promotions/[id]/layout/route.ts   # НОВЫЙ: GET/PUT per-promo вида
src/components/promo-editor/PromoEditor.tsx   # promoLayouts-состояние, загрузка на всех путях
                                   # load, key-ремаунт хуков, расширение handleSave
src/components/promo-editor/useParamsLayout.ts# опция autoSave, scope-зависимый storageKey (А-4)
src/components/promo-editor/useOverviewLayout.ts # НОВЫЙ: имена блоков «Обзора»
src/components/promo-editor/state.ts          # load принимает labels; порядок root-ключей при load
src/components/promo-editor/LayoutControls.tsx# текст хинта edit-режима
src/lib/promoEditor/__tests__/layoutSchema.test.ts, db.test.ts   # НОВЫЕ
src/app/globals.css                # нет новых стилей (баннеры — существующие .pe-*)
```

## 4. Пошаговые шаги

### Фаза A. Сервер: модель, таблица, API (клиент не меняется)

**Шаг 1. Zod-модель per-promo вида.**
`layoutSchema.ts`: `overviewLayoutSchema` (`{v:1, labels}` — `textMap` до 64 записей, подпись ≤ `SECTION_TITLE_MAX`); `LAYOUT_SCOPES += 'promo-editor:overview'`; `promotionLayoutsPutSchema = z.strictObject({ layouts: z.strictObject({ params: layoutPayloadSchema.optional(), name: layoutPayloadSchema.optional(), overview: overviewLayoutSchema.optional() }) })`; типы `PromotionLayouts`, `PromotionLayoutsPatch`.
Тесты `layoutSchema.test.ts`: overview-схема (пустые labels валидны, >64 записей / подпись >80 — отказ), put-схема (лишние ключи → 400-валидация, пустой `layouts` валиден).
Гейт: `npm run typecheck && npm run lint && npm test`.

**Шаг 2. Таблица и DB-функции.**
`db.ts`: в `getDb()` — `instance.pragma('foreign_keys = ON')` рядом с WAL (проверить, что иных FK-таблиц нет — есть); путь к файлу `process.env.VIBE_DB_PATH ?? path.join(process.cwd(), 'data')` (нужно для тестов, задокументировать комментарием); DDL `promotion_layouts` из ТЗ §7.1 (`CHECK scope IN ('params','name','overview')`, `ON DELETE CASCADE`, PK `(promotion_id, scope)`).
`getPromotionLayouts(id): { scope, payload, updatedAt }[] | null` — `null` при отсутствии промоакции (отличать 404 от пустого набора: `getPromotion(id)` в той же функции).
`upsertPromotionLayouts(id, rows)`: `db.transaction` — проверка существования промо + prepared `INSERT … ON CONFLICT(promotion_id, scope) DO UPDATE SET payload, updated_at`.
Тесты `db.test.ts` (временный файл через `VIBE_DB_PATH`, `node:test`): upsert вставляет/перезаписывает обе итерации; `deletePromotion` → строки layout'а исчезли (AC-6); upsert по несуществующему id бросает.
Гейт: полный набор. Итог фазы: `npm run build`.

**Шаг 3. Роут `/api/promotions/[id]/layout`.**
GET: id-гейт `/^\d+$/` → 400; промо нет → 404; иначе `{ layouts: {} }` либо `{ layouts: { params: {payload, updatedAt}, … } }` — каждый scope через `safeParse`, битый payload → scope отсутствует + `console.error` (паттерн `readLayout`).
PUT: bytes > 96 KiB → 400 (до parse, паттерн `ui-layout`); `promotionLayoutsPutSchema` → 400 `Ошибка валидации` + `fields` (`toLayoutFieldErrors`); `upsertPromotionLayouts` (промо нет → 404) → 200 `{ok:true, savedAt}`.
Проверка руками: `curl` GET/PUT по существующему id; коды 400/404 по ТЗ §8 (AC-9).

### Фаза B. Клиент: загрузка и применение вида

**Шаг 4. Транспорт и состояние `promoLayouts`.**
`layoutApi.ts`: `fetchPromotionLayouts(id): Promise<PromotionLayouts | null>` (404 → `null`, сеть → throw), `savePromotionLayouts(id, patch): Promise<boolean>`.
`PromoEditor.tsx`: состояние `promoLayouts: { id: number | null; layouts: PromotionLayouts }`; единый `loadPromotion(promotion)`-хелпер для всех четырёх путей загрузки: fetch promo → `fetchPromotionLayouts` (ошибка → баннер «Не удалось загрузить вид — показан глобальный», редактирование продолжается) → `dispatch load` (шаг 6) → `setPromoLayouts`.
Fallback-цепочка «своя → глобальный → дефолты» — чистая функция `resolveLayoutFor(own, global)`, покрытая unit-тестом.

**Шаг 5. Ремаунт хуков, `autoSave`, scope-ключи кэша.**
`useParamsLayout`: опция `autoSave?: boolean` (default `true`); при `false` — ни одного PUT (дебаунс-эффект пропускается, `saveState` не участвует), dirty остаётся локальным; `storageKey` по умолчанию выводить из scope (`vibe:promo-editor-layout:{scope}:v1`, А-4) + миграция: прочитать старый `vibe:promo-editor-params-layout:v3` при пустом новом ключе, затем удалить (паттерн v1/v2 уже в коде).
`PromoEditor.tsx`: хук-экземпляры пересоздавать по `key` от контекста вида (`key={`l-${state.mode}-${state.id ?? 'new'}`}` на обёртке контента либо `key`-пропсами у `ParamsScreen`/`NameScreen`) — при смене промоакции layout-хуки полностью пересаживаются на `initial = promoLayouts[scope] ?? глобальный` (FR-6); в edit-режиме — `autoSave:false` (FR-8).
Проверка: Network-вкладка при открытии `?id=N` — PUT на `/api/ui-layout/` отсутствуют; переход A→Б в модалке — вид Б без следов А, счётчик «измен.» пуст (AC-2, AC-4).

**Шаг 6. Имена блоков «Обзора» и подавление ложного diff.**
`state.ts`: `load`-экшен дополнить `labels?: FieldLabels` и `keyOrder?: string[]` — редьюсер кладёт labels и reorder'ит root-ключи `doc` **до** выставления baseline (AC-2: счётчик 0); реактивный `orderKeys`-эффект `nameKeyOrder` остаётся для create-режима, но в edit-режиме без расхождений становится no-op.
`useOverviewLayout.ts` (новый, по образцу `useParamsLayout`, упрощённый): source — `promoLayouts.overview?.labels` (edit) / глобальный scope `promo-editor:overview` (create, дебаунс-PUT как у params, `autoSave:false` в edit); пишет в `EditorState.labels` (dispatch `setLabels` целиком при посеве, точечно — существующие `editEntry/addItem`).
`page.tsx` + `layoutServer.ts`: `readAllLayouts()` одним SELECT по трём scope'ам, прокинуть `overview` глобальный пропом (А-7 попутно, дёшево).
Blank-режим: глобальный overview scope тоже молчит (`BlankContext`-гейт, промо-подписи не сеем).
Проверка: переименовал блок «Обзора» в create → F5 → имя живо (global); в edit — после «Сохранить в базу» и F5 `?id=N` имя то же; после load «измен.» = 0.

### Фаза C. Сохранение

**Шаг 7. `handleSave` + layout + «Повторить».**
После успеха POST/PATCH (`state.id` уже в редьюсере, URL обновлён) — `savePromotionLayouts(id, { params, name, overview })`: шлём текущие рабочие layout'ы (из хуков) и `labels`; пустой diff против дефолтов шлём как есть (первое сохранение фиксирует вид за промо — Д-2 без untouched-гейта).
Успех → штатный баннер «Промоакция сохранена»; неудача → янтарный «Промоакция сохранена. Вид не сохранён» + кнопка «Повторить» (тот же PUT); id-гейт: к моменту ответа `state.id` сменился (переключили промо) — результат молча выбрасываем (ТЗ §11).
В create-режиме сохранённые per-promo настройки **не** отключают дальнейший глобальный автосейв до `replaceState(?id)` — после сохранения редирект перемонтирует контекст в edit-режим по шагу 5.
Проверка: AC-1, AC-5 (сеть off после промо-запроса → баннер → retry → строки в `promotion_layouts`).

**Шаг 8. Наследование вида у «По шаблону» (Д-8, FR-11).**
`?template=N` и `createFromTemplate` уже проходят через `loadPromotion` (шаг 4) — проверить и довести: у новой черновой промо рабочий вид = вид шаблона (fallback глобальный, если у шаблона своего нет — Р-5), при первом «Сохранить в базу» настройки легли на **новый** id, не на id шаблона. Глобальный автосейв в этом create-сессии живёт как раньше (FR-7).
Проверка: AC-7.

### Фаза D. UI-подсказки, регрессия, документация

**Шаг 9. Хинты и тексты.**
В edit-режиме в шапке layout-режима «Параметров»/«Названия» и над списком блоков «Обзора» — хинт «Настройки вида сохраняются вместе с промоакцией» (Р-4); тексты баннеров — из ТЗ §11 дословно; конфликт-UI (`LayoutControls`) в edit-режиме не показывать (409 на глобальный scope невозможен при `autoSave:false`).

**Шаг 10. Полный прогон и тест-кейсы.**
Пройти чек-лист §5; регресс PROMO-18…PROMO-22 (глобальный вид и 409-флоу в create-режиме не сломаны, AC-8) и BLD (blank-гейт). Итог: `npm run typecheck && npm run lint && npm test && npm run build` — зелёные (AC-10).

**Шаг 11. Документация.**
`spec.md` — подраздел §5.5.x «Настройки вида по промоакции» (таблица, API, fallback-цепочка, матрица create/edit); `test-cases.md` — секция LAYOUT-01…LAYOUT-08 (маппинг AC-1…AC-10 ТЗ); `promo.md`/`to-do.md` — ссылки.

## 5. Проверка

- Каждый шаг: `npm run typecheck && npm run lint && npm test`; в конце фаз A–C и финально: `npm run build`.
- Ручной чек-лист (детали — LAYOUT-xx, источники — ТЗ §12):
  1. Создать промо с нуля: имена «Обзора» + порядок секций + подпись поля → «Сохранить в базу» → `?id=N` в другой вкладке — вид идентичен; `sqlite3 … 'SELECT scope,updated_at FROM promotion_layouts WHERE promotion_id=N'` — 3 строки (AC-1);
  2. Загрузить промо А, затем Б (модалка) — вид Б без А, счётчик «измен.» = 0 после каждой загрузки (AC-2, FR-5);
  3. Старая промо без строк → глобальный вид; после сохранения строки появились; F5 — уже свои (AC-3);
  4. Edit: перетащить секцию, не сохранять, F5 → вид = сохранённый промо; в Network PUT на `/api/ui-layout/` за сессию не было (AC-4);
  5. Сеть off сразу после успешного сохранения промо → баннер «Вид не сохранён — Повторить»; on, «Повторить» → 200, строки есть; промо не откатилась (AC-5);
  6. `DELETE /api/promotions/N` → `count(*)=0` в `promotion_layouts` (AC-6; есть автотест шага 2);
  7. «По шаблону» из промо с своим видом → черновик с тем же видом; после сохранения — строки нового id (AC-7);
  8. Create-режим: дебаунс-PUT глобального вида как раньше (PROMO-22 зелёный), тело POST/PATCH промо и `settings` бит-в-бит без вида/меты (AC-8);
  9. `curl -X PUT` с `v:2`/лишним ключом → 400 `Ошибка валидации`; `id=999999` → 404; >96 KiB → 400 (AC-9);
  10. Черновик create-режима переживает F5 (регресс v2-миграции); тёмная тема баннеров читается.

## 6. Риски и открытые вопросы

1. **Порядок ключей `settings` и name-layout (А-3/FR-5).** План минимально гасит ложный diff reorder'ом на `load` (шаг 6); полная развязка (UI-порядок ≠ порядок документа) — отдельная задача из Приложения А, **рекомендована до/сразу после** этого ТЗ: иначе сохранённый per-promo вид будет переписывать ключи каждой промоакции.
2. **`PRAGMA foreign_keys = ON`** глобален; иных FK в схеме нет — риск нулевой, но включить и прогнать регресс БД (шаг 2, тест каскада).
3. **key-ремаунт хуков** роняет локальные unsaved-правки layout'а при переключении промо — осознанно (UC-4); проверить, что `saveState='error'`/«Повторить» тоже сгорает при ремаунте и не требует отдельной чистки.
4. **Гонка PUT layout при переключении промо** — id-гейт в колбэке (шаг 7); тест руками в рамках шага 10.
5. env `VIBE_DB_PATH` — только для тестов/отладки; в README не светить как product-фичу, иначе соблазн «нескольких баз».
6. Открытый O-1 (blank-конструктор без promo id → только глобальный вид) план фиксирует ответом «да, только глобальный»; O-2 (миграция глобального layout'а) — не мигрируем, fallback-цепочка сама.

## 7. Готовность

**Готово**, когда: шаги 1–11 зелёные (typecheck/lint/test/build), чек-лист §5 пройден, `spec.md`/`test-cases.md` обновлены, AC-1…AC-10 ТЗ закрыты кейсами LAYOUT; Приложение А — по отдельному запросу (кроме А-4, выполненного шагом 5).
