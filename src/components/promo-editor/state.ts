'use client';

import type {
  DocumentScreenState,
  JsonObject,
  JsonPath,
  JsonValue,
  PromoParams,
  RootKeyConflict,
} from '../../lib/promoEditor/types.ts';
import {
  clone,
  collapsiblePaths,
  getByPath,
  immutableArrayPush,
  immutableDel,
  immutableMoveKeys,
  immutableRenameKey,
  immutableReorder,
  immutableSet,
  isObj,
  pathText,
} from '../../lib/promoEditor/docModel.ts';
import { defaultDoc } from '../../lib/promoEditor/defaultSettings.ts';
import { labelOf, screenList } from '../../lib/promoEditor/fieldMeta.ts';
import { metaPath, remapMeta, type MetaMap, type NodeMeta } from '../../lib/promoEditor/nodeMeta.ts';
import {
  emptyScreenView,
  hasInnerIndex,
  renameViewRecord,
  shiftArrayViewRecords,
  toViewKey,
  SCREEN_ROOT_KEY,
  type ArrayViewOp,
  type ScreenViews,
} from '../../lib/promoEditor/screenViews.ts';
import type { SliceMode } from '../../lib/promoEditor/jsonSlices.ts';
import { initialParams } from '../../lib/promoEditor/payload.ts';
import { OVERVIEW, PARAMS, SAVE } from '../../lib/promoEditor/screens.ts';
import {
  addEmptyScreen,
  compileDocument,
  removeScreen as removeDocumentScreen,
  renameScreen as renameDocumentScreen,
  reorderScreens as reorderDocumentScreens,
} from '../../lib/promoEditor/documentScreens.ts';
import {
  areScreensEqual,
  cloneScreens,
  initializeEditorSession,
} from '../../lib/promoEditor/sessionInit.ts';

export { OVERVIEW, PARAMS, SAVE };

export type ScreenId = string;
export type OrderMode = 'ui' | 'json';
export type JsonPanelMode = SliceMode;

/**
 * Снимок для undo. Хранит `screens` (единый источник истины), `params`, `meta` и `views`.
 */
export type Snapshot = {
  screens: DocumentScreenState[];
  params: PromoParams;
  meta: MetaMap;
  views: ScreenViews;
};

export type EditorState = {
  /** Единый источник истины структуры и содержимого документа. */
  screens: DocumentScreenState[];
  /** Baseline-снимок экранов для подсчёта изменений. */
  baselineScreens: DocumentScreenState[];
  /** Производный документ (кэш `compileDocument(screens).doc` для обратной совместимости). */
  doc: JsonObject;
  /** Производный baseline-документ (кэш `compileDocument(baselineScreens).doc`). */
  baseline: JsonObject;
  params: PromoParams;
  /** Baseline-снимок параметров промоакции для подсчёта изменений. */
  baselineParams: PromoParams;
  meta: MetaMap;
  blank: boolean;
  screen: ScreenId;
  jsonMode: JsonPanelMode | null;
  collapsed: Record<string, boolean>;
  labels: Record<string, string>;
  views: ScreenViews;
  orderMode: OrderMode;
  vtabs: Record<ScreenId, string>;
  builderScreens: Record<string, boolean>;
  past: Snapshot[];
  future: Snapshot[];
  mode: 'create' | 'edit';
  id: number | null;
};

export type EditorAction =
  | { t: 'snapshot' }
  | { t: 'set'; path: JsonPath; value: JsonValue }
  | { t: 'param'; key: keyof PromoParams; value: string | boolean }
  | { t: 'setParams'; params: PromoParams }
  | { t: 'del'; path: JsonPath }
  /** новый элемент «Обзора»: ключ в конец root + значение (в т.ч. объект/массив) + своё название */
  | { t: 'addItem'; key: string; value: JsonValue; label: string }
  /** поле внутрь объекта по пути (`base`) — ключ + значение любого типа, в конец объекта */
  | { t: 'addChild'; base: JsonPath; key: string; value: JsonValue }
  /** элемент в конец массива по пути — значение любого типа */
  | { t: 'arrPush'; path: JsonPath; value: JsonValue }
  /** метаданные узла (панель свойств); `patch: null` — снять мету; undo — явным `snapshot` до правки, как у `set` */
  | { t: 'metaSet'; path: JsonPath; patch: Partial<NodeMeta> | null }
  /** снять мету всего поддерева по префиксу пути (импорт в экран — Д-4 ТЗ builder-mode) */
  | { t: 'metaClearPrefix'; path: JsonPath }
  /** дублировать узел со поддеревом: копия значения + копия меты, ключ «X copy» после источника */
  | { t: 'dupNode'; path: JsonPath }
  /** правка элемента: переименование ключа по пути + новое значение + (верхний уровень) своё название */
  | { t: 'editEntry'; path: JsonPath; to: string; value: JsonValue; label: string }
  | { t: 'arrAdd'; path: JsonPath }
  | { t: 'reorder'; parent: JsonPath; from: string | number; to: string | number; after: boolean }
  | { t: 'reorderKeys'; keys: string[]; to: string; after: boolean }
  | { t: 'null2str'; path: JsonPath }
  | { t: 'revertPath'; path: JsonPath }
  | { t: 'revertParam'; key: keyof PromoParams }
  | { t: 'resetAll' }
  | { t: 'goto'; screen: ScreenId }
  /** переключить режим «Конструктор» на экране (без undo — режим просмотра, не правка) */
  | { t: 'toggleBuilder'; screen: string }
  /** вкладка экрана; `null` — снять выбор: адрес без `tab` значит «вкладка по умолчанию» (ТЗ §4) */
  | { t: 'vtab'; screen: ScreenId; tab: string | null }
  | { t: 'collapse'; path: JsonPath; closed: boolean }
  | { t: 'collapseAll'; closed: boolean }
  | { t: 'json'; mode: JsonPanelMode | null }
  /** целиком заменить свои имена блоков «Обзора»: посев из настроек вида (undo не касается) */
  | { t: 'setLabels'; labels: Record<string, string> }
  /** переименовать блок «Обзора» (в т.ч. «сборный») без правки значения; сброс = подпись словаря */
  | { t: 'setLabel'; key: string; label: string }
  /**
   * Посев вида экранов извне (сервер, черновик, «взять актуальный» после 409, «Отменить» после
   * чистки): замена целиком, undo-стека не касается — как `setLabels`, это настройка вида, не документ.
   */
  | { t: 'seedViews'; views: ScreenViews }
  /** своя подпись/пояснение узла; `text: null` — запись снимается (текст вернулся к словарю, FR-15) */
  | { t: 'viewText'; screen: string; slot: 'label' | 'hint'; key: string; text: string | null }
  /** шаблон заголовка элементов массива (`{n}`); `text: null` — шаблон снят (Д-18) */
  | { t: 'viewTemplate'; screen: string; key: string; text: string | null }
  /** порядок отображения детей узла (`path: ''` — дети самого экрана); документ не трогается (Д-16) */
  | { t: 'viewOrder'; screen: string; path: string; keys: string[] }
  /** переключатель «Порядок: интерфейс · JSON» (Д-15): состояние сессии, не правка документа */
  | { t: 'orderMode'; mode: OrderMode }
  | { t: 'addScreen' }
  | { t: 'renameScreen'; screenId: string; title: string }
  | { t: 'reorderScreens'; fromIndex: number; toIndex: number }
  | { t: 'removeScreen'; screenId: string }
  | { t: 'setScreenContent'; screenId: string; content: JsonObject | null }
  | { t: 'undo' }
  | { t: 'redo' }
  | {
      t: 'load';
      snap: { doc: JsonObject; params: PromoParams; meta?: MetaMap };
      screens?: DocumentScreenState[];
      baselineScreens?: DocumentScreenState[];
      baseline?: JsonObject;
      baselineParams?: PromoParams;
      mode: 'create' | 'edit';
      id: number | null;
      blank?: boolean;
      labels?: Record<string, string>;
      builderScreens?: Record<string, boolean>;
      views?: ScreenViews;
    }
  | { t: 'saved'; id: number; doc: JsonObject; params: PromoParams; screens?: DocumentScreenState[] };

const UNDO_LIMIT = 60;

/** `Omit` по union без дистрибуции оставил бы только общий `t`, потеряв поля ветвей. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

function withUndo(state: EditorState, snap?: Snapshot): Pick<EditorState, 'past' | 'future'> {
  const past = [
    ...state.past,
    snap ?? {
      screens: cloneScreens(state.screens),
      params: state.params,
      meta: state.meta,
      views: state.views,
    },
  ];
  if (past.length > UNDO_LIMIT) past.shift();
  return { past, future: [] };
}

function withScreens(
  state: EditorState,
  screens: DocumentScreenState[],
  extra?: Partial<EditorState>,
): EditorState {
  return {
    ...state,
    ...extra,
    screens,
    doc: compileDocument(screens).doc,
  };
}

function findScreenIndexForPath(state: EditorState, path: JsonPath): number {
  if (state.screens.length === 0) return -1;
  const activeIdx = state.screens.findIndex((s) => s.screenId === state.screen);
  if (path.length === 0) return activeIdx !== -1 ? activeIdx : 0;
  const rootKey = path[0];
  if (typeof rootKey === 'string') {
    if (activeIdx !== -1) {
      const activeContent = state.screens[activeIdx].content;
      if (activeContent && rootKey in activeContent) return activeIdx;
    }
    const ownerIdx = state.screens.findIndex((s) => s.content && rootKey in s.content);
    if (ownerIdx !== -1) return ownerIdx;
  }
  return activeIdx !== -1 ? activeIdx : 0;
}

function updateScreenContentAt(
  screens: readonly DocumentScreenState[],
  index: number,
  content: JsonObject | null,
): DocumentScreenState[] {
  return screens.map((sc, i) => (i === index ? { ...sc, content } : sc));
}

// ── Чистые селекторы ─────────────────────────────────────────────────────────────────────────────

export function selectCompiledDocument(state: EditorState): {
  doc: JsonObject;
  conflicts: RootKeyConflict[];
} {
  return compileDocument(state.screens);
}

export function selectScreenContent(state: EditorState, screenId: string): JsonObject | null {
  return state.screens.find((s) => s.screenId === screenId)?.content ?? null;
}

export function selectChangedScreenIds(state: EditorState): Set<string> {
  const baselineById = new Map(state.baselineScreens.map((s) => [s.screenId, s]));
  const changed = new Set<string>();
  for (const sc of state.screens) {
    const base = baselineById.get(sc.screenId);
    if (!base) {
      changed.add(sc.screenId);
      continue;
    }
    if (base.title !== sc.title || JSON.stringify(base.content) !== JSON.stringify(sc.content)) {
      changed.add(sc.screenId);
    }
  }
  for (const base of state.baselineScreens) {
    if (!state.screens.some((s) => s.screenId === base.screenId)) {
      changed.add(base.screenId);
    }
  }
  return changed;
}

export function selectIsDirty(state: EditorState): boolean {
  if (!areScreensEqual(state.screens, state.baselineScreens)) return true;
  return JSON.stringify(state.params) !== JSON.stringify(state.baselineParams);
}

/**
 * Адрес записи вида для пути документа: экран + относительный ключ внутри него (§6.1).
 * `null` — узел ни к одному экрану не относится (служебный путь), правки вида здесь нет.
 */
function viewAddr(state: EditorState, path: JsonPath): { screen: string; key: string } | null {
  if (path.length === 0) return null;
  for (const screen of screenList(state.doc, state.labels, state.blank)) {
    const key = toViewKey(screen, path);
    if (key !== null) return { screen: screen.id, key };
  }
  return null;
}

/** Запись `labels`/`hints`/`order` одного экрана: `null`/`undefined` — снять (payload = только diff). */
function writeViewSlot<K extends 'labels' | 'hints' | 'templates' | 'order'>(
  views: ScreenViews,
  screen: string,
  slot: K,
  key: string,
  value: K extends 'order' ? string[] | null : string | null,
): ScreenViews {
  const view = views[screen] ?? emptyScreenView();
  const map = { ...view[slot] } as Record<string, unknown>;
  if (value === null || value === undefined) {
    if (!(key in map)) return views;
    delete map[key];
  } else {
    const prev = map[key];
    if (JSON.stringify(prev) === JSON.stringify(value)) return views;
    map[key] = value;
  }
  const next: ScreenViews = { ...views, [screen]: { ...view, [slot]: map } };
  return next;
}

/**
 * Перенос индексных подписей элементов массива (Д-18) при `reorder`/`dupNode`/`del`: запись едет за
 * элементом, хвост сдвигается, освобождённая позиция снимается. Делается в том же действии
 * редактора, что и правка документа, — иначе ⌘Z откатил бы порядок, оставив подписи на старых
 * позициях (Р-9, AC-17). `arrayPath` — путь самого массива; если он экранирован от правки вида
 * (чужой путь) либо внутри элемента массива (`items[0].list`, Д-20) — вид не трогаем.
 */
function shiftArrayViews(state: EditorState, arrayPath: JsonPath, length: number, op: DistributiveOmit<ArrayViewOp, 'length'>): ScreenViews {
  if (Object.keys(state.views).length === 0) return state.views;
  const addr = viewAddr(state, arrayPath);
  // путь массива внутри элемента (`items[0].list`) — адрес не проходит регулярку §6.1: записей вида там нет
  if (!addr || hasInnerIndex(addr.key)) return state.views;
  // сам экран-массив: его элементы живут под простыми индексами (`labels["0"]`), а не под `@.`-префиксом
  const key = addr.key === SCREEN_ROOT_KEY ? '' : addr.key;
  return shiftArrayViewRecords(state.views, addr.screen, key, { ...op, length } as ArrayViewOp).views;
}

export function createInitialState(): EditorState {
  const doc = defaultDoc();
  const init = initializeEditorSession({ mode: 'edit', settings: doc, blank: false });
  const params = initialParams(doc);
  return {
    screens: init.screens,
    baselineScreens: init.baselineScreens,
    doc: compileDocument(init.screens).doc,
    baseline: compileDocument(init.baselineScreens).doc,
    params,
    baselineParams: clone(params),
    meta: {},
    blank: false,
    screen: OVERVIEW,
    jsonMode: null,
    collapsed: {},
    labels: {},
    views: {},
    orderMode: 'ui',
    vtabs: {},
    builderScreens: {},
    past: [],
    future: [],
    mode: 'create',
    id: null,
  };
}

export function editorReducer(state: EditorState, a: EditorAction): EditorState {
  switch (a.t) {
    case 'snapshot':
      return { ...state, ...withUndo(state) };
    case 'set': {
      const idx = findScreenIndexForPath(state, a.path);
      if (idx === -1) return state;
      const baseContent = state.screens[idx].content ?? {};
      const nextContent = immutableSet(baseContent, a.path, a.value);
      return withScreens(state, updateScreenContentAt(state.screens, idx, nextContent));
    }
    case 'param':
      return { ...state, params: { ...state.params, [a.key]: a.value } };
    case 'setParams':
      return { ...state, params: { ...a.params }, ...withUndo(state) };
    case 'del': {
      const last = a.path[a.path.length - 1];
      const parentVal = typeof last === 'number' ? getByPath(state.doc, a.path.slice(0, -1)) : undefined;
      const views =
        typeof last === 'number' && Array.isArray(parentVal)
          ? shiftArrayViews(state, a.path.slice(0, -1), parentVal.length, { t: 'del', at: last })
          : state.views;
      const idx = findScreenIndexForPath(state, a.path);
      if (idx === -1 || !state.screens[idx].content) return state;
      const nextContent = immutableDel(state.screens[idx].content!, a.path);
      const normalizedContent = Object.keys(nextContent).length === 0 ? null : nextContent;
      return withScreens(
        state,
        updateScreenContentAt(state.screens, idx, normalizedContent),
        { meta: remapMeta(state.meta, a.path, null), views, ...withUndo(state) },
      );
    }
    case 'addItem': {
      if (!a.key.trim() || a.key in state.doc) return state;
      const labels = { ...state.labels };
      if (a.label === labelOf(a.key, state.blank)) delete labels[a.key];
      else labels[a.key] = a.label;
      if (state.screens.length === 0) {
        const added = addEmptyScreen(state.screens);
        const nextScreens = updateScreenContentAt(added.screens, 0, { [a.key]: clone(a.value) });
        return withScreens(state, nextScreens, { labels, ...withUndo(state) });
      }
      const activeIdx = state.screens.findIndex((s) => s.screenId === state.screen);
      const idx = activeIdx !== -1 ? activeIdx : 0;
      const nextContent: JsonObject = { ...(state.screens[idx].content ?? {}), [a.key]: clone(a.value) };
      return withScreens(state, updateScreenContentAt(state.screens, idx, nextContent), { labels, ...withUndo(state) });
    }
    case 'addChild': {
      const idx = findScreenIndexForPath(state, a.base);
      if (idx === -1) return state;
      const screenContent = state.screens[idx].content ?? {};
      const target = a.base.length ? getByPath(screenContent, a.base) : screenContent;
      if (!isObj(target) || !a.key.trim() || a.key in target) return state;
      const merged = { ...(target as JsonObject), [a.key]: clone(a.value) };
      const nextContent = a.base.length ? immutableSet(screenContent, a.base, merged) : merged;
      return withScreens(state, updateScreenContentAt(state.screens, idx, nextContent), withUndo(state));
    }
    case 'arrPush': {
      const idx = findScreenIndexForPath(state, a.path);
      if (idx === -1 || !state.screens[idx].content) return state;
      const arr = getByPath(state.screens[idx].content!, a.path);
      if (!Array.isArray(arr)) return state;
      const nextContent = immutableSet(state.screens[idx].content!, a.path, [...arr, clone(a.value)]);
      return withScreens(state, updateScreenContentAt(state.screens, idx, nextContent), withUndo(state));
    }
    case 'metaSet': {
      // мету пишем без собственного undo-снимка — как `set`: панель снимает snapshot на фокусе
      const key = metaPath(a.path);
      if (a.patch === null) {
        if (!(key in state.meta)) return state;
        const meta = { ...state.meta };
        delete meta[key];
        return { ...state, meta };
      }
      const merged: NodeMeta = { ...state.meta[key], ...a.patch };
      // undefined из патча = «снять поле»: панель так выключает необязательные атрибуты
      for (const k of Object.keys(merged) as (keyof NodeMeta)[]) if (merged[k] === undefined) delete merged[k];
      if (key in state.meta && JSON.stringify(state.meta[key]) === JSON.stringify(merged)) return state;
      return { ...state, meta: { ...state.meta, [key]: merged } };
    }
    case 'metaClearPrefix': {
      // Д-4: импорт в экран — снимаем мету поддерева (remapMeta with to=null)
      const next = remapMeta(state.meta, a.path, null);
      if (next === state.meta) return state;
      return { ...state, meta: next };
    }
    case 'dupNode': {
      const idx = findScreenIndexForPath(state, a.path);
      if (idx === -1 || !state.screens[idx].content) return state;
      const screenDoc = state.screens[idx].content!;
      const parentPath = a.path.slice(0, -1);
      const last = a.path[a.path.length - 1];
      const src = getByPath(screenDoc, a.path);
      const parent = parentPath.length ? getByPath(screenDoc, parentPath) : screenDoc;
      if (src === undefined || parent === null || typeof parent !== 'object') return state;
      if (typeof last === 'number') {
        const arr = [...(parent as unknown as JsonValue[])];
        arr.splice(last + 1, 0, clone(src));
        const views = Array.isArray(parent) ? shiftArrayViews(state, parentPath, arr.length - 1, { t: 'dup', from: last }) : state.views;
        const nextContent = immutableSet(screenDoc, parentPath, arr as unknown as JsonObject);
        return withScreens(state, updateScreenContentAt(state.screens, idx, nextContent), { views, ...withUndo(state) });
      }
      if (!isObj(parent)) return state;
      let to = `${last} copy`;
      for (let n = 2; to in parent; n++) to = `${last} copy ${n}`;
      const next: JsonObject = {};
      for (const k of Object.keys(parent)) {
        next[k] = parent[k];
        if (k === last) next[to] = clone(src);
      }
      const dup = parentPath.length ? immutableSet(screenDoc, parentPath, next) : next;
      const base = metaPath(a.path);
      const target = metaPath([...parentPath, to]);
      const meta = { ...state.meta };
      for (const [k, v] of Object.entries(state.meta)) {
        if (k === base || k.startsWith(`${base}.`)) {
          const rest = k === base ? '' : k.slice(base.length + 1);
          meta[rest ? `${target}.${rest}` : target] = clone(v);
        }
      }
      return withScreens(state, updateScreenContentAt(state.screens, idx, dup), { meta, ...withUndo(state) });
    }
    case 'editEntry': {
      const idx = findScreenIndexForPath(state, a.path);
      if (idx === -1 || !state.screens[idx].content) return state;
      const screenDoc = state.screens[idx].content!;
      const parent = a.path.slice(0, -1);
      const from = a.path[a.path.length - 1];
      if (typeof from !== 'string' || getByPath(screenDoc, a.path) === undefined) return state;
      let nextContent = from === a.to ? screenDoc : immutableRenameKey(screenDoc, parent, from, a.to);
      const at = [...parent, a.to];
      const sameValue = nextContent === screenDoc && JSON.stringify(getByPath(nextContent, at)) === JSON.stringify(a.value);
      if (!sameValue) nextContent = immutableSet(nextContent, at, a.value);
      const meta = from === a.to ? state.meta : remapMeta(state.meta, a.path, at);
      const nextScreens = updateScreenContentAt(state.screens, idx, nextContent);
      const nextCompiledDoc = compileDocument(nextScreens).doc;
      const fromAddr = from === a.to ? null : viewAddr(state, a.path);
      const toAddr = fromAddr ? viewAddr({ ...state, doc: nextCompiledDoc }, at) : null;
      const views =
        fromAddr && toAddr && toAddr.screen === fromAddr.screen && toAddr.key !== SCREEN_ROOT_KEY
          ? renameViewRecord(state.views, fromAddr.screen, fromAddr.key, toAddr.key).views
          : state.views;
      const labels = { ...state.labels };
      if (parent.length === 0) {
        if (a.label === labelOf(a.to, state.blank)) delete labels[a.to];
        else labels[a.to] = a.label;
        if (from !== a.to) delete labels[from];
      }
      const labelChanged = parent.length === 0 && JSON.stringify(labels) !== JSON.stringify(state.labels);
      if (sameValue && !labelChanged) return state;
      return withScreens(state, nextScreens, { meta, labels, views, ...withUndo(state) });
    }
    case 'arrAdd': {
      const idx = findScreenIndexForPath(state, a.path);
      if (idx === -1 || !state.screens[idx].content) return state;
      const nextContent = immutableArrayPush(state.screens[idx].content!, a.path);
      return withScreens(state, updateScreenContentAt(state.screens, idx, nextContent), withUndo(state));
    }
    case 'reorder': {
      const idx = findScreenIndexForPath(state, a.parent);
      if (idx === -1 || !state.screens[idx].content) return state;
      const screenDoc = state.screens[idx].content!;
      const nextContent = immutableReorder(screenDoc, a.parent, a.from, a.to, a.after);
      if (nextContent === screenDoc) return state;
      const parentVal = getByPath(screenDoc, a.parent);
      const views =
        typeof a.from === 'number' && typeof a.to === 'number' && Array.isArray(parentVal)
          ? shiftArrayViews(state, a.parent, parentVal.length, { t: 'reorder', from: a.from, to: a.to, after: a.after })
          : state.views;
      return withScreens(state, updateScreenContentAt(state.screens, idx, nextContent), { views, ...withUndo(state) });
    }
    case 'reorderKeys': {
      const idx = state.screens.findIndex((s) => s.content && a.keys.some((k) => k in s.content!));
      if (idx === -1 || !state.screens[idx].content) return state;
      const screenDoc = state.screens[idx].content!;
      const nextContent = immutableMoveKeys(screenDoc, [], a.keys, a.to, a.after);
      if (nextContent === screenDoc) return state;
      return withScreens(state, updateScreenContentAt(state.screens, idx, nextContent), withUndo(state));
    }
    case 'null2str': {
      const idx = findScreenIndexForPath(state, a.path);
      if (idx === -1 || !state.screens[idx].content) return state;
      const nextContent = immutableSet(state.screens[idx].content!, a.path, '');
      return withScreens(state, updateScreenContentAt(state.screens, idx, nextContent), withUndo(state));
    }
    case 'revertPath': {
      const idx = findScreenIndexForPath(state, a.path);
      if (idx === -1) return state;
      const screenDoc = state.screens[idx].content ?? {};
      const base = getByPath(state.baseline, a.path);
      const nextContent = base === undefined
        ? immutableDel(screenDoc, a.path)
        : immutableSet(screenDoc, a.path, clone(base));
      const normalized = Object.keys(nextContent).length === 0 ? null : nextContent;
      return withScreens(state, updateScreenContentAt(state.screens, idx, normalized), withUndo(state));
    }
    case 'revertParam':
      if (state.params[a.key] === state.baselineParams[a.key]) return state;
      return {
        ...state,
        params: { ...state.params, [a.key]: state.baselineParams[a.key] },
        ...withUndo(state),
      };
    case 'resetAll':
      return withScreens(
        state,
        cloneScreens(state.baselineScreens),
        { params: clone(state.baselineParams), ...withUndo(state) },
      );
    case 'goto':
      return { ...state, screen: a.screen };
    case 'toggleBuilder':
      return { ...state, builderScreens: { ...state.builderScreens, [a.screen]: !state.builderScreens[a.screen] } };
    case 'vtab': {
      if (a.tab === null) {
        const next = { ...state.vtabs };
        delete next[a.screen];
        return { ...state, vtabs: next };
      }
      return { ...state, vtabs: { ...state.vtabs, [a.screen]: a.tab } };
    }
    case 'collapse':
      return { ...state, collapsed: { ...state.collapsed, [pathText(a.path)]: a.closed } };
    case 'collapseAll': {
      const next: Record<string, boolean> = {};
      for (const p of collapsiblePaths(state.doc)) next[p] = a.closed;
      return { ...state, collapsed: next };
    }
    case 'json':
      return { ...state, jsonMode: a.mode };
    case 'setLabels':
      // имена блоков — настройка вида, не документ: undo-стека не касается
      return { ...state, labels: a.labels };
    case 'setLabel': {
      // переименование блока (в т.ч. «сборного») без правки значения; та же природа, что у setLabels
      if (!(a.key in state.doc)) return state;
      const labels = { ...state.labels };
      if (a.label === labelOf(a.key, state.blank)) delete labels[a.key];
      else labels[a.key] = a.label;
      return { ...state, labels };
    }
    case 'seedViews':
      // посев вида (сервер/черновик/«взять актуальный»/отмена чистки) — настройка вида, не документ
      return state.views === a.views ? state : { ...state, views: a.views };
    case 'viewText': {
      const views = writeViewSlot(state.views, a.screen, a.slot === 'label' ? 'labels' : 'hints', a.key, a.text);
      return views === state.views ? state : { ...state, views, ...withUndo(state) };
    }
    case 'viewTemplate': {
      const views = writeViewSlot(state.views, a.screen, 'templates', a.key, a.text);
      return views === state.views ? state : { ...state, views, ...withUndo(state) };
    }
    case 'viewOrder': {
      const views = writeViewSlot(state.views, a.screen, 'order', a.path, a.keys);
      return views === state.views ? state : { ...state, views, ...withUndo(state) };
    }
    case 'orderMode':
      return state.orderMode === a.mode ? state : { ...state, orderMode: a.mode };
    case 'addScreen': {
      const { screens } = addEmptyScreen(state.screens);
      return withScreens(state, screens, withUndo(state));
    }
    case 'renameScreen': {
      const res = renameDocumentScreen(state.screens, a.screenId, a.title);
      if (!res.ok) return state;
      return withScreens(state, res.screens, withUndo(state));
    }
    case 'reorderScreens': {
      const screens = reorderDocumentScreens(state.screens, a.fromIndex, a.toIndex);
      if (areScreensEqual(screens, state.screens)) return state;
      return withScreens(state, screens, withUndo(state));
    }
    case 'removeScreen': {
      const screens = removeDocumentScreen(state.screens, a.screenId);
      if (screens.length === state.screens.length) return state;
      const nextActiveScreen = state.screen === a.screenId ? OVERVIEW : state.screen;
      return withScreens(state, screens, { screen: nextActiveScreen, ...withUndo(state) });
    }
    case 'setScreenContent': {
      const idx = state.screens.findIndex((s) => s.screenId === a.screenId);
      if (idx === -1) return state;
      if (JSON.stringify(state.screens[idx].content) === JSON.stringify(a.content)) return state;
      const nextContent = a.content ? clone(a.content) : null;
      return withScreens(state, updateScreenContentAt(state.screens, idx, nextContent), withUndo(state));
    }
    case 'undo': {
      if (!state.past.length) return state;
      const prev = state.past[state.past.length - 1];
      return withScreens(state, cloneScreens(prev.screens), {
        params: prev.params,
        meta: prev.meta,
        views: prev.views,
        past: state.past.slice(0, -1),
        future: [
          { screens: cloneScreens(state.screens), params: state.params, meta: state.meta, views: state.views },
          ...state.future,
        ].slice(0, UNDO_LIMIT),
      });
    }
    case 'redo': {
      if (!state.future.length) return state;
      const next = state.future[0];
      return withScreens(state, cloneScreens(next.screens), {
        params: next.params,
        meta: next.meta,
        views: next.views,
        past: [
          ...state.past,
          { screens: cloneScreens(state.screens), params: state.params, meta: state.meta, views: state.views },
        ].slice(-UNDO_LIMIT),
        future: state.future.slice(1),
      });
    }
    case 'load': {
      const blank = a.blank ?? false;
      const screens = a.screens
        ? cloneScreens(a.screens)
        : initializeEditorSession({ mode: 'edit', settings: a.snap.doc, blank, overviewLabels: a.labels }).screens;
      const baselineScreens = a.baselineScreens
        ? cloneScreens(a.baselineScreens)
        : a.baseline
          ? initializeEditorSession({ mode: 'edit', settings: a.baseline, blank, overviewLabels: a.labels }).screens
          : cloneScreens(screens);
      return {
        ...createInitialState(),
        screens,
        baselineScreens,
        doc: compileDocument(screens).doc,
        baseline: compileDocument(baselineScreens).doc,
        params: a.snap.params,
        baselineParams: clone(a.baselineParams ?? a.snap.params),
        meta: a.snap.meta ?? {},
        blank,
        labels: a.labels ?? {},
        views: a.views ?? {},
        builderScreens: a.builderScreens ?? {},
        mode: a.mode,
        id: a.id,
      };
    }
    case 'saved': {
      const nextScreens = a.screens ? cloneScreens(a.screens) : cloneScreens(state.screens);
      return withScreens(state, nextScreens, {
        mode: 'edit',
        id: a.id,
        baselineScreens: cloneScreens(nextScreens),
        baseline: clone(a.doc),
        params: a.params,
        baselineParams: clone(a.params),
      });
    }
    default:
      return state;
  }
}
