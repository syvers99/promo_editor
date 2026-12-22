'use client';

import { AlertTriangle } from 'lucide-react';

type Props = {
  payloadBytes: number;
  screens: number;
  issues: number;
  draftSavedAt: number | null;
  /** открыть модалку со списком замечаний (path + текст + «перейти») */
  onShowIssues?: () => void;
};

export default function StatusStats({ payloadBytes, screens, issues, draftSavedAt, onShowIssues }: Props) {
  const size =
    payloadBytes < 1024 ? `${payloadBytes} B` : `${(payloadBytes / 1024).toFixed(1)} KB`;
  return (
    <footer className="pe-status">
      <span>тело запроса: {size}</span>
      <span>экранов: {screens}</span>
      {issues > 0 &&
        (onShowIssues ? (
          <button type="button" className="pe-status-warn" onClick={onShowIssues} title="Показать список замечаний">
            <AlertTriangle className="h-3.5 w-3.5" />
            замечаний: {issues}
          </button>
        ) : (
          <span className="pe-status-warn">
            <AlertTriangle className="h-3.5 w-3.5" />
            замечаний: {issues}
          </span>
        ))}
      {draftSavedAt !== null && (
        <span>
          черновик сохранён в{' '}
          {new Date(draftSavedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </span>
      )}
    </footer>
  );
}
