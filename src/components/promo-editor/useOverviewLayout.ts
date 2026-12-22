'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { saveLayout } from '@/lib/promoEditor/layoutApi';
import {
  OVERVIEW_LAYOUT_SCOPE,
  overviewLayoutSchema,
  type InitialLayout,
  type OverviewLayoutPayload,
} from '@/lib/promoEditor/layoutSchema';
import { countMapDiff } from '@/lib/promoEditor/viewStatus';
import type { LayoutSaveState } from './useParamsLayout';

/** localStorage-кэш имён «Обзора»: офлайн-фолбэк и источник миграции на сервер */
const STORAGE_KEY = 'vibe:promo-editor-overview:v1';
/** Дебаунс серверной записи — тот же, что у экранов (`useParamsLayout`) */
const SAVE_DEBOUNCE_MS = 700;
/** «Повторить» из чипа: не чаще одного запроса в 2 с (NFR-2) */
const RETRY_MIN_MS = 2000;

export type OverviewLabels = Record<string, string>;

/**
 * Имена блоков «Обзора» в глобальном scope `promo-editor:overview` (FR-9в).
 * Источник — `EditorState.labels` (карандаш правит их `editEntry`/`addItem`), хук делает две вещи:
 * посев initial-имён (сервер → localStorage-кэш) и дебаунс-PUT изменений в create-режиме.
 * `pushServer: false` — ни одного PUT: имена пишутся вместе с промоакцией кнопкой «Сохранить в базу»
 * (promotion_layouts, scope `overview`) — Д-2/Д-3, или не пишутся на сервер вовсе вне промоакции
 * (§7 решение №2). `persistLocal: false` — глобальный localStorage-кэш не трогается.
 * Blank-конструктор гейтится на вызывающем: промо-словарь «с нуля» не сеем (O-1).
 * Базис PUT'ов — `serverInitial` (строка глобального scope): видимые имена могут прийти
 * от шаблона, а пишутся правки в глобальный вид с его rev (FR-7).
 * Reseed — только сменой идентификатора `initial`/`serverInitial`, как в `useParamsLayout` (FR-6).
 */
export function useOverviewLayout(
  labels: OverviewLabels,
  seedLabels: (labels: OverviewLabels) => void,
  initial: InitialLayout<OverviewLayoutPayload> | null,
  opts: {
    /** PUT в глобальный scope `promo-editor:overview` (§7 №2) */
    pushServer: boolean;
    /** глобальный localStorage-кэш имён: запись/чтение */
    persistLocal: boolean;
    serverInitial: InitialLayout<OverviewLayoutPayload> | null;
    /** маркер reseed (Д-9/FR-14): смена пересобирает контекст целиком, не полагаясь на смену ссылок */
    reseedToken?: unknown;
  },
) {
  const { pushServer, persistLocal, serverInitial } = opts;
  const [saveState, setSaveState] = useState<LayoutSaveState>('idle');
  /** отказа сервера: причина доходит до чипа (FR-10) вместо «сервер недоступен» на любую беду */
  const [failure, setFailure] = useState<{ reason?: string }>({});
  const retryAtRef = useRef(0);
  /** на момент эффекта `labels` — снапшот рендера: «уже есть свои имена» смотрим через ref */
  const labelsRef = useRef(labels);
  labelsRef.current = labels;

  const serverRevRef = useRef(serverInitial?.rev ?? 0);
  const serverPayloadRef = useRef<string | null>(serverInitial ? JSON.stringify(serverInitial.payload) : null);
  /** зеркало серверной базы в состоянии: чип обязан перерисовываться после успешного PUT */
  const [serverBasisJson, setServerBasisJson] = useState<string | null>(serverPayloadRef.current);
  const setServerBasis = useCallback((v: string | null) => {
    serverPayloadRef.current = v;
    setServerBasisJson(v);
  }, []);
  const conflictRef = useRef<{ rev: number; payload: unknown } | null>(null);
  const inFlightRef = useRef<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  const latestJsonRef = useRef<string | null>(null);
  /** номер контекста вида: ответ PUT после reseed относится к другой промоакции */
  const epochRef = useRef(0);

  const pushSave = useCallback(function push(json: string): void {
    if (inFlightRef.current !== null) {
      pendingRef.current = json;
      return;
    }
    inFlightRef.current = json;
    const epoch = epochRef.current;
    setSaveState('saving');
    void (async () => {
      const outcome = await saveLayout(OVERVIEW_LAYOUT_SCOPE, JSON.parse(json), serverRevRef.current);
      if (epochRef.current !== epoch) {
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
        // «Записать мой» = повтор поверх актуального серверного rev (§7 conflict)
        serverRevRef.current = outcome.rev;
        setFailure({});
        setSaveState('conflict');
      } else {
        setFailure({ reason: outcome.reason ?? 'Сервер отклонил сохранение имён блоков' });
        setSaveState('error');
      }
      inFlightRef.current = null;
      // D4/FR-9: после успеха догоняем очередь или правку, случившуюся во время полёта
      const next = pendingRef.current ?? (latestJsonRef.current !== json ? latestJsonRef.current : null);
      pendingRef.current = null;
      if (outcome.kind === 'saved' && next !== null && next !== serverPayloadRef.current) push(next);
    })();
  }, [setServerBasis]);

  // Посев: поднимаем глобальные имена (сервер, иначе кэш). Без этого первый же PUT затёр бы уже
  // записанный глобальный словарь пустым, а без серверной записи оператор потерял бы знакомые имена.
  useEffect(() => {
    if (!pushServer && !persistLocal) return;
    if (Object.keys(labelsRef.current).length > 0) return;
    let base: OverviewLabels = initial?.payload.labels ?? {};
    if (!initial) {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        const parsed = raw ? overviewLayoutSchema.safeParse(JSON.parse(raw)) : null;
        if (parsed?.success) base = parsed.data.labels;
      } catch {
        /* битый кэш — имена остаются пустыми */
      }
    }
    if (Object.keys(base).length > 0) seedLabels(base);
  }, [pushServer, persistLocal, initial, seedLabels]);

  // localStorage-кэш: та же роль, что у разделов экранов; там, где вид промоакции не местный, его не трогаем
  useEffect(() => {
    if (!persistLocal) return;
    try {
      if (Object.keys(labels).length === 0) window.localStorage.removeItem(STORAGE_KEY);
      else window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1 as const, labels }));
    } catch {
      /* приватный режим или переполнение — имена просто не сохранятся локально */
    }
  }, [persistLocal, labels]);

  /** payload имён прямо сейчас: ref живёт на каждый рендер — нужен и «Повторить», и догону очереди (FR-9) */
  const currentJson = useMemo(() => JSON.stringify({ v: 1 as const, labels } satisfies OverviewLayoutPayload), [labels]);
  latestJsonRef.current = currentJson;

  // Любая правка имён — после дебаунса на сервер; пустой сервер + пустые имена: строку не создаём
  useEffect(() => {
    if (!pushServer) return;
    const json = currentJson;
    if (json === serverPayloadRef.current) return;
    if (serverPayloadRef.current === null && Object.keys(labels).length === 0) return;
    const timer = setTimeout(() => pushSave(json), SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [pushServer, currentJson, labels, pushSave]);

  // Reseed контекста вида: перебазировали refs на новую строку, полутку и конфликт сбросили.
  // Основание — смена идентификаторов ИЛИ reseed-токена (Д-9): очередь и отказы обнуляются целиком.
  const lastSeedRef = useRef<{ initial: InitialLayout<OverviewLayoutPayload> | null; server: InitialLayout<OverviewLayoutPayload> | null }>({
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
    setServerBasis(serverInitial ? JSON.stringify(serverInitial.payload) : null);
  }, [initial, serverInitial, opts.reseedToken, setServerBasis]);

  /**
   * Несогласованность имён для чипа (§5.4): ориентир — снимок, с которым открыли («своя строка →
   * глобальный»); база сервера, обновляемая ответом PUT, сравнивается только там, где PUT есть.
   */
  const dirtyCount = useMemo(() => {
    if (!pushServer) return countMapDiff(labels, initial?.payload.labels ?? {});
    let base: Record<string, string> = {};
    if (serverBasisJson !== null) {
      const parsed = overviewLayoutSchema.safeParse(safeJson(serverBasisJson));
      if (parsed.success) base = parsed.data.labels;
    }
    return countMapDiff(labels, base);
  }, [pushServer, labels, initial, serverBasisJson]);

  /** Повтор после сбоя: актуальный diff (FR-9), не чаще 1 запроса в 2 с (NFR-2). */
  const retrySave = useCallback((force = false) => {
    const json = latestJsonRef.current;
    if (json === null || json === serverPayloadRef.current) return;
    const now = Date.now();
    if (!force && now < retryAtRef.current) return;
    retryAtRef.current = now + RETRY_MIN_MS;
    pushSave(json);
  }, [pushSave]);

  /** После 409: берём серверный словарь целиком. */
  const acceptServer = useCallback(() => {
    const conflict = conflictRef.current;
    if (!conflict) return;
    conflictRef.current = null;
    const parsed = conflict.payload === null ? null : overviewLayoutSchema.safeParse(conflict.payload);
    const ok = parsed?.success ? parsed.data : null;
    serverRevRef.current = ok ? conflict.rev : 0;
    setServerBasis(ok ? JSON.stringify(ok) : null);
    setFailure({});
    seedLabels(ok ? ok.labels : {});
    setSaveState('idle');
  }, [seedLabels, setServerBasis]);

  return { saveState, failure, dirty: dirtyCount > 0, dirtyCount, retrySave, acceptServer };
}

/** Разбор строки-зеркала без throw: битое значение читаем как «базы нет». */
function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
