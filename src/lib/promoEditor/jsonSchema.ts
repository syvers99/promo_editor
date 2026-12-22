import { isObj } from './docModel.ts';
import { applyScalarMeta, metaPath, type MetaMap, type NodeType } from './nodeMeta.ts';
import type { JsonObject, JsonPath, JsonValue } from './types';

export const JSON_SCHEMA_ID = 'https://json-schema.org/draft/2020-12/schema';

type SimpleType = 'string' | 'number' | 'boolean' | 'null' | 'object' | 'array';

function inferType(v: JsonValue): SimpleType {
  if (Array.isArray(v)) return 'array';
  if (v === null) return 'null';
  if (typeof v === 'object') return 'object';
  if (typeof v === 'number') return 'number';
  if (typeof v === 'boolean') return 'boolean';
  return 'string';
}

/**
 * `items` гомогенного массива (ТЗ §9.3): тип берётся из `meta.itemType`, при его
 * отсутствии — от первого элемента (импорт без меты). Объектные элементы дают union
 * ключей всех элементов: тип ключа — от первого встретившегося, `required` — из меты
 * `[*].key` (разношёрстные массивы — осознанное упрощение, риск 3 плана).
 */
function itemsSchema(arr: JsonValue[], path: JsonPath, meta: MetaMap, itemType: NodeType): JsonObject {
  if (itemType === 'object') {
    const props: JsonObject = {};
    const required: string[] = [];
    for (const it of arr) {
      if (!isObj(it)) continue;
      for (const [k, v] of Object.entries(it)) {
        if (!(k in props)) props[k] = walkSchema(v, [...path, 0, k], meta);
        if (meta[metaPath([...path, 0, k])]?.required && !required.includes(k)) required.push(k);
      }
    }
    const o: JsonObject = { type: 'object', properties: props, additionalProperties: false };
    if (required.length) o.required = required;
    return o;
  }
  if (itemType === 'array') return { type: 'array' };
  if (itemType === 'null') return { type: 'null' };
  // скалярные элементы: их мета лежит под ключом `*` (панель свойств элемента правит мету массива)
  const em = meta[metaPath([...path, 0])];
  const o: JsonObject = { type: itemType };
  if (em?.desc) o.description = em.desc;
  applyScalarMeta(o, em, itemType === 'integer' ? 'number' : itemType);
  return o;
}

function walkSchema(v: JsonValue, path: JsonPath, meta: MetaMap): JsonObject {
  const m = meta[metaPath(path)];
  if (Array.isArray(v)) {
    const o: JsonObject = { type: 'array' };
    if (m) {
      if (m.desc) o.description = m.desc;
      if (m.minItems !== undefined) o.minItems = m.minItems;
      if (m.maxItems !== undefined) o.maxItems = m.maxItems;
      if (m.unique) o.uniqueItems = true;
    }
    // тип элемента: мета важнее фактического содержимого; без меты (импорт) — от первого элемента
    const itemType: NodeType | undefined = m?.itemType ?? (v.length ? inferType(v[0]) : undefined);
    if (itemType) o.items = itemsSchema(v, path, meta, itemType);
    return o;
  }
  if (isObj(v)) {
    const props: JsonObject = {};
    const required: string[] = [];
    for (const [k, cv] of Object.entries(v)) {
      props[k] = walkSchema(cv, [...path, k], meta);
      if (meta[metaPath([...path, k])]?.required) required.push(k);
    }
    const o: JsonObject = { type: 'object', properties: props };
    if (required.length) o.required = required;
    o.additionalProperties = false;
    if (m?.desc) o.description = m.desc;
    return o;
  }
  const t = inferType(v);
  if (t === 'object' || t === 'array') return { type: t }; // недостижимо, успокаиваем tsc
  const o: JsonObject = t === 'number' && m?.integer ? { type: 'integer' } : { type: t };
  if (t === 'number' || t === 'string' || t === 'boolean') applyScalarMeta(o, m, t);
  else if (m?.desc) o.description = m.desc;
  return o;
}

/**
 * JSON Schema draft 2020-12 по документу + его метаданным (ТЗ §9.3).
 * Пустые узлы включаются (решение 5): пустой раздел → `{"type":"object","properties":{}}`.
 * Скалярные значения, отсутствующие в доке (null), дают `{"type":"null"}`.
 */
export function generateJsonSchema(doc: JsonObject, meta: MetaMap): JsonObject {
  return { $schema: JSON_SCHEMA_ID, ...walkSchema(doc, [], meta) };
}
