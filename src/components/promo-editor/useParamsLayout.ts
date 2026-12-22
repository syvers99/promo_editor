'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import { cx } from './fields/dragContext';
import { saveLayout } from '@/lib/promoEditor/layoutApi';
import {
  FIELD_HINT_MAX,
  FIELD_LABEL_MAX,
  PARAMS_LAYOUT_SCOPE,
  SECTION_TITLE_MAX,
  layoutPayloadSchema,
  type InitialLayout,
  type LayoutPayload,
} from '@/lib/promoEditor/layoutSchema';
import {
  CUSTOM_SECTION_PREFIX,
  cleanText,
  defaultLayout,
  fieldHint,
  fieldLabel,
  isRecord,
  isStoredSection,
  layoutFromTitles,
  moveField,
  moveSection,
  normalizeLayout,
  normalizeTexts,
  removeSection,
  sectionTitle,
  type FieldHints,
  type FieldLabels,
  type FieldTexts,
  type Group,
  type Layout,
} from '@/lib/promoEditor/layoutView';

// потолки текстов переехали в server-safe `layoutSchema` — сервер валидирует по тем же числам;
// реэкспорт здесь, чтобы потребители (`ParamsScreen`) продолжали импортировать их отсюда
export { FIELD_HINT_MAX, FIELD_LABEL_MAX, SECTION_TITLE_MAX };
// чистое ядро макета живёт в `layoutView` (там же unit-тесты) — реэкспорт для текущих потребителей
export {
  CUSTOM_SECTION_PREFIX,
  defaultLayout,
  fieldHint,
  fieldLabel,
  moveField,
  moveSection,
  normalizeLayout,
  normalizeTexts,
  sectionTitle,
} from '@/lib/promoEditor/layoutView';
export type { FieldHints, FieldLabels, FieldTexts, Group, Layout, SectionLayout } from '@/lib/promoEditor/layoutView';

/**
 * Порядок и названия разделов, подписи и пояснения полей страницы — настройка интерфейса:
 * в документ и в `settings` не попадает. Источник истины — сервер (`editor_layout`),
 * localStorage остаётся кэшем и офлайн-фолбэком.
 * `opts.scope` — scope серверного вида, `opts.storageKey` — ключ localStorage-кэша (дефолт
 * выводится из scope, А-4). Два независимых гейт'а записи (§7 решение №2): `pushServer` — можно ли
 * слать PUT в глобальный scope, `persistLocal` — можно ли трогать ключ кэша. Вне открытой промоакции
 * редактор выключает первый и оставляет второй: правки вида перестают быть общими дефолтами для всех
 * операторов, но продолжают переживать F5 у того, кто их сделал.
 * **Reseed вида возможен только сменой `initial` (см. reseed-эффект) или remount'ом по `key`** —
 * на лету новые настройки хук не подхватывает (FR-6).
 * Значений `v3` достаточно и для пояснений: `{ sections, labels, hints }`, у старых записей `hints`
 * просто нет — это пустой набор, а не другой формат.
 */
/** v3 — body `{ sections, labels, hints }` «Параметров»; ключ уехал в scope-производный формат */
const PARAMS_BODY_KEY = 'vibe:promo-editor-params-layout:v3';
/** v2 — только разделы `{ id, title, keys }`, сверхсхемных текстов полей ещё не было */
const PARAMS_SECTIONS_KEY = 'vibe:promo-editor-params-layout:v2';
/** v1 — ключом раздела было его название, переименования разделов ещё не было */
const PARAMS_TITLE_KEY = 'vibe:promo-editor-params-layout:v1';
/** v0 — переставлялись только разделы (плоский список названий) */
const PARAMS_FLAT_KEY = 'vibe:promo-editor-params-groups:v1';
/** первый ключ кэша «Названия акции» — до scope-производных имён */
const NAME_BODY_KEY = 'vibe:promo-editor-name-layout:v1';

/** Ключ кэша выводится из scope (А-4): экраны и per-promo контексты не заражают друг друга. */
export const storageKeyFor = (scope: string) => `vibe:promo-editor-layout:${scope.replace(/^promo-editor:/, '')}:v1`;
/** Legacy-ключи по scope-тегу: читаем, когда нового ключа нет, и удаляем после миграции */
const LEGACY_STORAGE_KEYS: Record<string, string[]> = {
  params: [PARAMS_BODY_KEY, PARAMS_SECTIONS_KEY, PARAMS_TITLE_KEY, PARAMS_FLAT_KEY],
  name: [NAME_BODY_KEY],
};
const ALL_LEGACY_KEYS = Object.values(LEGACY_STORAGE_KEYS).flat();

/** Дебаунс серверной записи вида: правки сыпятся с инлайн-инпутов, дёргать API на каждый клик не нужно. */
const SAVE_DEBOUNCE_MS = 700;
/** «Повторить» из чипа: не чаще одного запроса в 2 с (NFR-2). */
const RETRY_MIN_MS = 2000;

/** Состояние серверной записи вида для индикатора на экране. */
export type LayoutSaveState = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';

type DropSide = 'before' | 'after';
/** что тащим: раздел целиком или отдельное поле */
type DragItem<K extends string> = { kind: 'section'; id: string } | { kind: 'field'; key: K };
/** куда встаёт: раздел (для раздела) или поле, а key=null — конец раздела (для поля) */
type Marker<K extends string> = { kind: 'section' | 'field'; id: string; key: K | null; side: DropSide };

/** Разделы из записи любой версии: массив `{ id | title, keys }` либо плоский список названий. */
function readSections<K extends string>(stored: unknown, defaults: Layout<K>): Layout<K> {
  return Array.isArray(stored) && stored.every(isStoredSection)
    ? normalizeLayout(stored, defaults)
    : layoutFromTitles(stored, defaults);
}

/** Серверный payload → состояние хука: та же нормализация, отдельной «серверной» нет. */
function viewFromPayload<K extends string>(payload: LayoutPayload, defaults: Layout<K>) {
  const sections = normalizeLayout(payload.sections, defaults);
  return {
    layout: sections,
    labels: normalizeTexts(payload.labels, sections, FIELD_LABEL_MAX),
    hints: normalizeTexts(payload.hints, sections, FIELD_HINT_MAX),
  };
}

/**
 * localStorage-кэш экрана: сначала текущий ключ, затем legacy-ключи scope (путь миграции
 * v3→scope-ключ и прежние v2/v1/v0). `null` — кэша нет, остаётся вид по умолчанию.
 */
function readLocalView<K extends string>(storageKey: string, scopeTag: string, base: Layout<K>) {
  try {
    const legacyRaw = (LEGACY_STORAGE_KEYS[scopeTag] ?? [])
      .map((key) => window.localStorage.getItem(key))
      .find((v): v is string => v !== null);
    const raw = window.localStorage.getItem(storageKey) ?? legacyRaw;
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    // v3 — `{ sections, labels, hints }`; массив — это v2 и старше, где подписей полей ещё не было
    const body = isRecord(parsed) ? parsed : { sections: parsed };
    return {
      layout: readSections(body.sections, base),
      labels: normalizeTexts(body.labels, base, FIELD_LABEL_MAX),
      hints: normalizeTexts(body.hints, base, FIELD_HINT_MAX),
    };
  } catch {
    /* повреждённую запись игнорируем — остаётся вид по умолчанию */
    return null;
  }
}

const parseGroups = <K extends string>(signature: string): Group<K>[] =>
  (JSON.parse(signature) as [string, string, K[]][]).map(([id, title, fields]) => ({ id, title, fields }));

const sameLayout = <K extends string>(a: Layout<K>, b: Layout<K>) => JSON.stringify(a) === JSON.stringify(b);

/** Вид → серверный payload: `labels`/`hints` и так без совпадающих с исходными (инвариант `sectionTitle`/`fieldText`). */
const payloadOf = (sections: Layout, labels: FieldLabels, hints: FieldHints): LayoutPayload => ({ v: 1, sections, labels, hints });

const sameMark = <K extends string>(a: Marker<K> | null, b: Marker<K>) =>
  a !== null && a.kind === b.kind && a.id === b.id && a.key === b.key && a.side === b.side;

/** Сторона вставки — по направлению движения (как в useDragReorder), а не по половине цели. */
function sideOf(e: DragEvent, box: Element, fromY: number | null): DropSide {
  if (fromY !== null) return e.clientY > fromY ? 'after' : 'before';
  const rect = box.getBoundingClientRect();
  return e.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
}

/**
 * Перестановка разделов и полей, переименование разделов, свои подписи и пояснения полей: механика
 * перетаскивания та же, что у блоков документа (`useDragReorder`) — drag разрешён только блоку, на грип
 * которого опущен указатель, цель подсвечивается до/после себя. Раздел и поле различаются по `armed`,
 * поэтому одним жестом утащить и то и другое нельзя. `metaOf` — исходные тексты поля из схемы (`PARAM_META`).
 * `initial` — вид из серверного компонента страницы: первый рендер сразу с кастомными настройками,
 * любое изменение уходит на сервер (дебаунс) и дублируется в localStorage как кэш.
 * `opts` — экран: свой scope серверного вида и ключ localStorage-кэша (дефолт — «Параметры»).
 */
export function useParamsLayout<K extends string>(
  groups: Group<K>[],
  metaOf: (key: K) => FieldTexts = () => ({ label: '', hint: '' }),
  initial?: InitialLayout | null,
  opts: {
    scope?: string;
    storageKey?: string;
    /** PUT в глобальный scope (§7 №2): вне открытой промоакции — `false` */
    pushServer?: boolean;
    /** запись и чтение ключа localStorage-кэша: `false` — вид живёт только в черновике сеанса */
    persistLocal?: boolean;
    serverInitial?: InitialLayout | null;
    /**
     * Перестановка поля «сверху» (режим «Порядок: JSON», Д-15): `true` — поле переехало не в макете,
     * а там, где решил владелец экрана (порядок ключей `settings`), и запись порядка пропускается.
     */
    onFieldMove?: (moved: string, to: string, after: boolean) => boolean;
    /**
     * Маркер reseed (фаза D, FR-14/Д-9): смена этого значения пересобирает контекст вида целиком,
     * не полагаясь на удачное изменение ссылок `initial`/`serverInitial`. Редактор передаёт
     * «промоакция · режим · эпоха вида»: при смене промоакции обязаны обнулиться очередь PUT,
     * отказы и флаг правок, а не только переставиться ссылки-основания.
     */
    reseedToken?: unknown;
  } = {},
) {
  const scope = opts.scope ?? PARAMS_LAYOUT_SCOPE;
  const scopeTag = scope.replace(/^promo-editor:/, '');
  const storageKey = opts.storageKey ?? storageKeyFor(scope);
  /** edit-режим: PUT нет никуда (Д-3); create вне промоакции: PUT в глобальный scope выключен (§7 №2) */
  const pushServer = opts.pushServer ?? true;
  /** локальный кэш экрана: выключен там, где своей промоакции вид не принадлежит (edit, §7 №2) */
  const persistLocal = opts.persistLocal ?? true;
  // ссылка, а не зависимость useCallback'а: обработчик дропа не должен пересоздаваться на каждый рендер
  const onFieldMove = useRef(opts.onFieldMove);
  onFieldMove.current = opts.onFieldMove;
  /**
   * Базис PUT'ов — строка глобального scope: в create-режиме «по шаблону» видимый `initial`
   * приходит от промоакции, а пишутся правки всё равно в глобальный вид (FR-7) — с его rev.
   */
  const serverInitial = opts.serverInitial !== undefined ? opts.serverInitial : initial;
  const signature = useMemo(() => JSON.stringify(groups.map((g) => [g.id, g.title, g.fields])), [groups]);
  const defaults = useMemo<Layout<K>>(() => defaultLayout(parseGroups<K>(signature)), [signature]);

  // серверный вид нормализуем теми же функциями, что и localStorage, — отдельной «серверной» нормализации нет
  const initialView = useMemo(() => (initial ? viewFromPayload<K>(initial.payload, defaults) : null), [initial, defaults]);
  const serverView = useMemo(
    () => (serverInitial ? viewFromPayload<K>(serverInitial.payload, defaults) : null),
    [serverInitial, defaults],
  );

  const [layout, setLayout] = useState<Layout<K>>(() => initialView?.layout ?? defaults);
  const [labels, setLabels] = useState<FieldLabels>(() => initialView?.labels ?? {});
  const [hints, setHints] = useState<FieldHints>(() => initialView?.hints ?? {});
  const [armed, setArmed] = useState<DragItem<K> | null>(null);
  const [dragging, setDragging] = useState<DragItem<K> | null>(null);
  const [mark, setMark] = useState<Marker<K> | null>(null);
  const startY = useRef<number | null>(null);
  // гейт `ready` остаётся только для ветки «сервер не ответил»: с `initial` первый рендер уже итоговый
  const [ready, setReady] = useState(initial != null);
  const knownKeys = useMemo(() => new Set<string>(defaults.flatMap((s) => s.keys)), [defaults]);

  useEffect(() => {
    try {
      // серверного вида нет и локальный режим разрешён: поднимаем localStorage (он же — источник миграции на сервер ниже)
      if (!initial && persistLocal) {
        const local = readLocalView<K>(storageKey, scopeTag, defaultLayout(parseGroups<K>(signature)));
        if (local) {
          setLayout(local.layout);
          setLabels(local.labels);
          setHints(local.hints);
        }
      }
      // вид переехал в scope-производные ключи: старые записи больше не нужны, иначе переживут сброс
      for (const legacy of ALL_LEGACY_KEYS) window.localStorage.removeItem(legacy);
    } catch {
      /* повреждённую запись игнорируем — остаётся вид по умолчанию */
    }
    setReady(true);
  }, [signature, initial, storageKey, scopeTag, persistLocal]);

  useEffect(() => {
    // `persistLocal: false` (edit-режим): кэш глобального scope не трогаем — иначе per-promo вид
    // перезапишет глобальный кэш, по которому create-режим поднимается после F5
    if (!ready || !persistLocal) return;
    const untouched = sameLayout(layout, defaults) && Object.keys(labels).length === 0 && Object.keys(hints).length === 0;
    try {
      if (untouched) window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, JSON.stringify({ sections: layout, labels, hints }));
    } catch {
      /* приватный режим или переполнение — порядок, названия, подписи и пояснения просто не сохранятся */
    }
  }, [ready, persistLocal, layout, labels, hints, defaults, storageKey]);

  // ── серверная запись: истина на сервере, localStorage выше — это кэш и офлайн-фолбэк ──────
  const [saveState, setSaveState] = useState<LayoutSaveState>('idle');
  /** отказа сервера: причина и карта `fields` доходят до чипа (FR-10) — иначе «сервер недоступен» врёт при 400 */
  const [failure, setFailure] = useState<{ reason?: string; fields?: Record<string, string> }>({});
  /** «Повторить» не чаще одного запроса в 2 с (NFR-2) */
  const retryAtRef = useRef(0);
  /** rev, который знает клиент: 0 — «строки на сервере нет», первый PUT создаёт её */
  const serverRevRef = useRef(serverInitial?.rev ?? 0);
  /** payload, лежащий на сервере (совпадает с текущим — нечего отправлять); null — строки нет */
  const serverPayloadRef = useRef<string | null>(
    serverView ? JSON.stringify(payloadOf(serverView.layout, serverView.labels, serverView.hints)) : null,
  );
  /** зеркало `serverPayloadRef` в состоянии: чип обязан перерисовываться, когда серверная база изменилась */
  const [serverBasis, setServerBasisState] = useState<string | null>(serverPayloadRef.current);
  const setServerBasis = useCallback((v: string | null) => {
    serverPayloadRef.current = v;
    setServerBasisState(v);
  }, []);
  const conflictRef = useRef<{ rev: number; payload: unknown } | null>(null);
  const inFlightRef = useRef<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  const latestJsonRef = useRef<string | null>(null);
  /** номер контекста вида: ответ PUT, прилетевший после reseed, относится к другой промоакции */
  const epochRef = useRef(0);

  /**
   * PUT на сервер; пока запрос в полёте, следующая правка остаётся в `pendingRef` и уходит после
   * результата: параллельные PUT с одним `rev` давали бы 409 на собственном же сохранении.
   * Отказ не «съедает» очередь молча (R-2): `error` хранит причину и карту `fields` (FR-10),
   * а `conflict` сразу принимает серверный `rev`, чтобы «Записать мой» повторил поверх актуального.
   */
  const pushSave = useCallback(function push(json: string): void {
    if (inFlightRef.current !== null) {
      pendingRef.current = json;
      return;
    }
    inFlightRef.current = json;
    const epoch = epochRef.current;
    setSaveState('saving');
    void (async () => {
      const outcome = await saveLayout(scope, JSON.parse(json) as LayoutPayload, serverRevRef.current);
      if (epochRef.current !== epoch) {
        // за время запроса вид пересели на другую промоакцию — результат чужого контекста молча гасим
        inFlightRef.current = null;
        pendingRef.current = null;
        return;
      }
      if (outcome.kind === 'saved') {
        serverRevRef.current = outcome.rev;
        setServerBasis(json);
        conflictRef.current = null;
        setFailure({});
        setSaveState('saved');
      } else if (outcome.kind === 'conflict') {
        conflictRef.current = { rev: outcome.rev, payload: outcome.payload };
        // «Записать мой» = повтор поверх актуального серверного rev, а не вечный 409 на старом (§7)
        serverRevRef.current = outcome.rev;
        setFailure({});
        setSaveState('conflict');
      } else {
        setFailure({ reason: outcome.reason ?? 'Сервер отклонил сохранение макета', fields: outcome.fields });
        setSaveState('error');
      }
      inFlightRef.current = null;
      // D4/FR-9: после успеха догоняем очередь ИЛИ правку, случившуюся во время полёта, —
      // прежний однослотный механизм терял её, если очередь к этому моменту уже пуста
      const next = pendingRef.current ?? (latestJsonRef.current !== json ? latestJsonRef.current : null);
      pendingRef.current = null;
      if (outcome.kind === 'saved' && next !== null && next !== serverPayloadRef.current) push(next);
    })();
  }, [scope, setServerBasis]);

  // ── reseed: смена промоакции/глобального вида пересобирает контекст целиком (FR-6, FR-14) ───
  // Основание — смена идентификаторов `initial`/`serverInitial` ИЛИ reseed-токена (Д-9): смена
  // `defaults` (доключевой «Прочее», новые поля схемы) локальные правки вида затирать не должна,
  // а вот смена контекста обязана обнулить очередь PUT, отказы и флаг правок целиком.
  const lastSeedRef = useRef<{ initial: InitialLayout | null | undefined; server: InitialLayout | null | undefined }>({
    initial,
    server: serverInitial,
  });
  const lastTokenRef = useRef<unknown>(opts.reseedToken);
  useEffect(() => {
    const sameSeed = lastSeedRef.current.initial === initial && lastSeedRef.current.server === serverInitial;
    if (sameSeed && lastTokenRef.current === opts.reseedToken) return;
    lastSeedRef.current = { initial, server: serverInitial };
    lastTokenRef.current = opts.reseedToken;
    conflictRef.current = null;
    pendingRef.current = null;
    retryAtRef.current = 0;
    setFailure({});
    epochRef.current += 1;
    setSaveState('idle');
    serverRevRef.current = serverInitial?.rev ?? 0;
    setServerBasis(serverView ? JSON.stringify(payloadOf(serverView.layout, serverView.labels, serverView.hints)) : null);
    if (initial && initialView) {
      setLayout(initialView.layout);
      setLabels(initialView.labels);
      setHints(initialView.hints);
      return;
    }
    const local = persistLocal ? readLocalView<K>(storageKey, scopeTag, defaults) : null;
    if (local) {
      setLayout(local.layout);
      setLabels(local.labels);
      setHints(local.hints);
      return;
    }
    setLayout(defaults);
    setLabels({});
    setHints({});
  }, [initial, serverInitial, initialView, serverView, defaults, storageKey, scopeTag, persistLocal, opts.reseedToken, setServerBasis]);

  // Новый ключ схемы (элемент, добавленный в root прямо в редакторе) дописываем в конец «родной»
  // секции: reseed по-прежнему только по смене `initial`/`serverInitial` — локальный порядок и
  // подписи вид не затирает, но незнакомый ключ не остаётся невидимым на экране.
  useEffect(() => {
    setLayout((prev) => {
      const known = new Set<string>(prev.flatMap((s) => s.keys));
      let changed = false;
      const next = prev.map((s) => {
        const add = (defaults.find((d) => d.id === s.id)?.keys ?? []).filter((k) => !known.has(k));
        if (add.length === 0) return s;
        changed = true;
        add.forEach((k) => known.add(k));
        return { ...s, keys: [...s.keys, ...add] };
      });
      return changed ? next : prev;
    });
  }, [defaults]);

  /** payload вида прямо сейчас: `latestJsonRef` живёт на каждый рендер — нужен и «Повторить», и догону очереди */
  const currentJson = useMemo(() => JSON.stringify(payloadOf(layout, labels, hints)), [layout, labels, hints]);
  latestJsonRef.current = currentJson;

  // любое изменение вида (drag, rename, подпись, пояснение, сброс) — после дебаунса уходит на сервер;
  // миграция с localStorage идёт этим же путём: вида на сервере нет, локальный вид кастомный → PUT с rev 0;
  // `pushServer: false` (edit и любой create вне промоакции) — ни одного PUT, правки остаются локальными (Д-3, §7 №2)
  useEffect(() => {
    if (!ready || !pushServer) return;
    const json = currentJson;
    if (json === serverPayloadRef.current) return;
    // пустой сервер + нетронутый дефолт: вид ещё никто не настраивал, создавать строку рано
    const untouched = sameLayout(layout, defaults) && Object.keys(labels).length === 0 && Object.keys(hints).length === 0;
    if (serverPayloadRef.current === null && untouched) return;
    const timer = setTimeout(() => pushSave(json), SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [ready, pushServer, currentJson, layout, labels, hints, defaults, pushSave]);

  /**
   * Повтор после сбоя: всегда актуальный diff, а не снимок из прошлого клика (FR-9),
   * и не чаще одного запроса в 2 с (NFR-2); `force` — осознанный выбор оператора («Записать мой»).
   */
  const retrySave = useCallback((force = false) => {
    const json = latestJsonRef.current;
    if (json === null || json === serverPayloadRef.current) return;
    const now = Date.now();
    if (!force && now < retryAtRef.current) return;
    retryAtRef.current = now + RETRY_MIN_MS;
    pushSave(json);
  }, [pushSave]);

  /** После 409: берём серверный вид — порядок, названия и тексты нормализуем теми же функциями. */
  const acceptServer = useCallback(() => {
    const conflict = conflictRef.current;
    if (!conflict) return;
    conflictRef.current = null;
    const parsed = conflict.payload === null ? null : layoutPayloadSchema.safeParse(conflict.payload);
    if (!parsed || !parsed.success) {
      // строку удалили (или сервер прислал непонятное): возвращаем дефолт схемы, сервер пуст — не пушим
      serverRevRef.current = 0;
      setServerBasis(null);
      setFailure({});
      setLayout(defaults);
      setLabels({});
      setHints({});
      setSaveState('idle');
      return;
    }
    const view = {
      layout: normalizeLayout(parsed.data.sections, defaults),
      labels: normalizeTexts(parsed.data.labels, parsed.data.sections, FIELD_LABEL_MAX),
      hints: normalizeTexts(parsed.data.hints, parsed.data.sections, FIELD_HINT_MAX),
    };
    serverRevRef.current = conflict.rev;
    setServerBasis(JSON.stringify(payloadOf(view.layout, view.labels, view.hints)));
    setFailure({});
    setLayout(view.layout);
    setLabels(view.labels);
    setHints(view.hints);
    setSaveState('idle');
  }, [defaults, setServerBasis]);

  const start = useCallback((item: DragItem<K>, e: DragEvent) => {
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', item.kind === 'section' ? item.id : item.key);
    } catch {
      /* dataTransfer иногда недоступен — на сам drag это не влияет */
    }
    if (item.kind === 'field') {
      // тащим карточку разделом-носителем, поэтому призрак рисуем отдельно — по самой карточке
      const el = document.querySelector<HTMLElement>(`[data-pe-key="${CSS.escape(item.key)}"]`);
      if (el) e.dataTransfer.setDragImage(el, 16, 16);
    }
    startY.current = e.clientY;
    setDragging(item);
  }, []);

  /**
   * Обработчик висит на разделе: поле под курсором ищем по `data-pe-key`, поэтому
   * «вставить в чужой раздел» и «вставить в конец раздела» не требуют своих слушателей.
   */
  const over = useCallback(
    (id: string, e: DragEvent) => {
      if (!dragging) return;
      const host = e.currentTarget as HTMLElement;
      const under = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-pe-key]');
      const raw = under?.dataset.peKey;
      const key = raw !== undefined && knownKeys.has(raw) ? (raw as K) : undefined;

      let next: Marker<K>;
      if (dragging.kind === 'section') {
        if (dragging.id === id) return;
        next = { kind: 'section', id, key: null, side: sideOf(e, host, startY.current) };
      } else if (under && (key === undefined || key === dragging.key)) {
        return; // своё же поле (или незнакомая разметка) — не подсвечиваем
      } else if (under) {
        next = { kind: 'field', id, key: key as K, side: sideOf(e, under, startY.current) };
      } else {
        // пустое место раздела (подсказка, заголовок, отступы) — вставка в конец
        next = { kind: 'field', id, key: null, side: 'after' };
      }
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      setMark((prev) => (sameMark(prev, next) ? prev : next));
    },
    [dragging, knownKeys],
  );

  const end = useCallback(() => {
    setDragging(null);
    setMark(null);
    setArmed(null);
    startY.current = null;
  }, []);

  const drop = useCallback(() => {
    let handledElsewhere = false;
    if (dragging && mark) {
      if (dragging.kind === 'section' && mark.kind === 'section' && mark.id !== dragging.id) {
        const { id, side } = mark;
        const from = dragging.id;
        setLayout((prev) => moveSection(prev, from, id, side === 'after'));
      }
      if (dragging.kind === 'field' && mark.kind === 'field' && mark.key !== dragging.key) {
        const { id, key, side } = mark;
        const moved = dragging.key;
        // режим «Порядок: JSON» (Д-15): перестановка поля экрана — правка порядка ключей документа,
        // макет от такой перестановки не меняется; владелец экрана сам решает, что это за действие
        const sec = layout.find((s) => s.id === id);
        const anchor = key ?? sec?.keys[sec.keys.length - 1];
        handledElsewhere = anchor !== undefined && onFieldMove.current?.(moved, anchor, side === 'after') === true;
        if (!handledElsewhere) setLayout((prev) => moveField(prev, moved, id, key, side === 'after'));
      }
    }
    end();
  }, [dragging, mark, end, layout]);

  /**
   * Пользовательский раздел кнопкой «+ раздел» (страница «Название акции»): пустой, встает в конец,
   * переименовывается карандашом, поля переносятся перетаскиванием. `custom-` id — опознаёт его
   * `normalizeLayout` при загрузке вида; «Сбросить» снимает вместе с прочими правками вида.
   */
  const addSection = useCallback((title = 'Новый раздел') => {
    const id = `${CUSTOM_SECTION_PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setLayout((prev) => [...prev, { id, title: cleanText(title, SECTION_TITLE_MAX) || 'Новый раздел', keys: [] }]);
  }, []);

  const deleteSection = useCallback((id: string) => {
    setLayout((prev) => removeSection(prev, id));
  }, []);

  /** Переименование раздела: пустое или исходное название снимает своё, `reset` вернёт всё. */
  const rename = useCallback(
    (id: string, title: string) => {
      setLayout((prev) => {
        const sec = prev.find((s) => s.id === id);
        if (!sec) return prev;
        // у раздела пользователя («+ раздел») схемного названия нет — базовое считается текущее
        const next = sectionTitle(title, defaults.find((s) => s.id === id)?.title ?? sec.title);
        return sec.title === next ? prev : prev.map((s) => (s.id === id ? { ...s, title: next } : s));
      });
    },
    [defaults],
  );

  /** Исходное (схемное) название раздела — для подсказки «переименовано из …». */
  const baseTitle = useCallback(
    (id: string) => defaults.find((s) => s.id === id)?.title ?? layout.find((s) => s.id === id)?.title ?? '',
    [defaults, layout],
  );

  /** Свой текст поля: пустой или совпавший с исходным — это возврат к исходному, запись убирается. */
  const setFieldText = useCallback(
    (key: K, slot: 'label' | 'hint', value: string) => {
      const base = metaOf(key);
      const next = slot === 'label' ? fieldLabel(value, base.label) : fieldHint(value, base.hint);
      const write = slot === 'label' ? setLabels : setHints;
      write((prev) => {
        if ((prev[key] ?? null) === next) return prev;
        const out = { ...prev };
        if (next === null) delete out[key];
        else out[key] = next;
        return out;
      });
    },
    [metaOf],
  );

  const renameField = useCallback((key: K, label: string) => setFieldText(key, 'label', label), [setFieldText]);
  const renameHint = useCallback((key: K, hint: string) => setFieldText(key, 'hint', hint), [setFieldText]);

  /** Что показать в шапке карточки и под полем: свои тексты либо исходные. */
  const labelFor = useCallback((key: K) => labels[key] ?? metaOf(key).label, [labels, metaOf]);
  const hintFor = useCallback((key: K) => hints[key] ?? metaOf(key).hint, [hints, metaOf]);

  const stopArmed = useCallback(() => setArmed(null), []);
  const gripProps = useCallback(
    (arm: () => void) => ({
      onPointerDown: arm,
      onPointerUp: stopArmed,
      onClick: stop,
      onDoubleClick: stop,
    }),
    [stopArmed],
  );

  const sectionGripProps = useCallback(
    (id: string) => gripProps(() => setArmed({ kind: 'section', id })),
    [gripProps],
  );
  const fieldGripProps = useCallback((key: K) => gripProps(() => setArmed({ kind: 'field', key })), [gripProps]);

  /**
   * Источник перетаскивания ровно один — раздел. Поле вложено в него, и `draggable` на карточке
   * поля дал бы второй источник: `dragstart` всплывал бы к обработчику раздела, и они перебивали
   * бы друг друга. Что именно тащим, берём из вооружённого грипа, а целью остаётся раздел.
   */
  const sectionProps = useCallback(
    (id: string) => ({
      draggable: armed !== null,
      onDragStart: (e: DragEvent) => {
        // старт не от раздела (вложенный блок) или грип не нажат — не нашего полёта
        if (!armed || e.target !== e.currentTarget) return;
        start(armed, e);
      },
      onDragOver: (e: DragEvent) => over(id, e),
      onDrop: (e: DragEvent) => {
        if (!dragging) return;
        e.preventDefault();
        e.stopPropagation();
        drop();
      },
      onDragEnd: end,
    }),
    [armed, start, over, drop, end, dragging],
  );

  const sectionClass = useCallback(
    (id: string) =>
      cx(
        dragging?.kind === 'section' && dragging.id === id ? 'pe-dragging' : '',
        mark?.kind === 'section' && mark.id === id ? (mark.side === 'after' ? 'pe-pgroup-after' : 'pe-pgroup-before') : '',
        mark?.kind === 'field' && mark.id === id && mark.key === null ? 'pe-pgroup-append' : '',
      ),
    [dragging, mark],
  );

  const fieldClass = useCallback(
    (key: K) =>
      cx(
        dragging?.kind === 'field' && dragging.key === key ? 'pe-dragging' : '',
        mark?.kind === 'field' && mark.key === key ? (mark.side === 'after' ? 'pe-drop-after' : 'pe-drop-before') : '',
      ),
    [dragging, mark],
  );

  const reset = useCallback(() => {
    setLayout(defaults);
    setLabels({});
    setHints({});
  }, [defaults]);
  const dirty = useMemo(
    () => !sameLayout(layout, defaults) || Object.keys(labels).length > 0 || Object.keys(hints).length > 0,
    [layout, defaults, labels, hints],
  );

  /**
   * Несогласованность вида для чипа в header (Д-3/Д-8, §5.4): ориентир — снимок, с которым экран
   * открыли (`initial` = своя строка промоакции → глобальный вид); окно автосейва добавляется только
   * там, где серверная запись разрешена. `dirty` выше — это сравнение с дефолтами схемы
   * («вид настраивали вообще?»), для чипа оно непригодно.
   */
  const viewDirty = useMemo(() => {
    const anchor = initialView
      ? JSON.stringify(payloadOf(initialView.layout, initialView.labels, initialView.hints))
      : JSON.stringify(payloadOf(defaults, {}, {}));
    const unsavedOwn = currentJson !== anchor;
    const pendingServer = pushServer && currentJson !== (serverBasis ?? anchor);
    return unsavedOwn || pendingServer;
  }, [currentJson, initialView, defaults, pushServer, serverBasis]);

  /**
   * Число правок для счётчика чипа и модалки «Сбросить вид» (Д-19): порядки (секции с изменившимся
   * составом/порядком детей + сдвиг самих секций), переименованные секции, подписи и пояснения полей.
   */
  const stats = useMemo(() => {
    let orders = 0;
    if (JSON.stringify(layout.map((s) => [s.id, s.keys])) !== JSON.stringify(defaults.map((s) => [s.id, s.keys]))) {
      const sigBase = new Map(defaults.map((s) => [s.id, s.keys.join(' ')]));
      for (const s of layout) if (sigBase.get(s.id) !== s.keys.join(' ')) orders += 1;
      if (layout.map((s) => s.id).join('') !== defaults.map((s) => s.id).join('')) orders += 1;
    }
    let titles = 0;
    for (const s of layout) if (defaults.find((d) => d.id === s.id)?.title !== s.title) titles += 1;
    return { orders, titles, labels: Object.keys(labels).length, hints: Object.keys(hints).length };
  }, [defaults, layout, labels, hints]);

  return {
    layout,
    labels,
    hints,
    dirty,
    /** для чипа состояния вида (§5.4): diff от открытого снимка и от сервера, а не от дефолтов */
    viewDirty,
    /** правки по категориям — счётчик чипа и категории модалки «Сбросить вид» (Д-19) */
    stats,
    reset,
    addSection,
    deleteSection,
    rename,
    renameField,
    renameHint,
    labelFor,
    hintFor,
    baseTitle,
    sectionGripProps,
    fieldGripProps,
    sectionProps,
    sectionClass,
    fieldClass,
    saveState,
    /** отказа сервера: причина + карта `fields` (FR-10), чип показывает их, а не «сервер недоступен» */
    failure,
    retrySave,
    acceptServer,
  };
}

function stop(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
}

/**
 * Что отдаёт хук. Макет живёт над экраном (`PromoEditor`), чтобы его видела и JSON-панель:
 * с ним «Параметры» идут в том же порядке, что поля на странице, и второй экземпляр хука
 * не конкурирует с первым за одну и ту же запись в localStorage.
 */
export type ParamsLayoutApi<K extends string = string> = ReturnType<typeof useParamsLayout<K>>;
