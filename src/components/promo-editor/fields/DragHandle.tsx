'use client';

import { type KeyboardEvent } from 'react';
import { GripVertical } from 'lucide-react';
import type { JsonPath } from '@/lib/promoEditor/types';
import { useOrderMode, useScreenViews } from './contexts';
import { useGrip } from './dragContext';

type Props = {
  path: JsonPath;
  /** клавиатурная перестановка: dir −1 — вверх, +1 — вниз; без неё грип только для drag */
  onMove?: (dir: -1 | 1) => void;
};

/**
 * Ручка перетаскивания: пока указатель нажат на ней, блоку ставится `draggable`
 * (как `pendingEl` в прототипе), поэтому drag не мешает тексту и полям ввода.
 * `<button>` + Alt+↑/↓ — перестановка доступна и с клавиатуры (те же reorder-экшены).
 *
 * В режиме «Порядок: интерфейс» грип вооружается только там, где порядок детей — настройка вида (Д-15):
 * у элемента массива (данные, Д-11) и на верхнем уровне экрана grip отдаёт подсказку про режим JSON
 * и не начинает перетаскивание — иначе «интерфейс» правил бы `settings` (AC-20). Клавиатурная
 * перестановка блокируется тем же условием, чтобы правило нельзя было обойти с клавиатуры.
 */
export default function DragHandle({ path, onMove }: Props) {
  const grip = useGrip(path);
  const view = useScreenViews();
  const mode = useOrderMode();
  const parent = path.slice(0, -1);
  const locked = mode === 'ui' && view !== null && !view.canOrderChildren(parent);

  const tip = locked
    ? view?.parentKind(parent) === 'array'
      ? 'Порядок элементов массива — это данные. Включите режим JSON'
      : 'Здесь порядок задают только ключи JSON. Включите режим JSON'
    : onMove
      ? 'Перетащите или Alt+↑/↓ — изменить порядок'
      : 'Перетащите, чтобы изменить порядок';

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (locked || !onMove || !e.altKey) return;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      onMove(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      onMove(1);
    }
  };

  const block = (e: { preventDefault(): void; stopPropagation(): void }) => {
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <button
      type="button"
      className={locked ? 'pe-grip pe-grip-locked' : 'pe-grip'}
      title={tip}
      aria-label={locked ? tip : onMove ? 'Порядок: перетащить мышью или Alt+стрелки с клавиатуры' : undefined}
      aria-disabled={locked || undefined}
      {...(locked
        ? { onPointerDown: block, onPointerUp: block, onClick: block, onDoubleClick: block }
        : grip)}
      onKeyDown={onKeyDown}
    >
      <GripVertical className="h-3.5 w-3.5" />
    </button>
  );
}
