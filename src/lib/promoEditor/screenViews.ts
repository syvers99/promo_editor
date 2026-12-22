import { getByPath, isObj, parsePathText } from './docModel.ts';
import { FIELD_META } from './fieldLabels.ts';
import { BLANK_META } from './nodeMeta.ts';
import {
  FIELD_HINT_MAX,
  FIELD_LABEL_MAX,
  SCREEN_CHILD_NAME_RE,
  SCREEN_HINTS_MAX,
  SCREEN_LABELS_MAX,
  SCREEN_NODE_KEY_MAX,
  SCREEN_ORDER_KEYS_MAX,
  SCREEN_ORDER_NODES_MAX,
  SCREEN_PATH_RE,
  SCREEN_TEMPLATES_MAX,
  SCREENS_LAYOUT_SCOPE,
  TEMPLATE_PLACEHOLDER,
} from './layoutLimits.ts';
import { cleanText, fieldText, isRecord } from './layoutView.ts';
import type { JsonObject, JsonPath, JsonValue, ScreenDef } from './types.ts';

/**
 * Чистое ядро настроек вида экранов документа (ТЗ screen-view-persistence.md §6.1): относительные
 * пути узлов, нормализация прочитанного, чистка осиротевшего и перенос записей. Ни React, ни сети:
 * то же ядро читают юнит-тесты (`node --test`) и клиентский хук вида экранов.
 *
 * Модель (Д-2, Д-3): запись вида привязана к экрану и к **относительному** пути от его значения —
 * `screens.checkReward.labels.secondDescription`. Индекс элемента массива допустим одним сегментом
 * и только на конце пути (подпись элемента, Д-18); глубже индекса узел остаётся данными, и правка
 * вида там запрещена (Д-20) — отсюда одно правило для рендера и схемы, {@link viewEditableKey}.
 *
 * «Сборный» экран («Название акции») — частный случай: его дети есть ключи верхнего уровня
 * документа, поэтому пути идут от корня документа, а в `screens` у него живёт **только порядок
 * вложенных узлов**. Подписи и пояснения сборного экрана — макет scope `name` (Д-4), его порядок
 * верхнего уровня — разделы того же макета (Д-16).
 */

/** Scope глобального вида экранов (per-promo — строка `promotion_layouts.scope='screens'`). */
export { SCREENS_LAYOUT_SCOPE, TEMPLATE_PLACEHOLDER };

/** Ключ-страж «сам экран» в `hints`: пояснение внизу экрана (§5.3). Именем корня владеет «Обзор». */
export const SCREEN_ROOT_KEY = '@';

/** Подпись, пояснение, шаблоны элементов и порядок отображения одного экрана. */
export type ScreenView = {
  labels: Record<string, string>;
  hints: Record<string, string>;
  /** `<путь массива>` → шаблон заголовка элемента со `{n}` */
  templates: Record<string, string>;
  /** путь узла-объекта (`''` — сам экран) → полный список ключей узла в порядке отображения */
  order: Record<string, string[]>;
};

export type ScreenViews = Record<string, ScreenView>;

/** Kind осиротевшей записи для toast'а (FR-12). */
export type ViewRecordKind = 'label' | 'hint' | 'template' | 'order';

export type RemovedRecord = { screen: string; kind: ViewRecordKind; key: string };

/** Результат переноса записей: новые виды + сколько перенесено и что снято (toast «N перенесено, M снято»). */
export type ViewEdit = { views: ScreenViews; moved: number; dropped: RemovedRecord[] };

/**
 * Операция над элементом массива, меняющая позиции остальных (Д-18). `length` — длина массива
 * **до** операции: без неё нельзя отличить «индекс хвоста» от «записи о несуществующем элементе».
 */
export type ArrayViewOp =
  | { t: 'reorder'; from: number; to: number; after: boolean; length: number }
  | { t: 'dup'; from: number; length: number }
  | { t: 'del'; at: number; length: number };

// ── ключи путей ───────────────────────────────────────────────────────────────────────────────

/**
 * Грамматика §6.1 объявлена в `layoutLimits` вместе с потолками: её же проверяет zod-схема сервера
 * (`layoutSchema.screensPayloadSchema`), иначе «прошло сервер, снял клиент» стало бы нормой.
 * Отдельная ветвь регулярки — одиночный индекс: так подписываются элементы массива в корне экрана.
 */
const PATH_RE = SCREEN_PATH_RE;
/** Сегмент-имя ребёнка объекта (значение списка `order`). */
const NAME_RE = SCREEN_CHILD_NAME_RE;

const isIndexSeg = (seg: string) => /^\d+$/.test(seg);

/**
 * Канонический ключ записи или `null`: регулярка §6.1, потолок длины, нормализация индекса
 * (`titles.02` → `titles.2`) — иначе перенос записей промахнётся по ключу.
 */
export function canonicalViewKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim();
  if (key === '' || key.length > SCREEN_NODE_KEY_MAX || !PATH_RE.test(key)) return null;
  const segs = key.split('.');
  const last = segs[segs.length - 1];
  if (!isIndexSeg(last)) return key;
  segs[segs.length - 1] = String(Number(last));
  const clean = segs.join('.');
  return clean.length <= SCREEN_NODE_KEY_MAX ? clean : null;
}

/** Индекс есть, и он не последний (`titles.0.text`): запись запрещена схемой, affordance скрыт (Д-20). */
export function hasInnerIndex(key: string): boolean {
  const segs = key.split('.');
  return segs.some((s, i) => isIndexSeg(s) && i !== segs.length - 1);
}

/** Правка вида для этого ключа возможна вообще — единое правило рендера и схемы (§5.3, FR-24). */
export function viewEditableKey(key: string): boolean {
  return canonicalViewKey(key) !== null && !hasInnerIndex(key);
}

const hasAnyIndex = (key: string) => key.split('.').some(isIndexSeg);

// ── экран ↔ документ ──────────────────────────────────────────────────────────────────────────

/**
 * Относительный ключ записи вида для пути документа: `checkReward.completed.title` →
 * `completed.title`, корень экрана → {@link SCREEN_ROOT_KEY}. У «сборного» экрана путь остаётся
 * путём от корня документа (`limits.disclaimerDetail.key`), и корня-экрана у него нет.
 * `null` — узел к этому экрану не относится.
 */
export function toViewKey(screen: ScreenDef, path: readonly (string | number)[]): string | null {
  if (path.length === 0) return null;
  if (screen.group) {
    const head = path[0];
    if (typeof head !== 'string' || !screen.keys.includes(head)) return null;
    return canonicalViewKey(path.map(String).join('.'));
  }
  if (path[0] !== screen.id) return null;
  const rest = path.slice(1);
  if (rest.length === 0) return SCREEN_ROOT_KEY;
  return canonicalViewKey(rest.map(String).join('.'));
}

/** Путь узла в документе по ключу вида; `null` — ключ этому экрану не принадлежит. */
function docPathOf(screen: ScreenDef, key: string): JsonPath | null {
  if (screen.group) {
    // у сборного экрана порядок верхнего уровня — разделы макета `name` (Д-16), поэтому пустого пути нет
    if (key === SCREEN_ROOT_KEY) return null;
    return toViewKey(screen, parsePathText(key)) === key ? parsePathText(key) : null;
  }
  return key === SCREEN_ROOT_KEY ? [screen.id] : [screen.id, ...parsePathText(key)];
}

/** Значение узла по ключу вида; `undefined` — узла нет в текущем документе. */
function nodeOfKey(screen: ScreenDef, key: string, doc: JsonValue): JsonValue | undefined {
  const path = docPathOf(screen, key);
  return path ? getByPath(doc, path) : undefined;
}

const objectKeys = (v: JsonValue | undefined) => (isObj(v) ? Object.keys(v) : undefined);

/**
 * Ключи узла, чей порядок хранится в `order`: пустой путь — дети самого экрана (только экран из
 * одного ключа); `undefined` — узла нет, он не объект либо путь экрану не принадлежит.
 */
function orderChildren(screen: ScreenDef, path: string, doc: JsonObject): string[] | undefined {
  if (path === '') return objectKeys(getByPath(doc, [screen.id]));
  return objectKeys(nodeOfKey(screen, path, doc));
}

/**
 * Исходные тексты узла: с ними сравниваем правку, равенство исходному = записи нет (паттерн `fieldText`).
 * Экспортирован: тот же базис нужен клиенту, чтобы решить «своя» это подпись или возврат к словарю
 * (FR-15 — двойной клик снимает запись, а не пишет словарь текстом).
 */
export function viewBaseTexts(screen: ScreenDef, key: string, blank: boolean): { label: string; hint: string } {
  if (key === SCREEN_ROOT_KEY) {
    const meta = blank ? BLANK_META[screen.id] : FIELD_META[screen.id]?.label;
    return { label: meta ?? screen.id, hint: blank ? '' : (FIELD_META[screen.id]?.hint ?? '') };
  }
  const segs = key.split('.');
  const name = segs[segs.length - 1];
  // подпись элемента массива словаря не имеет: любое непустое имя — своё (Д-18)
  if (isIndexSeg(name)) return { label: '', hint: '' };
  if (blank) return { label: BLANK_META[name] ?? name, hint: '' };
  const meta = FIELD_META[name];
  return { label: meta?.label ?? name, hint: meta?.hint ?? '' };
}

// ── единый проход чистки (A2 + A3) ──────────────────────────────────────────────────────────────

/** Потерянная правка: в `removed` она попадает, только если была правкой, а не пустым текстом. */
type Sink = { removed: RemovedRecord[] | null };
const lose = (sink: Sink, screen: string, kind: ViewRecordKind, key: string) => sink.removed?.push({ screen, kind, key });
const size = (map: Record<string, unknown>) => Object.keys(map).length;

/**
 * Терпимое чтение: и `{ v: 2, screens: { … } }`, и голодная карта экранов (localStorage, черновик).
 * Экспортирован для слияния источников вида (`mergeStoredScreenViews`) — форма у них разная.
 */
export function storedScreenRows(stored: unknown): Record<string, unknown> | null {
  if (!isRecord(stored)) return null;
  const nested = stored.screens;
  return isRecord(nested) ? nested : stored;
}

/**
 * Свой текст узла: пустой и равный словарю правкой не считается (запись вернётся сама, если текст
 * снова изменят), запись с индексом внутри пути и запись об отсутствующем узле снимаются (Д-10,
 * Д-20), как и всё, что не проходит регулярку §6.1 либо квоту Д-6.
 */
function sanitizeTexts(
  screen: ScreenDef,
  stored: unknown,
  slot: 'label' | 'hint',
  doc: JsonObject,
  blank: boolean,
  sink: Sink,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(stored)) return out;
  const max = slot === 'label' ? FIELD_LABEL_MAX : FIELD_HINT_MAX;
  const cap = slot === 'label' ? SCREEN_LABELS_MAX : SCREEN_HINTS_MAX;
  const kind: ViewRecordKind = slot === 'label' ? 'label' : 'hint';
  for (const [rawKey, raw] of Object.entries(stored)) {
    const key = canonicalViewKey(rawKey);
    const bad =
      key === null || hasInnerIndex(key) ||
      // сборный экран: тексты живёт макет `name`; именем корня владеют имена блоков «Обзора» (§5.3)
      screen.group || (key === SCREEN_ROOT_KEY && slot === 'label') ||
      // подпись поля внутри элемента массива (`titles.0.text`) — запрещена вся ветка правок (Д-20);
      // корень существующего экрана (`@`) не требует наличия данных в doc (пустой экран тоже может иметь подзаголовок)
      (!screen.group && key !== SCREEN_ROOT_KEY && nodeOfKey(screen, key, doc) === undefined);
    if (bad) {
      if (key !== null) lose(sink, screen.id, kind, key);
      continue;
    }
    const base = viewBaseTexts(screen, key, blank);
    const text = fieldText(typeof raw === 'string' ? raw : undefined, slot === 'label' ? base.label : base.hint, max);
    if (text === null) continue;
    if (size(out) >= cap) {
      lose(sink, screen.id, kind, key);
      continue;
    }
    out[key] = text;
  }
  return out;
}

/** Шаблон заголовка элемента: ключом может быть только путь существующего массива, текст — со `{n}` (Д-18). */
function sanitizeTemplates(screen: ScreenDef, stored: unknown, doc: JsonObject, sink: Sink): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(stored)) return out;
  for (const [rawKey, raw] of Object.entries(stored)) {
    const key = canonicalViewKey(rawKey);
    const text = key === null ? '' : cleanText(typeof raw === 'string' ? raw : undefined, FIELD_LABEL_MAX);
    const bad =
      key === null || key === SCREEN_ROOT_KEY || hasAnyIndex(key) || screen.group ||
      !Array.isArray(nodeOfKey(screen, key, doc)) ||
      // без `{n}` все карточки массива показали бы один текст — это не шаблон
      text === '' || !text.includes(TEMPLATE_PLACEHOLDER);
    if (bad) {
      if (key !== null && text !== '') lose(sink, screen.id, 'template', key);
      continue;
    }
    if (size(out) >= SCREEN_TEMPLATES_MAX) {
      lose(sink, screen.id, 'template', key);
      continue;
    }
    out[key] = text;
  }
  return out;
}

/**
 * Порядок детей узла: перечисленные ключи — первыми в нём, удалённые убираются. Индекс в пути
 * запрещён: порядок элементов массива — данные (Д-11), а порядок верхнего уровня сборного экрана —
 * разделы макета `name` (Д-16).
 *
 * `fillOrder` — докидка новых ключей узла в конец списка (тот же приём, что докидка «родного»
 * раздела в `normalizeLayout`): нужна при **чтении**, чтобы свежий ключ документа не остался
 * без позиции. Перед PUT (`pruneScreenViews`) список только усекается: докидка равнялась бы
 * порядку документа, а payload вида — только diff (§6.1).
 */
function sanitizeOrder(
  screen: ScreenDef,
  stored: unknown,
  doc: JsonObject,
  sink: Sink,
  fillOrder: boolean,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!isRecord(stored)) return out;
  for (const [rawPath, rawList] of Object.entries(stored)) {
    if (!Array.isArray(rawList)) continue;
    let path = '';
    if (typeof rawPath !== 'string' || rawPath.trim() !== '') {
      const key = canonicalViewKey(rawPath);
      if (!key || hasAnyIndex(key)) continue;
      path = key;
    }
    const children = orderChildren(screen, path, doc);
    if (!children || (path === '' && screen.group)) {
      lose(sink, screen.id, 'order', rawPath);
      continue;
    }
    const keys: string[] = [];
    const seen = new Set<string>();
    for (const item of rawList) {
      if (typeof item !== 'string') continue;
      const name = item.trim();
      if (!NAME_RE.test(name) || seen.has(name) || !children.includes(name)) continue;
      seen.add(name);
      keys.push(name);
    }
    if (fillOrder) {
      for (const name of children) {
        if (seen.has(name)) continue;
        seen.add(name);
        keys.push(name);
      }
    }
    const trimmed = keys.slice(0, SCREEN_ORDER_KEYS_MAX);
    if (trimmed.length === 0) {
      lose(sink, screen.id, 'order', rawPath);
      continue;
    }
    if (size(out) >= SCREEN_ORDER_NODES_MAX) {
      lose(sink, screen.id, 'order', rawPath);
      continue;
    }
    out[path] = trimmed;
  }
  return out;
}

export const isEmptyView = (view: ScreenView) =>
  size(view.labels) === 0 && size(view.hints) === 0 && size(view.templates) === 0 && size(view.order) === 0;

/** Режим одного прохода: словарь текстов (`blank`) и докидка порядка (`fillOrder` — только чтение). */
type CleanMode = { blank: boolean; fillOrder: boolean };

/**
 * Один проход по строке экрана: те же правила для чтения с сервера и для явной чистки перед PUT;
 * расходятся они только докидкой порядка (§6.1) — остальное одна точка правды.
 */
function cleanScreenRow(screen: ScreenDef, row: Record<string, unknown>, doc: JsonObject, mode: CleanMode, sink: Sink): ScreenView {
  return {
    labels: sanitizeTexts(screen, row.labels, 'label', doc, mode.blank, sink),
    hints: sanitizeTexts(screen, row.hints, 'hint', doc, mode.blank, sink),
    templates: sanitizeTemplates(screen, row.templates, doc, sink),
    order: sanitizeOrder(screen, row.order, doc, sink, mode.fillOrder),
  };
}

/**
 * Прочитанный вид (сервер, localStorage, черновик) к текущему документу: неизвестные экраны
 * пропускаются, ключи проверяются регуляркой §6.1, снимаются пустые и совпадающие со словарём
 * тексты, записей с индексом в середине пути (Д-20), записей отсутствующих узлов и записей сверх
 * квоты Д-6; список порядка дополняется новыми ключами узла. Пустой экран в результат не попадает:
 * payload = только diff. Всё снятое здесь молча возвращает `pruneScreenViews` — он вызывается перед
 * PUT, где оператору положен отчёт с «Отменить» (FR-12).
 */
export function normalizeScreenViews(
  stored: unknown,
  screens: readonly ScreenDef[],
  doc: JsonObject,
  opts: { blank?: boolean } = {},
): ScreenViews {
  const rows = storedScreenRows(stored);
  const out: ScreenViews = {};
  if (!rows) return out;
  const blank = opts.blank ?? false;
  const sink: Sink = { removed: null };
  for (const screen of screens) {
    const row = rows[screen.id];
    if (!isRecord(row)) continue;
    const view = cleanScreenRow(screen, row, doc, { blank, fillOrder: true }, sink);
    if (!isEmptyView(view)) out[screen.id] = view;
  }
  return out;
}

/**
 * Записи вида узлов, которых больше нет в документе (удаление, импорт в экран, переезд ключа
 * между экранами), — перед PUT и после загрузки. `removed` идёт в toast «N узлов» с «Отменить»:
 * чистка детерминирована, но оператор обязан видеть, что именно сняли (FR-12). Правила те же,
 * что при чтении (`normalizeScreenViews`), — одна точка правды, а не два набора проверок;
 * расхождение одно: порядок узла здесь только усекается, новые ключи документа в него не дописываются
 * (иначе PUT писал бы «порядок как в JSON» под видом настройки вида, а payload — только diff).
 */
export function pruneScreenViews(
  doc: JsonObject,
  screens: readonly ScreenDef[],
  views: ScreenViews,
  opts: { blank?: boolean } = {},
): { views: ScreenViews; removed: RemovedRecord[] } {
  const known = new Map(screens.map((s) => [s.id, s] as const));
  const removed: RemovedRecord[] = [];
  const out: ScreenViews = {};
  const sink: Sink = { removed };
  const mode: CleanMode = { blank: opts.blank ?? false, fillOrder: false };
  for (const [screenId, view] of Object.entries(views)) {
    const screen = known.get(screenId);
    if (!screen) {
      // экран исчез (или сменился состав): вся его строка — мусор той же природы, что удалённый узел
      for (const key of Object.keys(view.labels ?? {})) removed.push({ screen: screenId, kind: 'label', key });
      for (const key of Object.keys(view.hints ?? {})) removed.push({ screen: screenId, kind: 'hint', key });
      for (const key of Object.keys(view.templates ?? {})) removed.push({ screen: screenId, kind: 'template', key });
      for (const key of Object.keys(view.order ?? {})) removed.push({ screen: screenId, kind: 'order', key });
      continue;
    }
    // сравнение со словарём идёт в том же режиме, что и чтение: иначе правка конструктора «с нуля»,
    // совпадающая с промо-подписью, была бы снята как «не правка»
    const next = cleanScreenRow(screen, view, doc, mode, sink);
    if (!isEmptyView(next)) out[screenId] = next;
  }
  return { views: out, removed };
}

// ── перенос записей (A4, Д-13) ──────────────────────────────────────────────────────────────────

const parentPathOf = (key: string) => {
  const i = key.lastIndexOf('.');
  return i < 0 ? '' : key.slice(0, i);
};
const ownNameOf = (key: string) => key.slice(key.lastIndexOf('.') + 1);

/** Перенос ключей одного словаря: `move` отдаёт новый ключ либо `null` — «запись снята». */
function moveMapKeys(
  src: Record<string, string>,
  move: (key: string) => string | null,
): { map: Record<string, string>; moved: number } {
  const map: Record<string, string> = {};
  let moved = 0;
  for (const [key, text] of Object.entries(src)) {
    const next = move(key);
    if (next === null) continue;
    if (next !== key) moved += 1;
    map[next] = text;
  }
  return { map, moved };
}

/**
 * Перенос записей вида при переименовании ключа узла (Д-13): подпись, пояснение, шаблон и порядок
 * поддерева переезжают на новый путь, а список порядка родителя меняет имя ребёнка на том же месте.
 * Запись, у которой новый путь вышел за потолок длины, снимается и называется в `dropped` — молча
 * потерять её было бы хуже (тот же контракт, что у `pruneScreenViews`).
 *
 * Пустой `fromPath`/`toPath` и корень экрана ({@link SCREEN_ROOT_KEY}) не переносятся: переименование
 * самого ключа экрана — правка «Обзора», а не вида этого экрана.
 */
export function renameViewRecord(views: ScreenViews, screen: string, fromPath: string, toPath: string): ViewEdit {
  const view = views[screen];
  if (!view || !fromPath || !toPath || fromPath === toPath || fromPath === SCREEN_ROOT_KEY) {
    return { views, moved: 0, dropped: [] };
  }
  const dropped: RemovedRecord[] = [];
  const prefix = `${fromPath}.`;
  const moveKey = (kind: ViewRecordKind) => (key: string): string | null => {
    if (key !== fromPath && !key.startsWith(prefix)) return key;
    const next = canonicalViewKey(toPath + key.slice(fromPath.length));
    if (next === null) dropped.push({ screen, kind, key });
    return next;
  };

  const labels = moveMapKeys(view.labels ?? {}, moveKey('label'));
  const hints = moveMapKeys(view.hints ?? {}, moveKey('hint'));
  const templates = moveMapKeys(view.templates ?? {}, moveKey('template'));
  let moved = labels.moved + hints.moved + templates.moved;

  const order: Record<string, string[]> = {};
  for (const [path, list] of Object.entries(view.order ?? {})) {
    const key = path === '' ? '' : moveKey('order')(path);
    if (key === null) continue;
    if (key !== path) moved += 1;
    order[key] = list;
  }
  // список порядка родителя держит имена детей, а не пути: переименование меняет имя на том же месте
  const parentKey = parentPathOf(fromPath);
  const list = parentPathOf(toPath) === parentKey ? order[parentKey] : undefined;
  const fromName = ownNameOf(fromPath);
  const toName = ownNameOf(toPath);
  if (list && list.includes(fromName) && !list.includes(toName)) {
    order[parentKey] = list.map((k) => (k === fromName ? toName : k));
    moved += 1;
  }

  const next: ScreenView = { labels: labels.map, hints: hints.map, templates: templates.map, order };
  return { views: { ...views, [screen]: next }, moved, dropped };
}

// ── перенос индексных подписей элементов массива (A8, Д-18) ─────────────────────────────────────

/** Индекс элемента массива, чей путь — `arrayPath` (`''` — массив в корне экрана); `null` — не его запись. */
function indexOfElement(key: string, arrayPath: string): number | null {
  if (arrayPath === '') return isIndexSeg(key) ? Number(key) : null;
  const prefix = `${arrayPath}.`;
  if (!key.startsWith(prefix)) return null;
  const tail = key.slice(prefix.length);
  return isIndexSeg(tail) ? Number(tail) : null;
}

/** Новый индекс каждого элемента после перестановки `from` → перед/после `to` (тот же сдвиг, что у `immutableReorder`). */
function reorderMap(length: number, from: number, to: number, after: boolean): Map<number, number> | null {
  if (from < 0 || from >= length || to < 0 || to >= length || from === to) return null;
  const rest: number[] = [];
  for (let i = 0; i < length; i++) if (i !== from) rest.push(i);
  let at = rest.indexOf(to);
  if (at === -1) return null;
  if (after) at += 1;
  const next = [...rest.slice(0, at), from, ...rest.slice(at)];
  return new Map(next.map((oldIndex, newIndex) => [oldIndex, newIndex]));
}

/** Запись этого индекса снимается (позиция исчезла). */
const DROPPED_INDEX = -1;

/**
 * Перенос индексных подписей элементов при `reorder`/`dup`/`del` массива (Д-18): запись едет за
 * элементом, хвост сдвигается, освобождённая позиция снимается. Шаблоны (`templates`) не трогаем —
 * они привязаны к пути массива и от порядка элементов не зависят.
 *
 * `arrayPath` — относительный путь массива внутри экрана (`''` — массив в корне экрана).
 * `moved` — сколько записей переехало (в т.ч. копия при `dup`), `dropped` — сколько снято: вместе
 * это текст тоста «N перенесено, M снято» (FR-23).
 */
export function shiftArrayViewRecords(
  views: ScreenViews,
  screen: string,
  arrayPath: string,
  op: ArrayViewOp,
): ViewEdit {
  const view = views[screen];
  if (!view) return { views, moved: 0, dropped: [] };
  const elementKey = (i: number) => (arrayPath === '' ? String(i) : `${arrayPath}.${i}`);

  const moves = new Map<number, number>();
  const copies: Array<[number, number]> = [];
  if (op.t === 'reorder') {
    const map = reorderMap(op.length, op.from, op.to, op.after);
    if (!map) return { views, moved: 0, dropped: [] };
    for (const [oldIndex, newIndex] of map) if (oldIndex !== newIndex) moves.set(oldIndex, newIndex);
  } else if (op.t === 'dup') {
    for (let i = op.from + 1; i < op.length; i++) moves.set(i, i + 1);
    // элемент-копия встаёт сразу за источником и получает его подпись
    copies.push([op.from, op.from + 1]);
  } else {
    moves.set(op.at, DROPPED_INDEX);
    for (let i = op.at + 1; i < op.length; i++) moves.set(i, i - 1);
  }

  const dropped: RemovedRecord[] = [];
  let moved = 0;
  const shiftSlot = (src: Record<string, string>, kind: ViewRecordKind) => {
    const out: Record<string, string> = {};
    const indexed: Array<[number, string]> = [];
    for (const [key, text] of Object.entries(src)) {
      const index = indexOfElement(key, arrayPath);
      if (index === null) out[key] = text;
      else indexed.push([index, text]);
    }
    for (const [index, text] of indexed) {
      const target = moves.get(index);
      if (target === DROPPED_INDEX) {
        dropped.push({ screen, kind, key: elementKey(index) });
        continue;
      }
      out[elementKey(target ?? index)] = text;
      if (target !== undefined) moved += 1;
    }
    for (const [from, to] of copies) {
      const source = indexed.find(([index]) => index === from);
      if (!source) continue;
      out[elementKey(to)] = source[1];
      moved += 1;
    }
    return out;
  };

  const labels = shiftSlot(view.labels ?? {}, 'label');
  const hints = shiftSlot(view.hints ?? {}, 'hint');
  if (moved === 0 && dropped.length === 0) return { views, moved: 0, dropped: [] };
  return { views: { ...views, [screen]: { ...view, labels, hints } }, moved, dropped };
}

// ── миграционное чтение старой формы (A5, Д-4 / §6.3) ───────────────────────────────────────────

/**
 * Старая форма подписей экранов (dotted-пути в scope `promo-editor:name`) → вид экранов.
 * Только чтение, обратного пути нет (FR-17): первый PUT пишет v2, а соответствующие записи `name`
 * при следующем корректном PUT исчезают сами, потому что payload — diff.
 *
 * Из `name` переезжают записи **экранов документов**: первый сегмент ключа — ключ одного из них.
 * Что остаётся в `name`: записи сборного экрана (его вид — макет `name`), мусорные flat-ключи
 * прежней версии редактора и ключи с индексом в середине пути (§6.3 п.3, Д-20).
 */
export function legacyFromNameLayout(namePayload: unknown, screens: readonly ScreenDef[]): ScreenViews {
  const labels = isRecord(namePayload) && isRecord(namePayload.labels) ? namePayload.labels : {};
  const hints = isRecord(namePayload) && isRecord(namePayload.hints) ? namePayload.hints : {};
  const ownerOf = new Map<string, ScreenDef>();
  for (const screen of screens) {
    if (screen.group) continue;
    for (const key of screen.keys) ownerOf.set(key, screen);
  }
  const out: ScreenViews = {};
  const put = (screenId: string, slot: 'labels' | 'hints', key: string, text: string) => {
    const view = (out[screenId] ??= emptyScreenView());
    view[slot][key] = text;
  };
  for (const slot of ['labels', 'hints'] as const) {
    const max = slot === 'labels' ? FIELD_LABEL_MAX : FIELD_HINT_MAX;
    for (const [rawKey, raw] of Object.entries(slot === 'labels' ? labels : hints)) {
      const dotted = canonicalViewKey(rawKey);
      if (!dotted || hasInnerIndex(dotted)) continue;
      const screen = ownerOf.get(dotted.split('.')[0]);
      if (!screen) continue;
      const key = toViewKey(screen, dotted.split('.'));
      // именем корня экрана владеет «Обзор»: подписи корня в старом `name` быть не должно
      if (!key || (slot === 'labels' && key === SCREEN_ROOT_KEY)) continue;
      const base = viewBaseTexts(screen, key, false);
      const text = fieldText(typeof raw === 'string' ? raw : undefined, slot === 'labels' ? base.label : base.hint, max);
      if (text === null) continue;
      put(screen.id, slot, key, text);
    }
  }
  for (const [screenId, view] of Object.entries(out)) {
    // квоты те же, что у новой формы: миграция не должна приносить payload сверх лимита
    view.labels = Object.fromEntries(Object.entries(view.labels).slice(0, SCREEN_LABELS_MAX));
    view.hints = Object.fromEntries(Object.entries(view.hints).slice(0, SCREEN_HINTS_MAX));
    if (isEmptyView(view)) delete out[screenId];
  }
  return out;
}

/** Пустая строка вида экрана (для построения новых записей). */
export function emptyScreenView(): ScreenView {
  return { labels: {}, hints: {}, templates: {}, order: {} };
}

// ── клиентские хелперы вида (рендер и маршрутизация дропа; ТЗ §5.2, §5.3, Д-16) ────────────────

/**
 * Правка **порядка** этого ключа возможна: путь без индексов вовсе (порядок детей есть только у
 * объектов, Д-11) и принадлежит экрану. У «сборного» экрана порядок верхнего уровня — разделы
 * макета `name` (Д-16), поэтому пустого пути у него нет.
 */
export function viewOrderKeyAllowed(screen: ScreenDef | undefined, rawKey: string): boolean {
  if (!screen) return false;
  // у «сборного» экрана порядок верхнего уровня — разделы макета `name`: сервер такой ключ снимает
  // (`sanitizeOrder`: `path === '' && screen.group`), поэтому и клиент его не предлагает
  if (rawKey === '') return !screen.group;
  const key = canonicalViewKey(rawKey);
  if (key === null || hasAnyIndex(key) || key === SCREEN_ROOT_KEY) return false;
  return true;
}

/**
 * Правка **текста** (подпись/пояснение/шаблон) этого ключа возможна: единое правило рендера и схемы
 * (§5.3, FR-24) — индекс либо отсутствует, либо стоит последним сегментом (подпись элемента, Д-18).
 * У «сборного» экрана тексты живёт макет `name` (Д-4), а индексный ключ там значит «элемент массива
 * корня документа» — для него хранилища вида нет, поэтому affordance скрывается целиком.
 */
export function viewTextKeyAllowed(screen: ScreenDef | undefined, rawKey: string): boolean {
  if (!screen || screen.group) return false;
  return viewEditableKey(rawKey);
}

/**
 * Порядок отображения детей узла: перечисленные в `order` — первыми в нём, новые ключи документа —
 * за ними в порядке документа (тот же приём, что докидка «родного» раздела в `normalizeLayout`).
 * Пустого списка нет как записи (§6.1) — это порядок документа как есть.
 */
export function applyViewOrder(keys: readonly string[], order: readonly string[] | undefined | null): string[] {
  if (!order || order.length === 0) return [...keys];
  const known = new Set(keys);
  const head = order.filter((k) => known.has(k));
  if (head.length === 0) return [...keys];
  const seen = new Set(head);
  return [...head, ...keys.filter((k) => !seen.has(k))];
}

/**
 * Новый список порядка детей после дропа `from` относительно `to` — тот же сдвиг, что делает
 * `immutableReorder` с ключами объекта. В режиме «интерфейс» пишется **этот список**, а не порядок
 * ключей в `settings` (Д-1, Д-16, FR-3). `null` — перестановки нет (дроп «на себя», незнакомый ключ,
 * потолок Д-6 на длину списка).
 */
export function moveInViewKeys(
  keys: readonly string[],
  from: string,
  to: string,
  after: boolean,
): string[] | null {
  if (from === to || !keys.includes(from) || !keys.includes(to)) return null;
  const next = [...keys];
  next.splice(next.indexOf(from), 1);
  let idx = next.indexOf(to);
  if (idx < 0) return null;
  if (after) idx += 1;
  next.splice(idx, 0, from);
  if (next.length > SCREEN_ORDER_KEYS_MAX) return null;
  if (next.length === keys.length && next.every((k, i) => k === keys[i])) return null;
  return next;
}

/**
 * Заголовок карточки элемента массива — каскад из §5.3: точечная подпись элемента → шаблон массива
 * с подстановкой `{n}` (отсчёт от 1) → служебное `k[i]` (то, что карточка показала бы сегодня).
 */
export function itemTitleOf(opts: {
  own?: string | null;
  template?: string | null;
  index: number;
  keyName: string;
}): string {
  const own = opts.own?.trim();
  if (own) return own;
  const template = opts.template?.trim();
  if (template) return template.split(TEMPLATE_PLACEHOLDER).join(String(opts.index + 1));
  return `${opts.keyName}[${opts.index}]`;
}

/** Тело payload вида экранов (`v:2`); структурный тип, чтобы ядро не зависело от zod-контракта. */
export type ScreensPayloadBody = {
  v: 2;
  screens: Record<
    string,
    { labels?: Record<string, string>; hints?: Record<string, string>; templates?: Record<string, string>; order?: Record<string, string[]> }
  >;
};

/**
 * Рабочий вид → payload PUT. Пустой экран не попадает (§6.1: payload = только diff), пустые слоты
 * тоже — иначе квота Д-6 считалась бы по нулям, а читатель ответа видел бы шум.
 */
export function screensPayloadOf(views: ScreenViews): ScreensPayloadBody {
  const screens: ScreensPayloadBody['screens'] = {};
  for (const [screenId, view] of Object.entries(views)) {
    if (isEmptyView(view)) continue;
    const row: ScreensPayloadBody['screens'][string] = {};
    if (size(view.labels) > 0) row.labels = view.labels;
    if (size(view.hints) > 0) row.hints = view.hints;
    if (size(view.templates) > 0) row.templates = view.templates;
    if (size(view.order) > 0) row.order = view.order;
    screens[screenId] = row;
  }
  return { v: 2, screens };
}

/**
 * Цепочка источников вида экранов (FR-5, §6.3): слои идут от самого сильного к слабейшему —
 * своя строка промоакции → старая форма подписей в `name` → глобальный вид. Слияние
 * **постраничное**: экран целиком берётся из первого слоя, где он есть, как `resolveLayoutFor`
 * делает со всем payload. Попиксельное слияние сломало бы «своя строка перекрывает глобальный».
 *
 * Форма слоёв разная (per-promo `{v:2,screens}`, старая — макет `name` со своими ключами-путями,
 * глобальный — `{v:2,screens}`), поэтому слои читаются терпимо (`storedScreenRows`) и уже
 * нормализованным (`normalizeScreenViews`) результат отдаётся клиенту.
 */
export function mergeStoredScreenViews(...layers: unknown[]): ScreensPayloadBody {
  const screens: ScreensPayloadBody['screens'] = {};
  for (const layer of layers) {
    const rows = storedScreenRows(layer);
    if (!rows) continue;
    for (const [screenId, row] of Object.entries(rows)) {
      if (screenId in screens || !isRecord(row)) continue;
      screens[screenId] = row as ScreensPayloadBody['screens'][string];
    }
  }
  return { v: 2, screens };
}

