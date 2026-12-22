import { FIELD_HINT_MAX, FIELD_LABEL_MAX, SECTION_TITLE_MAX } from './layoutSchema.ts';

/**
 * Чистое ядро вида экрана (без React и сети): типы макета, нормализация сохранённого вида
 * и перестановки. Server-safe — импортируют и `useParamsLayout`, и unit-тесты (`node:test`).
 */

/** Сверхсхемные подписи полей: ключ поля → своё название. Пустая карта — все подписи исходные. */
export type FieldLabels = Record<string, string>;
/** Сверхсхемные пояснения: ключ поля → своё пояснение. */
export type FieldHints = Record<string, string>;
/** Исходные тексты поля из схемы (`PARAM_META`) — нужны, чтобы понять «своё» это или исходное. */
export type FieldTexts = { label: string; hint: string };

export type SectionLayout<K extends string = string> = { id: string; title: string; keys: K[] };
export type Layout<K extends string = string> = SectionLayout<K>[];

export type Group<K extends string> = { id: string; title: string; fields: readonly K[] };
/** раздел в хранилище: v2 даёт `id`, v1 и legacy — только название, по нему и опознаём раздел */
type StoredSection = { id?: string; title?: string; keys: unknown[] };

export function isStoredSection(v: unknown): v is StoredSection {
  if (!v || typeof v !== 'object') return false;
  const s = v as { id?: unknown; title?: unknown; keys?: unknown };
  return Array.isArray(s.keys) && (typeof s.id === 'string' || typeof s.title === 'string');
}

/** Разделы, созданные кнопкой «+ раздел» (страница «Название акции»): только этот `id`-префикс. */
export const CUSTOM_SECTION_PREFIX = 'custom-';

/** Пользовательский ли раздел по `id` — прототипные (`main`, `other`, …) не бывают с префиксом. */
export const isCustomSection = (id: string) => id.startsWith(CUSTOM_SECTION_PREFIX);

export const cleanText = (raw: string | undefined, max: number) => (raw ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

/** Название раздела из хранилища: пустое или совпавшее с исходным — не переименование. */
export function sectionTitle(stored: string | undefined, base: string): string {
  const clean = cleanText(stored, SECTION_TITLE_MAX);
  return clean === '' || clean === base ? base : clean;
}

/** Свой текст поля: пустой или совпавший с исходной версией — не правка, возвращаем `null` (запись убирается). */
export function fieldText(stored: string | undefined, base: string, max: number): string | null {
  const clean = cleanText(stored, max);
  return clean === '' || clean === base ? null : clean;
}

/** Своя подпись поля (потолок — `FIELD_LABEL_MAX`). */
export function fieldLabel(stored: string | undefined, base: string): string | null {
  return fieldText(stored, base, FIELD_LABEL_MAX);
}

/** Своё пояснение к полю (потолок — `FIELD_HINT_MAX`). */
export function fieldHint(stored: string | undefined, base: string): string | null {
  return fieldText(stored, base, FIELD_HINT_MAX);
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** Тексты из хранилища: только поля из схемы, без пустых и без мусора вместо строки. */
export function normalizeTexts(stored: unknown, defaults: Layout, max: number): FieldLabels {
  if (!isRecord(stored)) return {};
  const known = new Set(defaults.flatMap((s) => s.keys));
  const out: FieldLabels = {};
  for (const [key, raw] of Object.entries(stored)) {
    // подпись подполя карточки живёт под ключом родителя (`startedVersion.android`) — известен родитель, известна и подпись
    if (!known.has(key.split('.')[0])) continue;
    const text = cleanText(typeof raw === 'string' ? raw : undefined, max);
    if (text !== '') out[key] = text;
  }
  return out;
}

export function defaultLayout<K extends string>(groups: Group<K>[]): Layout<K> {
  return groups.map((g) => ({ id: g.id, title: g.title, keys: [...g.fields] }));
}

/**
 * Сохранённые порядок и названия к текущей схеме: несуществующие разделы и поля убираем,
 * перенесённые в чужой раздел — оставляем там, новые поля дописываем в конец «родного».
 * Разделы пользователя (`custom-` id, создаются кнопкой «+ раздел») переживают перезагрузку —
 * схемы их не знают, но это не мусор; ключи в них остаются только известные.
 */
export function normalizeLayout<K extends string>(stored: unknown, defaults: Layout<K>): Layout<K> {
  const rows = Array.isArray(stored) ? stored.filter(isStoredSection) : [];
  // ключи берём из схемы, а из хранилища — только порядок: так строка из localStorage не «протечёт» в тип
  const keyOf = new Map<string, K>(defaults.flatMap((s) => s.keys.map((k) => [k, k] as [string, K])));
  const homeOf = new Map<string, SectionLayout<K>>(defaults.map((s) => [s.id, s] as [string, SectionLayout<K>]));
  const idOfTitle = new Map<string, string>(defaults.map((s) => [s.title, s.id] as [string, string]));
  const placed = new Set<K>();
  const queued: SectionLayout<K>[] = [];

  for (const row of rows) {
    const proto = homeOf.get((row.id ?? idOfTitle.get(row.title ?? '')) ?? '');
    const ownTitle = cleanText(row.title, SECTION_TITLE_MAX);
    const base: SectionLayout<K> | undefined =
      proto ?? (isCustomSection(row.id ?? '') ? { id: row.id as string, title: ownTitle || (row.id as string), keys: [] } : undefined);
    if (!base || queued.some((s) => s.id === base.id)) continue;
    const keys: K[] = [];
    for (const raw of row.keys) {
      const key = typeof raw === 'string' ? keyOf.get(raw) : undefined;
      if (!key || placed.has(key)) continue;
      placed.add(key);
      keys.push(key);
    }
    queued.push({ id: base.id, title: sectionTitle(row.title, base.title), keys });
  }

  const out: Layout<K> = queued.map((row) => ({
    ...row,
    keys: [...row.keys, ...(homeOf.get(row.id)?.keys ?? []).filter((k) => !placed.has(k))],
  }));
  for (const s of defaults) {
    if (!out.some((row) => row.id === s.id)) out.push({ id: s.id, title: s.title, keys: s.keys.filter((k) => !placed.has(k)) });
  }
  return out;
}

/** Порядок разделов из legacy-записи: плоский список названий, поля — по схеме. */
export function layoutFromTitles<K extends string>(stored: unknown, defaults: Layout<K>): Layout<K> {
  if (!Array.isArray(stored)) return defaults;
  const titles = stored.filter((t): t is string => typeof t === 'string');
  return normalizeLayout(titles.map((title) => ({ title, keys: [] })), defaults);
}

/** Вставляет раздел `from` перед `anchor` либо после него. */
export function moveSection<K extends string>(list: Layout<K>, from: string, anchor: string, after: boolean): Layout<K> {
  const moved = list.find((s) => s.id === from);
  const rest = list.filter((s) => s.id !== from);
  const at = rest.findIndex((s) => s.id === anchor);
  if (!moved || at === -1) return list;
  rest.splice(after ? at + 1 : at, 0, moved);
  return rest;
}

/**
 * Переносит поле `key` в раздел `toId` к полю `anchor` (null — в конец раздела).
 * Прежний раздел поле покидает, поэтому перенос между разделами и перестановка внутри — один и тот же путь.
 */
export function moveField<K extends string>(
  list: Layout<K>,
  key: K,
  toId: string,
  anchor: K | null,
  after: boolean,
): Layout<K> {
  return list.map((sec) => {
    const without = sec.keys.filter((k) => k !== key);
    if (sec.id !== toId) return without.length === sec.keys.length ? sec : { ...sec, keys: without };
    const at = anchor === null ? without.length : without.indexOf(anchor);
    if (at === -1) return { ...sec, keys: without };
    const keys = [...without];
    keys.splice(after ? at + 1 : at, 0, key);
    return { ...sec, keys };
  });
}

/** Удаляет пользовательский (`custom-`) раздел, только если он пустой. Системные и непустые разделы не трогает. */
export function removeSection<K extends string>(list: Layout<K>, id: string): Layout<K> {
  if (!isCustomSection(id)) return list;
  const target = list.find((s) => s.id === id);
  if (!target || target.keys.length > 0) return list;
  return list.filter((s) => s.id !== id);
}

