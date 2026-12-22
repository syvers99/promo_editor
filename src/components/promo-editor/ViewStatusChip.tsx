'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, Check, Info, Loader2, ListX, X } from 'lucide-react';
import { viewPillView, type ViewChipModel } from '@/lib/promoEditor/viewStatus';

type Props = {
  model: ViewChipModel;
  /** клик по «dirty»: edit — «Сохранить вид» сразу, create — фокус на главное сохранение (§5.4) */
  onDirtyClick: () => void;
  /** «Повторить» по всем источникам в отказе: актуальный diff каждого (FR-9) */
  onRetry: () => void;
  /** «Показать серверный» / «Взять актуальный» после 409 глобального scope */
  onAcceptServer: () => void;
  /** «Записать мой»: повтор поверх актуального серверного rev без авторазрешающей перезаписи (§7) */
  onOverwrite: () => void;
  /** модалка со списком проблемных путей (квота или `fields` из 400 — FR-10/FR-11) */
  onOpenIssues: () => void;
  hasIssues: boolean;
};

/** тон пилюли → класс цвета; тот же набор оттенков, что был у чипа (§5.4) */
const TONE_CLASS: Record<string, string> = {
  clean: 'pe-view-chip-clean',
  saved: 'pe-view-chip-ok',
  dirty: 'pe-view-chip-dirty',
  error: 'pe-view-chip-error',
  quota: 'pe-view-chip-error',
  warn: 'pe-view-chip-warn',
  saving: '',
};

/**
 * Пилюля состояния настроек вида в шапке (§2.1, §2.4, Д-8): одна на все четыре источника (экраны
 * документов, «Параметры промоакции», «Название акции», имена блоков «Обзора») и работающая без
 * серверной записи — в edit-режиме правка вида видна до кнопки сохранения промоакции, а вне
 * промоакции показывать «сохранение» было бы враньём (§2.4, §7 №2). Отдельно от пилюли документа:
 * слои правок разные (§5.1), и «сохранено» у них подтверждается разными ответами.
 *
 * Тексты — дословно §2.4, причина отказа в пилюлю не попадает: у неё `max-width` и `truncate`, а
 * целиком она в плашке над формой (§2.3) и в поп-овере «Сеанс» (§2.5). На 1024–1279 px текст
 * сворачивается в точку со счётчиком (§2.6), полный текст остаётся в `title` и `aria-label` (§6).
 * `saving`/`saved` живут 3 с, `error`/`quota`/`conflict`/`dirty` — пока состояние не изменится.
 */
export default function ViewStatusChip({ model, onDirtyClick, onRetry, onAcceptServer, onOverwrite, onOpenIssues, hasIssues }: Props) {
  // переход saving/saved показываем 3 с и возвращаемся к актуальной картине (§5.4)
  const [transient, setTransient] = useState<{ kind: 'saving' | 'saved'; time?: string } | null>(null);
  useEffect(() => {
    if (model.kind !== 'saving' && model.kind !== 'saved') {
      setTransient(null);
      return;
    }
    setTransient({ kind: model.kind, time: model.kind === 'saved' ? new Date().toLocaleTimeString('ru-RU', { hour12: false }) : undefined });
    const t = setTimeout(() => setTransient(null), 3000);
    return () => clearTimeout(t);
  }, [model.kind]);
  // вспышка «сохраняем/сохранено» сильнее актуальной модели ровно свои 3 с: иначе сохранённый вид
  // возвращался бы к «правкам нет» в тот же кадр, и оператор не успевал бы увидеть подтверждение
  const shown: ViewChipModel = transient && transient.kind !== model.kind ? { ...model, kind: transient.kind } : model;
  const pill = viewPillView(shown, transient?.kind === 'saved' ? transient.time ?? null : null);

  const actions: React.ReactNode[] = [];
  if (shown.kind === 'error')
    actions.push(
      <button key="retry" type="button" className="pe-mini-btn" onClick={onRetry} title="Повторить сохранение с актуальными правками">
        Повторить
      </button>,
    );
  if (shown.kind === 'conflict') {
    actions.push(
      <button key="accept" type="button" className="pe-mini-btn" onClick={onAcceptServer} title="Применить вид с сервера">
        Показать её
      </button>,
      <button key="force" type="button" className="pe-mini-btn" onClick={onOverwrite} title="Записать мой вид поверх серверного">
        Перезаписать своей
      </button>,
    );
  }
  if (hasIssues)
    actions.push(
      <button key="issues" type="button" className="pe-mini-btn" onClick={onOpenIssues} title="Список проблемных записей вида">
        Список
      </button>,
    );

  const icon =
    pill.tone === 'saving' ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> :
    pill.tone === 'saved' ? <Check className="h-3.5 w-3.5 shrink-0" /> :
    pill.tone === 'error' || pill.tone === 'quota' ? <AlertCircle className="h-3.5 w-3.5 shrink-0" /> :
    pill.tone === 'warn' ? <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> :
    shown.kind === 'local' ? <Info className="h-3.5 w-3.5 shrink-0" /> :
    null;

  const aria = `Состояние настроек вида: ${pill.full}`;
  const cls = `pe-view-chip pe-status-pill ${TONE_CLASS[pill.tone] ?? ''}`;
  const label = (
    <>
      {icon}
      {/* §2.6: на 1024–1279 текст уступает место точке со счётчиком; когда считать нечего (чистый вид,
          локальный режим) точка бессмысленна и текст остаётся на любой ширине */}
      <span className={pill.dot === null ? 'pe-status-text' : 'hidden xl:inline pe-status-text'}>{pill.text}</span>
      {pill.dot !== null ? (
        <span className="pe-status-dot" aria-hidden="true">
          ● {pill.dot}
        </span>
      ) : null}
      {actions}
    </>
  );

  return (
    <>
      {shown.kind === 'dirty' ? (
        <button type="button" className={`${cls} pe-status-click`} onClick={onDirtyClick} title={pill.full} aria-label={aria}>
          {label}
        </button>
      ) : (
        <span className={cls} role="status" title={pill.full} aria-label={aria}>
          {label}
        </span>
      )}
      {/* сообщения о сохранении вида — в polite-зону рядом с чипом (§5.6); текст меняется сам при смене состояния */}
      <span className="pe-sr-live" aria-live="polite">{viewPillView(model).full}</span>
    </>
  );
}

type IssuesProps = {
  title: string;
  rows: Array<{ path: string; reason: string }>;
  onClose: () => void;
};

/**
 * Модалка «Нет места в настройках вида» / «Отклонено сервером» (§5.4, FR-10/FR-11):
 * каждая проблемная запись — путь формы `screens.<id>.labels.<путь>` и причина.
 */
export function ViewIssuesModal({ title, rows, onClose }: IssuesProps) {
  return (
    <div className="pe-modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pe-modal pe-modal-wide animate-scale-in" role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="pe-scr-title !text-lg">
            <ListX className="mr-1.5 inline h-4 w-4" />
            {title}
          </h2>
          <button type="button" className="pe-tbtn" onClick={onClose} aria-label="Закрыть">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="pe-meta mb-3 text-sm">
          Всего записей с проблемами: {rows.length}. Правки остаются в редакторе — исправьте перечисленное и сохраните снова.
        </p>
        <ul className="pe-view-issues">
          {rows.map((row) => (
            <li key={`${row.path}`} className="pe-view-issue">
              <code>{row.path}</code>
              <span>{row.reason}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex justify-end">
          <button type="button" className="pe-primary-btn" onClick={onClose}>
            Понятно
          </button>
        </div>
      </div>
    </div>
  );
}
