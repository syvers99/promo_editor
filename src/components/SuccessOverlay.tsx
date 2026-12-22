'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';

type Props = {
  open: boolean;
  onClose: () => void;
};

const AUTO_CLOSE_MS = 3000;

export default function SuccessOverlay({ open, onClose }: Props) {
  const [paused, setPaused] = useState(false);
  const [progressKey, setProgressKey] = useState(0);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setPaused(false);
    setProgressKey((k) => k + 1);
  }, [open]);

  useEffect(() => {
    if (!open || paused) return;
    const timer = setTimeout(onClose, AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [open, paused, onClose]);

  const handleBlur = useCallback(() => {
    const card = cardRef.current;
    const active = document.activeElement;
    if (card && active instanceof Node && !card.contains(active)) setPaused(false);
  }, []);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="animate-overlay-in absolute inset-0 bg-brand-900/70 backdrop-blur-sm"
        onClick={onClose}
      />

      <div
        ref={cardRef}
        role="status"
        aria-live="polite"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={handleBlur}
        className="animate-scale-in success-modal z-10 w-full max-w-[520px] overflow-hidden"
      >
        <span className="success-circle" style={{ left: -70, top: -60, width: 190, height: 190 }} aria-hidden="true" />
        <span className="success-circle" style={{ right: -40, bottom: -50, width: 120, height: 120 }} aria-hidden="true" />
        <span
          className="success-circle"
          style={{ right: 44, top: 40, width: 46, height: 46 }}
          aria-hidden="true"
        />

        <button type="button" onClick={onClose} aria-label="Закрыть" className="reg-close">
          <X className="h-4 w-4" />
        </button>

        <div className="relative z-10 flex flex-col items-center px-8 pb-10 pt-14 text-center sm:px-14">
          <div className="success-badge">
            <Check className="h-10 w-10 text-white" strokeWidth={2.5} aria-hidden="true" />
          </div>

          <h2 className="mt-7 text-[1.75rem] font-medium leading-tight text-black">Заявка отправлена</h2>
          <p className="mt-3 max-w-[380px] text-base text-muted-500">
            Спасибо! Мы свяжемся с вами в течение 48 часов на указанный email.
          </p>

          <div className="success-progress mt-9 w-full" aria-hidden="true">
            <div
              key={progressKey}
              className="success-progress-fill"
              onAnimationEnd={() => setPaused(true)}
            />
          </div>

          <button type="button" onClick={onClose} className="success-btn mt-8">
            Понятно
          </button>
        </div>
      </div>
    </div>
  );
}
