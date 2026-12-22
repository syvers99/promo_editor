'use client';

import { Braces, Pencil, Undo2 } from 'lucide-react';
import { pathText } from '@/lib/promoEditor/docModel';
import { labelOf } from '@/lib/promoEditor/fieldMeta';
import type { JsonPath } from '@/lib/promoEditor/types';
import { useBlank, useEntryEdit, useFieldLabels } from './contexts';
import { cx } from './dragContext';
import LabelEditor from './LabelEditor';

type Props = {
  k: string;
  path: JsonPath;
  /** класс подписи: у карточек `pe-f-name`, у сегментов `pe-seg-title` */
  nameClass?: string;
};

/**
 * Подпись поля/группы: карандаш стоит сразу после названия и правит именно его, inline.
 * Правка ключа, типа и значения — отдельная кнопка со своей иконкой, чтобы карандаш
 * означал ровно одно действие. Экран, который правку подписей не поддерживает, контекста
 * не даёт — поля тогда показывают только словарь `FIELD_META`.
 * Верхняя строка блока (путь длиной 1 — сама карточка) карандаша не получает: её подписью
 * владеет шапка карточки / имена блоков «Обзора» — это тот же ключ макета.
 */
export default function FieldLabel({ k, path, nameClass = 'pe-f-name' }: Props) {
  const labels = useFieldLabels();
  const editEntry = useEntryEdit();
  const blank = useBlank();
  // элементы массива — числовые индексы, переименовывать нечего
  const named = typeof path[path.length - 1] === 'string';

  const nodeButton =
    editEntry && named ? (
      <button
        type="button"
        className="pe-f-rename-btn"
        title="Правка ключа, типа и значения"
        aria-label={`Правка узла «${labelOf(k, blank)}»`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          editEntry(path);
        }}
      >
        <Braces className="h-3.5 w-3.5" />
      </button>
    ) : null;

  if (!labels) {
    return (
      <>
        <span className={nameClass}>{labelOf(k, blank)}</span>
        {nodeButton}
      </>
    );
  }

  const key = pathText(path);
  const custom = labels.custom(path);
  const name = labels.labelFor(path);
  const base = labels.baseFor(path) || labelOf(k, blank);
  const editable = path.length > 1 && labels.can(path);
  // двойной клик и кнопка возврата делают одно: своя запись снимается (§5.1, FR-15)
  const reset = () => labels.commit(path, base);

  if (editable && labels.editing === key) {
    return (
      <LabelEditor
        initial={name}
        label="Название поля"
        onCommit={(t) => labels.commit(path, t)}
        onCancel={labels.cancel}
      />
    );
  }

  return (
    <>
      <span
        className={nameClass}
        onDoubleClick={editable && custom ? reset : undefined}
        title={custom ? `Двойной клик — вернуть «${base}»` : undefined}
      >
        {name}
      </span>
      {editable && (
        <button
          type="button"
          className={cx('pe-f-rename-btn', custom && 'pe-f-renamed')}
          title={custom ? `Переименовано из «${base}»` : 'Переименовать'}
          aria-label={`Переименовать «${name}»`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            labels.start(path);
          }}
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      )}
      {editable && custom !== null && (
        <button
          type="button"
          className="pe-f-rename-btn"
          title={`Вернуть исходное название «${base}»`}
          aria-label={`Вернуть исходное название «${name}»`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            reset();
          }}
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
      )}
      {nodeButton}
    </>
  );
}
