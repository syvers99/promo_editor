import { changedPaths } from './docModel.ts';
import type { DocumentScreenState, PromoParams } from './types.ts';

export type ScreenMetaChange =
  | { kind: 'rename'; screenId: string; fromTitle: string; toTitle: string }
  | { kind: 'addEmpty'; screenId: string; title: string }
  | { kind: 'removeEmpty'; screenId: string; title: string }
  | { kind: 'reorder'; fromTitles: string[]; toTitles: string[] }
  | { kind: 'keyOrder'; screenId: string; title: string };

/** Возвращает ключи параметров промоакции, изменившиеся относительно baselineParams. */
export function changedParamKeys(
  baseline: PromoParams,
  current: PromoParams,
): (keyof PromoParams)[] {
  const out: (keyof PromoParams)[] = [];
  for (const key of Object.keys(current) as (keyof PromoParams)[]) {
    if (baseline[key] !== current[key]) {
      out.push(key);
    }
  }
  return out;
}

/**
 * Изменения экранов, которые не видны в `changedPaths(baseline, doc)`:
 * переименование, добавление/удаление пустого экрана, перестановка экранов,
 * а также перестановка ключей внутри экрана без изменения значений.
 */
export function collectScreenMetaChanges(
  baselineScreens: readonly DocumentScreenState[],
  currentScreens: readonly DocumentScreenState[],
): ScreenMetaChange[] {
  const out: ScreenMetaChange[] = [];
  const baseById = new Map(baselineScreens.map((s) => [s.screenId, s]));
  const currById = new Map(currentScreens.map((s) => [s.screenId, s]));

  for (const sc of currentScreens) {
    const base = baseById.get(sc.screenId);
    if (!base) {
      if (sc.content === null || changedPaths({}, sc.content).size === 0) {
        out.push({ kind: 'addEmpty', screenId: sc.screenId, title: sc.title });
      }
      continue;
    }
    if (base.title !== sc.title) {
      out.push({
        kind: 'rename',
        screenId: sc.screenId,
        fromTitle: base.title,
        toTitle: sc.title,
      });
    }
    if (
      JSON.stringify(base.content) !== JSON.stringify(sc.content) &&
      changedPaths(base.content ?? {}, sc.content ?? {}).size === 0
    ) {
      out.push({ kind: 'keyOrder', screenId: sc.screenId, title: sc.title });
    }
  }

  for (const base of baselineScreens) {
    if (!currById.has(base.screenId)) {
      if (base.content === null || changedPaths(base.content, {}).size === 0) {
        out.push({ kind: 'removeEmpty', screenId: base.screenId, title: base.title });
      }
    }
  }

  // Перестановка общих экранов (относительный порядок изменился)
  const commonBase = baselineScreens.filter((s) => currById.has(s.screenId));
  const commonCurr = currentScreens.filter((s) => baseById.has(s.screenId));
  if (
    commonBase.length === commonCurr.length &&
    commonBase.some((s, idx) => commonCurr[idx]?.screenId !== s.screenId)
  ) {
    out.push({
      kind: 'reorder',
      fromTitles: commonBase.map((s) => s.title),
      toTitles: commonCurr.map((s) => s.title),
    });
  }

  return out;
}
