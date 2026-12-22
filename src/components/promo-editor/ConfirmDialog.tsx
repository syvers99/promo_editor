'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { cx } from './fields/dragContext';
import { useFocusTrap } from './useFocusTrap';

export type DialogAction = {
  label: string;
  tone?: 'primary' | 'ghost' | 'danger';
  /** возврат строки = «диалог остаётся открытым», строка показывается как ошибка */
  onClick: () => void | string | null | Promise<void | string | null>;
};

type Props = {
  title: string;
  /** абзацы текста подтверждения (в т.ч. дословные формулировки §5.5) */
  lines: string[];
  actions: DialogAction[];
  onClose: () => void;
  /** метка модального окна для AT */
  label?: string;
};

/**
 * Подтверждение опасного действия с произвольным списком кнопок (§5.5: «Сохранить и выйти /
 * Выйти без сохранения / Отмена», «Сбросить вид» с категориями). Асинхронное действие держит
 * кнопки в disabled на время ожидания; возвращённая строка остаётся в диалоге как ошибка —
 * оператора нельзя выпускать из окна, когда сохранение не прошло.
 */
export default function ConfirmDialog({ title, lines, actions, onClose, label }: Props) {
  const trapRef = useFocusTrap<HTMLDivElement>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: DialogAction) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const fail = await action.onClick();
      if (typeof fail === 'string') setError(fail);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pe-modal-overlay" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div
        ref={trapRef}
        className="pe-modal animate-scale-in"
        role="dialog"
        aria-modal="true"
        aria-label={label ?? title}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !busy) onClose();
        }}
      >
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="pe-scr-title !text-lg">{title}</h2>
          <button type="button" className="pe-tbtn" onClick={onClose} disabled={busy} aria-label="Закрыть">
            <X className="h-4 w-4" />
          </button>
        </div>
        {lines.map((line) => (
          <p key={line} className="pe-meta mb-2 text-sm">
            {line}
          </p>
        ))}
        {error && (
          <p className="pe-issue mt-2" role="alert">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              disabled={busy}
              className={cx(
                action.tone === 'primary' ? 'pe-primary-btn' : action.tone === 'danger' ? 'pe-mini-btn pe-view-danger' : 'pe-mini-btn',
              )}
              onClick={() => void run(action)}
            >
              {action.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
