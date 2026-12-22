'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

type Props = {
  /** снимок уведомления: новое сообщение (новая ссылка/значение) показывает тост заново */
  notice: { text: string; action?: string } | null;
  /** действие «Отменить»: возврат того, о чём сказано в тексте (FR-12, §5.2) */
  onAction?: () => void;
  /** тост с действием ждёт решения оператора и не гаснет сам; обычный — `ttlMs` */
  ttlMs?: number;
};

/**
 * Тост с возможным действием «Отменить» — общий для чистки осиротевших записей вида (FR-12)
 * и переключения режима порядка (§5.2). Живёт под шапкой рядом с `ResultToast`, в той же механике
 * видимости: показывающее родитель состояние само решает, когда уведомление снято.
 */
export default function ActionToast({ notice, onAction, ttlMs = 6000 }: Props) {
  const [visible, setVisible] = useState(true);

  useEffect(() => setVisible(true), [notice]);
  useEffect(() => {
    if (!visible || !notice || notice.action) return;
    const t = setTimeout(() => setVisible(false), ttlMs);
    return () => clearTimeout(t);
  }, [visible, notice, ttlMs]);

  if (!notice || !visible) return null;
  return (
    <div className="pe-toast pe-toast-info" role="status">
      <span className="min-w-0 flex-1 py-0.5">{notice.text}</span>
      {notice.action && onAction && (
        <button
          type="button"
          className="pe-mini-btn"
          onClick={() => {
            onAction();
            setVisible(false);
          }}
        >
          {notice.action}
        </button>
      )}
      <button type="button" className="pe-tbtn" onClick={() => setVisible(false)} aria-label="Закрыть уведомление">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
