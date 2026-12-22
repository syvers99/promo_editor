'use client';

import { ChevronRight, Copy, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { pathText } from '@/lib/promoEditor/docModel';
import type { JsonObject, JsonPath } from '@/lib/promoEditor/types';
import { useBuilderLike, useChanged, useCollapse, useDispatch, useNodeProps, useScreenViews } from './contexts';
import { cx, useDraggable } from './dragContext';
import DragHandle from './DragHandle';
import Entry from './Entry';
import FieldLabel from './FieldLabel';
import NodeHint from './NodeHint';

type Props = {
  k: string;
  value: JsonObject;
  path: JsonPath;
  depth: number;
  /** показывать «+ поле» в шапке группы */
  allowAdd?: boolean;
  onAddField?: (path: JsonPath) => void;
  /** показывать удаление всей группы */
  withDel?: boolean;
  /** ключи родителя по порядку — Alt+↑/↓ на грипе (тот же reorder-экшен, что у drag) */
  parentKeys?: (string | number)[];
};

export default function ObjectField({
  k,
  value,
  path,
  depth,
  allowAdd = true,
  onAddField,
  withDel = true,
  parentKeys,
}: Props) {
  const dispatch = useDispatch();
  const changed = useChanged().has(pathText(path));
  const openProps = useNodeProps();
  const builderLike = useBuilderLike();
  const view = useScreenViews();
  // как в прототипе: на верхнем уровне экрана группа открыта, вложенные — закрыты
  const { closed, onToggle } = useCollapse(path, depth !== 0);
  const docKeys = Object.keys(value);
  // порядок детей — настройка вида (Д-16): в режиме «интерфейс» показываем его, в «JSON» — ключи документа
  const keys = view ? view.orderedKeys(path, docKeys) : docKeys;
  const drag = useDraggable(path, path.slice(0, -1));

  const onMove =
    parentKeys && parentKeys.length > 1
      ? (dir: -1 | 1) => {
          const i = parentKeys.indexOf(path[path.length - 1]);
          const j = i + dir;
          if (i < 0 || j < 0 || j >= parentKeys.length) return;
          dispatch({ t: 'reorder', parent: path.slice(0, -1), from: parentKeys[i], to: parentKeys[j], after: dir === 1 });
        }
      : undefined;

  return (
    <details
      className={cx('pe-grp', drag.className)}
      open={!closed}
      onToggle={onToggle}
      data-p={pathText(path)}
      {...drag.props}
    >
      <summary className="pe-grp-summary" aria-expanded={!closed}>
        <DragHandle path={path} onMove={onMove} />
        <ChevronRight className={`pe-tw ${closed ? '' : 'pe-tw-open'}`} aria-hidden />
        <FieldLabel k={k} path={path} />
        <span className="pe-f-key">{k}</span>
        <span className="pe-badge pe-badge-obj">obj · {keys.length}</span>
        {changed && <span className="pe-chgdot" title="есть изменения" />}
        <span className="pe-tools">
          {openProps && (
            <button
              type="button"
              className="pe-tbtn"
              title="Свойства объекта (обязательность, описание)"
              aria-label="Свойства объекта"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openProps(path);
              }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          )}
          {builderLike && (
            <button
              type="button"
              className="pe-tbtn"
              title="Дублировать объект со всеми полями"
              aria-label="Дублировать объект"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                dispatch({ t: 'dupNode', path });
              }}
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          )}
          {builderLike && allowAdd && onAddField && (
            <button
              type="button"
              className="pe-mini-btn"
              title={`Добавить поле в ${pathText(path) || 'документ'}`}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onAddField(path);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              поле
            </button>
          )}
          {builderLike && withDel && (
            <button
              type="button"
              className="pe-tbtn pe-tbtn-del"
              title="Удалить объект"
              aria-label="Удалить объект"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (window.confirm(`Удалить объект ${pathText(path)}?`)) {
                  dispatch({ t: 'del', path });
                }
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </span>
        {closed && builderLike && (
          <div
            className="pe-grp-summary-hint"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            <NodeHint k={k} path={path} />
          </div>
        )}
      </summary>
      <div className="pe-grid">
        {keys.map((ck) => (
          <Entry key={ck} k={ck} value={value[ck]} path={[...path, ck]} depth={depth + 1} onAddField={onAddField} siblings={keys} />
        ))}
      </div>
      {!(closed && builderLike) && <NodeHint k={k} path={path} />}
    </details>
  );
}
