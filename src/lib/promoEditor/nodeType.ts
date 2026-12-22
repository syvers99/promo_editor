import { isObj, typeOf } from './docModel.ts';
import type { NodeType } from './nodeMeta.ts';
import type { JsonValue } from './types.ts';

/**
 * Чистое ядро «смены типа узла» и выбора раскладки массива — вне панели свойств и `ArrayField`,
 * чтобы правила проверялись `node --test`, а не только ручной приёмкой.
 */

/**
 * Узел без данных: `''`, `null`, `{}`, `[]` (и отсутствующий путь). `0` и `false` — данные,
 * они пустыми не считаются.
 */
export function isEmptyNodeValue(v: JsonValue | undefined): boolean {
  if (v === undefined || v === null || v === '') return true;
  if (Array.isArray(v)) return v.length === 0;
  return isObj(v) && Object.keys(v).length === 0;
}

/**
 * Конвертация значения при смене типа; `null` — конверсии нет, нужна модалка подтверждения (AC5).
 * Пустое значение (`''`) приводится к «пустоте» нового типа, а не считается неконвертируемым:
 * `''` → число это `0`, а не потеря данных.
 */
export function convertValueToType(value: JsonValue, next: NodeType): JsonValue | null {
  const v = value === '' ? null : value;
  if (next === 'object') return {};
  if (next === 'array') return [];
  if (next === 'null') return null;
  if (next === 'string') {
    if (typeof v === 'string') return v;
    if (v === null) return '';
    return String(v);
  }
  if (next === 'number' || next === 'integer') {
    if (typeof v === 'number') return v;
    if (v === null) return 0;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v !== 'string') return null; // объекты/массивы сюда не доходят — их ловит isLossyTypeChange
    const n = Number(v);
    return v.trim() !== '' && Number.isFinite(n) ? n : null;
  }
  // boolean
  if (typeof v === 'boolean') return v;
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v === null) return false;
  return null;
}

/**
 * Нужна ли модалка потери данных при смене типа (ТЗ json-builder.md §5.2, AC5): непустая
 * структура → любой тип, непустой скаляр → структура, неконвертируемый скаляр.
 *
 * Пустой узел подтверждения не проходит (`isEmptyNodeValue`): «Все вложенные данные будут
 * удалены» на `''`/`null`/`{}`/`[]` было ложным и блокировало создание объекта или массива
 * из нового поля экрана.
 */
export function isLossyTypeChange(value: JsonValue | undefined, next: NodeType): boolean {
  if (value === undefined || isEmptyNodeValue(value)) return false;
  const t = typeOf(value);
  if (t === next) return false;
  // здесь остались только непустые значения: любая структура и любой скаляр со значением
  if (t === 'object' || t === 'array') return true;
  if (next === 'object' || next === 'array') return true;
  return convertValueToType(value, next) === null;
}

/**
 * Карточки элементов вместо чипсов скаляров. У непустого массива раскладку определяет содержимое
 * (как было), у пустого содержимое молчит — спрашиваем `meta.itemType` (ТЗ §5.1: тип элемента
 * спрашивается при создании). Без этого массив объектов оставался чипсами, где нет ни кнопки
 * «+ элемент», ни удаления узла, ни пояснения.
 */
export function arrayShowsItemCards(value: readonly JsonValue[], itemType?: NodeType): boolean {
  if (value.length === 0) return itemType === 'object' || itemType === 'array';
  return value.some((x) => x !== null && typeof x === 'object');
}
