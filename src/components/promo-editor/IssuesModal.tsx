'use client';

import { AlertTriangle, X } from 'lucide-react';
import { pathText } from '@/lib/promoEditor/docModel';
import type { JsonPath } from '@/lib/promoEditor/types';
import { useFocusTrap } from './useFocusTrap';

type Props = {
  issues: { path: JsonPath; text: string }[];
  onClose: () => void;
  onJump: (path: JsonPath) => void;
};

/** Модалка «Замечания»: список полей с подсвеченными эвриками fieldIssue и переходом к полю. */
export default function IssuesModal({ issues, onClose, onJump }: Props) {
  const trapRef = useFocusTrap<HTMLDivElement>();

  return (
    <div className="pe-modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={trapRef} className="pe-modal pe-modal-wide animate-scale-in" role="dialog" aria-modal="true" aria-label="Замечания">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="pe-scr-title !text-lg">Замечания · {issues.length}</h2>
          <button type="button" className="pe-tbtn" onClick={onClose} aria-label="Закрыть">
            <X className="h-4 w-4" />
          </button>
        </div>
        {issues.length === 0 ? (
          <p className="pe-meta py-4">Замечаний нет 🎉</p>
        ) : (
          <ul className="pe-chglist">
            {issues.map((it) => (
              <li key={pathText(it.path)} className="pe-chgrow">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--pe-error)]" aria-hidden />
                <span className="pe-chgpath" title={pathText(it.path)}>
                  {pathText(it.path)}
                </span>
                <span className="min-w-0 flex-1 text-[var(--pe-error)]">{it.text}</span>
                <button type="button" className="pe-mini-btn" onClick={() => onJump(it.path)}>
                  перейти
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
