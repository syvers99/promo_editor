'use client';

import { useEffect, useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { parseImport } from '@/lib/promoEditor/jsonImport';
import type { JsonObject } from '@/lib/promoEditor/types';
import { useFocusTrap } from './useFocusTrap';

type Props = {
  onClose: () => void;
  /** замену непустого документа подтверждает вызывающий; возвращает текст ошибки или null при успехе;
   *  промис — когда нужно подтверждение по несохранённому виду (FR-13) */
  onImport: (doc: JsonObject, nodes: number) => string | null | Promise<string | null>;
};

/**
 * Импорт JSON в конструктор (ТЗ §9.1): файл .json или вставка текстом, предпросмотр
 * «N разделов · M узлов»; типы узлов определяются из значений, мета — пустая (решение 4 ТЗ).
 */
export default function ImportJsonModal({ onClose, onImport }: Props) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ doc: JsonObject; nodes: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const trapRef = useFocusTrap<HTMLDivElement>();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const analyze = (raw: string) => {
    setText(raw);
    setError('');
    setPreview(null);
    if (!raw.trim()) return;
    const r = parseImport(raw);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setPreview({ doc: r.doc, nodes: r.nodes });
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => analyze(String(reader.result ?? ''));
    reader.onerror = () => setError('Не удалось прочитать файл');
    reader.readAsText(file);
  };

  const submit = async () => {
    if (!preview) {
      setError('Сначала загрузите корректный JSON');
      return;
    }
    setError('');
    const err = await onImport(preview.doc, preview.nodes);
    if (err) setError(err);
  };

  return (
    <div className="pe-modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={trapRef}
        className="pe-modal pe-modal-wide animate-scale-in"
        role="dialog"
        aria-modal="true"
        aria-label="Импорт JSON"
        onKeyDown={(e) => {
          if (e.key === 'Escape') e.stopPropagation();
        }}
      >
        <div className="mb-1 flex items-center justify-between">
          <h2 className="pe-scr-title !text-lg">Импорт JSON</h2>
          <button type="button" className="pe-tbtn" onClick={onClose} aria-label="Закрыть">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="pe-meta mb-3">
          Файл .json или текст: корнем обязан быть объект. Текущий документ будет заменён, типы узлов
          определятся по значениям.
        </p>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button type="button" className="pe-mini-btn" onClick={() => fileRef.current?.click()}>
            <Upload className="h-3.5 w-3.5" />
            Выбрать файл
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
          {preview && (
            <span className="pe-badge pe-badge-obj">
              {Object.keys(preview.doc).length} разделов · {preview.nodes} узлов
            </span>
          )}
        </div>

        <textarea
          ref={inputRef}
          className={`pe-ctl pe-ctl-area pe-ctl-mono ${error ? 'pe-ctl-bad' : ''}`}
          rows={10}
          spellCheck={false}
          placeholder='{"раздел": { "поле": "значение" }}'
          value={text}
          onChange={(e) => analyze(e.target.value)}
        />
        {error && <p className="pe-issue">{error}</p>}

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="pe-mini-btn" onClick={onClose}>
            Отмена
          </button>
          <button type="button" className="pe-primary-btn" disabled={!preview} onClick={submit}>
            Импортировать
          </button>
        </div>
      </div>
    </div>
  );
}
