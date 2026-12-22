import type { JsonObject, JsonPath, JsonValue } from './types';

/**
 * Метаданные узла конструктора «с нуля» (ТЗ json-builder.md §4).
 * Sidecar-дерево: документ остаётся чистыми значениями, мета живёт в `MetaMap`
 * под ключом `metaPath(path)` — в `promotions.settings` не попадает.
 */
export type NodeMeta = {
  /** свойство обязательно для родителя → попадёт в `required[]` и в схему */
  required?: boolean;
  /** значение по умолчанию для схемы (не для документа) */
  default?: string | number | boolean;
  /** описание → `description` в схеме */
  desc?: string;
  /** number → integer в схеме + проверка целого (решение 3: в JSON нет integer) */
  integer?: boolean;
  format?: 'email' | 'uuid' | 'uri';
  minLen?: number;
  maxLen?: number;
  min?: number;
  max?: number;
  multipleOf?: number;
  minItems?: number;
  maxItems?: number;
  unique?: boolean;
  /** тип элемента гомогенного массива (спецификация newjson.md §2.4) */
  itemType?: NodeType;
};

/** Тип узла в конструкторе: JSON-типы значений + `integer` как флаг числа. */
export type NodeType = 'string' | 'number' | 'integer' | 'boolean' | 'null' | 'object' | 'array';

export type MetaMap = Record<string, NodeMeta>;

/** Потолки меты (ТЗ §4.3): режутся в панели свойств, проверяются генератором. */
export const DESC_MAX = 500;
export const KEY_MAX = 128;

/**
 * RU-подписи разделов пустого документа: в конструкторе «с нуля» промо-словарь
 * `FIELD_META` не используется (решение 10) — иначе на пользовательских ключах
 * появились бы чужие подписи (коллизия ключа `settings`).
 */
export const BLANK_META: Record<string, string> = {
  metadata: 'Метаданные',
  payload: 'Полезная нагрузка',
  settings: 'Настройки',
  audit: 'Аудит',
  custom: 'Пользовательские поля',
};

/** Пустой документ: 5 пустых корневых разделов (спецификация newjson.md §2.1). */
export function blankDoc(): JsonObject {
  return { metadata: {}, payload: {}, settings: {}, audit: {}, custom: {} };
}

/**
 * Путь узла как ключ `MetaMap`: индексы массивов заменяются на `*` — мета элементов
 * гомогенного массива не зависит от порядка и количества (решение 2, drag/delete не
 * требуют переклейки). Известная граница: ключи с точкой внутри теряют однозначность,
 * как и `pathText` в сворачивании/diff.
 */
export function metaPath(p: JsonPath): string {
  return p.map((s) => (typeof s === 'number' ? '*' : String(s))).join('.');
}

const isUnder = (key: string, base: string): boolean => key === base || key.startsWith(`${base}.`);

/**
 * Переименование (`to`) — переписать префикс поддерева меты; удаление (`to = null`) —
 * вычистить поддерево. Удаление элемента массива (путь с индексом) — no-op: элементы
 * делят мету `*`, удаление одного не должно снимать мету остальных.
 */
export function remapMeta(meta: MetaMap, from: JsonPath, to: JsonPath | null): MetaMap {
  const base = metaPath(from);
  if (to === null) {
    if (from.some((s) => typeof s === 'number')) return meta;
    let touched = false;
    const out: MetaMap = {};
    for (const [k, v] of Object.entries(meta)) {
      if (isUnder(k, base)) touched = true;
      else out[k] = v;
    }
    return touched ? out : meta;
  }
  const target = metaPath(to);
  if (target === base) return meta;
  const out: MetaMap = {};
  for (const [k, v] of Object.entries(meta)) {
    if (isUnder(k, base)) {
      const rest = k === base ? '' : k.slice(base.length + 1);
      out[rest ? `${target}.${rest}` : target] = v;
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Мeta после смены типа узла: остаются только поля, совместимые с новым типом
 * (тип — источник истины, метаданные подчиняются, решение 10 ТЗ §4.3).
 */
export function pruneMetaForType(
  m: NodeMeta,
  t: 'string' | 'number' | 'boolean' | 'null' | 'object' | 'array',
): NodeMeta {
  const out: NodeMeta = {};
  if (m.required) out.required = true;
  if (m.desc) out.desc = m.desc;
  const keepDefault =
    (t === 'string' && typeof m.default === 'string') ||
    (t === 'number' && typeof m.default === 'number') ||
    (t === 'boolean' && typeof m.default === 'boolean');
  if (keepDefault && m.default !== undefined) out.default = m.default;
  if (t === 'string') {
    if (m.format) out.format = m.format;
    if (m.minLen !== undefined) out.minLen = m.minLen;
    if (m.maxLen !== undefined) out.maxLen = m.maxLen;
  }
  if (t === 'number') {
    if (m.integer) out.integer = true;
    if (m.min !== undefined) out.min = m.min;
    if (m.max !== undefined) out.max = m.max;
    if (m.multipleOf !== undefined) out.multipleOf = m.multipleOf;
  }
  if (t === 'array') {
    if (m.minItems !== undefined) out.minItems = m.minItems;
    if (m.maxItems !== undefined) out.maxItems = m.maxItems;
    if (m.unique) out.unique = true;
    if (m.itemType) out.itemType = m.itemType;
  }
  return out;
}

/** Ключевые слова схемы из меты скаляра; `intLike` — number или integer. */
export function applyScalarMeta(
  o: JsonObject,
  m: NodeMeta | undefined,
  kind: 'string' | 'number' | 'boolean',
): void {
  if (!m) return;
  if (m.desc) o.description = m.desc;
  if (kind === 'string' && typeof m.default === 'string') o.default = m.default;
  if (kind === 'number' && typeof m.default === 'number') o.default = m.default;
  if (kind === 'boolean' && typeof m.default === 'boolean') o.default = m.default;
  if (kind === 'string') {
    if (m.format) o.format = m.format;
    if (m.minLen !== undefined) o.minLength = m.minLen;
    if (m.maxLen !== undefined) o.maxLength = m.maxLen;
  }
  if (kind === 'number') {
    if (m.min !== undefined) o.minimum = m.min;
    if (m.max !== undefined) o.maximum = m.max;
    if (m.multipleOf !== undefined && m.multipleOf > 0) o.multipleOf = m.multipleOf;
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Некритичные замечания меты к значению (ТЗ §7, паттерн `fieldIssue`): не блокируют,
 * показываются у поля. Проверяется только реально введённое значение.
 */
export function metaIssues(value: JsonValue | undefined, m: NodeMeta | undefined): string[] {
  if (!m) return [];
  const out: string[] = [];
  if (m.required && (value === undefined || value === null || value === '')) {
    out.push('обязательное поле не заполнено');
  }
  if (typeof value === 'number') {
    if (m.integer && !Number.isInteger(value)) out.push('integer: значение должно быть целым');
    if (m.min !== undefined && value < m.min) out.push(`меньше минимума ${m.min}`);
    if (m.max !== undefined && value > m.max) out.push(`больше максимума ${m.max}`);
    if (m.multipleOf && m.multipleOf > 0) {
      const q = value / m.multipleOf;
      if (Math.abs(q - Math.round(q)) > 1e-9) out.push(`не кратно ${m.multipleOf}`);
    }
  }
  if (typeof value === 'string' && value !== '') {
    if (m.minLen !== undefined && value.length < m.minLen) out.push(`длина меньше минимума ${m.minLen}`);
    if (m.maxLen !== undefined && value.length > m.maxLen) out.push(`длина больше максимума ${m.maxLen}`);
    if (m.format === 'email' && !EMAIL_RE.test(value)) out.push('email: неверный формат');
    if (m.format === 'uuid' && !UUID_RE.test(value)) out.push('uuid: неверный формат');
    if (m.format === 'uri' && !/^[a-z][a-z0-9+.-]*:/i.test(value)) out.push('uri: ожидается схема вида https://');
  }
  if (Array.isArray(value)) {
    if (m.minItems !== undefined && value.length < m.minItems) out.push(`элементов меньше минимума ${m.minItems}`);
    if (m.maxItems !== undefined && value.length > m.maxItems) out.push(`элементов больше максимума ${m.maxItems}`);
    if (m.unique && new Set(value.map((x) => JSON.stringify(x))).size !== value.length) {
      out.push('unique: есть повторяющиеся элементы');
    }
  }
  return out;
}
