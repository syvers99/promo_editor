'use client';

import { useState } from 'react';
import { Check, Copy, Download, X } from 'lucide-react';
import { fileNameFor, tabLabelFor } from '@/lib/promoEditor/jsonSlices';
import type { JsonPanelMode } from './state';
import JsonView from './JsonView';

type Props = {
  mode: JsonPanelMode;
  /** что показывать среди вкладок режимов (зависит от экрана) */
  modes: JsonPanelMode[];
  text: string;
  title: string;
  /** подпись пути: какой фрагмент документа сейчас перед вами */
  path: string;
  /** режим «с нуля»: документ скачивается как document.json, а не settings.json */
  blank?: boolean;
  onMode: (mode: JsonPanelMode) => void;
  onClose: () => void;
};

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

export default function JsonPanel({ mode, modes, text, title, path, blank = false, onMode, onClose }: Props) {
  const [copied, setCopied] = useState(false);

  const download = () => {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileNameFor(mode, blank);
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="pe-scrim" onClick={onClose} aria-hidden="true" />
      <aside className="pe-drawer" aria-label={title}>
        <header className="pe-drawer-head">
          <div className="flex flex-wrap gap-2" role="tablist">
            {modes.map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={m === mode}
                className={`pe-tab ${m === mode ? 'pe-tab-on' : ''}`}
                onClick={() => onMode(m)}
              >
                {tabLabelFor(m)}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="pe-mini-btn"
              onClick={async () => {
                await copyText(text);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Скопировано' : 'Копировать'}
            </button>
            <button type="button" className="pe-mini-btn" onClick={download}>
              <Download className="h-3.5 w-3.5" />
              Скачать
            </button>
            <button type="button" className="pe-tbtn" onClick={onClose} aria-label="Закрыть панель">
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="pe-drawer-path">
            {title} · {path}
          </p>
        </header>
        <div className="pe-drawer-body">
          <JsonView text={text} />
        </div>
      </aside>
    </>
  );
}
