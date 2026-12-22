'use client';

import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AlertTriangle, Check, CheckCircle2, Eye, Layers, Loader2, Pencil, Save, Wrench, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { SCREEN_TITLE_MAX_LENGTH } from '@/lib/promoEditor/documentScreens';
import { FIELD_HINT_MAX } from '@/lib/promoEditor/layoutSchema';
import { issueChipLabel, type ScreenIssue } from '@/lib/promoEditor/screenStats';

/** Переключатель «Обычный / Конструктор» в hero (привязан к `builderScreens[screen.id]`). */
export type HeroModeToggle = {
  builder: boolean;
  onToggle: () => void;
  title?: string;
};

/** Первичные действия hero: те же колбэки, что и у кнопок глобальной шапки редактора. */
export type HeroPrimaryActions = {
  onSave: () => void;
  saving?: boolean;
  /** есть несохранённые правки */
  dirty: boolean;
  onUndo: () => void;
  canUndo: boolean;
};

/** Метрики экрана: число узлов и замечания (клик по чипу — переход к полю). */
export type HeroStats = {
  nodes: number;
  issues: ScreenIssue[];
  onJump: (path: ScreenIssue['path']) => void;
};

type Props = {
  icon: LucideIcon;
  title: string;
  /** пояснение под заголовком — обычный текст, как в hero «Обзора» */
  description?: ReactNode;
  /** исходная строка подзаголовка для инлайн-редактирования (когда description передан строкой) */
  descriptionText?: string;
  /** в режиме конструктора: правка заголовка экрана (возврат строки — текст ошибки) */
  onEditTitle?: (next: string) => string | null;
  /** в режиме конструктора: правка подзаголовка экрана (возврат строки — текст ошибки) */
  onEditDescription?: (next: string) => string | null;
  /** монотипная справочная строка внизу hero (пути, счётчики) */
  keyline?: ReactNode;
  /** переключатель режима (только для экранов документа) */
  mode?: HeroModeToggle;
  primary?: HeroPrimaryActions;
  stats?: HeroStats;
  /** кастомный блок метрик вместо стандартного `stats` (например, для ParamsScreen) */
  statsContent?: ReactNode;
  /** кнопки заголовка. В расширенном hero (mode/primary/stats) — вторичная панель действий внизу */
  children?: ReactNode;
};

const MAX_CHIPS = 6;

/** Статус настроек вида (`ViewStatusChip`), передаётся из `PromoEditor` в заглавный блок каждой страницы. */
export const ViewStatusContext = createContext<ReactNode>(null);

/**
 * Заголовок экрана редактора: hero-bg, крупная иконка, описание и keyline.
 * Без `mode`/`primary`/`stats` выглядит как прежде (Обзор, Название акции); с ними —
 * расширенный hero по прототипу: переключатель режима, «Отменить»/«Сохранить», метрики и чипы ошибок.
 */
export default function ScreenHero({
  icon: Icon,
  title,
  description,
  descriptionText,
  onEditTitle,
  onEditDescription,
  keyline,
  mode,
  primary,
  stats,
  statsContent,
  children,
}: Props) {
  const viewStatus = useContext(ViewStatusContext);
  const extended = !!(mode || primary || stats || statsContent);
  const issues = stats?.issues ?? [];
  const chips = issues.slice(0, MAX_CHIPS);

  const [editing, setEditing] = useState<'title' | 'desc' | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [editing]);

  // При переключении экрана или выходе из конструктора сбрасываем незавершённый инлайн-ввод
  useEffect(() => {
    setEditing(null);
    setError(null);
  }, [title, mode?.builder]);

  const currentDescText = descriptionText ?? (typeof description === 'string' ? description : '');
  const showDescRow = Boolean(description) || Boolean(onEditDescription);

  const startEdit = (kind: 'title' | 'desc') => {
    setError(null);
    setDraft(kind === 'title' ? title : currentDescText);
    setEditing(kind);
  };

  const cancelEdit = () => {
    setEditing(null);
    setError(null);
  };

  const commitEdit = () => {
    if (!editing) return;
    const err = editing === 'title' ? onEditTitle?.(draft) : onEditDescription?.(draft);
    if (err) {
      setError(err);
      return;
    }
    setEditing(null);
    setError(null);
  };

  const onInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelEdit();
    }
  };
  return (
    <section
      className={`pe-ov-hero hero-bg mb-5 text-white ${extended ? 'pe-hero-x' : ''}`}
      aria-label={title}
    >
      <div className="pe-hero-top">
        <div className="pe-hero-icon" aria-hidden="true">
          <Icon className="h-6 w-6" strokeWidth={2.1} />
        </div>
        <div className="pe-hero-heading">
          <div className="pe-hero-title-row">
            {editing === 'title' ? (
              <div className="pe-hero-inline-edit">
                <div className="pe-hero-inline-row">
                  <input
                    ref={inputRef}
                    type="text"
                    className="pe-hero-inline-input pe-hero-inline-input-title"
                    value={draft}
                    maxLength={SCREEN_TITLE_MAX_LENGTH}
                    aria-label="Название экрана"
                    placeholder="Название экрана"
                    onChange={(e) => {
                      setDraft(e.target.value);
                      if (error) setError(null);
                    }}
                    onKeyDown={onInputKeyDown}
                  />
                  <button
                    type="button"
                    className="pe-hero-inline-btn"
                    title="Сохранить название"
                    aria-label="Сохранить название"
                    onClick={commitEdit}
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className="pe-hero-inline-btn"
                    title="Отменить"
                    aria-label="Отменить"
                    onClick={cancelEdit}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                {error && <p className="pe-hero-inline-error" role="alert">{error}</p>}
              </div>
            ) : (
              <>
                <h1 className="pe-ov-hero-title">{title}</h1>
                {onEditTitle && (
                  <button
                    type="button"
                    className="pe-hero-desc-btn"
                    onClick={() => startEdit('title')}
                    title="Редактировать название экрана"
                    aria-label="Редактировать название экрана"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
        {extended ? (
          (mode || primary) && (
            <div className="pe-hero-primary-actions">
              {mode && (
                <button
                  type="button"
                  className={`mode-toggle-btn ${mode.builder ? 'is-constructor' : ''}`}
                  aria-pressed={mode.builder}
                  title={mode.title ?? 'Режим конструктора: честное JSON-дерево, панель свойств узла, импорт'}
                  onClick={mode.onToggle}
                >
                  {mode.builder ? <Wrench className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  <span>{mode.builder ? 'Конструктор' : 'Обычный'}</span>
                </button>
              )}
              {primary && (
                <button
                  type="button"
                  className="pe-hero-btn pe-btn-accent"
                  onClick={primary.onSave}
                  disabled={!primary.dirty || primary.saving}
                  title={primary.dirty ? undefined : 'Нет несохранённых правок'}
                >
                  {primary.saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {primary.saving ? 'Сохраняем…' : 'Сохранить'}
                </button>
              )}
            </div>
          )
        ) : (
          children && <div className="pe-hero-primary-actions">{children}</div>
        )}
      </div>
      {(showDescRow || keyline) && (
        <div>
          {showDescRow && (
            <div className="pe-hero-desc-row">
              {editing === 'desc' ? (
                <div className="pe-hero-inline-edit">
                  <div className="pe-hero-inline-row">
                    <input
                      ref={inputRef}
                      type="text"
                      className="pe-hero-inline-input pe-hero-inline-input-desc"
                      value={draft}
                      maxLength={FIELD_HINT_MAX}
                      aria-label="Подзаголовок экрана"
                      placeholder="Подзаголовок экрана (пусто — сбросить/скрыть)"
                      onChange={(e) => {
                        setDraft(e.target.value);
                        if (error) setError(null);
                      }}
                      onKeyDown={onInputKeyDown}
                    />
                    <button
                      type="button"
                      className="pe-hero-inline-btn"
                      title="Сохранить подзаголовок"
                      aria-label="Сохранить подзаголовок"
                      onClick={commitEdit}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="pe-hero-inline-btn"
                      title="Отменить"
                      aria-label="Отменить"
                      onClick={cancelEdit}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {error && <p className="pe-hero-inline-error" role="alert">{error}</p>}
                </div>
              ) : (
                <>
                  {description ? (
                    <p className="pe-ov-hero-desc">{description}</p>
                  ) : (
                    <p className="pe-ov-hero-desc is-empty">
                      Подзаголовок скрыт (нажмите ✎, чтобы добавить)
                    </p>
                  )}
                  {onEditDescription && (
                    <button
                      type="button"
                      className="pe-hero-desc-btn"
                      onClick={() => startEdit('desc')}
                      title="Редактировать подзаголовок"
                      aria-label="Редактировать подзаголовок"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          {keyline && (
            <div className="pe-ov-hero-keyline">
              <span className={`pe-dot ${primary?.dirty ? 'dirty' : ''}`} aria-hidden="true" />
              <span>{keyline}</span>
            </div>
          )}
        </div>
      )}
      {(stats || statsContent || viewStatus || (extended && children)) && (
        <div className="pe-hero-bar">
          {statsContent ? (
            <div className="pe-status-metrics" aria-live="polite">
              {statsContent}
              {viewStatus}
            </div>
          ) : stats ? (
            <div className="pe-status-metrics" aria-live="polite">
              <span className="pe-stat-badge">
                <Layers className="h-3.5 w-3.5" />
                {stats.nodes} узл.
              </span>
              {issues.length === 0 ? (
                <span className="pe-stat-badge pe-stat-ok">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Замечаний нет
                </span>
              ) : (
                <>
                  <span className="pe-stat-badge pe-stat-warn">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Замечаний: {issues.length}
                  </span>
                  <span className="pe-error-chips">
                    {chips.map((it, i) => (
                      <button
                        key={`${it.path.join('.')}-${i}`}
                        type="button"
                        className="pe-error-chip"
                        title={it.text}
                        onClick={() => stats.onJump(it.path)}
                      >
                        {issueChipLabel(it.path)}
                      </button>
                    ))}
                    {issues.length > MAX_CHIPS && <span className="pe-stat-badge">+{issues.length - MAX_CHIPS}</span>}
                  </span>
                </>
              )}
              {viewStatus}
            </div>
          ) : viewStatus ? (
            <div className="pe-status-metrics">{viewStatus}</div>
          ) : (
            <div />
          )}
          {extended && children && <div className="pe-actions-group">{children}</div>}
        </div>
      )}
    </section>
  );
}
