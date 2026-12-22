import { PARAM_META } from './fieldMeta.ts';
import { emptyParams, toLocalInput } from './payload.ts';
import type { PromoParams } from './types.ts';

const STRING_KEYS = [
  'type',
  'name',
  'description',
  'channel',
  'class',
  'campaign',
  'technical_description',
  'extended_description',
] as const satisfies readonly (keyof PromoParams)[];

const INT_KEYS = ['priority', 'duration', 'version'] as const satisfies readonly (keyof PromoParams)[];
const BOOL_KEYS = ['active', 'auto_consent'] as const satisfies readonly (keyof PromoParams)[];
const DATE_KEYS = [
  'start_datetime',
  'end_datetime',
  'join_start_datetime',
  'join_end_datetime',
] as const satisfies readonly (keyof PromoParams)[];

const DATETIME_RE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

function parseDateMs(value: string): number | null {
  const v = value.trim();
  if (!v) return null;
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Ранняя проверка логики диапазонов дат (BRL-004).
 */
export function validateDateRanges(params: PromoParams): Partial<Record<keyof PromoParams, string>> {
  const errors: Partial<Record<keyof PromoParams, string>> = {};

  const startMs = parseDateMs(params.start_datetime);
  const endMs = parseDateMs(params.end_datetime);
  if (startMs !== null && endMs !== null && endMs < startMs) {
    errors.end_datetime = 'Дата окончания не может быть раньше даты начала';
  }

  const joinStartMs = parseDateMs(params.join_start_datetime);
  const joinEndMs = parseDateMs(params.join_end_datetime);
  if (joinStartMs !== null && joinEndMs !== null && joinEndMs < joinStartMs) {
    errors.join_end_datetime = 'Дата окончания приёма заявок не может быть раньше даты начала приёма заявок';
  }

  return errors;
}

export type ParamsJsonValidationResult =
  | { ok: true; params: PromoParams }
  | { ok: false; error: string };

/**
 * Разбирает и строго валидирует JSON с параметрами промоакции (BRL-002, BRL-003, BRL-005).
 * Отсутствующие или null-поля сбрасываются к пустым значениям (boolean -> false).
 */
export function parseAndValidateParamsJson(rawText: string): ParamsJsonValidationResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: 'Введите JSON или выберите файл для импорта' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'Некорректный синтаксис JSON' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Корневой элемент JSON должен быть объектом' };
  }

  const record = parsed as Record<string, unknown>;
  const next = emptyParams();
  // По умолчанию при импорте JSON отсутствующие boolean сбрасываются в false (BRL-002)
  next.active = false;
  next.auto_consent = false;

  for (const key of STRING_KEYS) {
    if (!(key in record) || record[key] === null || record[key] === undefined) continue;
    const raw = record[key];
    if (typeof raw !== 'string') {
      return { ok: false, error: `Поле «${PARAM_META[key].label}» (${key}) должно быть строкой` };
    }
    const max = PARAM_META[key].max;
    if (max !== undefined && raw.length > max) {
      return {
        ok: false,
        error: `Поле «${PARAM_META[key].label}» (${key}) превышает лимит ${max} символов`,
      };
    }
    next[key] = raw;
  }

  for (const key of INT_KEYS) {
    if (!(key in record) || record[key] === null || record[key] === undefined || record[key] === '') continue;
    const raw = record[key];
    let num: number;
    if (typeof raw === 'number') {
      num = raw;
    } else if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) {
      num = Number(raw.trim());
    } else {
      return { ok: false, error: `Поле «${PARAM_META[key].label}» (${key}) должно быть целым числом` };
    }
    if (!Number.isInteger(num) || num < 0) {
      return {
        ok: false,
        error: `Поле «${PARAM_META[key].label}» (${key}) должно быть целым неотрицательным числом`,
      };
    }
    next[key] = String(num);
  }

  for (const key of BOOL_KEYS) {
    if (!(key in record) || record[key] === null || record[key] === undefined) continue;
    const raw = record[key];
    if (typeof raw !== 'boolean') {
      return { ok: false, error: `Поле «${PARAM_META[key].label}» (${key}) должно быть логическим (true/false)` };
    }
    next[key] = raw;
  }

  for (const key of DATE_KEYS) {
    if (!(key in record) || record[key] === null || record[key] === undefined || record[key] === '') continue;
    const raw = record[key];
    if (typeof raw !== 'string' || !DATETIME_RE.test(raw.trim())) {
      return {
        ok: false,
        error: `Поле «${PARAM_META[key].label}» (${key}) должно быть датой в формате ISO 8601`,
      };
    }
    const normalized = toLocalInput(raw.trim());
    if (!normalized) {
      return {
        ok: false,
        error: `Поле «${PARAM_META[key].label}» (${key}) содержит некорректную дату`,
      };
    }
    next[key] = normalized;
  }

  const rangeErrors = validateDateRanges(next);
  const firstRangeError = rangeErrors.end_datetime ?? rangeErrors.join_end_datetime;
  if (firstRangeError) {
    return { ok: false, error: firstRangeError };
  }

  return { ok: true, params: next };
}

/**
 * Проверяет, отличаются ли текущие параметры формы от базового состояния (FR-013).
 */
export function hasUnsavedParamChanges(current: PromoParams, baseline: PromoParams): boolean {
  return (Object.keys(current) as (keyof PromoParams)[]).some((k) => current[k] !== baseline[k]);
}
