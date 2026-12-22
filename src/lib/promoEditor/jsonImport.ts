import { isObj } from './docModel.ts';
import type { JsonObject, JsonValue } from './types';

/** Лимиты импорта в конструктор (ТЗ §9.1): больше — не «визуально правится», а ломает UI. */
export const IMPORT_MAX_NODES = 2000;
export const IMPORT_MAX_DEPTH = 32;

export type ImportResult = { ok: true; doc: JsonObject; nodes: number } | { ok: false; error: string };

/**
 * Разбор импортируемого JSON (ТЗ §9.1): корнем обязан быть объект — экраны строятся
 * из ключей верхнего уровня. Возвращаем тот же объект, что распарсили (deep-immutable
 * не нужен: `load` кладёт его в стор как есть, все правки дальше immutable).
 */
export function parseImport(text: string): ImportResult {
  let parsed: JsonValue;
  try {
    parsed = JSON.parse(text) as JsonValue;
  } catch (e) {
    return { ok: false, error: `Некорректный JSON: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!isObj(parsed)) return { ok: false, error: 'Ожидается JSON-объект верхнего уровня' };

  let nodes = 0;
  const walk = (v: JsonValue, depth: number): string | null => {
    if (depth > IMPORT_MAX_DEPTH) return `Слишком большая глубина вложенности (максимум ${IMPORT_MAX_DEPTH})`;
    if (Array.isArray(v)) {
      for (const it of v) {
        nodes += 1;
        if (nodes > IMPORT_MAX_NODES) return 'Документ слишком большой для конструктора';
        const err = walk(it, depth + 1);
        if (err) return err;
      }
      return null;
    }
    if (isObj(v)) {
      for (const cv of Object.values(v)) {
        nodes += 1;
        if (nodes > IMPORT_MAX_NODES) return 'Документ слишком большой для конструктора';
        const err = walk(cv, depth + 1);
        if (err) return err;
      }
    }
    return null;
  };

  const err = walk(parsed, 1);
  if (err) return { ok: false, error: err };
  return { ok: true, doc: parsed, nodes };
}

/**
 * Размер документа для NFR-предупреждений (newjson.md §3: до 10 уровней и 500 узлов — отзывчиво).
 * Считает узлы-значения (не ключи) и максимальную глубину вложенности структур.
 */
export function docStats(root: JsonValue): { nodes: number; depth: number } {
  let nodes = 0;
  let depth = 0;
  const walk = (v: JsonValue, d: number): void => {
    depth = Math.max(depth, d);
    if (Array.isArray(v)) {
      for (const it of v) {
        nodes += 1;
        walk(it, d + 1);
      }
      return;
    }
    if (isObj(v)) {
      for (const cv of Object.values(v)) {
        nodes += 1;
        walk(cv, d + 1);
      }
    }
  };
  walk(root, 0);
  return { nodes, depth };
}
