'use client';

import { useState } from 'react';
import { Loader2, Trash2, X } from 'lucide-react';
import type { Promotion } from '@/types';
import { useFocusTrap } from '../promo-editor/useFocusTrap';

type Props = {
  promotion: Promotion;
  onClose: () => void;
  /** DELETE ответил 204 — строку убираем из списка */
  onDeleted: (id: number) => void;
};

/** Подтверждение удаления с именем записи: опасное действие требует явного «Удалить». */
export default function DeleteConfirm({ promotion, onClose, onDeleted }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const trapRef = useFocusTrap<HTMLDivElement>();

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/promotions/${promotion.id}`, { method: 'DELETE' });
      if (res.status === 204) {
        onDeleted(promotion.id);
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error ?? `Сервер ответил ${res.status}`);
    } catch {
      setError('Нет соединения с сервером.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pe-modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={trapRef} className="pe-modal animate-scale-in" role="dialog" aria-modal="true" aria-label="Удаление промоакции">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="pe-scr-title !text-lg">Удалить промоакцию?</h2>
          <button type="button" className="pe-tbtn" onClick={onClose} aria-label="Закрыть">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-sm text-[var(--pe-text-muted)]">
          Запись <b className="text-[var(--pe-text)]">«{promotion.name}»</b> (id={promotion.id}, type={promotion.type})
          будет удалена из таблицы promotions безвозвратно.
        </p>
        {error && <p className="pe-issue">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="pe-mini-btn" onClick={onClose} disabled={busy}>
            Отмена
          </button>
          <button type="button" className="pe-btn-danger" onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            Удалить
          </button>
        </div>
      </div>
    </div>
  );
}
