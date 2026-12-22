'use client';

import { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useFocusTrap } from './useFocusTrap';

type Props = {
  screenTitle?: string;
  error: string;
  onClose: () => void;
};

/**
 * Модальное окно блокировки перехода/сохранения при невалидном JSON
 * активного раскрытого экрана на «Обзоре документа» (RULE-009, AC-8).
 * Содержит единственную кнопку «Вернуться к редактированию».
 */
export default function JsonErrorModal({ screenTitle, error, onClose }: Props) {
  const trapRef = useFocusTrap<HTMLDivElement>();
  const backBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    backBtnRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div className="pe-modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={trapRef}
        className="pe-modal animate-scale-in"
        role="alertdialog"
        aria-modal="true"
        aria-label="Ошибка в JSON экрана"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="mb-2 flex items-center gap-2 text-[var(--pe-error,#e11d48)]">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <h2 className="pe-scr-title !text-lg">
            {screenTitle ? `Ошибка JSON на экране «${screenTitle}»` : 'Некорректный JSON'}
          </h2>
        </div>
        <p className="pe-meta mb-3">
          Исправьте синтаксис JSON или очистите текст экрана перед переходом или сохранением документа.
        </p>
        <div className="pe-issue mb-4 rounded-md border border-[var(--pe-error,#e11d48)]/30 bg-[var(--pe-error,#e11d48)]/10 p-2.5 text-xs font-mono">
          {error}
        </div>
        <div className="mt-4 flex justify-end">
          <button type="button" ref={backBtnRef} className="pe-primary-btn" onClick={onClose}>
            Вернуться к редактированию
          </button>
        </div>
      </div>
    </div>
  );
}
