import { z, type ZodType } from 'zod';
import {
  FIELD_HINT_MAX,
  FIELD_LABEL_MAX,
  LAYOUT_KEY_MAX,
  LAYOUT_PAYLOAD_MAX_BYTES,
  NAME_LAYOUT_SCOPE,
  OVERVIEW_LAYOUT_SCOPE,
  PARAMS_LAYOUT_SCOPE,
  SCREEN_CHILD_NAME_RE,
  SCREEN_HINTS_MAX,
  SCREEN_LABELS_MAX,
  SCREEN_NAME_PATH_RE,
  SCREEN_NODE_KEY_MAX,
  SCREEN_ORDER_KEYS_MAX,
  SCREEN_ORDER_NODES_MAX,
  SCREEN_PATH_RE,
  SCREENS_LAYOUT_SCOPE,
  SCREENS_PAYLOAD_MAX_BYTES,
  SCREEN_TEMPLATES_MAX,
  SECTION_TITLE_MAX,
  TEMPLATE_PLACEHOLDER,
} from './layoutLimits.ts';

/**
 * Контракт сохранения вида экранов редактора (`editor_layout`): схема payload и whitelist scope'ов.
 * Server-safe модуль — импортируют и API-роуты, и клиентские хуки вида.
 * Названия scope'ов и потолки объявлены в `layoutLimits` (единый источник для сервера, клиента и
 * чистого ядра `screenViews`) и реэкспортируются отсюда: текущие потребители получают их здесь.
 */
export {
  FIELD_HINT_MAX,
  FIELD_LABEL_MAX,
  LAYOUT_KEY_MAX,
  LAYOUT_PAYLOAD_MAX_BYTES,
  NAME_LAYOUT_SCOPE,
  OVERVIEW_LAYOUT_SCOPE,
  PARAMS_LAYOUT_SCOPE,
  SCREEN_HINTS_MAX,
  SCREEN_LABELS_MAX,
  SCREEN_NODE_KEY_MAX,
  SCREEN_ORDER_KEYS_MAX,
  SCREEN_ORDER_NODES_MAX,
  SCREENS_LAYOUT_SCOPE,
  SCREENS_PAYLOAD_MAX_BYTES,
  SCREEN_TEMPLATES_MAX,
  SECTION_TITLE_MAX,
  TEMPLATE_PLACEHOLDER,
} from './layoutLimits.ts';

/** Белый список API `/api/ui-layout/[scope]`: произвольные ключи писать нельзя. */
export const LAYOUT_SCOPES: readonly string[] = [
  PARAMS_LAYOUT_SCOPE,
  NAME_LAYOUT_SCOPE,
  OVERVIEW_LAYOUT_SCOPE,
  SCREENS_LAYOUT_SCOPE,
];

/**
 * Голое имя scope'а: `editor_layout` хранит scope с префиксом редактора (`promo-editor:screens`),
 * а `promotion_layouts` — без префикса (`scope TEXT CHECK (scope IN ('params','name','overview',
 * 'screens'))`, см. `dbCore`). Ветки «scope → схема payload» и «scope → потолок» сверяются по голому
 * имени, иначе per-promo строка `screens` попадала в макетную ветку, не проходила её и GET терял
 * scope целиком (строка в базе есть, редактор о ней не знает).
 */
export const scopeTagOf = (scope: string): string => scope.replace(/^promo-editor:/, '');

/**
 * Потолок payload зависит от scope: вид экранов документа больше макета «Параметров» по определению
 * (Д-6), поэтому единый `LAYOUT_PAYLOAD_MAX_BYTES` для него тесен. Проверка — до parse тела.
 */
export function payloadMaxBytesForScope(scope: string): number {
  return scopeTagOf(scope) === scopeTagOf(SCREENS_LAYOUT_SCOPE) ? SCREENS_PAYLOAD_MAX_BYTES : LAYOUT_PAYLOAD_MAX_BYTES;
}

/** Ключ: id раздела или ключ поля — стабильная схемная константа, не пользовательский текст. */
const key = z.string().min(1, 'Пустой ключ').max(LAYOUT_KEY_MAX, `Не длиннее ${LAYOUT_KEY_MAX} символов`);

/** Потолок числа правок текстов: 17 полей схемы — с запасом, мусор от битых клиентов не бесконечен. */
const textMap = (value: z.ZodType<string>, max: number, what: string) =>
  z
    .record(key, value)
    .refine((map) => Object.keys(map).length <= 64, `Не больше 64 записей в ${what}`)
    .refine((map) => Object.values(map).every((v) => v.length <= max), `Не длиннее ${max} символов`);

/**
 * Вид экрана: правки поверх схемы, не слепок. Раздел опознаётся по схемному `id`;
 * `title`/`labels`/`hints` содержат только отличающиеся от схемы тексты (гарантия клиента).
 * Незнакомые `id` и ключи сервер пропускает — привязка к `PROMO_GROUPS`/`PARAM_META` делает клиент.
 */
export const layoutPayloadSchema = z.strictObject({
  v: z.literal(1, 'Неизвестная версия вида'),
  sections: z
    .array(
      z.strictObject({
        id: key,
        title: z.string().min(1, 'Пустое название раздела').max(SECTION_TITLE_MAX, `Не длиннее ${SECTION_TITLE_MAX} символов`),
        keys: z.array(key).max(64, 'Не больше 64 полей в разделе'),
      }),
    )
    .min(1, 'Хотя бы один раздел')
    .max(32, 'Не больше 32 разделов'),
  labels: textMap(z.string().min(1, 'Пустая подпись'), FIELD_LABEL_MAX, 'labels').optional(),
  hints: textMap(z.string().min(1, 'Пустое пояснение'), FIELD_HINT_MAX, 'hints').optional(),
});

export type LayoutPayload = z.infer<typeof layoutPayloadSchema>;

/**
 * Имена блоков «Обзора документа»: верхнеуровневый ключ `doc` → заголовок.
 * Только отличия от словаря `FIELD_META` (инвариант клиента), потолки — как у текстов экранов.
 */
export const overviewLayoutSchema = z.strictObject({
  v: z.literal(1, 'Неизвестная версия вида'),
  labels: textMap(z.string().min(1, 'Пустая подпись'), SECTION_TITLE_MAX, 'overview.labels'),
});

export type OverviewLayoutPayload = z.infer<typeof overviewLayoutSchema>;

// ── вид экранов документов: payload v2 (ТЗ §6.1, Д-3, Д-6) ────────────────────────────────────

/** Сколько «виновников» квоты называем в отказе: список читает оператор в чипе и модалке (FR-10). */
const OFFENDERS_IN_MESSAGE = 6;

/** Перечень записей сверх квоты: «Не больше 128 записей в labels экрана: a, b … и ещё 12» (§8.1). */
function overCapNote(input: unknown, cap: number): string {
  if (typeof input !== 'object' || input === null) return '';
  const extra = Object.keys(input).slice(cap);
  if (extra.length === 0) return '';
  const head = extra.slice(0, OFFENDERS_IN_MESSAGE).join(', ');
  return extra.length > OFFENDERS_IN_MESSAGE ? `: ${head} и ещё ${extra.length - OFFENDERS_IN_MESSAGE}` : `: ${head}`;
}

/** Отказ по квоте map'а называет лишние записи — прежний `fields.labels` не говорил ничего (§8.1). */
const quota = (cap: number, what: string) => ({
  error: (issue: { input?: unknown }) => `Не больше ${cap} записей в ${what}${overCapNote(issue.input, cap)}`,
});

/**
 * Ключ записи вида — относительный путь узла внутри экрана (§6.1): цифровой сегмент только одним
 * и на конце (подпись элемента, Д-18). Регулярка общая с чистым ядром (`screenViews`), иначе
 * «прошло сервер, снял клиент» дало бы расхождение вида. Саму запись ключа zod отдаёт кодом
 * `invalid_key`, а имя записи остаётся в `path` → её называет `toLayoutFieldErrors`.
 */
const nodePath = z
  .string()
  .regex(SCREEN_PATH_RE, 'Некорректный путь узла')
  .max(SCREEN_NODE_KEY_MAX, `Не длиннее ${SCREEN_NODE_KEY_MAX} символов`);
/** Путь без индексов вовсе — ключ списка порядка и путь массива для шаблона (Д-11). */
const namePath = z
  .string()
  .regex(SCREEN_NAME_PATH_RE, 'Порядок и шаблон привязываются к объекту, без индексов')
  .max(SCREEN_NODE_KEY_MAX, `Не длиннее ${SCREEN_NODE_KEY_MAX} символов`);
/** Ключ списка порядка: пустой путь — дети самого экрана (§6.1). */
const orderPath = z.union([z.literal(''), namePath]);
/** Значение списка порядка — имя ребёнка объекта, а не путь. */
const childName = z.string().regex(SCREEN_CHILD_NAME_RE, 'Имя ключа узла').max(LAYOUT_KEY_MAX, `Не длиннее ${LAYOUT_KEY_MAX} символов`);

/**
 * Строка одного экрана: `{labels, hints, templates, order}` — только отличия от словаря
 * `FIELD_META` и порядок документа (инвариант клиента, паттерн `fieldText`). Слоты необязательны:
 * нормализация (`normalizeScreenViews`) достраивает отсутствующие, payload — только diff.
 */
export const screenViewSchema = z.strictObject({
  labels: z
    .record(nodePath, z.string().min(1, 'Пустая подпись').max(FIELD_LABEL_MAX, `Не длиннее ${FIELD_LABEL_MAX} символов`))
    .refine((map) => Object.keys(map).length <= SCREEN_LABELS_MAX, quota(SCREEN_LABELS_MAX, 'labels экрана'))
    .optional(),
  hints: z
    .record(nodePath, z.string().min(1, 'Пустое пояснение').max(FIELD_HINT_MAX, `Не длиннее ${FIELD_HINT_MAX} символов`))
    .refine((map) => Object.keys(map).length <= SCREEN_HINTS_MAX, quota(SCREEN_HINTS_MAX, 'hints экрана'))
    .optional(),
  templates: z
    .record(
      namePath,
      z
        .string()
        .min(1, 'Пустой шаблон')
        .max(FIELD_LABEL_MAX, `Не длиннее ${FIELD_LABEL_MAX} символов`)
        .refine((text) => text.includes(TEMPLATE_PLACEHOLDER), `Нужен плейсхолдер номера элемента ${TEMPLATE_PLACEHOLDER}`),
    )
    .refine((map) => Object.keys(map).length <= SCREEN_TEMPLATES_MAX, quota(SCREEN_TEMPLATES_MAX, 'templates экрана'))
    .optional(),
  order: z
    .record(orderPath, z.array(childName).min(1, 'Пустой список порядка').max(SCREEN_ORDER_KEYS_MAX, `Не больше ${SCREEN_ORDER_KEYS_MAX} ключей в списке`))
    .refine((map) => Object.keys(map).length <= SCREEN_ORDER_NODES_MAX, quota(SCREEN_ORDER_NODES_MAX, 'order экрана'))
    .optional(),
});

/**
 * Payload вида экранов (`v:2`): ключ верхнего уровня — id экрана из `screenList(...)`. Неизвестный
 * экран схема пропускает, а чтение снимает его (`normalizeScreenViews`) — как `normalizeLayout`
 * делает с незнакомыми разделами: состав экрана меняется вместе с документом.
 */
export const screensPayloadSchema = z.strictObject({
  v: z.literal(2, 'Неизвестная версия вида'),
  screens: z.record(z.string().min(1, 'Пустой id экрана'), screenViewSchema),
});

export type ScreensPayload = z.infer<typeof screensPayloadSchema>;

/** Ревизия для PUT глобальных scope'ов: 0 — «строки на сервере нет». */
const putRev = z.number({ error: 'rev — целое число' }).int('Целое число').min(0, 'Не меньше 0');

/** Тело `PUT`: payload + rev, который видел клиент (0 — «вида на сервере нет»). */
export const layoutPutSchema = z.strictObject({
  payload: layoutPayloadSchema,
  rev: putRev,
});

/** Тело `PUT` для scope `promo-editor:overview` — тот же контракт, другая схема payload. */
export const overviewLayoutPutSchema = z.strictObject({
  payload: overviewLayoutSchema,
  rev: putRev,
});

/** Тело `PUT` для scope `promo-editor:screens` — глобальный вид экранов, тот же `rev`/409 (§8.3). */
export const screensLayoutPutSchema = z.strictObject({
  payload: screensPayloadSchema,
  rev: putRev,
});

/**
 * Схема payload по имени scope'а и разбор тела `PUT` — вне роутов: сами роуты импортируют
 * `@/lib/db` (`server-only`), поэтому под `node --test` не тестируются, а покрыть ветвление
 * «какому scope какая схема» и коды отказов надо (§8.3, B10 плана).
 *
 * Ключи таблиц — `promo-editor:<scope>` и `<scope>` — сводятся к голому имени (`scopeTagOf`),
 * иначе один и тот же экран получил бы разные схемы в зависимости от того, из какой таблицы его
 * прочитали.
 */
const PAYLOAD_SCOPES = {
  overview: scopeTagOf(OVERVIEW_LAYOUT_SCOPE),
  screens: scopeTagOf(SCREENS_LAYOUT_SCOPE),
} as const;

export function layoutPayloadSchemaFor(scope: string): ZodType {
  const tag = scopeTagOf(scope);
  if (tag === PAYLOAD_SCOPES.overview) return overviewLayoutSchema;
  if (tag === PAYLOAD_SCOPES.screens) return screensPayloadSchema;
  return layoutPayloadSchema;
}

/** Разбор тела `PUT` глобального scope'а: `{payload, rev}` с проверкой `rev` (0 — «строки нет»). */
export function parseLayoutPut(scope: string, body: unknown): { ok: true; payload: unknown; rev: number } | { ok: false; error: z.ZodError } {
  const tag = scopeTagOf(scope);
  const schema: ZodType<{ payload: unknown; rev: number }> =
    tag === PAYLOAD_SCOPES.overview ? overviewLayoutPutSchema : tag === PAYLOAD_SCOPES.screens ? screensLayoutPutSchema : layoutPutSchema;
  const parsed = schema.safeParse(body);
  return parsed.success ? { ok: true, payload: parsed.data.payload, rev: parsed.data.rev } : { ok: false, error: parsed.error };
}

/** Разбор строки payload из БД: различаем битый JSON и несоответствие схеме — тексты отказа разные (NFR-5). */
export type StoredDecode = { kind: 'ok'; payload: unknown } | { kind: 'bad-json' } | { kind: 'bad-payload' };

/**
 * Строка вида из таблицы → payload по схеме scope'а. Любой `kind !== 'ok'` клиент трактует как
 * «настроек нет»: редактор открывается дефолтом, а не падает на мусоре (§8.2).
 */
export function decodeStoredLayout(scope: string, raw: string): StoredDecode {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { kind: 'bad-json' };
  }
  const parsed = layoutPayloadSchemaFor(scope).safeParse(value);
  return parsed.success ? { kind: 'ok', payload: parsed.data } : { kind: 'bad-payload' };
}

/** Стартовый вид из серверного компонента: payload + rev для последующих PUT. */
export type InitialLayout<P = LayoutPayload> = { payload: P; rev: number };

// ── per-promo вид: таблица `promotion_layouts` и API `/api/promotions/[id]/layout` ──────────

/** Настройки одного scope с штампом сохранения (ответ GET; `rev` нет — last-write-wins, ТЗ Д-6). */
export type LayoutEntry<P = LayoutPayload> = { payload: P; updatedAt: string };

/** Собственные настройки вида промоакции; отсутствие поля — «своей строки нет» (fallback — клиент). */
export type PromotionLayouts = {
  params?: LayoutEntry<LayoutPayload>;
  name?: LayoutEntry<LayoutPayload>;
  overview?: LayoutEntry<OverviewLayoutPayload>;
  screens?: LayoutEntry<ScreensPayload>;
};

/** Тело `PUT`: текущие рабочие виды; все поля опциональны, лишние ключи → 400. */
export const promotionLayoutsPutSchema = z.strictObject({
  layouts: z.strictObject({
    params: layoutPayloadSchema.optional(),
    name: layoutPayloadSchema.optional(),
    overview: overviewLayoutSchema.optional(),
    screens: screensPayloadSchema.optional(),
  }),
});

export type PromotionLayoutsPatch = z.infer<typeof promotionLayoutsPutSchema>['layouts'];

/**
 * Потолок сырого тела `PUT /api/promotions/:id/layout` (§8.1): четыре scope'а по самому крупному
 * потолку — вид экранов. Проверка байтов идёт до parse, как в глобальном роуте.
 */
export const PROMOTION_LAYOUTS_BODY_MAX_BYTES = SCREENS_PAYLOAD_MAX_BYTES * 4;

/** Ответ GET — для разборчивого парсинга на клиенте (битый payload не должен ронять редактор). */
export const promotionLayoutsGetSchema = z.strictObject({
  layouts: z.strictObject({
    params: z.strictObject({ payload: layoutPayloadSchema, updatedAt: z.string() }).optional(),
    name: z.strictObject({ payload: layoutPayloadSchema, updatedAt: z.string() }).optional(),
    overview: z.strictObject({ payload: overviewLayoutSchema, updatedAt: z.string() }).optional(),
    screens: z.strictObject({ payload: screensPayloadSchema, updatedAt: z.string() }).optional(),
  }),
});

/** Серверный сид всех глобальных scope'ов: один `readAllLayouts()` на рендер страницы. */
export type GlobalLayouts = {
  params: InitialLayout<LayoutPayload> | null;
  name: InitialLayout<LayoutPayload> | null;
  overview: InitialLayout<OverviewLayoutPayload> | null;
  screens: InitialLayout<ScreensPayload> | null;
};

/**
 * Fallback-цепочка «своя → глобальный» (ТЗ Д-4): у per-promo строки нет `rev`
 * (last-write-wins, Д-6), поэтому для клиента она выглядит как «строки нет» (rev 0).
 * «Дефолты схемы» — третья ступень: `null` на выходе здесь = экран сам подставит дефолты.
 */
export function resolveLayoutFor<P>(
  own: LayoutEntry<P> | undefined,
  fallback: InitialLayout<P> | null,
): InitialLayout<P> | null {
  return own ? { payload: own.payload, rev: 0 } : fallback;
}

/** Сегменты-обёртки тела запроса в ключ ошибки не входят: `layouts.screens.x…` → `screens.x…` (§8.1). */
const ENVELOPE_SEGMENTS = new Set(['payload', 'layouts']);

/**
 * Полный путь ошибки вместо прежнего первого сегмента: `screens.checkReward.labels.completed`,
 * а не прежнее бессмысленное `labels` (§8.1). Ключ записи может содержать точки — это нормально
 * для читаемого указателя, гранулярность важнее канонической формы ключа.
 *
 * `layouts.screens` (имя scope'а) и `screens` (корень payload'а вида) дают одинаковый сегмент —
 * сворачиваем дубль, чтобы чип показывал форму из ТЗ, а не `screens.screens.<id>`.
 */
function fieldPathOf(path: readonly unknown[]): string {
  const segs = path.filter((p) => typeof p === 'string' || typeof p === 'number').map(String);
  if (segs.length > 1 && ENVELOPE_SEGMENTS.has(segs[0])) segs.shift();
  if (segs.length > 1 && segs[0] === segs[1]) segs.shift();
  return segs.length > 0 ? segs.join('.') : 'payload';
}

/**
 * Ошибки валидации в формате `fields`: ключ — путь конкретной записи, сообщение — причина.
 * Лишнее поле называем по имени, битый ключ записи подписывает `invalid_key` (сообщение zod
 * про «Invalid key in record» оператору ничего не говорит).
 */
export function toLayoutFieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const path = fieldPathOf(issue.path);
    if (issue.code === 'unrecognized_keys') {
      const keys = (issue as { keys?: unknown }).keys;
      const names = Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string') : [];
      const name = names[0] ?? '';
      const field = !name ? path : path === 'payload' ? name : `${path}.${name}`;
      result[field] = names.length ? `Лишнее поле: ${names.join(', ')}` : 'Лишнее поле';
      continue;
    }
    const last = issue.path.length > 0 ? String(issue.path[issue.path.length - 1]) : '';
    const message = issue.code === 'invalid_key' ? `Некорректный ключ записи${last ? `: ${last}` : ''}` : issue.message;
    if (!result[path]) result[path] = message;
  }
  return result;
}
