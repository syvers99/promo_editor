/**
 * Черновик create-сессии (ТЗ screen-view-persistence.md Д-7, §16 этап 5). Чистое ядро: здесь нет
 * React, сети и `window` — разбор/сборка снимка покрываются unit-тестами (`__tests__/draft.test.ts`),
 * а `PromoEditor` вызывает их с уже прочитанными строками localStorage и текущими рабочими значениями.
 *
 * `v3` — к документу/параметрам/мете/blank/builderScreens/orderMode добавлен раздел `view`: снимок
 * **только** diff-правок вида (`params`/`name`/`screens`/`overviewLabels`). Приоритет на восстановлении —
 * у черновика, у серверного сида роль начальных данных (FR-8, E3). `v2`/`v1` читается один раз на
 * миграцию: документ берётся как есть, а `view` дочитывается с сервера (FR-17 — без обратной записи).
 */

import type { LayoutPayload, OverviewLayoutPayload, ScreensPayload } from './layoutSchema.ts';
import type { MetaMap } from './nodeMeta.ts';
import { areScreensEqual } from './sessionInit.ts';
import type { DocumentScreenState, JsonObject, PromoParams } from './types.ts';

/** Актуальный ключ черновика сессии (`v4`: хранит `screens[]` и `baselineScreens[]`). */
export const DRAFT_KEY = 'vibe:promo-editor-draft:v4';
/** Устаревшие ключи — игнорируются при чтении `v4` (ADR / ТЗ §9.2). */
export const DRAFT_KEY_V3 = 'vibe:promo-editor-draft:v3';
export const DRAFT_KEY_V2 = 'vibe:promo-editor-draft:v2';
export const DRAFT_KEY_V1 = 'vibe:promo-editor-draft:v1';
/** Порядок чтения черновика `v4`: только `v4` (устаревшие `v1`–`v3` игнорируются). */
export const DRAFT_KEYS_READ: readonly string[] = [DRAFT_KEY];
export const DRAFT_KEYS_LEGACY: readonly string[] = [DRAFT_KEY_V3, DRAFT_KEY_V2, DRAFT_KEY_V1];
export const DRAFT_KEYS_OBSOLETE: readonly string[] = [DRAFT_KEY_V3, DRAFT_KEY_V2, DRAFT_KEY_V1];

/** Ключи чтения черновика сеанса: только свой ключ `v4` (устаревшие `v1`–`v3` игнорируются). */
export function draftKeysOf(ownKey: string): string[] {
  return [ownKey];
}

/** Раздел `view` — diff-правок вида экранов, макетов «Параметров»/«Названия» и имён блоков «Обзора». */
export type DraftView = {
  params?: LayoutPayload;
  name?: LayoutPayload;
  screens?: ScreensPayload;
  overviewLabels?: OverviewLayoutPayload['labels'];
};

export type Draft = {
  /** Версия формата черновика (4 для новой модели экранов). */
  v?: 4;
  /** Массив экранов документа (v4). */
  screens?: DocumentScreenState[];
  /** Baseline-снимок экранов для подсчёта diff (v4). */
  baselineScreens?: DocumentScreenState[];
  /** Производный или legacy JSON-документ. */
  doc?: JsonObject;
  params: PromoParams;
  screen: string;
  meta?: MetaMap;
  mode?: 'create' | 'edit';
  id?: number | null;
  blank?: boolean;
  builderScreens?: Record<string, boolean>;
  /** режим порядка (Д-15): одно поле на весь редактор, а не словарь по экранам */
  orderMode?: 'ui' | 'json';
  /** diff-правок вида (`v3`); у `v2`/`v1` отсутствует — вид дочитывается с сервера */
  view?: DraftView;
  /**
   * Момент локальной записи снапшота (мс). Нужен экрану возврата: «есть черновик новее записи
   * базы» нельзя определить ни по чему другому, кроме времени сохранения (ТЗ §3.2).
   */
  savedAt?: number;
  /**
   * Число несохранённых путей документа на момент записи — питает строку §6 «Есть несохранённый
   * черновик: {N} правок».
   */
  edits?: number;
};

export type DraftV4 = Omit<Draft, 'v' | 'screens'> & {
  v: 4;
  screens: DocumentScreenState[];
};

function isValidScreenItem(item: unknown): item is DocumentScreenState {
  if (!item || typeof item !== 'object') return false;
  const s = item as Partial<DocumentScreenState>;
  if (typeof s.screenId !== 'string' || s.screenId.length === 0) return false;
  if (typeof s.title !== 'string') return false;
  if (s.content !== null && (typeof s.content !== 'object' || Array.isArray(s.content))) {
    return false;
  }
  return true;
}

/** Проверка черновика формата `v4`: строго `v === 4`, массив `screens` и `params`. */
export function isDraftV4(v: unknown): v is DraftV4 {
  if (!v || typeof v !== 'object') return false;
  const d = v as Partial<DraftV4>;
  if (d.v !== 4) return false;
  if (!Array.isArray(d.screens) || !d.screens.every(isValidScreenItem)) return false;
  if (d.baselineScreens !== undefined && (!Array.isArray(d.baselineScreens) || !d.baselineScreens.every(isValidScreenItem))) {
    return false;
  }
  return !!d.params && typeof d.params === 'object';
}

/** Минимальный признак «это черновик»: v4 (`screens`) либо legacy (`doc`) + параметры. */
export function isDraft(v: unknown): v is Draft {
  if (isDraftV4(v)) return true;
  if (!v || typeof v !== 'object') return false;
  const d = v as Partial<Draft>;
  return !!d.doc && typeof d.doc === 'object' && !!d.params && typeof d.params === 'object';
}

/** Разбор строки черновика `v4` без throw: битый JSON или старые `v1`–`v3` → `null`. */
export function parseDraftV4(raw: string | null | undefined): DraftV4 | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isDraftV4(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Сериализация черновика `v4` в JSON-строку. */
export function serializeDraftV4(draft: DraftV4): string {
  return JSON.stringify(draft);
}

/** Проверяет, есть ли расхождения в экранах (порядок, заголовки, состав, содержимое) относительно baseline. */
export function hasDraftScreensDiff(
  screens: readonly DocumentScreenState[],
  baselineScreens: readonly DocumentScreenState[],
): boolean {
  return !areScreensEqual(screens, baselineScreens);
}

/** Разбор строки черновика без throw: битый JSON или чужая форма — `null`. */
export function parseDraft(raw: string | null | undefined): Draft | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isDraft(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Черновик `v4` из первого непустого ключа: старые `v1`–`v3` безопасно игнорируются.
 * `get` — читатель хранилища (в браузере `localStorage.getItem`, в тесте — `Map.get`).
 */
export function readStoredDraftV4(
  get: (key: string) => string | null,
  keys: readonly string[] = DRAFT_KEYS_READ,
): DraftV4 | null {
  for (const key of keys) {
    const draft = parseDraftV4(get(key));
    if (draft) return draft;
  }
  return null;
}

/**
 * Черновик из первого непустого ключа. По умолчанию читает только `DRAFT_KEYS_READ` (`v4`).
 */
export function readStoredDraft(get: (key: string) => string | null, keys: readonly string[] = DRAFT_KEYS_READ): Draft | null {
  for (const key of keys) {
    const draft = parseDraft(get(key));
    if (draft) return draft;
  }
  return null;
}

/**
 * Перенос снятых с поддержки общих черновиков на ключ сеанса (план §Шаг 4). Старый черновик
 * всегда принадлежал create-сессии, а режимов у неё два: конструктор «с нуля» (`blank`) и новый
 * документ. Битый ключ в список не попадает — его снимает вызывающий.
 *
 * Порядок возврата — от старшего формата к младшему; вызывающий пишет список **обратно**, чтобы
 * сильнейший (`v3`) записался последним и не был затёрт более старым `v1`.
 */
export function obsoleteDraftEntries(
  get: (key: string) => string | null,
  keyFor: (kind: 'blank' | 'new') => string,
): Array<{ key: string; raw: string }> {
  const out: Array<{ key: string; raw: string }> = [];
  for (const legacy of DRAFT_KEYS_OBSOLETE) {
    const raw = get(legacy);
    if (raw === null) continue;
    const draft = parseDraft(raw);
    if (!draft) continue;
    out.push({ key: keyFor(draft.blank ? 'blank' : 'new'), raw });
  }
  return out;
}

/**
 * Собрать раздел `view` из текущих рабочих значений — **только** те источники, где есть правки.
 * Пустой источник в `view` не попадает: при восстановлении его роль берёт на себя серверный сид
 * («начальная точка», FR-8). `screens` приходит уже diff'ом (`screensPayloadOf`), поэтому непустой
 * непустой набор экранов и есть «есть правки».
 */
export function buildDraftView(src: {
  paramsDirty: boolean;
  params: LayoutPayload;
  nameDirty: boolean;
  name: LayoutPayload;
  screens: ScreensPayload;
  overviewLabels: Record<string, string>;
}): DraftView {
  const view: DraftView = {};
  if (src.paramsDirty) view.params = src.params;
  if (src.nameDirty) view.name = src.name;
  if (Object.keys(src.screens?.screens ?? {}).length > 0) view.screens = src.screens;
  if (Object.keys(src.overviewLabels ?? {}).length > 0) view.overviewLabels = src.overviewLabels;
  return view;
}

/** Есть ли в разделе `view` хоть одна правка — по нему решаем, нужно ли вообще писать `view`. */
export function isDraftViewEmpty(view: DraftView): boolean {
  return !view.params && !view.name && !view.screens && !view.overviewLabels;
}

/**
 * Имена блоков «Обзора» при восстановлении create (E4): приоритет у черновика (`view.overviewLabels`),
 * серверный сид — только начальная точка. Для `v2`/`v1` (раздела `view` нет) поведение прежнее —
 * глобальный словарь. Blank-конструктор промо-словаря не имеет (O-1).
 */
export function draftOverviewLabels(
  draft: Draft | null,
  blank: boolean,
  globalLabels: Record<string, string> | undefined,
): Record<string, string> {
  if (blank) return {};
  return draft?.view?.overviewLabels ?? globalLabels ?? {};
}

/**
 * Слои вида экранов для посева контекста (E3): черновик — сильнейший слой, затем глобальный вид,
 * затем старая форма подписей в `name`. Пустые слои отбрасываются, чтобы не затенять последующие
 * (`mergeStoredScreenViews` берёт экран из первого непустого слоя).
 */
export function draftScreensLayers(draft: Draft | null, globalScreens: unknown, legacyName: unknown): unknown[] {
  const layers: unknown[] = [];
  if (draft?.view?.screens && Object.keys(draft.view.screens.screens ?? {}).length > 0) layers.push(draft.view.screens);
  if (globalScreens) layers.push(globalScreens);
  if (legacyName) layers.push(legacyName);
  return layers;
}
