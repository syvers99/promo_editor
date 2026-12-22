'use client';

import { useEffect, useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { isPlainJsonObject } from '@/lib/promoEditor/documentScreens';
import { docStats } from '@/lib/promoEditor/jsonImport';
import type { JsonObject } from '@/lib/promoEditor/types';
import { useFocusTrap } from './useFocusTrap';

type Props = {
  screenLabel: string;
  /** количество несохранённых правок — для confirm */
  changedCount: number;
  /** экран уже содержит данные (не пустой) — всегда подтверждать замену (AC-9) */
  hasExistingContent?: boolean;
  /** записей вида этого экрана станет осиротевшими после замены (FR-12) — добавляется в confirm */
  viewNotice?: number;
  onClose: () => void;
  /** возвращает текст ошибки или null при успехе */
  onSubmit: (value: JsonObject) => string | null;
};

/**
 * Импорт JSON-объекта в экран (TASK-08, FR-015, AC-9): принимает строго JSON-объект `{ ... }`,
 * заменяет содержимое экрана. Массив, скаляр или null — отказ.
 */
export default function ScreenImportModal({
  screenLabel,
  changedCount,
  hasExistingContent = false,
  viewNotice = 0,
  onClose,
  onSubmit,
}: Props) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ value: JsonObject; nodes: number } | null>(null);
  const [confirming, setConfirming] = useState(false);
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
    setConfirming(false);
    if (!raw.trim()) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      setError(`Не JSON: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    if (!isPlainJsonObject(parsed)) {
      setError('Ожидается JSON-объект { ... }');
      return;
    }
    const { nodes } = docStats(parsed);
    setPreview({ value: parsed, nodes });
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => analyze(String(reader.result ?? ''));
    reader.onerror = () => setError('Не удалось прочитать файл');
    reader.readAsText(file);
  };

  const submit = () => {
    if (!preview) {
      setError('Сначала вставьте или загрузите корректный JSON-объект');
      return;
    }
    // FR-016 / AC-9: confirm при замене непустого экрана или наличии несохранённых правок
    if ((hasExistingContent || changedCount > 0) && !confirming) {
      setConfirming(true);
      return;
    }
    const err = onSubmit(preview.value);
    if (err) setError(err);
    else onClose();
  };

  const confirmText = preview
    ? `Заменить содержимое экрана «${screenLabel}» (${preview.nodes} узлов)?${
        changedCount > 0 ? ` Несохранённых правок в документе: ${changedCount}.` : ''
      }${viewNotice > 0 ? ` Настройки вида этого экрана будут очищены для удалённых узлов (${viewNotice}).` : ''}`
    : '';

  return (
    <div className="pe-modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={trapRef}
        className="pe-modal pe-modal-wide animate-scale-in"
        role="dialog"
        aria-modal="true"
        aria-label={`Импорт JSON в экран «${screenLabel}»`}
        onKeyDown={(e) => {
          if (e.key === 'Escape') e.stopPropagation();
        }}
      >
        <div className="mb-1 flex items-center justify-between">
          <h2 className="pe-scr-title !text-lg">Импорт JSON в «{screenLabel}»</h2>
          <button type="button" className="pe-tbtn" onClick={onClose} aria-label="Закрыть">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="pe-meta mb-3">
          Файл .json или вставка: принимается строго JSON-объект <code>{'{ ... }'}</code>. Текущее содержимое экрана
          будет заменено.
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
              {Object.keys(preview.value).length} ключей · {preview.nodes} узлов
            </span>
          )}
        </div>

        <textarea
          ref={inputRef}
          className={`pe-ctl pe-ctl-area pe-ctl-mono ${error ? 'pe-ctl-bad' : ''}`}
          rows={10}
          spellCheck={false}
          placeholder='{ "поле": "значение" }'
          value={text}
          onChange={(e) => analyze(e.target.value)}
        />
        {error && <p className="pe-issue">{error}</p>}

        {confirming && (
          <div className="pe-banner pe-banner-warn mt-3" role="alert">
            <p className="mb-2 text-sm">{confirmText}</p>
            <div className="flex gap-2">
              <button type="button" className="pe-mini-btn" onClick={() => setConfirming(false)}>
                Отмена
              </button>
              <button type="button" className="pe-primary-btn" onClick={submit}>
                Заменить
              </button>
            </div>
          </div>
        )}

        {!confirming && (
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className="pe-mini-btn" onClick={onClose}>
              Отмена
            </button>
            <button type="button" className="pe-primary-btn" disabled={!preview} onClick={submit}>
              Импортировать
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
