/**
 * Экран возврата на `/promo-editor` (ТЗ plan-editor-session.md §3): что показать оператору, которое
 * в адресе нет ничего. Здесь нет React, сети и `window`: указатель и черновики приходят аргументами,
 * «сейчас» тоже аргумент — вся ветвистость §3.1–§3.3 живёт в `resumePlan` и покрывается unit-тестами
 * (`__tests__/lastPromo.test.ts`), а компонент `ResumeScreen` только рисует результат.
 *
 * Разделение ответственности с адресом (контракт 1): указатель отвечает за «вернись к тому, на чём
 * работал», а не за «открой то же состояние» — состояние описывает URL. Новый документ в указателе
 * не нужен: его сеанс полностью описывает `?new=doc`, поэтому F5 возвращает его без указателя (§3.4).
 */

import { parseDraft } from './draft.ts';
import type { Session } from './sessionUrl.ts';

/** Указатель на последнюю открытую промоакцию (§3.4, ключ `vibe:promo-editor:last`). */
export type LastPromo = {
  promo: number;
  /** имя на момент записи: список мог стать недоступен, а назвать объект всё равно надо */
  name: string;
  /** экран сеанса; `null` — значение по умолчанию */
  screen: string | null;
  /**
   * Подпись экрана («Прогресс») — строка карточки §3.1 требует имя экрана, а поднять его из id
   * можно только зная документ: на экране возврата документа нет.
   */
  screenName?: string;
  /** момент записи указателя (мс) — от него считается «3 мин назад» */
  at: number;
};

/** Ключ указателя (§3.4). */
export const LAST_PROMO_KEY = 'vibe:promo-editor:last';
/** Настройка приватности §3.4: включена, пока в ключе не записано `off`. */
export const REMEMBER_LAST_KEY = 'vibe:promo-editor:remember-last';
export const REMEMBER_OFF = 'off';
/** Сколько «Недавних» показывать (§3.4). */
export const RECENT_LIMIT = 5;

const SAFE_ID = /^[\w-]{1,64}$/;
/** `strftime('%Y-%m-%dT%H:%M:%SZ','now')` и толерантность к форме без разделителя/пояса. */
const DB_TIME = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;

export function isRememberOn(raw: string | null | undefined): boolean {
  return raw !== REMEMBER_OFF;
}

/** Разбор указателя без throw: битый JSON, чужая форма или номер вне диапазона колонок — `null`. */
export function parseLastPromo(raw: string | null | undefined): LastPromo | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const p = value as Partial<LastPromo>;
  if (typeof p.promo !== 'number' || !Number.isSafeInteger(p.promo) || p.promo <= 0) return null;
  if (typeof p.name !== 'string' || typeof p.at !== 'number' || !Number.isFinite(p.at)) return null;
  const screen = typeof p.screen === 'string' && SAFE_ID.test(p.screen) ? p.screen : null;
  const screenName = typeof p.screenName === 'string' && p.screenName !== '' ? p.screenName.slice(0, 80) : undefined;
  return { promo: p.promo, name: p.name.slice(0, 200), screen, ...(screenName ? { screenName } : {}), at: p.at };
}

export const serializeLastPromo = (p: LastPromo): string => JSON.stringify(p);

/**
 * Указатель из хранилища (`get` — читатель, в браузере `localStorage.getItem`): ядро не знает про
 * `window`, а тест подставляет `Map.get`. Переключатель приватности (§3.4) гасит указатель, не удаляя
 * его: включённый обратно, он вернёт то же состояние.
 */
export function readLastPromo(get: (key: string) => string | null): LastPromo | null {
  if (!isRememberOn(get(REMEMBER_LAST_KEY))) return null;
  return parseLastPromo(get(LAST_PROMO_KEY));
}

/** Ключ черновика промоакции №N (`vibe:promo-editor-draft:v3:p11`) — из него достаём номер. */
const PROMO_DRAFT_KEY = /:p(\d+)$/;

/**
 * Черновики промоакций из перечня ключей хранилища — то, с чем `resumePlan` решает §3.2. Берутся
 * только снапшоты, у которых известна и дата записи, и число правок: без `savedAt` сравнивать не с
 * чем, без `edits` нечего сказать (текст §6 требует число).
 */
export function draftBriefs(keys: readonly string[], get: (key: string) => string | null): DraftBrief[] {
  const out: DraftBrief[] = [];
  for (const key of keys) {
    const m = PROMO_DRAFT_KEY.exec(key);
    if (!m) continue;
    const promo = Number(m[1]);
    if (!Number.isSafeInteger(promo) || promo <= 0) continue;
    const draft = parseDraft(get(key));
    if (!draft || typeof draft.savedAt !== 'number' || typeof draft.edits !== 'number') continue;
    out.push({ promo, edits: draft.edits, savedAt: draft.savedAt });
  }
  return out;
}

/**
 * Указатель по сеансу: только правка записи базы. «С нуля», шаблон и новый документ — не промоакция
 * базы, их сеанс описан адресом (`?new=blank`, `?template=`, `?new=doc`), а не памятью о прошлом.
 */
export function lastPromoFromSession(
  s: Session,
  opts: { at: number; name?: string; screenName?: string },
): LastPromo | null {
  if (s.mode !== 'edit' || s.promo === null) return null;
  return {
    promo: s.promo,
    name: opts.name ?? '',
    screen: s.screen,
    ...(opts.screenName ? { screenName: opts.screenName } : {}),
    at: opts.at,
  };
}

/** Черновик промоакции в том виде, в каком его видит экран возврата (без самого документа). */
export type DraftBrief = { promo: number; edits: number; savedAt: number };

/** Минимально достаточный профиль записи из `GET /api/promotions`. */
export type PromoBrief = { id: number; name: string; updateDatetime: string | null };

export type ResumeState =
  /** §3.3 пустой браузер: указателя нет — никакого дефолтного документа, оператор выбирает сам */
  | { kind: 'empty'; recent: PromoBrief[]; listUnavailable: boolean }
  /** §3.1 есть последняя промоакция и черновик ей не мешает */
  | { kind: 'continue'; pointer: LastPromo; baseAt: number | null; recent: PromoBrief[]; listUnavailable: boolean }
  /**
   * §3.2 локальный черновик новее записи базы — выбор за оператором. `baseAt === null`, когда время
   * записи неизвестно (сервис недоступен или запись удалена): правки больше нигде, поэтому молча
   * показать базу было бы хуже, чем спросить.
   */
  | { kind: 'draft-newer'; pointer: LastPromo; draft: DraftBrief; baseAt: number | null; recent: PromoBrief[]; listUnavailable: boolean }
  /** Черновик старше базы: его правки уже записаны, предлагать их вместо базы нельзя (§3.2 «В базе документ от …») */
  | { kind: 'base-newer'; pointer: LastPromo; draft: DraftBrief; baseAt: number; recent: PromoBrief[]; listUnavailable: boolean };

/**
 * «Недавние» — те же пять записей, что просит §3.4 (`sort=-update_datetime&limit=5`): endpoint
 * сортировки не поддерживает (только фильтр `active`), поэтому порядок наводится здесь. Запись,
 * на которой указатель, из списка исключается — она уже показана карточкой.
 */
export function recentPromos(promos: readonly PromoBrief[] | null, exclude: number | null, limit: number = RECENT_LIMIT): PromoBrief[] {
  if (!promos) return [];
  const stamp = (p: PromoBrief): number => parseDbTime(p.updateDatetime) ?? 0;
  return promos
    .filter((p) => p.id !== exclude)
    .slice()
    .sort((a, b) => stamp(b) - stamp(a) || a.id - b.id)
    .slice(0, limit);
}

/** Допуск на расход локальных часов с сервером: больше — черновику не верим. */
export const CLOCK_SLACK_MS = 60 * 60 * 1000;

/**
 * План экрана возврата — вся ветвистость §3.1–§3.3 в одном месте.
 * `promos === null` означает «сервис недоступен» (§3.4): карточка указателя остаётся, список пуст.
 * `now` нужен одной проверкой: черновик из будущего (сбитые часы, испорченное хранилище) не может
 * быть «новее базы» и не получает права предлагать себя вместо записи.
 */
export function resumePlan(
  pointer: LastPromo | null,
  drafts: readonly DraftBrief[],
  promos: readonly PromoBrief[] | null,
  now: number,
): ResumeState {
  const listUnavailable = promos === null;
  const recent = recentPromos(promos, pointer?.promo ?? null);
  if (!pointer) return { kind: 'empty', recent, listUnavailable };
  const baseAt = parseDbTime(promos?.find((p) => p.id === pointer.promo)?.updateDatetime ?? null);
  const found = drafts.find((d) => d.promo === pointer.promo) ?? null;
  const draft = found && found.savedAt <= now + CLOCK_SLACK_MS ? found : null;
  if (!draft) return { kind: 'continue', pointer, baseAt, recent, listUnavailable };
  if (baseAt === null || draft.savedAt > baseAt) {
    return { kind: 'draft-newer', pointer, draft, baseAt, recent, listUnavailable };
  }
  return { kind: 'base-newer', pointer, draft, baseAt, recent, listUnavailable };
}

/** Русская плюрализация для «12 правок», «3 минуты» (§6 подставляет число в нужную форму). */
export function pluralRu(n: number, forms: readonly [string, string, string]): string {
  const mod10 = Math.abs(n) % 10;
  const mod100 = Math.abs(n) % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

/** `HH:MM` локального времени по метке времени; нечитаемое значение — `null` (текст строится без него). */
export function formatClock(ms: number | null | undefined): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Разбор `update_datetime` колонки promotions: база пишет UTC (`strftime(...,'now')`), но форма без
 * пояса встречается в вручную заведённых строках — её тоже читаем как UTC, иначе сравнение с
 * локальным `savedAt` черновика разошлось бы на часовой пояс.
 */
export function parseDbTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const m = DB_TIME.exec(value.trim());
  if (m) return Date.parse(`${m[1]}T${m[2]}${m[3] ? (m[3] === 'Z' ? 'Z' : m[3].length === 5 ? `${m[3].slice(0, 3)}:${m[3].slice(3)}` : m[3]) : 'Z'}`);
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** «только что» · «3 минуты назад» · «2 часа назад» · дата — одна строка карточки возврата (§3.1). */
export function relativeTime(at: number, now: number): string {
  const diff = now - at;
  if (!Number.isFinite(at) || !Number.isFinite(now) || diff < 0) return 'только что';
  if (diff < 60_000) return 'только что';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} ${pluralRu(minutes, ['минуту', 'минуты', 'минут'])} назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${pluralRu(hours, ['час', 'часа', 'часов'])} назад`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ${pluralRu(days, ['день', 'дня', 'дней'])} назад`;
  const d = new Date(at);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

/**
 * Строка про черновик — дословно §6: «Есть несохранённый черновик: {N} правок, сохранён локально
 * в {HH:MM}. В базе документ от {HH:MM}.». Второе предложение — только когда время записи базы
 * известно: при недоступном сервисе выдумывать его нельзя.
 */
export function resumeDraftText(draft: DraftBrief, baseAt: number | null): string {
  const saved = formatClock(draft.savedAt);
  const head = `Есть несохранённый черновик: ${draft.edits} ${pluralRu(draft.edits, ['правка', 'правки', 'правок'])}, сохранён локально${saved ? ` в ${saved}` : ''}.`;
  const base = formatClock(baseAt);
  return base ? `${head} В базе документ от ${base}.` : head;
}
