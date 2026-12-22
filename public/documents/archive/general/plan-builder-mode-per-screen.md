# План реализации: режим конструктора для экранов документа

> Дата: 2026-11-25. Связанные документы: ТЗ [builder-mode-per-screen.md](builder-mode-per-screen.md) (Д-1…Д-7, FR-1…FR-10, AC-1…AC-8), `spec.md` §5.3, [test-cases.md](test-cases.md) BM-01…BM-08, PROMO-16, PROMO-22, LAYOUT-01, LAYOUT-08, BLD-01, BLD-07.
> Шаги зависят последовательно: 1→2→3→4→5→6→7→8→9→10.

## 1. Цель

Каждый экран документа (`DocScreen` — «Настройки бонуса», «Push-уведомления», …) получает кнопку-переключатель «Конструктор»: включает честное JSON-дерево (без вкладок/сегментов), панель свойств узла, импорт JSON-фрагмента в экран — **сохранив** русские подписи `FIELD_META`. Состояние переключателя — per-screen (`builderScreens`), сессия/черновик, не в `settings`. Blank-режим и сборный «Название акции» не затронуты.

## 2. Ключевой контекст (что уже есть в коде)

| Факт | Где |
|---|---|
| `state.blank` — один флаг «конструкторскости», доходит через `BlankContext` до `Entry`/`DocScreen`/`NodePropsContext` | `PromoEditor.tsx:973`, `contexts.ts:14`, `DocScreen.tsx:29`, `Entry.tsx:26` |
| `NodePropsContext.Provider value={state.blank ? openNodeProps : null}` | `PromoEditor.tsx:975` |
| Вкладки: `const cfg = blank ? undefined : SCREEN_TABS[screen.id]` | `DocScreen.tsx:29–30` |
| Сегменты: `if (!blank && isSegMap(value) && !NO_SEG.has(k))` | `Entry.tsx:25–31` |
| `issueList`: blank → `metaIssues`, promo → `fieldIssue` | `PromoEditor.tsx:287–300` |
| `metaPath`, `metaIssues`, `MetaMap` — глобальные sidecar, не зависят от blank | `nodeMeta.ts` |
| `Draft v2` = `{doc, params, screen, meta?, blank?}` — переживает F5 | `PromoEditor.tsx:109–115` |
| `payload.ts`/POST/PATCH — меты в тело нет (ФР-12) | `payload.ts` |
| `ImportJsonModal` — глобальный импорт всего документа, `blank: true` | `PromoEditor.tsx:696–716` |

## 3. Новые файлы и точки изменений

```
src/components/promo-editor/state.ts              # builderScreens, toggleBuilder, load→обнуление
src/components/promo-editor/fields/contexts.ts    # BuilderContext, useBuilder(), useBuilderLike()
src/components/promo-editor/PromoEditor.tsx       # Provider, NodePropsContext, issueList, screenImport, Draft v3
src/components/promo-editor/DocScreen.tsx         # кнопка «Конструктор», useBuilderLike() для tabs/segments
src/components/promo-editor/fields/Entry.tsx       # useBlank() → useBuilderLike()
src/components/promo-editor/ScreenImportModal.tsx  # НОВЫЙ: импорт JSON-фрагмента в экран
src/app/globals.css                                # .pe-builder-btn + aria-pressed
```

## 4. Пошаговые шаги

### Фаза A. Модель состояния и контексты

**Шаг 1. `state.ts` — `builderScreens` + `toggleBuilder`**
- [x] В `EditorState` добавить: `builderScreens: Record<string, boolean>` (init `{}`).
- [x] В `EditorAction` добавить: `{ t: 'toggleBuilder'; screen: string }` — инвертирует `builderScreens[a.screen]`, **без** `withUndo` (режим просмотра, не правка).
- [x] `createInitialState()` → `builderScreens: {}`.
- [x] `load`-редьюсер: `builderScreens: {}` (все выключены при загрузке промоакции).
- [x] `undo`/`redo` — `builderScreens` **не** входит в `Snapshot` (не undo-able).
- Гейт: `npm run typecheck && npm run lint`.

**Шаг 2. `fields/contexts.ts` — `BuilderContext` + `useBuilderLike()`**
- [x] Создать `BuilderContext = createContext(false)`.
- [x] `export function useBuilder(): boolean { return useContext(BuilderContext); }`.
- [x] `export function useBuilderLike(): boolean { return useContext(BlankContext) || useContext(BuilderContext); }`.
- [x] Экспортировать `BuilderContext` (для Provider в `PromoEditor`).
- Гейт: `npm run typecheck && npm run lint`.

### Фаза B. Интеграция в редактор

**Шаг 3. `PromoEditor.tsx` — Provider, NodePropsContext, DispatchContext**
- [x] Импортировать `BuilderContext` из `./fields/contexts`.
- [x] Рядом с `<BlankContext.Provider value={state.blank}>` вложить `<BuilderContext.Provider value={!!state.builderScreens[state.screen]}>` (только для текущего экрана — DocScreen уже знает `state.screen`).
- [x] `NodePropsContext.Provider value=`: `(state.blank || state.builderScreens[state.screen]) ? openNodeProps : null`.
- [x] В `dispatch`-колбэках: ни `handleSave`, ни `doImport`, ни `loadPromotion` — `builderScreens` не трогают (load обнуляет через редьюсер — шаг 1).
- Гейт: `npm run typecheck && npm run lint`.

**Шаг 4. `DocScreen.tsx` — кнопка «Конструктор» + гейты**
- [x] Импортировать `useBuilder`, `useBuilderLike`, `useDispatch` из `./fields/contexts`; `Wrench` (или `Hammer`) из `lucide-react`.
- [x] `const builder = useBuilder(); const builderLike = useBuilderLike();`.
- [x] В `ScreenHero` children — кнопка «Конструктор» **до** `<CollapseControls />`:
  ```tsx
  {!blank && !screen.group && (
    <button
      type="button"
      className={`pe-mini-btn ${builder ? 'pe-builder-on' : ''}`}
      aria-pressed={builder}
      title="Режим конструктора: честное JSON-дерево, панель свойств, импорт"
      onClick={() => dispatch({ t: 'toggleBuilder', screen: screen.id })}
    >
      <Wrench className="h-3.5 w-3.5" />
      Конструктор
    </button>
  )}
  ```
- [x] Гейт вкладок: `const cfg = builderLike ? undefined : SCREEN_TABS[screen.id]` (было `blank`).
- [x] Передать проп `onImportJson?: () => void` (для кнопки «Импорт JSON» в hero, если builder=true).
- Гейт: `npm run typecheck && npm run lint`.

**Шаг 5. `fields/Entry.tsx` — `useBuilderLike()` вместо `useBlank()`**
- [x] Заменить `import { useBlank }` → `import { useBuilderLike }`.
- [x] `const blank = useBlank()` → `const blank = useBuilderLike()`.
- [x] Логика `isSegMap` гейта不变: `if (!blank && isSegMap(value) …)` — теперь срабатывает и в builder-режиме экрана.
- Гейт: `npm run typecheck && npm run lint && npm test`.

### Фаза C. Импорт JSON в экран

**Шаг 6. `ScreenImportModal.tsx` (новый) — импорт-в-экран**
- [x] Новый компонент: пропсы `{ screenId: string; screenLabel: string; changedCount: number; onClose: () => void; onSubmit: (value: JsonObject | JsonValue[]) => string | null }`.
- [x] UI: textarea + выбор `.json`-файла, парсинг, валидация (только object или array), предпросмотр «N ключей/элементов».
- [x] Confirm при `changedCount > 0`: «Заменить содержимое экрана «{screenLabel}» ({nodes} узлов)? Несохранных правок: {changedCount}.»
- [x] Ошибка парсинга/типа (scalar, null) — сообщение в модалке, документ не тронут.
- [x] `onSubmit` вызывает: `dispatch snapshot` → `dispatch set([screenId], parsedValue)` → meta cleanup по префиксу `metaPath([screenId])` → close.
- Гейт: `npm run typecheck && npm run lint`.

### Фаза D. Замечания, persist, стили

**Шаг 7. `PromoEditor.tsx` — `issueList` включает `metaIssues` builder-экранов**
- [x] В `issueList`-мемо: при `!state.blank` — для **каждого** пути `f.path`, если `state.builderScreens[String(f.path[0])]` — дополнительно проверять `metaIssues(value, state.meta[metaPath(f.path)])` и пушить в `out` (не заменяя `fieldIssue`, а **дополняя**).
- [x] `railErrors` — уже считает по `issueList`, не меняется.
- [x] Кнопка «Импорт JSON» в hero `DocScreen` при builder=true → `setScreenImportOpen(screen.id)`.
- Гейт: `npm run typecheck && npm run lint && npm test`.

**Шаг 8. Draft v3 — персистентность `builderScreens`**
- [x] `const DRAFT_KEY = 'vibe:promo-editor-draft:v3';` (или оставить v2 и `builderScreens` как optional — совместимость: v2 без поля = `{}`).
- [x] Тип `Draft` → `{ doc; params; screen; meta?; blank?; builderScreens?: Record<string, boolean> }`.
- [x] `isDraft` — не ужесточать (поле опционально).
- [x] При записи черновика — включать `builderScreens: state.builderScreens`.
- [x] При чтении — `parsed.builderScreens ?? {}` → `dispatch load` (нужно дополнить `load` или добавить отдельный dispatch `toggleBuilder` по каждому активному ключу **после** load; проще — расширить `load` экшен полем `builderScreens?: Record<string, boolean>`).
- [x] `loadPromotion` (модалка/`?id`/`?template`) — `builderScreens: {}` (все выключены — FR-7).
- Гейт: `npm run typecheck && npm run lint`.

**Шаг 9. `globals.css` — стили кнопки «Конструктор»**
- [x] `.pe-builder-on`: `background: var(--accent-500); color: #fff;` (или контраст на `--accent-600` в тёмной теме).
- [x] `button[aria-pressed="true"]` в контексте `.pe-mini-btn` — тот же on-стиль (fallback).
- [x] Проверить контраст в тёмной теме (`.dark .pe-builder-on`).
- Гейт: `npm run typecheck && npm run lint && npm run build`.

### Фаза E. Проверка и регрессия

**Шаг 10. Полный прогон гейтов и ручная регрессия**
- [x] `npm run typecheck` — без ошибок.
- [x] `npm run lint` — без ошибок.
- [x] `npm test` — все автотесты зелёные (BM unit-тесты: `metaPath` prefix-cleanup, `builderScreens` reducer).
- [x] `npm run build` — успешный production build.
- [ ] Ручная проверка (BM-01…BM-08):
  - [ ] BM-01: «Настройки бонуса» → «Конструктор» → нет вкладок/сегментов, JSON-дерево с CRUD → выключить → вернулся промо-вид.
  - [ ] BM-02: `maxAmount` подписан «Максимальная сумма…», placeholder/единицы те же, `fieldIssue` видно.
  - [ ] BM-03: «…» → панель свойств → `integer`+`min=0` → замечание на `7.5` → «Сохранить» прошло, тело без меты.
  - [ ] BM-04: «Импорт JSON» → object → confirm → замена → undo вернул → скаляр/битый JSON → ошибка.
  - [ ] BM-05: До импорта мета `required` на `a.b` → после импорта меты subtree нет.
  - [ ] BM-06: Create, включил на 2 экранах, F5 → восстановлено; `?id=N` → все выключены.
  - [ ] BM-07: PUT вида не чаще прежнего; тело POST/PATCH = без меты; «Параметры»/«Сохранение» не изменились.
  - [ ] BM-08: `?new=blank` — кнопки «Конструктор» нет, BLD-01…07 зелёные; «Название акции» — кнопки нет.
- [ ] Регрессия: PROMO-16, PROMO-22, LAYOUT-01, LAYOUT-08.

## 5. Затронутые файлы

| Файл | Изменение |
|---|---|
| `src/components/promo-editor/state.ts` | `builderScreens`, `toggleBuilder`, load-обнуление |
| `src/components/promo-editor/fields/contexts.ts` | `BuilderContext`, `useBuilder()`, `useBuilderLike()` |
| `src/components/promo-editor/PromoEditor.tsx` | Provider, NodePropsContext, issueList, screenImport, Draft |
| `src/components/promo-editor/DocScreen.tsx` | Кнопка «Конструктор», `useBuilderLike()` для tabs |
| `src/components/promo-editor/fields/Entry.tsx` | `useBuilderLike()` вместо `useBlank()` |
| `src/components/promo-editor/ScreenImportModal.tsx` | **НОВЫЙ** — импорт JSON-фрагмента в экран |
| `src/app/globals.css` | `.pe-builder-on` стиль |

## 6. Что НЕ меняется

- API-роуты (`/api/promotions*`, `/api/ui-layout/*`) — ни одного нового эндпоинта
- `payload.ts`, `buildPromotionPayload`, тело POST/PATCH
- `promotion_layouts`, `editor_layout`, `settings`
- `NameScreen.tsx`, `ParamsScreen.tsx`, `OverviewScreen.tsx`, `SaveScreen.tsx`
- Blank-режим (`?new=blank`) — поведение не изменилось

## 7. Риски и митигация

| Риск | Митигация |
|---|---|
| Потребитель подключит `BlankContext` но не `BuilderContext` | `useBuilderLike()` — единая точка; grep `useBlank()` в PR |
| Импорт ломает порядок root-ключей | `immutableSet(doc, [screenId], value)` — replace на месте |
| Старая мета после импорта → ложные замечания | Префикс-чистка `metaPath([screenId])` при импорте |
| Draft v3: старая вкладка перезапишет без `builderScreens` | Поле опционально, `{}` fallback — некритично (режим, не данные) |
| Builder + tabs: после выключения ключи вне вкладок | `tabOfKey` fallback → первая вкладка — штатно, §8 ТЗ |

## 8. Готовность

**Готово**, когда: шаги 1–10 чекбоксы отмечены, гейты (`typecheck`/`lint`/`test`/`build`) зелёные, BM-01…BM-08 и регрессия пройдены, ТЗ AC-1…AC-8 закрыты.
