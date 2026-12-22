import { clone, isObj, typeOf } from './docModel';
import { SCREEN_TABS, keysInTab } from './fieldMeta';
import { OVERVIEW, PARAMS, isServiceScreen } from './screens';
import type { JsonObject, JsonValue, ScreenDef } from './types';

/** Режимы JSON-панели: документ целиком, страница, активная вкладка, колонки таблицы, тело запроса, схема. */
export type SliceMode = 'doc' | 'payload' | 'params' | 'page' | 'tab' | 'schema';

export type SliceCtx = {
  doc: JsonObject;
  screen: string;
  screens: ScreenDef[];
  /** активная вкладка экрана: экран → id вкладки */
  vtabs: Record<string, string>;
  /** режим «с нуля»: промо-вкладки выключены, доступен срез «Схема» */
  blank?: boolean;
};

type TabCfg = { id: string; label: string; keys: string[] };

function objKeys(v: JsonValue | undefined): string[] {
  return isObj(v) ? Object.keys(v) : [];
}

/** Вкладка по умолчанию: первая, у которой реально есть ключи в объекте, иначе первая. */
export function defaultTabId(cfg: TabCfg[], value: JsonValue | undefined): string {
  const keys = objKeys(value);
  return cfg.find((t) => t.keys.some((k) => keys.includes(k)))?.id ?? cfg[0].id;
}

/** Сохранённая вкладка живёт, пока она есть в конфигурации экрана (порт activeTabId). */
export function resolveTabId(cfg: TabCfg[], value: JsonValue | undefined, stored: string | undefined): string {
  return stored && cfg.some((t) => t.id === stored) ? stored : defaultTabId(cfg, value);
}

export function activeTabId(ctx: SliceCtx): string | null {
  if (ctx.blank) return null;
  const cfg = SCREEN_TABS[ctx.screen];
  if (!cfg) return null;
  return resolveTabId(cfg, ctx.doc[ctx.screen], ctx.vtabs[ctx.screen]);
}

export function screenHasTabs(ctx: SliceCtx): boolean {
  return !ctx.blank && !!SCREEN_TABS[ctx.screen] && isObj(ctx.doc[ctx.screen]);
}

function screenDefOf(ctx: SliceCtx): ScreenDef | undefined {
  return ctx.screens.find((s) => s.id === ctx.screen);
}

/** Ключи, которые показывает «Обзор»: скаляры верхнего уровня вне «сборного» экрана. */
function overviewKeys(ctx: SliceCtx): string[] {
  const grouped = new Set(ctx.screens.filter((s) => s.group).flatMap((s) => s.keys));
  return Object.entries(ctx.doc)
    .filter(([k, v]) => (v === null || typeof v !== 'object') && !grouped.has(k))
    .map(([k]) => k);
}

/** Срез «JSON страницы» — ровно те ключи, что показаны на текущем экране (порт sliceFor). */
export function pageSlice(ctx: SliceCtx): JsonObject {
  if (ctx.screen === OVERVIEW) {
    const out: JsonObject = {};
    for (const k of overviewKeys(ctx)) out[k] = clone(ctx.doc[k]);
    return out;
  }
  const sc = screenDefOf(ctx);
  if (sc?.group) {
    const out: JsonObject = {};
    for (const k of sc.keys) if (k in ctx.doc) out[k] = clone(ctx.doc[k]);
    return out;
  }
  const value = ctx.doc[ctx.screen];
  return value === undefined ? {} : { [ctx.screen]: clone(value) };
}

/** Срез «JSON вкладки»: только ключи активной вкладки экрана. */
export function tabSlice(ctx: SliceCtx): JsonObject {
  const cfg = SCREEN_TABS[ctx.screen];
  const tab = activeTabId(ctx);
  const value = ctx.doc[ctx.screen];
  if (!cfg || !tab || !isObj(value)) return {};
  const keep = new Set(keysInTab(cfg, value, tab));
  const inner: JsonObject = {};
  for (const k of Object.keys(value)) if (keep.has(k)) inner[k] = clone(value[k]);
  return { [ctx.screen]: inner };
}

/**
 * `payload` и `params` считает вызывающий код: и тело запроса, и колонки таблицы зависят
 * не только от документа, но и от колонок (`state.params`).
 */
export function sliceFor(mode: SliceMode, ctx: SliceCtx): JsonObject {
  if (mode === 'doc') return ctx.doc;
  if (mode === 'page') return pageSlice(ctx);
  if (mode === 'tab') return tabSlice(ctx);
  return {};
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

/** Подпись пути под вкладками панели: о чём именно этот JSON (порт pathFor). */
export function pathFor(mode: SliceMode, ctx: SliceCtx, payloadKeys: string[] = [], columnKeys: string[] = []): string {
  if (mode === 'payload') {
    const shown = payloadKeys.slice(0, 5).join(', ');
    return `root · тело запроса · ${payloadKeys.length} ${plural(payloadKeys.length, 'параметр', 'параметра', 'параметров')} верхнего уровня: ${shown}${payloadKeys.length > 5 ? ' …' : ''}`;
  }
  if (mode === 'params') {
    return `root · колонки таблицы promotions · ${columnKeys.length} ${plural(columnKeys.length, 'колонка', 'колонки', 'колонок')} · в порядке экрана · без settings — он уходит JSON-строкой`;
  }
  if (mode === 'schema') return 'корень · JSON Schema draft 2020-12 · по структуре и метаданным документа';
  if (mode === 'doc') return 'root · весь документ';
  if (ctx.screen === OVERVIEW) return `root · только скалярные поля этой страницы · ${overviewKeys(ctx).length} ${plural(overviewKeys(ctx).length, 'ключ', 'ключа', 'ключей')}`;
  if (mode === 'tab') {
    const cfg = SCREEN_TABS[ctx.screen];
    const tab = activeTabId(ctx);
    const t = cfg?.find((x) => x.id === tab);
    const n = cfg && tab ? keysInTab(cfg, isObj(ctx.doc[ctx.screen]) ? (ctx.doc[ctx.screen] as JsonObject) : {}, tab).length : 0;
    return `root.${ctx.screen} · вкладка «${t?.label ?? tab}» · ${n} пол.`;
  }
  const sc = screenDefOf(ctx);
  if (sc?.group) {
    return `${sc.keys.map((k) => `root.${k}`).join(' · ')} · вся страница · ${sc.keys.length} ${plural(sc.keys.length, 'ключ', 'ключа', 'ключей')}`;
  }
  const value = ctx.doc[ctx.screen];
  const suffix = isObj(value) ? `${Object.keys(value).length} пол. верхнего уровня` : typeOf(value);
  return `root.${ctx.screen} · вся страница · ${suffix}`;
}

export function titleFor(mode: SliceMode): string {
  if (mode === 'payload') return 'Тело запроса';
  if (mode === 'params') return 'Параметры промоакции';
  if (mode === 'page') return 'JSON страницы';
  if (mode === 'tab') return 'JSON вкладки';
  if (mode === 'schema') return 'JSON Schema';
  return 'Документ settings';
}

export function tabLabelFor(mode: SliceMode): string {
  if (mode === 'payload') return 'Тело запроса';
  if (mode === 'params') return 'Параметры';
  if (mode === 'page') return 'Страница';
  if (mode === 'tab') return 'Вкладка';
  if (mode === 'schema') return 'Схема';
  return 'Документ';
}

/** `blank` — режим «с нуля»: скачиваемый документ называется document.json, а не settings.json. */
export function fileNameFor(mode: SliceMode, blank = false): string {
  if (mode === 'payload') return 'promotion-payload.json';
  if (mode === 'params') return 'promotion-params.json';
  if (mode === 'page') return 'page.json';
  if (mode === 'tab') return 'tab.json';
  if (mode === 'schema') return 'schema.json';
  return blank ? 'document.json' : 'settings.json';
}

/**
 * Какие режимы доступны на экране + эффективный режим, если сохранённый недоступен (порт paintDrawer).
 * Колонки и тело запроса экранным срезом не являются — промоакция одна, поэтому они доступны везде.
 */
export function availableModes(ctx: SliceCtx): SliceMode[] {
  const modes: SliceMode[] = ['doc'];
  if (!isServiceScreen(ctx.screen)) modes.push('page');
  if (screenHasTabs(ctx)) modes.push('tab');
  // «Схема» — срез конструктора «с нуля»: строится по значению + метаданным узлов
  if (ctx.blank) modes.push('schema');
  modes.push('params', 'payload');
  return modes;
}

/** Режим при открытии панели: на «Параметрах промоакции» показываем колонки, а не документ. */
export function defaultMode(ctx: SliceCtx): SliceMode {
  return ctx.screen === PARAMS ? 'params' : 'doc';
}

export function effectiveMode(mode: SliceMode, modes: SliceMode[], fallback: SliceMode = 'doc'): SliceMode {
  return modes.includes(mode) ? mode : fallback;
}
