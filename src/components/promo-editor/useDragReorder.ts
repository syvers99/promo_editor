'use client';

import { useCallback, useMemo, useRef, useState, type Dispatch, type DragEvent } from 'react';
import { pathText } from '@/lib/promoEditor/docModel';
import type { JsonPath } from '@/lib/promoEditor/types';
import type { EditorAction } from './state';
import type { DragApi, DropSide, DropTarget } from './fields/dragContext';

/** Сколько времени после дропа игнорировать клик (в прототипе — suppressClick 140 мс). */
const CLICK_SUPPRESS_MS = 140;

/**
 * Куда уходит дроп: `true` — перестановкой распорядился владелец (настройки вида), диспатчить
 * `{t:'reorder'}` не надо (Д-15). Решение принимает вызывающий: только он знает режим и экран.
 */
export type DropRoute = (drop: { parent: JsonPath; from: string | number; to: string | number; after: boolean; keys: string[] }) => boolean;

/**
 * Состояние перетаскивания + диспатч `{ t: 'reorder' }` одним действием,
 * чтобы ⌘Z откатывал перестановку целиком.
 *
 * Режим «Порядок» (Д-15) хук не знает: на него отвечает `route` — в режиме «интерфейс» там
 * пишется порядок отображения, в режиме «JSON» остаётся прежний диспатч в документ (FR-3, FR-4).
 */
export function useDragReorder(dispatch: Dispatch<EditorAction>, route?: DropRoute): DragApi {
  const [armed, setArmed] = useState<string | null>(null);
  const [dragging, setDragging] = useState<JsonPath | null>(null);
  const [draggingKeys, setDraggingKeys] = useState<string[] | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const blockedUntil = useRef(0);
  // откуда потащили — нужно, чтобы сторона дропа бралась из направления движения
  const startY = useRef<number | null>(null);
  const routeRef = useRef(route);
  routeRef.current = route;

  const arm = useCallback((path: JsonPath) => setArmed(pathText(path)), []);
  const disarm = useCallback(() => setArmed(null), []);

  const start = useCallback((path: JsonPath, e: DragEvent, keys?: string[]) => {
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', pathText(path));
    } catch {
      /* dataTransfer иногда недоступен — на сам drag это не влияет */
    }
    startY.current = e.clientY;
    // несколько ключей — это «сборный» экран, его переносим целиком
    setDraggingKeys(keys && keys.length > 1 ? keys : null);
    setDragging(path);
  }, []);

  const over = useCallback(
    (path: JsonPath, parent: JsonPath, e: DragEvent, keys?: string[]) => {
      if (!dragging) return;
      // перестановка только внутри одного родителя; «на себя» — отмена
      if (pathText(parent) !== pathText(dragging.slice(0, -1))) return;
      if (pathText(path) === pathText(dragging)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';

      // Сторона — по направлению перетаскивания, а не по половине цели:
      // дроп соседнего блока «внутрь» своей же позиции иначе выглядел бы как «не перетаскивается».
      const rect = e.currentTarget.getBoundingClientRect();
      const downwards = startY.current === null ? e.clientY > rect.top + rect.height / 2 : e.clientY > startY.current;
      const side: DropSide = downwards ? 'after' : 'before';

      // цель вставки — край строки-цели: перед группой вставляем перед её первым ключом,
      // после группы — после последнего, иначе группа разрывается
      const last = path[path.length - 1];
      const anchor = keys?.length ? (side === 'after' ? keys[keys.length - 1] : keys[0]) : last;
      const key = pathText(path);
      setTarget((prev) => (prev && key === pathText(prev.path) && side === prev.side ? prev : { path, side, anchor }));
    },
    [dragging],
  );

  const finish = useCallback(() => {
    setDragging(null);
    setDraggingKeys(null);
    setTarget(null);
    setArmed(null);
    startY.current = null;
    blockedUntil.current = Date.now() + CLICK_SUPPRESS_MS;
  }, []);

  const drop = useCallback(() => {
    if (dragging && target) {
      const after = target.side === 'after';
      const parent = dragging.slice(0, -1);
      const from = dragging[dragging.length - 1];
      if (draggingKeys) {
        dispatch({ t: 'reorderKeys', keys: draggingKeys, to: String(target.anchor), after });
      } else if (!routeRef.current?.({ parent, from, to: target.anchor, after, keys: [String(from)] })) {
        dispatch({ t: 'reorder', parent, from, to: target.anchor, after });
      }
    }
    finish();
  }, [dispatch, dragging, draggingKeys, target, finish]);

  const markOf = useCallback(
    (path: JsonPath) => (target && pathText(target.path) === pathText(path) ? target.side : null),
    [target],
  );
  const clickBlocked = useCallback(() => Date.now() < blockedUntil.current, []);

  return useMemo<DragApi>(
    () => ({
      armed,
      dragging: dragging ? pathText(dragging) : null,
      mark: target ? pathText(target.path) : null,
      markSide: target ? target.side : null,
      arm,
      disarm,
      start,
      over,
      drop,
      end: finish,
      markOf,
      clickBlocked,
    }),
    [armed, dragging, target, arm, disarm, start, over, drop, finish, markOf, clickBlocked],
  );
}
