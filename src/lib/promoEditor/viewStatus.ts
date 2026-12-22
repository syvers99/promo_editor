/**
 * Чистое ядро состояния вида для чипа в header редактора (фаза D, §5.4/§5.5/§7).
 * Здесь нет React и сети: квота считается до отправки PUT (FR-11), diff-счётчики питают
 * текст подтверждений («подписей — A, пояснений — B, перестановок — C», §5.5), а модель чипа
 * сводит состояния всех четырёх источников вида в одно (§7). Всё это покрывается unit-тестами
 * без рендера (`__tests__/viewStatus.test.ts`).
 */

import {
  FIELD_HINT_MAX,
  FIELD_LABEL_MAX,
  SCREEN_HINTS_MAX,
  SCREEN_LABELS_MAX,
  SCREEN_NODE_KEY_MAX,
  SCREEN_ORDER_KEYS_MAX,
  SCREEN_ORDER_NODES_MAX,
  SCREENS_PAYLOAD_MAX_BYTES,
  SCREEN_TEMPLATES_MAX,
} from './layoutSchema.ts';
import { TEMPLATE_PLACEHOLDER, type ScreenViews } from './screenViews.ts';
import { pluralRu } from './lastPromo.ts';

// ── квота Д-6: проверка до отправки (FR-11) ─────────────────────────────────────────────────

export type ViewQuotaViolation = { path: string; reason: string };

type PayloadScreens = { v?: unknown; screens?: Record<string, { labels?: Record<string, string>; hints?: Record<string, string>; templates?: Record<string, string>; order?: Record<string, string[]> }> };

export type ViewQuotaReport = {
  violations: ViewQuotaViolation[];
  /** суммарно записей сверх лимитов (для текста «N записей сверх лимита») */
  overCount: number;
  bytes: number;
};

const textBytes = (s: string): number => new TextEncoder().encode(s).length;

/** «Сверх» от числа n относительно потолка limit (0, если в пределах). */
const over = (n: number, limit: number): number => Math.max(0, n - limit);

/**
 * Проверка payload вида экранов по всем лимитам Д-6 **до** PUT: превышения карт записей, списков
 * порядка, длин ключей/текстов и размера payload. Формы путей — как у ответов сервера (§8.1):
 * `screens.<id>.labels.<путь>`, чтобы чип и модалка показывали то же, что вернул бы 400.
 */
export function checkScreensQuota(payload: PayloadScreens | null | undefined): ViewQuotaReport {
  const violations: ViewQuotaViolation[] = [];
  let overCount = 0;
  const screens = payload?.screens ?? {};
  for (const [screenId, row] of Object.entries(screens)) {
    const at = `screens.${screenId}`;
    const maps: Array<{ slot: 'labels' | 'hints' | 'templates'; map: Record<string, string>; limit: number; valueMax: number; label: string }> = [
      { slot: 'labels', map: row.labels ?? {}, limit: SCREEN_LABELS_MAX, valueMax: FIELD_LABEL_MAX, label: 'подписей' },
      { slot: 'hints', map: row.hints ?? {}, limit: SCREEN_HINTS_MAX, valueMax: FIELD_HINT_MAX, label: 'пояснений' },
      { slot: 'templates', map: row.templates ?? {}, limit: SCREEN_TEMPLATES_MAX, valueMax: FIELD_LABEL_MAX, label: 'шаблонов' },
    ];
    for (const { slot, map, limit, valueMax, label } of maps) {
      const count = Object.keys(map).length;
      if (over(count, limit) > 0) {
        violations.push({ path: `${at}.${slot}`, reason: `${label}: ${count}, максимум ${limit}` });
        overCount += over(count, limit);
      }
      for (const [key, value] of Object.entries(map)) {
        if (key.length > SCREEN_NODE_KEY_MAX)
          violations.push({ path: `${at}.${slot}.${key}`, reason: `Ключ записи длиннее ${SCREEN_NODE_KEY_MAX} символов` });
        if (value.length > valueMax)
          violations.push({ path: `${at}.${slot}.${key}`, reason: `Текст длиннее ${valueMax} символов` });
        if (slot === 'templates' && !value.includes(TEMPLATE_PLACEHOLDER))
          violations.push({ path: `${at}.${slot}.${key}`, reason: `Шаблон без плейсхолдера ${TEMPLATE_PLACEHOLDER}` });
      }
    }
    const order = row.order ?? {};
    const orderNodes = Object.keys(order).length;
    if (over(orderNodes, SCREEN_ORDER_NODES_MAX) > 0) {
      violations.push({ path: `${at}.order`, reason: `узлов с собственным порядком: ${orderNodes}, максимум ${SCREEN_ORDER_NODES_MAX}` });
      overCount += over(orderNodes, SCREEN_ORDER_NODES_MAX);
    }
    for (const [path, keys] of Object.entries(order)) {
      if (over(keys.length, SCREEN_ORDER_KEYS_MAX) > 0) {
        violations.push({ path: `${at}.order.${path}`, reason: `ключей в списке ${keys.length}, максимум ${SCREEN_ORDER_KEYS_MAX}` });
        overCount += over(keys.length, SCREEN_ORDER_KEYS_MAX);
      }
    }
  }
  const bytes = textBytes(JSON.stringify(payload ?? { v: 2, screens: {} }));
  if (bytes > SCREENS_PAYLOAD_MAX_BYTES) {
    violations.push({ path: 'screens', reason: `Размер payload ${Math.round(bytes / 1024)} КиB, максимум ${Math.round(SCREENS_PAYLOAD_MAX_BYTES / 1024)} КиB` });
    overCount += 1;
  }
  return { violations, overCount, bytes };
}

/**
 * Создание новой записи в map'е экрана, если до потолка осталось 0 мест. Возвращает причину отказа
 * или `null`, когда запись помещается. Проверка — ровно на момент создания: снятие записи всегда
 * разрешено, иначе оператор не смог бы выйти из переполнения (FR-11).
 */
export function viewRecordOverflow(views: ScreenViews, screen: string, slot: 'labels' | 'hints' | 'templates', key: string): string | null {
  const map = (views[screen]?.[slot] ?? {}) as Record<string, unknown>;
  if (key in map) return null;
  const limit = slot === 'labels' ? SCREEN_LABELS_MAX : slot === 'hints' ? SCREEN_HINTS_MAX : SCREEN_TEMPLATES_MAX;
  const label = slot === 'labels' ? 'подписей' : slot === 'hints' ? 'пояснений' : 'шаблонов';
  const count = Object.keys(map).length;
  if (count < limit) return null;
  return `Достигнут лимит вида на экране (${label}: максимум ${limit}) — новая запись не создана`;
}

// ── diff-счётчики (тексты §5.4 и §5.5) ──────────────────────────────────────────────────────

export type ViewDiffCounts = { labels: number; hints: number; orders: number; templates: number };

const EMPTY_DIFF: ViewDiffCounts = { labels: 0, hints: 0, orders: 0, templates: 0 };

/** Сколько ключей отличается между двумя простыми словарями (символически: есть в любом из них). */
export function countMapDiff(a: Record<string, string>, b: Record<string, string>): number {
  let n = 0;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (a[key] !== b[key]) n += 1;
  }
  return n;
}

function diffMap(a: Record<string, string> | undefined, b: Record<string, string> | undefined): number {
  let n = 0;
  for (const key of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) {
    if (a?.[key] !== b?.[key]) n += 1;
  }
  return n;
}

function diffOrder(a: Record<string, string[]> | undefined, b: Record<string, string[]> | undefined): number {
  let n = 0;
  for (const key of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) {
    if (JSON.stringify(a?.[key]) !== JSON.stringify(b?.[key])) n += 1;
  }
  return n;
}

/**
 * Diff рабочего вида относительно сохранённого снимка — те же «записи», что считает чип (N)
 * и тексты подтверждений (§5.4: «сумма diff-записей, а не число кликов»).
 */
export function diffScreenViews(base: ScreenViews, next: ScreenViews): ViewDiffCounts {
  const out: ViewDiffCounts = { ...EMPTY_DIFF };
  for (const screen of new Set([...Object.keys(base), ...Object.keys(next)])) {
    const b = base[screen];
    const n = next[screen];
    out.labels += diffMap(b?.labels, n?.labels);
    out.hints += diffMap(b?.hints, n?.hints);
    out.templates += diffMap(b?.templates, n?.templates);
    out.orders += diffOrder(b?.order, n?.order);
  }
  return out;
}

export const viewDiffTotal = (c: ViewDiffCounts): number => c.labels + c.hints + c.orders + c.templates;

/** Текст подтверждения ухода с несохранённым видом (§5.5, дословно); шаблоны называются, только когда они есть. */
export function viewGuardText(c: ViewDiffCounts): string {
  const tpl = c.templates > 0 ? ` — шаблонов — ${c.templates}` : '';
  return `Есть несохранённые настройки вида: подписей — ${c.labels}, пояснений — ${c.hints}, перестановок — ${c.orders}${tpl}. Выйти без сохранения?`;
}

// ── модель чипа: все четыре источника вида в одном состоянии (§7) ────────────────────────────

/** Фаза серверной записи источника вида — тот же набор, что `LayoutSaveState`. */
export type ViewSavePhase = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';

export type ChipSource = {
  id: 'screens' | 'overview' | 'params' | 'name';
  state: ViewSavePhase;
  /** причина отказа источника (уже переведённая, из `SaveFailure.reason`) */
  reason?: string;
  /** карта проблемных записей `fields` из 400-ответа (§8.1) */
  fields?: Record<string, string>;
};

export type ViewChipKind = 'local' | 'clean' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict' | 'quota';

/**
 * Пилюля вида вне промоакции (§2.4, §6): терминальное состояние — сохранение на сервер там не
 * предусмотрено (§7, №2), поэтому ни «сохранено», ни «сохраняем» показаны быть не может.
 */
export const VIEW_LOCAL_TEXT = 'вид только локально';

/** Плашка `ℹ` над формой (§2.3): где правки вида, если на сервер они не уходят. */
export const VIEW_LOCAL_BANNER = 'Настройки вида в новом документе не сохраняются: правки видны только вам и только в этом браузере.';

export type ViewChipModel = {
  kind: ViewChipKind;
  /** сумма diff-записей по всем источникам вида (§5.4) */
  n: number;
  reason?: string;
  fields?: Record<string, string>;
  /** нарушений квоты (текст «N записей сверх лимита») */
  quotaCount?: number;
  /** источники в отказе/конфликте — «Повторить»/«Взять актуальный» зовутся по каждому */
  errorIds?: ChipSource['id'][];
  conflictIds?: ChipSource['id'][];
};

/**
 * Сведение состояний четырёх источников вида в один чип. Локальный режим (открыта не промоакция,
 * §7 №2) — отдельная ветка: серверной записи там нет вовсе, поэтому фазы `saving`/`saved`/`error`
 * были бы враньём, а правки не теряются (их держит черновик сеанса) — показывается терминальное
 * `вид только локально`.
 *
 * Дальше порядок приоритетов (§7): квота и отказ важнее процесса сохранения, конфликт — глобального
 * scope; «сохранено» показывается, только когда правок больше нет. Правка оператора никогда не гасит
 * отказ молча — error/conflict живут, пока состояние не изменится (в `dirty` через retry или
 * принятие серверного вида).
 */
export function computeViewChip(input: {
  sources: ChipSource[];
  dirty: boolean;
  /** сумма diff-записей по всем источникам */
  n: number;
  violations: ViewQuotaViolation[];
  /** открыта не промоакция: PUT в глобальные scope выключен (§7 №2) */
  localOnly?: boolean;
}): ViewChipModel {
  const { sources, dirty, n, violations } = input;
  if (input.localOnly) return { kind: 'local', n };
  const failed = sources.filter((s) => s.state === 'error');
  const conflicted = sources.filter((s) => s.state === 'conflict');
  const saving = sources.some((s) => s.state === 'saving');
  const saved = sources.some((s) => s.state === 'saved');
  if (violations.length > 0)
    return { kind: 'quota', n, quotaCount: violations.length, fields: Object.fromEntries(violations.map((v) => [v.path, v.reason])) };
  if (failed.length > 0)
    return { kind: 'error', n, reason: failed[0].reason ?? 'Сервер отклонил сохранение вида', fields: failed.find((s) => s.fields)?.fields, errorIds: failed.map((s) => s.id) };
  if (conflicted.length > 0)
    return { kind: 'conflict', n, reason: 'Вид уже обновлён другим редактором', conflictIds: conflicted.map((s) => s.id) };
  if (saving) return { kind: 'saving', n };
  if (dirty) return { kind: 'dirty', n };
  if (saved) return { kind: 'saved', n };
  return { kind: 'clean', n };
}

// ── пилюля вида: тексты §2.4 и правила длины (§2.1) ──────────────────────────────────────────

/** Тон пилюли — тот же набор оттенков, что классы `.pe-view-chip-*`. */
export type ViewPillTone = 'clean' | 'dirty' | 'saving' | 'saved' | 'error' | 'warn' | 'quota';

export type ViewPillView = {
  tone: ViewPillTone;
  /** текст пилюли дословно по §2.4; причина отказа сюда не входит — она в плашке (§2.3) и «Сеансе» */
  text: string;
  /**
   * Точка со счётчиком для 1024–1279 px (§2.6): цифра переносится лучше текста. `null` — счётчика
   * показывать нечего (сохранено, локальный режим), пилюля остаётся текстовой и на узких экранах.
   */
  dot: number | null;
  /** полный текст для `title` и `aria-label` (§6: «Состояние настроек вида: {полный текст}») */
  full: string;
};

/** Текст строки «Вид» поп-овера (§2.5) и пилюли: одна формулировка на оба места. */
export const VIEW_CONFLICT_TEXT = 'В базе другая версия настроек вида.';
export const VIEW_CONFLICT_ACTIONS = `${VIEW_CONFLICT_TEXT} Показать её · Перезаписать своей`;

/**
 * Как сводится к экрану модель чипа (§2.4): текст, тон и компактная форма. Здесь же правило длины —
 * в пилюлю попадает только состояние, а не причина: полная формулировка живёт в `full` (title,
 * aria-label, плашка), потому что шапка на 1440 переносится не более чем в одну строку (§2.0).
 */
export function viewPillView(model: ViewChipModel, savedAt?: string | null): ViewPillView {
  switch (model.kind) {
    case 'local':
      return { tone: 'clean', text: VIEW_LOCAL_TEXT, dot: null, full: VIEW_LOCAL_TEXT };
    case 'quota': {
      const count = model.quotaCount ?? model.n;
      const text = `Нет места в настройках вида: ${count} сверх лимита`;
      return { tone: 'quota', text, dot: count, full: text };
    }
    case 'error': {
      const reason = model.reason ?? 'сервер отклонил сохранение';
      return { tone: 'error', text: 'вид не сохранён', dot: model.n > 0 ? model.n : null, full: `вид не сохранён: ${reason}` };
    }
    case 'conflict':
      return { tone: 'warn', text: VIEW_CONFLICT_TEXT, dot: model.n > 0 ? model.n : null, full: VIEW_CONFLICT_ACTIONS };
    case 'saving':
      return { tone: 'saving', text: 'сохраняем вид…', dot: model.n > 0 ? model.n : null, full: 'сохраняем вид…' };
    case 'saved': {
      const text = savedAt ? `вид сохранён ${savedAt}` : 'вид сохранён';
      return { tone: 'saved', text, dot: null, full: text };
    }
    case 'dirty': {
      const text = `вид · ${model.n} ${pluralRu(model.n, ['правка', 'правки', 'правок'])}`;
      return { tone: 'dirty', text, dot: model.n, full: text };
    }
    default:
      return { tone: 'clean', text: 'вид сохранён', dot: null, full: 'вид сохранён' };
  }
}
