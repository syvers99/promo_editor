'use client';

import { CornerUpLeft, RotateCcw, X } from 'lucide-react';
import { getByPath, parsePathText } from '@/lib/promoEditor/docModel';
import type { JsonObject, JsonPath } from '@/lib/promoEditor/types';
import { useFocusTrap } from './useFocusTrap';

type Props = {
  baseline: JsonObject;
  doc: JsonObject;
  changed: ReadonlySet<string>;
  onClose: () => void;
  onJump: (path: JsonPath) => void;
  onRevert: (path: JsonPath) => void;
  onResetAll: () => void;
};

function showVal(v: unknown): string {
  if (v === undefined) return '∅ нет';
  const s = JSON.stringify(v);
  return s.length > 46 ? s.slice(0, 46) + '…' : s;
}

/** Модалка «Изменения» — порт chgOvl/renderChanges: отличия от baseline, переход и возврат. */
export default function ChangesModal({ baseline, doc, changed, onClose, onJump, onRevert, onResetAll }: Props) {
  const rows = [...changed].sort();
  const trapRef = useFocusTrap<HTMLDivElement>();

  return (
    <div className="pe-modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={trapRef} className="pe-modal pe-modal-wide animate-scale-in" role="dialog" aria-modal="true" aria-label="Изменения">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="pe-scr-title !text-lg">Изменения · {rows.length}</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="pe-mini-btn"
              disabled={!rows.length}
              onClick={() => {
                // опасное действие — как «Удалить»: без подтверждения не срабатывает
                if (window.confirm(`Сбросить все правки? Документ вернётся к исходному состоянию (${rows.length} изм.).`)) {
                  onResetAll();
                }
              }}
              title="Вернуть документ к исходному состоянию"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Сбросить все
            </button>
            <button type="button" className="pe-tbtn" onClick={onClose} aria-label="Закрыть">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        {rows.length === 0 ? (
          <p className="pe-meta py-4">Отличий от исходного JSON нет 🎉</p>
        ) : (
          <ul className="pe-chglist">
            {rows.map((ps) => {
              const p = parsePathText(ps);
              return (
                <li key={ps} className="pe-chgrow">
                  <span className="pe-chgpath" title={ps}>
                    {ps}
                  </span>
                  <span className="pe-chgvals">
                    <span className="pe-chg-was">{showVal(getByPath(baseline, p))}</span> →{' '}
                    <span className="pe-chg-now">{showVal(getByPath(doc, p))}</span>
                  </span>
                  <span className="flex gap-1">
                    <button type="button" className="pe-mini-btn" onClick={() => onJump(p)}>
                      перейти
                    </button>
                    <button type="button" className="pe-mini-btn" onClick={() => onRevert(p)}>
                      <CornerUpLeft className="h-3.5 w-3.5" />
                      вернуть
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
