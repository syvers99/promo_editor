import { flattenFields } from './docModel.ts';
import type { JsonObject, JsonPath, ScreenDef } from './types.ts';

/** Замечание документа: путь + текст (формат `issueList` редактора). */
export type ScreenIssue = { path: JsonPath; text: string };

export type ScreenStats = {
  /** число узлов (полей любого уровня), лежащих на экране */
  nodes: number;
  /** замечания именно этого экрана */
  issues: ScreenIssue[];
};

/** Верхний ключ документа, которому принадлежит путь (без индекса массива). */
function topKey(p: JsonPath): string {
  return String(p[0] ?? '').replace(/\[.*/, '');
}

/** Замечания, относящиеся к экрану: путь начинается с id экрана или с одного из его ключей. */
export function issuesForScreen(issues: readonly ScreenIssue[], screen: ScreenDef): ScreenIssue[] {
  const own = new Set<string>([screen.id, ...screen.keys]);
  return issues.filter((it) => own.has(topKey(it.path)));
}

/** Счётчики для hero экрана: число узлов и замечания. Документ не изменяется. */
export function screenStats(doc: JsonObject, screen: ScreenDef, issues: readonly ScreenIssue[]): ScreenStats {
  const slice: JsonObject = {};
  for (const k of new Set<string>([screen.id, ...screen.keys])) {
    if (doc[k] !== undefined) slice[k] = doc[k];
  }
  return { nodes: flattenFields(slice).length, issues: issuesForScreen(issues, screen) };
}

/** Подпись чипа ошибки: последний «именованный» сегмент пути. */
export function issueChipLabel(p: JsonPath): string {
  for (let i = p.length - 1; i >= 0; i--) {
    if (typeof p[i] === 'string') return String(p[i]);
  }
  return String(p[p.length - 1] ?? '');
}
