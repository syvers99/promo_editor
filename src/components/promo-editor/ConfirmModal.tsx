'use client';

import { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useFocusTrap } from './useFocusTrap';

type Props = {
  title: string;
  body: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
};

/**
 * Подтверждение опасного действия (AC5: «Все вложенные данные будут удалены. Продолжить?»).
 * Кнопки «Отмена»/«Продолжить»; закрытие кликом по оверлею = отмена.
 */
export default function ConfirmModal({ title, body, confirmLabel = 'Продолжить', onConfirm, onClose }: Props) {
  const trapRef = useFocusTrap<HTMLDivElement>();
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    okRef.current?.focus();
  }, []);

  return (
    <div className="pe-modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={trapRef}
        className="pe-modal animate-scale-in"
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(e) => {
          // Esc гасим здесь: глобальный обработчик редактора не должен закрывать другие панели
          if (e.key === 'Escape') e.stopPropagation();
        }}
      >
        <div className="mb-2 flex items-center gap-2 text-[var(--pe-error,#e11d48)]">
          <AlertTriangle className="h-5 w-5" />
          <h2 className="pe-scr-title !text-lg">{title}</h2>
        </div>
        <p className="pe-meta mb-4">{body}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="pe-mini-btn" onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            ref={okRef}
            className="pe-primary-btn pe-btn-error"
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
