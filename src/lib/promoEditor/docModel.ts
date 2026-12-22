import type { JsonObject, JsonPath, JsonValue } from './types';

export function isObj(v: JsonValue | undefined): v is JsonObject {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

export function clone<T>(v: T): T {
  return structuredClone(v);
}

export function getByPath(root: JsonValue, p: JsonPath): JsonValue | undefined {
  let cur: JsonValue | undefined = root;
  for (const k of p) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string | number, JsonValue>)[k];
  }
  return cur;
}

/** Immutable-версии set/del: нужны, чтобы React перерисовывал по изменению ссылки. */
export function immutableSet(root: JsonObject, p: JsonPath, value: JsonValue): JsonObject {
  if (!p.length) return root;
  const [head, ...rest] = p;
  const copy = { ...root } as Record<string | number, JsonValue>;
  if (rest.length === 0) {
    copy[head] = value;
  } else {
    const child = copy[head];
    if (typeof head === 'number') {
      copy[head] = immutableSet((Array.isArray(child) ? child : [child]) as unknown as JsonObject, rest, value) as unknown as JsonValue;
    } else {
      copy[head] = immutableSet(isObj(child) ? child : {}, rest, value);
    }
  }
  return copy as unknown as JsonObject;
}

export function immutableDel(root: JsonObject, p: JsonPath): JsonObject {
  if (!p.length) return root;
  const [head, ...rest] = p;
  if (rest.length === 0) {
    if (typeof head === 'number') {
      const arr = Array.isArray(root) ? [...(root as unknown as JsonValue[])] : [];
      arr.splice(head, 1);
      return arr as unknown as JsonObject;
    }
    const copy = { ...root } as Record<string, JsonValue>;
    delete copy[head];
    return copy;
  }
  const copy = { ...root } as Record<string | number, JsonValue>;
  const child = copy[head];
  if (typeof head === 'number') {
    copy[head] = immutableDel((Array.isArray(child) ? child : [child]) as unknown as JsonObject, rest) as unknown as JsonValue;
  } else {
    copy[head] = immutableDel(isObj(child) ? child : {}, rest);
  }
  return copy as unknown as JsonObject;
}

/**
 * Переименование ключа объекта на месте: новый объект с тем же порядком ключей,
 * но `from` заменён на `to`. Пустой `to`, дубль или отсутствие `from` — корень без изменений.
 */
export function immutableRenameKey(root: JsonObject, parentPath: JsonPath, from: string, to: string): JsonObject {
  const parent = parentPath.length ? getByPath(root, parentPath) : root;
  if (!isObj(parent) || !to.trim() || from === to) return root;
  if (!(from in parent) || to in parent) return root;
  const next: JsonObject = {};
  for (const k of Object.keys(parent)) next[k === from ? to : k] = parent[k];
  return parentPath.length ? immutableSet(root, parentPath, next) : next;
}

/** Immutable-добавление элемента в массив по пути; sample — копия последнего элемента. */
export function immutableArrayPush(root: JsonObject, path: JsonPath): JsonObject {
  const arr = getByPath(root, path);
  if (!Array.isArray(arr)) return root;
  const sample = arr.length && isObj(arr[arr.length - 1]) ? clone(arr[arr.length - 1] as JsonObject) : {};
  return immutableSet(root, path, [...arr, sample]);
}

/**
 * Перестановка ключа объекта или элемента массива внутри одного родителя.
 * Для объекта собирается новый `{}` в новом порядке вставки: порядок ключей
 * объекта = порядок в `JSON.stringify`, поэтому JSON-документ и `settings`-строка
 * payload меняются автоматически. Значения не трогаются.
 */
export function immutableReorder(
  root: JsonObject,
  parentPath: JsonPath,
  from: string | number,
  to: string | number,
  after: boolean,
): JsonObject {
  const parent = parentPath.length ? getByPath(root, parentPath) : root;
  if (Array.isArray(parent)) {
    const fi = Number(from);
    const ti = Number(to);
    if (!Number.isInteger(fi) || !Number.isInteger(ti) || fi === ti) return root;
    if (fi < 0 || fi >= parent.length || ti < 0 || ti >= parent.length) return root;
    const next = [...parent];
    const moved = next.splice(fi, 1)[0];
    // цель ищем по ссылке, а не по индексу: после splice индексы съезжают
    let idx = next.indexOf(parent[ti]);
    if (after) idx += 1;
    if (idx < 0 || idx > next.length) idx = next.length;
    next.splice(idx, 0, moved);
    return parentPath.length
      ? immutableSet(root, parentPath, next)
      : (next as unknown as JsonObject);
  }
  if (!isObj(parent)) return root;
  if (typeof from !== 'string' || typeof to !== 'string') return root;
  if (from === to || !(from in parent) || !(to in parent)) return root;
  const keys = Object.keys(parent);
  keys.splice(keys.indexOf(from), 1);
  let idx = keys.indexOf(to);
  if (after) idx += 1;
  keys.splice(idx, 0, from);
  const next: JsonObject = {};
  for (const k of keys) next[k] = parent[k];
  // `parentPath` пуст → возвращаем новый корень напрямую: immutableSet с пустым
  // путём отдаёт `root` обратно, и перестановка верхнего уровня была бы не видна
  return parentPath.length ? immutableSet(root, parentPath, next) : next;
}

/**
 * Ключи родителя в заданном порядке: перечисленные — первыми в нём, остальные — за ними в своём.
 * Порядок уже как нужен — тот же `root` (без undo-шума на каждом рендере).
 */
export function immutableOrderKeys(root: JsonObject, parentPath: JsonPath, keys: string[]): JsonObject {
  const parent = parentPath.length ? getByPath(root, parentPath) : root;
  if (!isObj(parent)) return root;
  const cur = Object.keys(parent);
  const wanted = keys.filter((k) => cur.includes(k));
  const rest = cur.filter((k) => !wanted.includes(k));
  const next = [...wanted, ...rest];
  if (next.length === cur.length && next.every((k, i) => k === cur[i])) return root;
  const out: JsonObject = {};
  for (const k of next) out[k] = (parent as JsonObject)[k];
  return parentPath.length ? immutableSet(root, parentPath, out) : out;
}

/**
 * Перенос группы ключей (например, «сборного» экрана) целиком относительно ключа `to`.
 * Порядок внутри группы сохраняется.
 */
export function immutableMoveKeys(
  root: JsonObject,
  parentPath: JsonPath,
  keys: string[],
  to: string,
  after: boolean,
): JsonObject {
  const parent = parentPath.length ? getByPath(root, parentPath) : root;
  if (!isObj(parent)) return root;
  if (!(to in parent)) return root;

  const moving = Object.keys(parent).filter((k) => keys.includes(k));
  if (!moving.length || moving.includes(to)) return root;

  const order = Object.keys(parent).filter((k) => !moving.includes(k));
  let idx = order.indexOf(to);
  if (idx < 0) return root;
  if (after) idx += 1;
  order.splice(idx, 0, ...moving);

  const next: JsonObject = {};
  for (const k of order) next[k] = (parent as JsonObject)[k];
  return parentPath.length ? immutableSet(root, parentPath, next) : next;
}

export function typeOf(v: JsonValue | undefined): 'array' | 'object' | 'null' | 'string' | 'number' | 'boolean' | 'undefined' {
  if (Array.isArray(v)) return 'array';
  if (v === null) return 'null';
  if (v === undefined) return 'undefined';
  return (typeof v === 'bigint' || typeof v === 'symbol' || typeof v === 'function' ? 'object' : typeof v) as
    | 'array'
    | 'object'
    | 'null'
    | 'string'
    | 'number'
    | 'boolean'
    | 'undefined';
}

/**
 * Эвристика из прототипа: объект похож на «карту сегментов/состояний»
 * (mas/mvs/vip, коды CREATED/IN_PROGRESS/…), если все значения однородны,
 * а ключи — короткие коды. Такие объекты рендерятся стеком сегментных блоков.
 */
export function isSegMap(v: JsonValue): boolean {
  if (!isObj(v)) return false;
  const vals = Object.values(v);
  if (vals.length < 3) return false;
  if (vals.every((x) => typeof x === 'boolean')) return false;
  if (vals.every((x) => isObj(x))) return true;
  const keys = Object.keys(v);
  const upperCodes = keys.every((k) => /^[A-Z][A-Z0-9_]*$/.test(k));
  const shortCodes = keys.every((k) => /^[a-z][a-z0-9_]{0,3}$/.test(k));
  if (vals.every((x) => Array.isArray(x))) return upperCodes || shortCodes;
  if (vals.every((x) => x === null)) return false;
  if (!vals.every((x) => x === null || typeof x === 'string' || typeof x === 'number')) return false;
  return upperCodes || shortCodes;
}

/**
 * Похожие на карту сегментов объекты, которые показываем обычным объектом.
 * `maxAmount` — не сегментная конфигурация, а три суммы выплат: цветной стек сегментов
 * здесь только мешает, нужна обычная карточка объекта (как `disclaimerDetail`).
 */
export const NO_SEG = new Set(['buttonTitlesByClientPromotionState', 'maxAmount']);

export function diffPaths(a: JsonValue | undefined, b: JsonValue | undefined, out = '', acc: string[] = []): string[] {
  if (isObj(a) && isObj(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) diffPaths(a[k], b[k], out ? `${out}.${k}` : k, acc);
  } else if (Array.isArray(a) && Array.isArray(b)) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) diffPaths(a[i], b[i], `${out}[${i}]`, acc);
  } else if (JSON.stringify(a) !== JSON.stringify(b)) {
    acc.push(out);
  }
  return acc;
}

export function changedPaths(baseline: JsonObject, doc: JsonObject): Set<string> {
  return new Set(diffPaths(baseline, doc));
}

export function pathText(p: JsonPath): string {
  return p.map(String).join('.');
}

/**
 * «limits.maxAmount.mas» или «pushNotifications[1].daysBeforePromoEnd[0]» → JsonPath
 * с численными индексами массивов (порт parseChgPath с нормализацией индексов).
 */
export function parsePathText(s: string): JsonPath {
  return s
    .split(/\.|\[|\]/)
    .filter((x) => x !== '')
    .map((x) => (/^\d+$/.test(x) ? Number(x) : x));
}

/** Локальные лёгкие замечания (не блокируют сохранение), порт fieldIssue из прототипа. */
export function fieldIssue(p: JsonPath, v: JsonValue | undefined): string | null {
  const k = p[p.length - 1];
  if (k === 'isin' && typeof v === 'string' && v.trim() && !/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/i.test(v.trim())) {
    return 'ISIN: ожидается 12 символов, например RU0009029540';
  }
  if ((k === 'imgUrl' || k === 'imgUrlWeb' || k === 'link') && typeof v === 'string' && v.trim() && !/^(https?:\/\/|\/)/.test(v.trim())) {
    return 'путь должен начинаться с «/» или http(s)://';
  }
  return null;
}

export function summarizeVal(v: JsonValue | undefined): string {
  const t = typeOf(v);
  if (t === 'array') return `${(v as JsonValue[]).length} эл.`;
  if (t === 'object') return `${Object.keys(v as JsonObject).length} пол.`;
  if (v === null) return 'null';
  if (typeof v === 'string') return v.length > 18 ? v.slice(0, 18) + '…' : v;
  if (v === undefined) return '∅';
  return String(v);
}

/** Массив из скаляров — рендерится чипами, сворачивать нечего. */
function isScalarList(arr: JsonValue[]): boolean {
  return arr.every((x) => x === null || typeof x !== 'object');
}

/**
 * Пути всех сворачиваемых блоков (ключи для `EditorState.collapsed`):
 * объекты, сегментные карты, массивы (включая скалярные), элементы массивов и скалярные поля.
 */
export function collapsiblePaths(root: JsonObject): string[] {
  const out: string[] = [];
  const walk = (v: JsonValue, p: JsonPath) => {
    if (Array.isArray(v)) {
      if (p.length) out.push(pathText(p));
      if (isScalarList(v)) return;
      v.forEach((it, i) => {
        // путь объекта-элемента добавит сам рекурсивный вызов
        if (isObj(it)) walk(it, [...p, i]);
        else out.push(pathText([...p, i]));
      });
      return;
    }
    if (isObj(v)) {
      if (p.length) out.push(pathText(p));
      for (const [k, cv] of Object.entries(v)) walk(cv, [...p, k]);
      return;
    }
    if (p.length) out.push(pathText(p));
  };
  for (const [k, v] of Object.entries(root)) walk(v, [k]);
  return out;
}

/** Все пути полей документа (для поиска/подсчёта замечаний), порт flattenInto. */
export function flattenFields(root: JsonObject): { path: JsonPath }[] {
  const out: { path: JsonPath }[] = [];
  const walk = (obj: JsonObject, base: JsonPath, depth: number) => {
    for (const [k, v] of Object.entries(obj)) {
      const p = [...base, k];
      out.push({ path: p });
      if (isObj(v) && depth < 6) walk(v, p, depth + 1);
      else if (Array.isArray(v) && depth < 6) {
        v.forEach((it, i) => {
          if (isObj(it)) walk(it, [...p, i], depth + 1);
        });
      }
    }
  };
  walk(root, [], 0);
  return out;
}
