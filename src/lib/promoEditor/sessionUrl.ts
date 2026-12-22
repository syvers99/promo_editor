/**
 * Сеанс редактирования промоакции живёт в адресе (ТЗ plan-editor-session.md §1 контракт 1, §4):
 * промоакция, экран и открытые панели определяются URL, а не памятью компонента. Отсюда «бесплатные»
 * F5, «Назад»/«Вперёд», копирование ссылки и вторая вкладка.
 *
 * Здесь нет React, сети и `window`: разбор и сборка адреса — чистые функции, покрытые unit-тестами
 * (`__tests__/sessionUrl.test.ts`). Имена параметров не переименовываются (план §0.1): на `?id=`
 * и `?template=` опираются ссылки из `/promotions`, документация и закладки операторов.
 */

import type { SliceMode } from './jsonSlices.ts';
import { OVERVIEW } from './screens.ts';

/**
 * Что открыто в редакторе:
 * `edit` — правка записи базы, `blank` — конструктор «с нуля», `template` — документ из записи,
 * в базе её ещё нет, `doc` — новый документ-черновик (`?new=doc`), `none` — голый вход: это экран
 * возврата (§3), редактор на нём не монтируется.
 */
export type SessionMode = 'edit' | 'blank' | 'template' | 'doc' | 'none';

/** Значение `panel` — конкретный срез JSON-панели. Alias `json` («просто открыть панель») читается, в адрес не пишется. */
export type PanelValue = SliceMode;

export type Session = {
  /** номер промоакции из `?id=` — правка записи базы */
  promo: number | null;
  mode: SessionMode;
  /** номер промоакции-источника из `?template=` */
  from: number | null;
  /** id экрана: служебный (`__overview`, `__params`, `__save`) или ключ верхнего уровня документа; `null` — по умолчанию */
  screen: string | null;
  /** срез JSON-панели; `null` — панель закрыта */
  panel: PanelValue | null;
  /** id вкладки экрана (`SCREEN_TABS`), только для экранов с вкладками */
  tab: string | null;
};

export const EDITOR_PATH = '/promo-editor';

/** Ключи черновика v3 по сеансу (план §Шаг 4): `…:v3:p11`, `…:v3:tpl-11`, `…:v3:blank`, `…:v3:new`. */
export const DRAFT_PREFIX = 'vibe:promo-editor-draft:v3:';

const PARAM_ID = 'id';
const PARAM_TEMPLATE = 'template';
const PARAM_NEW = 'new';
/** Значение `new` для нового документа-черновика (§4 знает только `blank`, а «новый документ» — режим §2.4). */
const PARAM_NEW_DOC = 'doc';
const PARAM_SCREEN = 'screen';
const PARAM_PANEL = 'panel';
const PARAM_TAB = 'tab';

/** Имена query-параметров сеанса — единый список для сборки адреса и тестов. */
export const SESSION_PARAMS = {
  id: PARAM_ID,
  template: PARAM_TEMPLATE,
  new: PARAM_NEW,
  screen: PARAM_SCREEN,
  panel: PARAM_PANEL,
  tab: PARAM_TAB,
} as const;

/** Числа принимаем только десятицифровыми: `?id=abc`, `?id=-3`, `?id=1e9` — «параметра нет». */
const DIGITS = /^\d+$/;
/** Id экрана/вкладки — ключ JSON-документа или служебный `__*`: без пробелов, точек и `?#&` */
const SAFE_ID = /^[\w-]{1,64}$/;
const PANEL_VALUES: readonly string[] = ['doc', 'payload', 'params', 'page', 'tab', 'schema'];
/** Тот же смысл, что «панель открыта», без указания среза: срез возьмёт `defaultMode` экрана. */
const PANEL_ALIAS = 'json';

export function isSessionMode(v: unknown): v is SessionMode {
  return v === 'edit' || v === 'blank' || v === 'template' || v === 'doc' || v === 'none';
}

/** Натуральный id колонки `promotions.id`: только цифры и в пределах safe integer. */
function positiveId(raw: string | null): number | null {
  if (!raw || !DIGITS.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Мусор в параметре игнорируется, а не роняет страницу (план §Шаг 1). */
function safeId(raw: string | null): string | null {
  if (!raw || !SAFE_ID.test(raw)) return null;
  // экран по умолчанию в адресе не пишется: `null` и есть canonical-значение «Обзор документа»
  return raw === OVERVIEW ? null : raw;
}

function panelOf(raw: string | null): PanelValue | null {
  if (!raw) return null;
  if (raw === PANEL_ALIAS) return 'doc';
  return PANEL_VALUES.includes(raw) ? (raw as PanelValue) : null;
}

/**
 * Разбор адреса сеанса. Приоритет режимов — прежний порядок старта редактора:
 * `?new=blank` → `?new=doc` → `?id=` → `?template=` → голый вход (`none` = экран возврата).
 */
export function parseSession(sp: URLSearchParams): Session {
  const promo = positiveId(sp.get(PARAM_ID));
  const from = positiveId(sp.get(PARAM_TEMPLATE));
  const kind = sp.get(PARAM_NEW);
  const blank = kind === 'blank';
  const doc = kind === PARAM_NEW_DOC;
  const mode: SessionMode = blank ? 'blank' : doc ? 'doc' : promo !== null ? 'edit' : from !== null ? 'template' : 'none';
  return {
    // чужое сочетание (`?id=5&new=blank`) читается по приоритету, а не как два режима сразу
    promo: mode === 'edit' ? promo : null,
    mode,
    from: mode === 'template' ? from : null,
    screen: safeId(sp.get(PARAM_SCREEN)),
    panel: panelOf(sp.get(PARAM_PANEL)),
    tab: safeId(sp.get(PARAM_TAB)),
  };
}

/** Экран сеанса с учётом значения по умолчанию — то, что реально показать в `.pe-main`. */
export const sessionScreen = (s: Session): string => s.screen ?? OVERVIEW;

/**
 * Сборка адреса: дефолты (экран по умолчанию, закрытая панель) в адрес не пишутся. Голый вход —
 * единственный режим без параметра: он и есть экран возврата (§3), поэтому сеанс нового документа
 * обязан отличаться от него адресом, иначе F5 на «новом документе» возвращал бы не его.
 */
export function buildSessionUrl(s: Session): string {
  const sp = new URLSearchParams();
  if (s.mode === 'blank') sp.set(PARAM_NEW, 'blank');
  else if (s.mode === 'doc') sp.set(PARAM_NEW, PARAM_NEW_DOC);
  else if (s.mode === 'edit' && s.promo !== null) sp.set(PARAM_ID, String(s.promo));
  else if (s.mode === 'template' && s.from !== null) sp.set(PARAM_TEMPLATE, String(s.from));
  if (s.screen && s.screen !== OVERVIEW) sp.set(PARAM_SCREEN, s.screen);
  if (s.tab) sp.set(PARAM_TAB, s.tab);
  if (s.panel) sp.set(PARAM_PANEL, s.panel);
  const qs = sp.toString();
  return qs ? `${EDITOR_PATH}?${qs}` : EDITOR_PATH;
}

/** Один и тот же сеанс описывают два значения или нет — сверка состояния редактора с адресом (шаг 3). */
export function sameSession(a: Session, b: Session): boolean {
  return a.mode === b.mode && a.promo === b.promo && a.from === b.from && a.screen === b.screen && a.panel === b.panel && a.tab === b.tab;
}

/**
 * Совпадает ли объект (какой документ открыт), независимо от экрана, вкладки и панели.
 * Внешняя навигация по одному объекту — «Назад» между экранами: правок не теряет, спрос не нужен
 * (§8.3). Смена объекта — перезапуск сеанса с подтверждением (§5).
 */
export function sameObject(a: Session, b: Session): boolean {
  return a.mode === b.mode && a.promo === b.promo && a.from === b.from;
}

/**
 * Как положить адрес в историю: `id` редактор пишет через `replace` (§4), поэтому смена объекта
 * новую ступеньку не создаёт; переход по экранам, наоборот, `push` — иначе «Назад» после смены
 * экрана выбросил бы из редактора, а §8.3 требует вернуть прежний экран.
 */
export function historyModeFor(from: Session, to: Session): 'push' | 'replace' {
  return sameObject(from, to) ? 'push' : 'replace';
}

/** Винительный падеж запрашиваемого объекта для вопроса «Открыть …?» (§6). */
function openableName(s: Session, name?: string): string | null {
  if (s.mode === 'edit' && s.promo !== null) return name ? `промоакцию «${name}» #${s.promo}` : `промоакцию #${s.promo}`;
  if (s.mode === 'blank') return 'конструктор «с нуля»';
  if (s.mode === 'doc') return 'новый документ';
  if (s.mode === 'template' && s.from !== null) return `новый документ из шаблона #${s.from}`;
  return null;
}

/** Родительный падеж оставляемого объекта: он и есть хозяин локального черновика (контракт 3). */
function draftSubject(s: Session): string {
  if (s.mode === 'edit' && s.promo !== null) return `#${s.promo}`;
  if (s.mode === 'blank') return 'конструктора «с нуля»';
  if (s.mode === 'template' && s.from !== null) return `шаблона #${s.from}`;
  return 'нового документа';
}

/**
 * Текст подтверждения внешней смены объекта. Форма — дословно из §6: «Открыть промоакцию «{name}»
 * #{id}? Текущие правки #{curId} сохранятся в локальный черновик.». Имя запрашиваемой промоакции
 * известно, только если её уже открывали в этом экземпляре (`loadPromotion` его запоминает):
 * спрашивать до загрузки — значит тянуть ещё один запрос перед диалогом, поэтому без имени
 * остаётся форма §4 («Открыть промоакцию #27?») с тем же вторым предложением.
 */
export function switchAskText(from: Session, to: Session, opts: { name?: string; lostEdits?: number } = {}): string {
  const open = openableName(to, opts.name);
  const ask = open ? `Открыть ${open}?` : 'Вернуться к началу работы?';
  const keep = `Текущие правки ${draftSubject(from)} сохранятся в локальный черновик.`;
  return opts.lostEdits ? `${ask} ${keep} Несохранных правок: ${opts.lostEdits}.` : `${ask} ${keep}`;
}

/**
 * Ключ локального черновика сеанса (контракт 3: черновик принадлежит промоакции).
 * Черновик №11 не поднимается при открытой №27; документ из шаблона №11 живёт отдельно от
 * конструктора «с нуля» и от нового документа.
 */
export function draftKeyFor(s: Session): string {
  if (s.mode === 'blank') return `${DRAFT_PREFIX}blank`;
  if (s.mode === 'template' && s.from !== null) return `${DRAFT_PREFIX}tpl-${s.from}`;
  if (s.promo !== null) return `${DRAFT_PREFIX}p${s.promo}`;
  return `${DRAFT_PREFIX}new`;
}

// ── выход из редактора по ссылке (§5, шаг 8) ──────────────────────────────────────────────────

/** Цели SPA-ссылок из шапки и «Сеанса»: адрес сеанса при этом не меняется. */
export type LeaveTarget = 'list' | 'home';

/** Адрес цели — из того же значения, что и вопрос: текст ссылки и переход не должны разъехаться. */
export const LEAVE_HREF: Record<LeaveTarget, string> = { list: '/promotions', home: '/' };

const LEAVE_ASK: Record<LeaveTarget, string> = {
  list: 'Открыть список промоакций?',
  home: 'Вернуться на главную?',
};

/**
 * Вопрос при выходе из редактора по ссылке: `beforeunload` SPA-навигацию не ловит (§0), поэтому
 * спрашивает обработчик ссылки. Второе предложение — то же, что в §6 про переключение промоакции:
 * черновик остаётся хозяину сеанса (контракт 3), уход из редактора его не ломает.
 */
export function leaveAskText(target: LeaveTarget, from: Session, lostEdits?: number): string {
  const keep = `Текущие правки ${draftSubject(from)} сохранятся в локальный черновик.`;
  return lostEdits ? `${LEAVE_ASK[target]} ${keep} Несохранных правок: ${lostEdits}.` : `${LEAVE_ASK[target]} ${keep}`;
}

/**
 * Нужен ли вопрос вообще: правки документа ИЛИ правки вида — основание подтверждения по §5,
 * расширенное Д-9 на вид. Общая функция у обработчика ссылок и у эффекта внешней навигации: две
 * копии правила разошлись бы после первой же правки, а молчаливый выход с потерей правки — то, от
 * чего вся эта фича и начала (§1 контракт 5).
 */
export function needsLeaveConfirm(o: { changes: number; viewAtRisk: boolean }): boolean {
  return o.changes > 0 || o.viewAtRisk;
}
