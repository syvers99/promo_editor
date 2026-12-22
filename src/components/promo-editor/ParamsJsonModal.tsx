'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Upload, X } from 'lucide-react';
import { parseAndValidateParamsJson } from '@/lib/promoEditor/paramsImport';
import type { PromoParams } from '@/lib/promoEditor/types';
import { useFocusTrap } from './useFocusTrap';

type Props = {
  open: boolean;
  onClose: () => void;
  onImport: (params: PromoParams) => void;
};

export default function ParamsJsonModal({ open, onClose, onImport }: Props) {
  const trapRef = useFocusTrap<HTMLDivElement>();
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [rawText, setRawText] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRawText('');
    setError(null);
    const timer = window.setTimeout(() => areaRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  if (!open) return null;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setRawText(content);
      setError(null);
    } catch {
      setError('Не удалось прочитать выбранный файл.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = () => {
    const res = parseAndValidateParamsJson(rawText);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onImport(res.params);
  };

  return (
    <div
      className="pe-params-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={trapRef}
        className="pe-params-modal animate-scale-in"
        role="dialog"
        aria-modal="true"
        aria-label="Импорт параметров из JSON"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="pe-params-modal-head">
          <div>
            <h2 className="pe-scr-title !text-base">Импорт параметров из JSON</h2>
            <p className="pe-meta mt-0.5">
              Вставьте JSON-объект или загрузите файл `.json`. Отсутствующие поля будут сброшены.
            </p>
          </div>
          <button
            type="button"
            className="pe-mini-btn !px-2"
            aria-label="Закрыть"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="pe-params-modal-body">
          <div className="mb-3 flex items-center justify-between gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => void handleFileChange(e)}
            />
            <button
              type="button"
              className="pe-mini-btn inline-flex items-center gap-1.5"
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Загрузить из файла (.json)</span>
            </button>
          </div>

          <textarea
            ref={areaRef}
            className="pe-params-json-area"
            placeholder={'{\n  "type": "CASHBACK",\n  "name": "Весенняя акция",\n  "active": true,\n  "priority": 10\n}'}
            spellCheck={false}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              if (error) setError(null);
            }}
          />

          {error && (
            <p className="pe-params-field-err mt-2" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="pe-params-modal-foot">
          <button type="button" className="pe-mini-btn" onClick={onClose}>
            Отмена
          </button>
          <button type="button" className="pe-primary-btn" onClick={handleSubmit}>
            Импортировать
          </button>
        </div>
      </div>
    </div>
  );
}
