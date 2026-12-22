'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Check, X } from 'lucide-react';
import { FIELD_LABEL_MAX } from '@/lib/promoEditor/layoutSchema';

type Props = {
  initial: string;
  /** name for screen readers */
  label: string;
  onCommit: (text: string) => void;
  onCancel: () => void;
};

const keep = (e: MouseEvent) => {
  e.preventDefault();
  e.stopPropagation();
};

/**
 * Инлайн-редактор подписи элемента: как переименование на «Названии акции» —
 * Enter/✓ сохраняют, Esc/✗ отменяют, blur сохраняет. Клики глушатся редактором:
 * клик внутри не должен сворачивать `<details>` группы или активировать `<label>` строки.
 */
export default function LabelEditor({ initial, label, onCommit, onCancel }: Props) {
  const [text, setText] = useState(initial);
  const input = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onCommit(text);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    }
  };

  return (
    <span className="pe-f-edit flex-1" onClick={keep}>
      <input
        ref={input}
        className="pe-f-rename"
        value={text}
        maxLength={FIELD_LABEL_MAX}
        spellCheck={false}
        aria-label={label}
        title="Enter — сохранить, Esc — отменить"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        onBlur={() => onCommit(text)}
      />
      <span className="pe-params-edit-btns">
        <button type="button" className="pe-tbtn" title="Сохранить" onMouseDown={keep} onClick={() => onCommit(text)}>
          <Check className="h-3.5 w-3.5" />
        </button>
        <button type="button" className="pe-tbtn" title="Отменить" onMouseDown={keep} onClick={onCancel}>
          <X className="h-3.5 w-3.5" />
        </button>
      </span>
    </span>
  );
}
