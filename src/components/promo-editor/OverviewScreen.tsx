'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  Code2,
  Compass,
  FileJson,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  formatScreenJsonText,
  SCREEN_TITLE_MAX_LENGTH,
  validateScreenJsonText,
  validateScreenTitle,
} from '@/lib/promoEditor/documentScreens';
import { iconOf } from '@/lib/promoEditor/fieldMeta';
import { docStats } from '@/lib/promoEditor/jsonImport';
import type { DocumentScreenState, JsonObject, RootKeyConflict } from '@/lib/promoEditor/types';
import ConfirmModal from './ConfirmModal';
import ScreenHero from './ScreenHero';

export type OverviewJsonError = {
  screenId: string;
  title: string;
  error: string;
};

type Props = {
  screens: DocumentScreenState[];
  changedScreens: ReadonlySet<string>;
  conflicts: RootKeyConflict[];
  /** ключ/id только что добавленного экрана — раскрыть, подскроллить и подсветить */
  revealKey?: string | null;
  /** конструктор «с нуля» */
  blank?: boolean;
  /** edit-режим: хинт над списком блоков */
  promoEdit?: boolean;
  onOpen: (screenId: string) => void;
  onAddScreen: () => void;
  onRenameScreen: (screenId: string, title: string) => void;
  onReorderScreens: (fromIndex: number, toIndex: number) => void;
  onRemoveScreen: (screenId: string) => void;
  onSetScreenContent: (screenId: string, content: JsonObject | null) => void;
  onOpenImport: (screenId: string) => void;
  onImportDocument: () => void;
  onJsonErrorChange: (error: OverviewJsonError | null) => void;
  onRequestJsonErrorModal: () => void;
};

/**
 * Экран «Обзор документа» (TASK-09):
 * список экранов документа `screens[]` с DnD-сортировкой за ручку `.pe-icon-grip`,
 * inline-переименованием, удалением через ConfirmModal и встроенным JSON-редактором.
 */
export default function OverviewScreen({
  screens,
  changedScreens,
  conflicts,
  revealKey,
  promoEdit = false,
  onOpen,
  onAddScreen,
  onRenameScreen,
  onReorderScreens,
  onRemoveScreen,
  onSetScreenContent,
  onOpenImport,
  onImportDocument,
  onJsonErrorChange,
  onRequestJsonErrorModal,
}: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [editorText, setEditorText] = useState('');
  const [editorError, setEditorError] = useState<string | null>(null);

  // inline-переименование
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);

  // удаление экрана
  const [removeTarget, setRemoveTarget] = useState<DocumentScreenState | null>(null);

  // drag-and-drop строго за ручку .pe-icon-grip
  const [armedId, setArmedId] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ index: number; side: 'above' | 'below' } | null>(null);

  // запоминаем последний JSON, отправленный из textarea, чтобы не перезаписывать форматирование
  const lastLocalJsonRef = useRef<string | null>(null);
  const prevOpenIdRef = useRef<string | null>(null);

  const openScreen = useMemo(
    () => (openId ? screens.find((s) => s.screenId === openId) ?? null : null),
    [openId, screens],
  );

  // Синхронизация текста редактора при смене раскрытого экрана или внешнем обновлении content (импорт, undo/redo)
  useEffect(() => {
    if (!openScreen) {
      prevOpenIdRef.current = null;
      lastLocalJsonRef.current = null;
      return;
    }
    const serialized = JSON.stringify(openScreen.content);
    const switchedScreen = prevOpenIdRef.current !== openScreen.screenId;
    if (switchedScreen) {
      prevOpenIdRef.current = openScreen.screenId;
      lastLocalJsonRef.current = serialized;
      setEditorText(openScreen.content ? JSON.stringify(openScreen.content, null, 2) : '');
      setEditorError(null);
      onJsonErrorChange(null);
      return;
    }
    if (serialized !== lastLocalJsonRef.current) {
      lastLocalJsonRef.current = serialized;
      setEditorText(openScreen.content ? JSON.stringify(openScreen.content, null, 2) : '');
      setEditorError(null);
      onJsonErrorChange(null);
    }
  }, [openScreen, onJsonErrorChange]);

  // Если раскрытый экран удалили извне
  useEffect(() => {
    if (openId && !screens.some((s) => s.screenId === openId)) {
      setOpenId(null);
      setEditorError(null);
      onJsonErrorChange(null);
    }
  }, [openId, screens, onJsonErrorChange]);

  // Подсветка и скролл к новому/добавленному экрану
  useEffect(() => {
    if (!revealKey) return;
    const target = screens.find((s) => s.screenId === revealKey);
    if (!target) return;
    if (editorError === null) {
      setOpenId(target.screenId);
    }
    const t = setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`#pe-main [data-ovk="${CSS.escape(target.screenId)}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add('pe-flash');
      setTimeout(() => el.classList.remove('pe-flash'), 2200);
    }, 80);
    return () => clearTimeout(t);
  }, [revealKey, screens, editorError]);

  const handleToggle = useCallback(
    (screenId: string) => {
      if (editorError !== null) {
        onRequestJsonErrorModal();
        return;
      }
      setOpenId((prev) => (prev === screenId ? null : screenId));
    },
    [editorError, onRequestJsonErrorModal],
  );

  const handleOpenScreen = useCallback(
    (screenId: string) => {
      if (editorError !== null) {
        onRequestJsonErrorModal();
        return;
      }
      onOpen(screenId);
    },
    [editorError, onOpen, onRequestJsonErrorModal],
  );

  const handleEditorChange = useCallback(
    (screen: DocumentScreenState, nextText: string) => {
      setEditorText(nextText);
      const res = validateScreenJsonText(nextText);
      if (!res.ok) {
        setEditorError(res.error);
        onJsonErrorChange({ screenId: screen.screenId, title: screen.title, error: res.error });
        return;
      }
      setEditorError(null);
      onJsonErrorChange(null);
      lastLocalJsonRef.current = JSON.stringify(res.content);
      onSetScreenContent(screen.screenId, res.content);
    },
    [onJsonErrorChange, onSetScreenContent],
  );

  const handleFormat = useCallback(
    (screen: DocumentScreenState) => {
      const res = formatScreenJsonText(editorText);
      if (!res.ok) {
        setEditorError(res.error);
        onJsonErrorChange({ screenId: screen.screenId, title: screen.title, error: res.error });
        return;
      }
      setEditorText(res.text);
      setEditorError(null);
      onJsonErrorChange(null);
      lastLocalJsonRef.current = JSON.stringify(res.content);
      onSetScreenContent(screen.screenId, res.content);
    },
    [editorText, onJsonErrorChange, onSetScreenContent],
  );

  const handleCreateManualJson = useCallback(
    (screen: DocumentScreenState) => {
      const emptyObj: JsonObject = {};
      lastLocalJsonRef.current = JSON.stringify(emptyObj);
      setEditorText('{}');
      setEditorError(null);
      onJsonErrorChange(null);
      onSetScreenContent(screen.screenId, emptyObj);
    },
    [onJsonErrorChange, onSetScreenContent],
  );

  const handleAddScreenClick = useCallback(() => {
    if (editorError !== null) {
      onRequestJsonErrorModal();
      return;
    }
    onAddScreen();
  }, [editorError, onAddScreen, onRequestJsonErrorModal]);

  const startRename = (screen: DocumentScreenState) => {
    setEditingId(screen.screenId);
    setTitleDraft(screen.title);
    setTitleError(null);
  };

  const commitRename = (screenId: string) => {
    const res = validateScreenTitle(titleDraft, screens, screenId);
    if (!res.ok) {
      setTitleError(res.error);
      return;
    }
    onRenameScreen(screenId, res.title);
    setEditingId(null);
    setTitleDraft('');
    setTitleError(null);
  };

  const cancelRename = () => {
    setEditingId(null);
    setTitleDraft('');
    setTitleError(null);
  };

  // Drag-and-drop обработчики
  const handleDragStart = (index: number, screenId: string, e: DragEvent) => {
    if (armedId !== screenId) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', screenId);
    setDragIndex(index);
  };

  const handleDragOver = (index: number, e: DragEvent<HTMLDivElement>) => {
    if (dragIndex === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const side = e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
    setDropTarget((prev) => (prev && prev.index === index && prev.side === side ? prev : { index, side }));
  };

  const handleDrop = (index: number, e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (dragIndex === null) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const side = dropTarget?.index === index ? dropTarget.side : e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
    let toIndex = side === 'above' ? index : index + 1;
    if (dragIndex < toIndex) toIndex -= 1;
    if (toIndex !== dragIndex && toIndex >= 0 && toIndex < screens.length) {
      onReorderScreens(dragIndex, toIndex);
    }
    setDragIndex(null);
    setDropTarget(null);
    setArmedId(null);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDropTarget(null);
    setArmedId(null);
  };

  const summaryKeyline = `${screens.length} ${pluralScreens(screens.length)}${
    conflicts.length > 0 ? ` · конфликтов ключей: ${conflicts.length}` : ''
  }`;

  return (
    <div>
      <ScreenHero
        icon={Compass}
        title="Обзор документа"
        description="Управляйте экранами документа: добавляйте новые, переименовывайте, меняйте порядок перетаскиванием или редактируйте JSON каждого экрана."
        keyline={summaryKeyline}
      >
        <button
          type="button"
          className="pe-hero-btn"
          onClick={onImportDocument}
          title="Заменить документ содержимым JSON-файла"
        >
          <Upload className="h-3.5 w-3.5" />
          Импорт JSON
        </button>
        <button
          type="button"
          className="pe-hero-btn pe-btn-accent"
          onClick={handleAddScreenClick}
          title="Добавить новый пустой экран в документ"
        >
          <Plus className="h-3.5 w-3.5" />
          Добавить экран
        </button>
      </ScreenHero>

      {conflicts.length > 0 && (
        <div className="pe-banner pe-banner-warn mt-4" role="alert">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold">Обнаружены конфликты корневых ключей между экранами</p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {conflicts.map((c) => (
                <li key={c.key}>
                  Ключ <code className="font-mono">{c.key}</code> повторяется на экранах:{' '}
                  {c.screens.map((s) => `«${s.title}»`).join(', ')}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {promoEdit && (
        <p className="pe-meta mt-4" role="note">
          Настройки экранов и вида сохраняются вместе с промоакцией
        </p>
      )}

      {screens.length === 0 ? (
        <div className="pe-ov-empty mt-6">
          <FileJson className="h-9 w-9 text-[var(--pe-brand)] opacity-80" />
          <p className="text-base font-semibold text-[var(--pe-text)]">В документе пока нет экранов</p>
          <p className="pe-meta max-w-md text-center">
            Добавьте первый экран, чтобы настроить его структуру вручную, импортировать JSON-объект или заполнить через форму.
          </p>
          <button type="button" className="pe-hero-btn pe-btn-accent mt-1" onClick={handleAddScreenClick}>
            <Plus className="h-4 w-4" />
            Добавить экран
          </button>
        </div>
      ) : (
        <div className="pe-ov-cards mt-6">
          {screens.map((sc, index) => {
            const isOpen = openId === sc.screenId;
            const isDragging = dragIndex === index;
            const dropSide = dropTarget?.index === index ? dropTarget.side : null;
            return (
              <OverviewCard
                key={sc.screenId}
                screen={sc}
                index={index}
                total={screens.length}
                changed={changedScreens.has(sc.screenId)}
                open={isOpen}
                armed={armedId === sc.screenId}
                dragging={isDragging}
                dropSide={dropSide}
                editing={editingId === sc.screenId}
                titleDraft={editingId === sc.screenId ? titleDraft : ''}
                titleError={editingId === sc.screenId ? titleError : null}
                editorText={isOpen ? editorText : ''}
                editorError={isOpen ? editorError : null}
                onToggle={() => handleToggle(sc.screenId)}
                onOpen={() => handleOpenScreen(sc.screenId)}
                onRemove={() => setRemoveTarget(sc)}
                onStartRename={() => startRename(sc)}
                onTitleDraftChange={(v) => {
                  setTitleDraft(v);
                  if (titleError) setTitleError(null);
                }}
                onCommitRename={() => commitRename(sc.screenId)}
                onCancelRename={cancelRename}
                onEditorChange={(text) => handleEditorChange(sc, text)}
                onFormat={() => handleFormat(sc)}
                onCreateManual={() => handleCreateManualJson(sc)}
                onImport={() => onOpenImport(sc.screenId)}
                onArmGrip={() => setArmedId(sc.screenId)}
                onDisarmGrip={() => setArmedId((prev) => (prev === sc.screenId ? null : prev))}
                onMoveKeyboard={(dir) => {
                  const next = index + dir;
                  if (next >= 0 && next < screens.length) {
                    onReorderScreens(index, next);
                  }
                }}
                onDragStart={(e) => handleDragStart(index, sc.screenId, e)}
                onDragOver={(e) => handleDragOver(index, e)}
                onDrop={(e) => handleDrop(index, e)}
                onDragEnd={handleDragEnd}
              />
            );
          })}
        </div>
      )}

      {removeTarget && (
        <ConfirmModal
          title={`Удалить экран «${removeTarget.title}»?`}
          body={
            removeTarget.content !== null
              ? 'Все данные этого экрана будут удалены из документа. Продолжить?'
              : 'Пустой экран будет удалён из списка экранов. Продолжить?'
          }
          confirmLabel="Удалить"
          onConfirm={() => {
            if (openId === removeTarget.screenId) {
              setOpenId(null);
              setEditorError(null);
              onJsonErrorChange(null);
            }
            onRemoveScreen(removeTarget.screenId);
          }}
          onClose={() => setRemoveTarget(null)}
        />
      )}
    </div>
  );
}

type CardProps = {
  screen: DocumentScreenState;
  index: number;
  total: number;
  changed: boolean;
  open: boolean;
  armed: boolean;
  dragging: boolean;
  dropSide: 'above' | 'below' | null;
  editing: boolean;
  titleDraft: string;
  titleError: string | null;
  editorText: string;
  editorError: string | null;
  onToggle: () => void;
  onOpen: () => void;
  onRemove: () => void;
  onStartRename: () => void;
  onTitleDraftChange: (v: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  onEditorChange: (text: string) => void;
  onFormat: () => void;
  onCreateManual: () => void;
  onImport: () => void;
  onArmGrip: () => void;
  onDisarmGrip: () => void;
  onMoveKeyboard: (dir: -1 | 1) => void;
  onDragStart: (e: DragEvent<HTMLDivElement>) => void;
  onDragOver: (e: DragEvent<HTMLDivElement>) => void;
  onDrop: (e: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
};

function OverviewCard({
  screen,
  index,
  total,
  changed,
  open,
  armed,
  dragging,
  dropSide,
  editing,
  titleDraft,
  titleError,
  editorText,
  editorError,
  onToggle,
  onOpen,
  onRemove,
  onStartRename,
  onTitleDraftChange,
  onCommitRename,
  onCancelRename,
  onEditorChange,
  onFormat,
  onCreateManual,
  onImport,
  onArmGrip,
  onDisarmGrip,
  onMoveKeyboard,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: CardProps) {
  const firstKey = screen.content ? Object.keys(screen.content)[0] : undefined;
  const Icon = firstKey ? iconOf(firstKey) : FileJson;
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (editing) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [editing]);

  const stats = useMemo(() => {
    if (!screen.content) return null;
    const keys = Object.keys(screen.content).length;
    const { nodes } = docStats(screen.content);
    return { keys, nodes };
  }, [screen.content]);

  const editorMetrics = useMemo(() => {
    if (!open) return { lines: 0, chars: 0 };
    return {
      lines: editorText ? editorText.split('\n').length : 0,
      chars: editorText.length,
    };
  }, [open, editorText]);

  const isEmpty = screen.content === null;
  const dropClass =
    dropSide === 'above' ? 'pe-ov-drop-above' : dropSide === 'below' ? 'pe-ov-drop-below' : '';

  return (
    <div
      className={`process-step relative flex items-start gap-5 ${dragging ? 'opacity-50' : ''} ${dropClass}`}
      data-ovk={screen.screenId}
      draggable={armed}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <span
        className="process-icon pe-icon-grip"
        title="Перетащите или используйте ↑/↓ для изменения порядка экранов"
        role="button"
        tabIndex={0}
        aria-label={`Переместить экран «${screen.title}» (${index + 1} из ${total})`}
        onMouseDown={onArmGrip}
        onMouseUp={onDisarmGrip}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            onMoveKeyboard(-1);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onMoveKeyboard(1);
          }
        }}
      >
        <Icon className="h-6 w-6 text-brand-500 drop-shadow-[0_4px_6px_rgba(81,68,245,0.35)]" strokeWidth={1.75} />
        <span className="pe-icon-grip-mark">
          <GripVertical className="h-3 w-3" />
        </span>
      </span>

      <div className="process-card !p-0">
        <div className="pe-ov-head">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex min-w-0 items-center gap-2.5">
              {editing ? (
                <input
                  ref={renameInputRef}
                  className={`min-w-0 flex-1 text-base font-semibold text-[var(--pe-text)] pe-f-rename ${
                    titleError ? 'pe-ctl-bad' : ''
                  }`}
                  value={titleDraft}
                  maxLength={SCREEN_TITLE_MAX_LENGTH}
                  spellCheck={false}
                  aria-label={`Название экрана «${screen.title}»`}
                  title="Enter — сохранить, Esc — отменить"
                  onChange={(e) => onTitleDraftChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      onCommitRename();
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      onCancelRename();
                    }
                  }}
                  onBlur={onCommitRename}
                />
              ) : (
                <span
                  className="min-w-0 truncate text-lg font-semibold text-[var(--pe-text)]"
                  onDoubleClick={onStartRename}
                  title="Двойной клик или карандаш — переименовать"
                >
                  {screen.title}
                </span>
              )}

              {changed && <span className="pe-chgdot shrink-0" title="Есть несохранённые изменения" />}

              {isEmpty ? (
                <span className="pe-badge shrink-0">пустой</span>
              ) : (
                stats && (
                  <span className="pe-badge pe-badge-obj shrink-0">
                    {stats.keys} {pluralKeys(stats.keys)} · {stats.nodes} узлов
                  </span>
                )
              )}
            </div>

            {editing && titleError && <p className="pe-issue !mt-0">{titleError}</p>}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {!editing && (
              <button
                type="button"
                className="pe-ov-edit"
                title="Переименовать экран"
                aria-label={`Переименовать экран «${screen.title}»`}
                onClick={onStartRename}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              className="pe-open-screen-btn"
              disabled={open && editorError !== null}
              aria-label={`Открыть экран «${screen.title}»`}
              title={open && editorError !== null ? 'Исправьте ошибку JSON перед переходом' : 'Перейти к редактированию экрана'}
              onClick={onOpen}
            >
              <span className="pe-open-screen-circle">
                <ArrowRight className="h-3.5 w-3.5 text-brand-500 drop-shadow-[0_4px_6px_rgba(81,68,245,0.35)]" strokeWidth={2} />
              </span>
            </button>

            <button
              type="button"
              className="pe-tbtn text-[var(--pe-text-muted)] hover:text-[var(--pe-error,#e11d48)]"
              title={`Удалить экран «${screen.title}»`}
              aria-label={`Удалить экран «${screen.title}»`}
              onClick={onRemove}
            >
              <Trash2 className="h-4 w-4" />
            </button>

            <button
              type="button"
              aria-expanded={open}
              aria-label={open ? `Свернуть экран «${screen.title}»` : `Раскрыть экран «${screen.title}»`}
              onClick={onToggle}
              className="pe-tbtn"
            >
              <ChevronDown
                className={`h-5 w-5 shrink-0 text-[var(--pe-text)] transition-transform duration-300 ${
                  open ? 'rotate-180' : ''
                }`}
                strokeWidth={2.5}
              />
            </button>
          </div>
        </div>

        <div
          className={`relative grid transition-all duration-300 ease-in-out ${
            open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
          }`}
        >
          <div className="overflow-hidden">
            <div className="px-5 pb-5 lg:px-6">
              {isEmpty ? (
                <div className="pe-ov-empty-card">
                  <p className="pe-meta">
                    Экран пока пуст. Вы можете создать JSON-объект вручную или импортировать готовый фрагмент.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="pe-mini-btn"
                      onClick={() => {
                        onCreateManual();
                        setTimeout(() => textareaRef.current?.focus(), 40);
                      }}
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      Создать JSON вручную
                    </button>
                    <button type="button" className="pe-mini-btn" onClick={onImport}>
                      <Upload className="h-3.5 w-3.5" />
                      Импортировать JSON
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="pe-ov-json-toolbar">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="pe-mini-btn"
                        disabled={editorError !== null}
                        onClick={onFormat}
                        title="Отформатировать JSON с отступом 2 пробела"
                      >
                        <Wand2 className="h-3.5 w-3.5" />
                        Форматировать
                      </button>
                      <button type="button" className="pe-mini-btn" onClick={onImport}>
                        <Upload className="h-3.5 w-3.5" />
                        Импортировать JSON
                      </button>
                    </div>
                    <span className="pe-scr-keyline">
                      {editorMetrics.lines} строк · {editorMetrics.chars} симв.
                    </span>
                  </div>

                  <textarea
                    ref={textareaRef}
                    className={`pe-ctl pe-ctl-area pe-ctl-mono pe-ov-json-area ${editorError ? 'pe-ctl-bad' : ''}`}
                    rows={12}
                    spellCheck={false}
                    aria-label={`JSON экрана «${screen.title}»`}
                    value={editorText}
                    onChange={(e) => onEditorChange(e.target.value)}
                  />
                  {editorError && (
                    <p className="pe-issue" role="alert">
                      {editorError}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function pluralScreens(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'экран';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'экрана';
  return 'экранов';
}

function pluralKeys(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'ключ';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'ключа';
  return 'ключей';
}
