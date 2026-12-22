'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Check, X } from 'lucide-react';

/** Что переименовывают: название поля или его пояснение — правка одна за раз. */
export type SimpleRename = { kind: 'field' | 'hint'; key: string };

/** Возвращаемое состояние хука */
export type UseLabelEditResult = {
  /** текущий редактируемый элемент (null — не редактируем) */
  renaming: SimpleRename | null;
  /** черновик текста */
  draft: string;
  /** ref на input редактора */
  inputRef: React.RefObject<HTMLInputElement | null>;
  /** ref на карандаш для возврата фокуса */
  pencilRef: React.MutableRefObject<boolean>;
  /** начать редактирование */
  startRename: (target: SimpleRename, text: string) => void;
  /** сохранить (backToPencil — вернуть фокус на карандаш) */
  commitRename: (backToPencil?: boolean) => void;
  /** отменить редактирование */
  cancelRename: () => void;
  /** закрыть редактор, не трогая текст: текст уже записан владельцем (FieldLabelsApi.commit) */
  finish: () => void;
  /** создать input с кнопками ✓/✗ */
  editText: (cls: string, label: string, max: number) => React.ReactNode;
  /** создать кнопки ✓/✗ */
  editButtons: () => React.ReactNode;
};

/**
 * Общий хук инлайн-правки названия поля/пояснения.
 * Вынесен из NameScreen для переиспользования в ScalarField/DocScreen. Про текст хук ничего не
 * знает: куда уходит готовая строка (в словарь, в макет или в вид экрана) решает владелец —
 * `onCommit` вызывают и на Enter, и на blur, и на кнопке «сохранить».
 */
export function useLabelEdit(onCommit: (kind: 'field' | 'hint', key: string, text: string) => void): UseLabelEditResult {
  const [renaming, setRenaming] = useState<SimpleRename | null>(null);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pencilRef = useRef(false);

  useEffect(() => {
    if (renaming === null) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [renaming]);

  const startRename = (target: SimpleRename, text: string) => {
    pencilRef.current = false;
    setDraft(text);
    setRenaming(target);
  };

  const commitRename = (backToPencil = false) => {
    if (renaming) onCommit(renaming.kind, renaming.key, draft);
    pencilRef.current = backToPencil;
    setRenaming(null);
  };

  const cancelRename = () => {
    pencilRef.current = true;
    setRenaming(null);
  };

  const finish = () => setRenaming(null);

  const renameKeys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitRename(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelRename();
    }
  };

  const keep = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const editText = (cls: string, label: string, max: number) => (
    <input
      ref={inputRef}
      className={cls}
      value={draft}
      maxLength={max}
      spellCheck={false}
      aria-label={label}
      title="Enter — сохранить, Esc — отменить"
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={renameKeys}
      onBlur={() => commitRename()}
    />
  );

  const editButtons = () => (
    <span className="pe-params-edit-btns">
      <button type="button" className="pe-tbtn" title="Сохранить" onMouseDown={keep} onClick={() => commitRename(true)}>
        <Check className="h-3.5 w-3.5" />
      </button>
      <button type="button" className="pe-tbtn" title="Отменить" onMouseDown={keep} onClick={cancelRename}>
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );

  return { renaming, draft, inputRef, pencilRef, startRename, commitRename, cancelRename, finish, editText, editButtons };
}
