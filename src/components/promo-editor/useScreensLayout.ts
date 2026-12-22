'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { saveLayout } from '@/lib/promoEditor/layoutApi';
import { SCREENS_LAYOUT_SCOPE, type InitialLayout, type ScreensPayload } from '@/lib/promoEditor/layoutSchema';
import {
  mergeStoredScreenViews,
  normalizeScreenViews,
  pruneScreenViews,
  screensPayloadOf,
  storedScreenRows,
  type ScreenViews,
} from '@/lib/promoEditor/screenViews';
import { checkScreensQuota } from '@/lib/promoEditor/viewStatus';
import type { JsonObject, ScreenDef } from '@/lib/promoEditor/types';
import { storageKeyFor, type LayoutSaveState } from './useParamsLayout';

/** Дебаунс серверной записи вида — тот же, что у экранов макета и «Обзора» (NFR-2). */
const SAVE_DEBOUNCE_MS = 700;
/** «Повторить» из чипа: не чаще одного запроса в 2 с (NFR-2). */
const RETRY_MIN_MS = 2000;
/** Пустой payload вида — «правок нет»: его не сохраняем ни на сервер, ни в кэш. */
const EMPTY_JSON = JSON.stringify(screensPayloadOf({}));

/** Кэш вида экранов в localStorage: ключ выводится из scope, как у других экранов (А-4, §6.3 п.5). */
const SCREENS_STORAGE_KEY = storageKeyFor(SCREENS_LAYOUT_SCOPE);

/**
 * Настройки вида экранов документа на границе с сервером. Рабочий набор живёт в `EditorState.views`
 * и правится действиями редьюсера (перенос записей при переименовании ключа и операциях над элементом
 * массива делается тем же действием, что и правка `settings`, — только так ⌘Z откатывает документ и
 * вид одним шагом, Р-9/AC-17). Хук добавляет то, чего в редьюсере быть не может:
 *
 * - посев цепочки источников «своя строка → старая форма в `name` → глобальный вид» (FR-5, §6.3)
 *   с нормализацией под текущий документ и чисткой осиротевшего (Д-10);
 * - `dirty` как diff относительно состояния на момент открытия (§5.4);
 * - дебаунс 700 мс и PUT глобального scope `promo-editor:screens` в create (FR-6) с `rev`/409;
 * - разбор отказа: причина и карта `fields` доходят до чипа, а не превращаются в «сервер недоступен» (FR-10).
 *
 * `pushServer: false` — ни одного PUT на глобальный scope (FR-7, §7 решение №2): вид уходит вместе
 * с «Сохранить в базу» (она вызывает `markSaved` после успешного per-promo PUT) или не уходит на
 * сервер вовсе, когда открыта не промоакция. `persistLocal: false` — глобальный кэш вида не трогается.
 */
export function useScreensLayout(opts: {
  /** текущий документ и состав экранов: прочитанное нормализуется по ним (§6.1) */
  doc: JsonObject;
  screens: readonly ScreenDef[];
  /** режим «с нуля»: базис текстов — `BLANK_META`, а не промо-словарь */
  blank: boolean;
  /** рабочий вид из `EditorState.views` */
  views: ScreenViews;
  /** заменить рабочий вид целиком (посев, «взять актуальный» после 409) */
  onSeed: (views: ScreenViews) => void;
  /** PUT глобального scope `promo-editor:screens` (§7 №2): вне открытой промоакции — `false` */
  pushServer: boolean;
  /** запись/удаление глобального localStorage-кэша вида экранов */
  persistLocal: boolean;
  /**
   * Посев контекста: `epoch` меняется при смене промоакции/документа (загрузка, «Создать», импорт,
   * черновик), `layers` — слои источников от сильнейшего к слабейшему. Основание reseed — номер эпохи,
   * а не сверка объектов по ссылке: документ меняется на каждом вводе (Д-9, FR-14).
   */
  seed: { epoch: number; layers: unknown[] };
  /** строка глобального scope `promo-editor:screens` — базис PUT'ов с его `rev` (§8.3) */
  serverInitial: InitialLayout<ScreensPayload> | null;
}) {
  const { doc, screens, blank, views, onSeed, pushServer, persistLocal, seed, serverInitial } = opts;
  const [saveState, setSaveState] = useState<LayoutSaveState>('idle');
  /** отказа сервера: причина и карта проблемных записей — их показывают чип и модалка квоты (FR-10) */
  const [failure, setFailure] = useState<{ reason?: string; fields?: Record<string, string> }>({});
  /** JSON вида, который считаем сохранённым (посев, ответ PUT, серверный вид после 409); `dirty` — diff относительно него */
  const [savedJson, setSavedJson] = useState<string | null>(null);
  /** рабочий вид на момент «сохранено»: питание diff-счётчиков чипа и текстов подтверждений (§5.4, §5.5) */
  const [baselineViews, setBaselineViews] = useState<ScreenViews>({});

  // документ и состав экранов нужны внутри эффектов по состоянию на момент события, но не являются
  // основанием reseed — иначе правка документа затирала бы локальные правки вида
  const ctxRef = useRef({ doc, screens, blank });
  ctxRef.current = { doc, screens, blank };
  const savedRef = useRef<string | null>(null);
  savedRef.current = savedJson;

  const serverRevRef = useRef(serverInitial?.rev ?? 0);
  const conflictRef = useRef<{ rev: number; payload: unknown } | null>(null);
  const inFlightRef = useRef<string | null>(null);
  /** очередь PUT: пока снимок в полёте, следующая правка ждёт здесь (D4 делает её полностью кольцевой) */
  const pendingRef = useRef<string | null>(null);
  const latestJsonRef = useRef<string | null>(null);
  const retryAtRef = useRef(0);
  /** номер контекста вида: ответ PUT, прилетевший после reseed, относится к другой промоакции */
  const epochRef = useRef(0);

  /** Слои источников → рабочий вид: терпимое чтение, затем нормализация формы под текущий документ. */
  const normalize = useCallback((layers: unknown[]): ScreenViews => {
    const ctx = ctxRef.current;
    return normalizeScreenViews(mergeStoredScreenViews(...layers), ctx.screens, ctx.doc, { blank: ctx.blank });
  }, []);

  /** Офлайн-кэш create-режима: своего вида, старой формы и глобального нет — поднимаем localStorage. */
  const readCache = useCallback((): ScreenViews => {
    try {
      const raw = window.localStorage.getItem(SCREENS_STORAGE_KEY);
      if (!raw) return {};
      const ctx = ctxRef.current;
      return normalizeScreenViews(JSON.parse(raw), ctx.screens, ctx.doc, { blank: ctx.blank });
    } catch {
      /* битый кэш игнорируем — остаются словари и порядок документа */
      return {};
    }
  }, []);

  // ── посев контекста вида: только смена эпохи (FR-14, Д-9) ────────────────────────────────────
  const layersRef = useRef(seed.layers);
  layersRef.current = seed.layers;
  const lastEpochRef = useRef<number | null>(null);
  useEffect(() => {
    if (lastEpochRef.current === seed.epoch) return;
    lastEpochRef.current = seed.epoch;
    conflictRef.current = null;
    inFlightRef.current = null;
    pendingRef.current = null;
    latestJsonRef.current = null;
    setFailure({});
    setSaveState('idle');
    serverRevRef.current = serverInitial?.rev ?? 0;
    epochRef.current += 1;

    const layers = layersRef.current.filter((layer) => Object.keys(storedScreenRows(layer) ?? {}).length > 0);
    let next = layers.length > 0 ? normalize(layers) : readCache();
    // осиротевшие записи чужой промоакции и удалённых узлов не должны пережить смену контекста;
    // отчёт с «Отменить» положен перед PUT, здесь чистка молча меняла бы то, что оператор уже видел
    next = pruneScreenViews(ctxRef.current.doc, ctxRef.current.screens, next, { blank: ctxRef.current.blank }).views;
    const json = JSON.stringify(screensPayloadOf(next));
    setSavedJson(json);
    setBaselineViews(next);
    onSeed(next);
  }, [seed.epoch, serverInitial, normalize, readCache, onSeed]);

  // ── PUT глобального scope (create): дебаунс, rev/409, разбор отказов ──────────────────────────
  const pushSave = useCallback(function push(json: string): void {
    // квота Д-6 проверяется до отправки (FR-11): переполненный payload не уходит на сервер,
    // чип и модалка показывают список путей (состояние `quota` выводится из payload, не из ответа)
    const quota = checkScreensQuota(JSON.parse(json) as ScreensPayload);
    if (quota.violations.length > 0) {
      console.error('Вид не отправлен: превышены лимиты настроек вида', quota.violations.slice(0, 6));
      return;
    }
    if (inFlightRef.current !== null) {
      pendingRef.current = json;
      return;
    }
    inFlightRef.current = json;
    const epoch = epochRef.current;
    setSaveState('saving');
    void (async () => {
      const outcome = await saveLayout(SCREENS_LAYOUT_SCOPE, JSON.parse(json) as ScreensPayload, serverRevRef.current);
      if (epochRef.current !== epoch) {
        // контекст сменился (другая промоакция/документ) — результат чужого запроса молча гасим
        inFlightRef.current = null;
        pendingRef.current = null;
        return;
      }
      if (outcome.kind === 'saved') {
        serverRevRef.current = outcome.rev;
        setSavedJson(json);
        setBaselineViews(viewsFromPayload(JSON.parse(json) as ScreensPayload));
        conflictRef.current = null;
        setFailure({});
        setSaveState('saved');
      } else if (outcome.kind === 'conflict') {
        conflictRef.current = { rev: outcome.rev, payload: outcome.payload };
        // «Записать мой» = повтор поверх актуального серверного rev (§7 conflict)
        serverRevRef.current = outcome.rev;
        setFailure({ reason: 'Вид уже обновлён другим редактором' });
        setSaveState('conflict');
      } else {
        setFailure({ reason: outcome.reason ?? 'Сервер отклонил сохранение вида', fields: outcome.fields });
        setSaveState('error');
      }
      inFlightRef.current = null;
      // D4/FR-9: после успеха догоняем очередь ИЛИ правку, случившуюся во время полёта
      const next = pendingRef.current ?? (latestJsonRef.current !== json ? latestJsonRef.current : null);
      pendingRef.current = null;
      if (outcome.kind === 'saved' && next !== null && next !== savedRef.current) push(next);
    })();
  }, []);

  const currentJson = useMemo(() => JSON.stringify(screensPayloadOf(views)), [views]);

  // правка вида уходит на сервер после дебаунса только там, где это разрешено; пустой вид строку не создаёт (§6.1)
  useEffect(() => {
    latestJsonRef.current = currentJson;
    if (!pushServer || savedJson === null) return;
    if (currentJson === savedJson) return;
    const timer = setTimeout(() => pushSave(currentJson), SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [pushServer, currentJson, savedJson, pushSave]);

  // localStorage-кэш: вне create-сеанса глобальный кэш чужой — per-promo вид не должен его портить
  useEffect(() => {
    if (!persistLocal) return;
    try {
      if (currentJson === EMPTY_JSON) window.localStorage.removeItem(SCREENS_STORAGE_KEY);
      else window.localStorage.setItem(SCREENS_STORAGE_KEY, currentJson);
    } catch {
      /* приватный режим или переполнение — F5 в create переживёт черновик, а не этот кэш (Д-7) */
    }
  }, [persistLocal, currentJson]);

  /** Повтор после сбоя: всегда актуальный diff, а не снимок из прошлого клика (FR-9/FR-10, §9); `force` — «Записать мой». */
  const retrySave = useCallback((force = false) => {
    const json = latestJsonRef.current;
    if (json === null || json === savedRef.current) return;
    const now = Date.now();
    if (!force && now < retryAtRef.current) return;
    retryAtRef.current = now + RETRY_MIN_MS;
    pushSave(json);
  }, [pushSave]);

  /** После 409: берём серверный вид целиком, нормализуя его под текущий документ (паттерн `acceptServer`). */
  const acceptServer = useCallback(() => {
    const conflict = conflictRef.current;
    if (!conflict) return;
    conflictRef.current = null;
    const hasRows = Object.keys(storedScreenRows(conflict.payload) ?? {}).length > 0;
    const next = hasRows ? normalize([conflict.payload]) : {};
    serverRevRef.current = hasRows ? conflict.rev : 0;
    setSavedJson(JSON.stringify(screensPayloadOf(next)));
    setBaselineViews(next);
    setFailure({});
    setSaveState('idle');
    onSeed(next);
  }, [normalize, onSeed]);

  /** Промоакция сохранена вместе с видом кнопкой: diff обнуляется относительно отправленного (FR-7). */
  const markSaved = useCallback((json: string) => {
    setSavedJson(json);
    try {
      setBaselineViews(viewsFromPayload(JSON.parse(json) as ScreensPayload));
    } catch {
      /* нечитаемый снимок не повод ронять редактор: база остаётся прежней, dirty будет честным */
    }
    setFailure({});
    setSaveState('saved');
  }, []);

  const payload = useMemo(() => screensPayloadOf(views), [views]);

  return {
    payload,
    payloadText: currentJson,
    /** есть ли несохранённые правки вида — сумма diff'а, а не число кликов (§5.4) */
    dirty: savedJson !== null && currentJson !== savedJson,
    /** сохранённый снимок вида: база diff-счётчиков чипа и текстов подтверждений (§5.4/§5.5) */
    baseline: baselineViews,
    saveState,
    failure,
    retrySave,
    acceptServer,
    markSaved,
  };
}

/** payload вида (diff) → baseline-вид с полными слотами экранов: база для `diffScreenViews`. */
function viewsFromPayload(payload: ScreensPayload): ScreenViews {
  const out: ScreenViews = {};
  for (const [id, row] of Object.entries(payload.screens ?? {})) {
    out[id] = { labels: { ...row.labels }, hints: { ...row.hints }, templates: { ...row.templates }, order: { ...row.order } };
  }
  return out;
}

export type ScreensLayoutApi = ReturnType<typeof useScreensLayout>;
