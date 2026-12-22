import type { Promotion } from '@/types';
import { toPromotionDocumentPayload } from './documentScreens.ts';
import type { DocumentScreenState, JsonObject, JsonValue, PromoParams } from './types';
import { defaultDoc } from './defaultSettings.ts';

export function emptyParams(): PromoParams {
  return {
    type: '',
    name: '',
    description: '',
    channel: '',
    class: '',
    active: true,
    auto_consent: false,
    priority: '',
    duration: '',
    campaign: '',
    technical_description: '',
    extended_description: '',
    start_datetime: '',
    end_datetime: '',
    join_start_datetime: '',
    join_end_datetime: '',
    version: '',
  };
}

/** Стартовые колонки: name предзаполняется из документа, остальное — пусто. */
export function initialParams(doc: JsonObject): PromoParams {
  const params = emptyParams();
  if (typeof doc.name === 'string') params.name = doc.name;
  return params;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** ISO из БД (UTC) → значение input[type=datetime-local] в локальном времени. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Значение datetime-local (локальное время) → ISO в UTC с точностью до секунды. */
function toIsoUtc(local: string): string | null {
  const v = local.trim();
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return null;
    return `${d.toISOString().slice(0, 19)}Z`;
  }
  // уже ISO с поясом — отдаём как есть, схема нормализует на сервере
  return v;
}

function toIntOrNull(value: string): number | null {
  const v = value.trim();
  if (!v) return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

function trimOrNull(value: string): string | null {
  const v = value.trim();
  return v || null;
}

/**
 * Тело POST/PATCH /api/promotions: плоский объект по promotionCreateSchema.
 * settings — JSON-СТРОКА с документом; пустые опциональные поля не отправляем
 * ('' в датах и null в priority валят валидацию).
 */
export function buildPromotionPayload(
  params: PromoParams,
  doc: JsonObject,
  screens?: readonly DocumentScreenState[],
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    type: params.type.trim(),
    name: params.name.trim() || (typeof doc.name === 'string' ? doc.name : ''),
    description: params.description.trim(),
    channel: params.channel.trim(),
    class: params.class.trim(),
    settings: JSON.stringify(doc),
    active: params.active,
    auto_consent: params.auto_consent,
  };
  if (screens) {
    payload.document = toPromotionDocumentPayload(screens);
  }

  const duration = toIntOrNull(params.duration);
  if (duration !== null) payload.duration = duration;
  const priority = toIntOrNull(params.priority);
  if (priority !== null) payload.priority = priority;
  const version = toIntOrNull(params.version);
  if (version !== null) payload.version = version;

  const campaign = trimOrNull(params.campaign);
  if (campaign) payload.campaign = campaign;
  const technical = trimOrNull(params.technical_description);
  if (technical) payload.technical_description = technical;
  const extended = trimOrNull(params.extended_description);
  if (extended) payload.extended_description = extended;

  for (const key of ['start_datetime', 'end_datetime', 'join_start_datetime', 'join_end_datetime'] as const) {
    const iso = toIsoUtc(params[key]);
    if (iso) payload[key] = iso;
  }
  return payload;
}

/** Колонки таблицы без `settings`: то же, что уходит в запрос, но без JSON-строки документа. */
export function promotionColumns(
  params: PromoParams,
  doc: JsonObject,
  order?: readonly { keys: readonly string[] }[],
): Record<string, unknown> {
  const body = buildPromotionPayload(params, doc);
  delete body.settings;
  if (!order) return body;
  // тот же порядок, что на экране: сначала разделы в их порядке, внутри — поля; чего в макете нет — в конец
  const ordered: Record<string, unknown> = {};
  for (const section of order) {
    for (const key of section.keys) if (key in body) ordered[key] = body[key];
  }
  for (const [key, value] of Object.entries(body)) if (!(key in ordered)) ordered[key] = value;
  return ordered;
}

/** Объект промоакции из API → состояние редактора (колонки + документ). */
export function promotionToState(promotion: Promotion): { params: PromoParams; doc: JsonObject } {
  let doc: JsonObject;
  try {
    const parsed: JsonValue = JSON.parse(promotion.settings);
    doc = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : defaultDoc();
  } catch {
    doc = defaultDoc();
  }
  return {
    doc,
    params: {
      type: promotion.type ?? '',
      name: promotion.name ?? '',
      description: promotion.description ?? '',
      channel: promotion.channel ?? '',
      class: promotion.class ?? '',
      active: !!promotion.active,
      auto_consent: !!promotion.auto_consent,
      priority: promotion.priority === null || promotion.priority === undefined ? '' : String(promotion.priority),
      duration: promotion.duration === null || promotion.duration === undefined ? '' : String(promotion.duration),
      campaign: promotion.campaign ?? '',
      technical_description: promotion.technical_description ?? '',
      extended_description: promotion.extended_description ?? '',
      start_datetime: toLocalInput(promotion.start_datetime),
      end_datetime: toLocalInput(promotion.end_datetime),
      join_start_datetime: toLocalInput(promotion.join_start_datetime),
      join_end_datetime: toLocalInput(promotion.join_end_datetime),
      version: promotion.version === null || promotion.version === undefined ? '' : String(promotion.version),
    },
  };
}
