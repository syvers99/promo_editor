'use client';

import { Pencil } from 'lucide-react';
import { FIELD_HINT_MAX } from '@/lib/promoEditor/layoutSchema';
import type { JsonPath } from '@/lib/promoEditor/types';
import { useNodeMeta, useNodeText, useViewText } from './contexts';
import { cx } from './dragContext';

type Props = {
  /** исходное имя узла — нужно для подсказки кнопки */
  k: string;
  path: JsonPath;
  /** пояснение из словаря для экранов без правки вида: своего карандаша там нет */
  fallback?: string;
};

/**
 * Пояснение под полем или объектом: своё живёт в настройках вида экранов под относительным
 * ключом (`checkReward.secondDescription`), исходное — словарь `FIELD_META`.
 * Вне экранов с правкой вида (`NodeTextProvider`) остаётся только словарь.
 * Двойной клик по тексту снимает свою запись (§5.1, FR-15).
 */
export default function NodeHint({ k, path, fallback }: Props) {
  const node = useNodeText();
  const metaDesc = useNodeMeta()(path)?.desc;
  const t = useViewText(path, 'hint');
  if (!t) {
    const text = fallback || metaDesc;
    return text ? <p className="pe-hint pe-hint-focus">{text}</p> : null;
  }

  if (t.editing) {
    return (
      <div className="pe-hint-row">
        {node?.edit.editText('pe-hint-ctl', `Пояснение к «${k}»`, FIELD_HINT_MAX)}
        {node?.edit.editButtons()}
      </div>
    );
  }

  const reset = () => t.commit(t.base);
  const display = t.value || metaDesc || '';

  // путь с индексом в середине записи не хранит (§6.1): показываем текст без карандаша (Д-20, AC-21)
  if (!t.can) {
    return display ? <p className="pe-hint">{display}</p> : null;
  }

  return (
    <div className="pe-hint-row">
      {display && (
        <p
          className={cx('pe-hint', t.own !== null && 'pe-hint-own')}
          onDoubleClick={t.own !== null ? reset : undefined}
          title={t.own !== null ? `Двойной клик — вернуть «${t.base}»` : undefined}
        >
          {display}
        </p>
      )}
      <button
        type="button"
        className={cx('pe-f-rename-btn', t.own !== null && 'pe-f-renamed')}
        title={t.own !== null ? 'Пояснение переписано' : t.value ? 'Изменить пояснение' : 'Добавить пояснение'}
        aria-label={`Изменить пояснение к «${k}»`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          t.start();
        }}
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
