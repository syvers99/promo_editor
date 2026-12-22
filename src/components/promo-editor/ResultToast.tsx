'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, X, XCircle } from 'lucide-react';
import type { SaveResult } from './SaveScreen';

/**
 * Inline-тост под шапкой: результат сохранения живёт в состоянии `result`
 * (он нужен и экрану Save), а видимость тоста — локальная: успех гаснет сам
 * через 5 c, при правках `result` обнуляется родителем и тост исчезает сразу.
 */
export default function ResultToast({ result }: { result: SaveResult }) {
  const [visible, setVisible] = useState(true);

  // новый результат (в т.ч. повторное сохранение) показывает тост заново
  useEffect(() => setVisible(true), [result]);
  useEffect(() => {
    if (!visible || result?.kind !== 'success') return;
    const t = setTimeout(() => setVisible(false), 5000);
    return () => clearTimeout(t);
  }, [visible, result]);

  if (!result || !visible) return null;
  const ok = result.kind === 'success';
  return (
    <div className={`pe-toast ${ok ? 'pe-toast-ok' : 'pe-toast-err'}`} role={ok ? 'status' : 'alert'}>
      {ok ? <CheckCircle2 className="h-5 w-5 shrink-0" /> : <XCircle className="h-5 w-5 shrink-0" />}
      <span className="min-w-0 flex-1 py-0.5">
        {ok ? `Сохранено · id=${result.promotion.id}` : result.message}
      </span>
      <button type="button" className="pe-tbtn" onClick={() => setVisible(false)} aria-label="Закрыть уведомление">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
