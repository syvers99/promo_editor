'use client';

import { createContext, useContext, type DragEvent, type MouseEvent } from 'react';
import { pathText } from '@/lib/promoEditor/docModel';
import type { JsonPath } from '@/lib/promoEditor/types';
import { useOrderMode, useScreenViews } from './contexts';

export type DropSide = 'before' | 'after';

/** Строка-цель и конкретный ключ, относительно которого вставляем перетаскиваемый блок. */
export type DropTarget = { path: JsonPath; side: DropSide; anchor: string | number };

/**
 * Механика перетаскивания блоков (порт drag-reorder из прототипа):
 * drag разрешён только тому блоку, на грип которого опущен указатель (`armed`),
 * цель дропа — сосед из того же родителя, подсветка — до/после неё.
 */
export type DragApi = {
  armed: string | null;
  dragging: string | null;
  mark: string | null;
  markSide: DropSide | null;
  arm(path: JsonPath): void;
  disarm(): void;
  /** keys — ключи строки: для «сборного» экрана переносится сразу несколько ключей */
  start(path: JsonPath, e: DragEvent, keys?: string[]): void;
  over(path: JsonPath, parent: JsonPath, e: DragEvent, keys?: string[]): void;
  drop(): void;
  end(): void;
  markOf(path: JsonPath): DropSide | null;
  /** 140 мс после дропа клик игнорируем, иначе он развернёт блок или уведёт на карточку */
  clickBlocked(): boolean;
};

const IDLE: DragApi = {
  armed: null,
  dragging: null,
  mark: null,
  markSide: null,
  arm: () => undefined,
  disarm: () => undefined,
  start: () => undefined,
  over: () => undefined,
  drop: () => undefined,
  end: () => undefined,
  markOf: () => null,
  clickBlocked: () => false,
};

export const DragContext = createContext<DragApi>(IDLE);

export function useDrag(): DragApi {
  return useContext(DragContext);
}

export const DRAG_CLASS = 'pe-dragging';
export const DROP_CLASS = { before: 'pe-drop-before', after: 'pe-drop-after' } as const;
/**
 * Тот же маркер дропа в режиме «Порядок: интерфейс» (Д-15, §5.2): пунктир вместо сплошной линии
 * и чип `вид` на перетаскиваемом блоке — по ним видно, что правится порядок отображения, а не JSON.
 */
export const DROP_VIEW_CLASS = { before: 'pe-drop-view-before', after: 'pe-drop-view-after' } as const;
export const DRAG_VIEW_CLASS = 'pe-dragging-view';

/** Склеивает классы без пустых фрагментов и лишних пробелов. */
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

/**
 * Обработчики точки захвата: пока указатель нажат на элементе, блок получает
 * `draggable` (см. `useDraggable`), поэтому drag не мешает тексту и полям ввода.
 */
export function useGrip(path: JsonPath) {
  const drag = useDrag();

  const stop = (e: MouseEvent | DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  return {
    onPointerDown: () => drag.arm(path),
    onPointerUp: () => drag.disarm(),
    onClick: stop,
    onDoubleClick: stop,
  };
}

/** Пропсы хоста перетаскивания: разложить по корневому элементу блока. */
export function useDraggable(path: JsonPath, parent: JsonPath, keys?: string[]) {
  const drag = useDrag();
  const view = useScreenViews();
  const mode = useOrderMode();
  // «интерфейс» + порядок детей этого узла есть в виде → дроп перекрашивается в правку вида (§5.2)
  const byView = mode === 'ui' && (view?.canOrderChildren(parent) ?? false);
  const key = pathText(path);
  const side = drag.markOf(path);
  const classes = [
    drag.dragging === key ? (byView ? `${DRAG_CLASS} ${DRAG_VIEW_CLASS}` : DRAG_CLASS) : '',
    side ? (byView ? DROP_VIEW_CLASS[side] : DROP_CLASS[side]) : '',
  ].filter(Boolean).join(' ');

  return {
    className: classes,
    props: {
      draggable: drag.armed === key,
      onDragStart: (e: DragEvent) => {
        // dragstart дочернего блока всплывает к родителю-хосту: без стража старт
        // перетаскивания перехватывался родителем и вложенные поля не переставлялись
        if (e.target !== e.currentTarget) return;
        drag.start(path, e, keys);
      },
      onDragOver: (e: DragEvent) => drag.over(path, parent, e, keys),
      onDrop: (e: DragEvent) => {
        if (drag.dragging === null) return;
        e.preventDefault();
        e.stopPropagation();
        drag.drop();
      },
      onDragEnd: () => drag.end(),
      onClickCapture: (e: MouseEvent) => {
        if (!drag.clickBlocked()) return;
        e.preventDefault();
        e.stopPropagation();
      },
    },
  };
}
