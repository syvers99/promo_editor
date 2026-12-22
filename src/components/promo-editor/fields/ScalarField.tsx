'use client';

import { useState } from 'react';
import { AlertTriangle, ChevronRight, Copy, CornerUpLeft, SlidersHorizontal, Trash2 } from 'lucide-react';
import { fieldIssue, pathText, summarizeVal } from '@/lib/promoEditor/docModel';
import { hintOf, labelOf, placeholderOf, unitOf } from '@/lib/promoEditor/fieldMeta';
import type { JsonPath, JsonScalar } from '@/lib/promoEditor/types';
import { useBlank, useBuilderLike, useChanged, useCollapsed, useDispatch, useMetaIssues, useNodeMeta, useNodeProps } from './contexts';
import { cx, useDraggable } from './dragContext';
import DragHandle from './DragHandle';
import FieldLabel from './FieldLabel';
import NodeHint from './NodeHint';

type Props = {
  k: string;
  value: JsonScalar;
  path: JsonPath;
  /** показывать кнопку удаления (у ключей «сборного» экрана удаляем как в прототипе) */
  withDel?: boolean;
  /** ключи родителя по порядку — включают Alt+↑/↓ на грипе (тот же reorder-экшен, что у drag) */
  parentKeys?: (string | number)[];
};

export default function ScalarField({ k, value, path, withDel = true, parentKeys }: Props) {
  const dispatch = useDispatch();
  const blank = useBlank();
  const builderLike = useBuilderLike();
  const { isClosed, setClosed } = useCollapsed();
  const closed = builderLike ? isClosed(path, false) : false;
  const changed = useChanged().has(pathText(path));

  // промо-эвристики (ISIN, пути картинок, словарь подсказок) в конструкторе «с нуля» молчат —
  // на произвольных ключах они ложные; вместо них замечания метаданных (integer/формат/границы)
  const promoIssue = blank ? null : fieldIssue(path, value);
  const metaOf = useNodeMeta();
  const mIssues = useMetaIssues(path, value);
  const issues = [...(promoIssue ? [promoIssue] : []), ...mIssues];
  const isInt = typeof value === 'number' && !!metaOf(path)?.integer;
  const openProps = useNodeProps();
  const [focused, setFocused] = useState(false);

  const onMove =
    parentKeys && parentKeys.length > 1
      ? (dir: -1 | 1) => {
          const i = parentKeys.indexOf(path[path.length - 1]);
          const j = i + dir;
          if (i < 0 || j < 0 || j >= parentKeys.length) return;
          dispatch({ t: 'reorder', parent: path.slice(0, -1), from: parentKeys[i], to: parentKeys[j], after: dir === 1 });
        }
      : undefined;

  const label = (
    <span className="pe-f-label">
      {builderLike && (
        <button
          type="button"
          className="pe-tw-btn"
          aria-expanded={!closed}
          aria-label={closed ? 'Развернуть поле' : 'Свернуть поле'}
          title={closed ? 'Развернуть' : 'Свернуть'}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setClosed(path, !closed);
          }}
        >
          <ChevronRight className={cx('pe-tw', !closed && 'pe-tw-open')} aria-hidden />
        </button>
      )}
      <FieldLabel k={k} path={path} />
      <span className="pe-f-key">{k}</span>
      {value == null && <span className="pe-badge pe-badge-plain">{value === undefined ? 'undef' : 'null'}</span>}
      {typeof value === 'boolean' && <span className="pe-badge pe-badge-bool">bool</span>}
      {typeof value === 'number' && <span className="pe-badge pe-badge-num">{isInt ? 'int' : 'num'}</span>}
      {typeof value === 'string' && <span className="pe-badge pe-badge-str">str</span>}
      {issues.length > 0 && <span className="pe-badge pe-badge-warn">!</span>}
      {closed && <span className="pe-meta">{summarizeVal(value)}</span>}
    </span>
  );

  const snapshot = () => dispatch({ t: 'snapshot' });
  const drag = useDraggable(path, path.slice(0, -1));

  let control: React.ReactNode;
  if (typeof value === 'boolean') {
    control = (
      <div className="flex items-center gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={value}
          aria-label={labelOf(k, blank)}
          className={`pe-switch ${value ? 'pe-switch-on' : ''}`}
          onClick={() => {
            snapshot();
            dispatch({ t: 'set', path, value: !value });
          }}
        >
          <span className="pe-switch-knob" />
        </button>
        <span className="pe-meta pe-bool-text">{value ? 'true' : 'false'}</span>
      </div>
    );
  } else if (typeof value === 'number' || value == null) {
    control =
      value == null ? (
        // null — тупик редактирования: сразу предлагаем три типа, значение приводится к выбранному
        <div className="flex flex-wrap items-center gap-2">
          <span className="pe-meta">{value === undefined ? 'undefined' : 'null'}</span>
          <button
            type="button"
            className="pe-mini-btn"
            onClick={() => {
              snapshot();
              dispatch({ t: 'null2str', path });
            }}
          >
            → строка
          </button>
          <button
            type="button"
            className="pe-mini-btn"
            onClick={() => {
              snapshot();
              dispatch({ t: 'set', path, value: 0 });
            }}
          >
            → число
          </button>
          <button
            type="button"
            className="pe-mini-btn"
            onClick={() => {
              snapshot();
              dispatch({ t: 'set', path, value: false });
            }}
          >
            → bool
          </button>
        </div>
      ) : (
        <div className="pe-unwrap">
          <input
            type="number"
            className={`pe-ctl pe-ctl-mono ${mIssues.length ? 'pe-ctl-bad' : ''}`}
            value={value}
            placeholder={blank ? '' : placeholderOf(k)}
            step={isInt ? 1 : undefined}
            onFocus={snapshot}
            onChange={(e) =>
              dispatch({
                t: 'set',
                path,
                value: e.target.value === '' ? null : Number(e.target.value),
              })
            }
          />
          {!blank && unitOf(k) && <span className="pe-unit">{unitOf(k)}</span>}
        </div>
      );
  } else {
    const str = typeof value === 'string' ? value : String(value ?? '');
    const long = str.length > 90 || str.includes('\n');
    const isPathLike = /^\/.+\.(png|jpg|jpeg|webp|svg|pdf)/i.test(str);
    const mono = isPathLike || k.startsWith('img') || k === 'link' || k === 'key' || k === 'secCode' || k === 'isin';
    const cls = `pe-ctl ${mono ? 'pe-ctl-mono' : ''} ${issues.length ? 'pe-ctl-bad' : ''}`;
    control = long ? (
      <textarea
        className={`${cls} pe-ctl-area`}
        rows={Math.min(10, str.split('\n').length + 1)}
        spellCheck={false}
        value={str}
        onFocus={snapshot}
        onChange={(e) => dispatch({ t: 'set', path, value: e.target.value })}
      />
    ) : (
      <div>
        <input
          type="text"
          className={cls}
          spellCheck={false}
          value={str}
          placeholder={blank ? '' : placeholderOf(k)}
          onFocus={snapshot}
          onChange={(e) => dispatch({ t: 'set', path, value: e.target.value })}
        />
        {isPathLike && <span className="pe-meta ml-2">путь к файлу</span>}
      </div>
    );
  }

  return (
    <div
      className={cx('pe-f', closed && 'pe-f-closed', changed && 'pe-changed', focused && 'pe-focus', drag.className)}
      data-p={pathText(path)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setFocused(false);
      }}
      {...drag.props}
    >
      <label className="pe-f-head">
        <DragHandle path={path} onMove={onMove} />
        {label}
        <span className="pe-tools">
          {openProps && (
            <button
              type="button"
              className="pe-tbtn"
              title="Свойства поля (обязательность, формат, описание)"
              aria-label="Свойства поля"
              onClick={() => openProps(path)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          )}
          {builderLike && (
            <button
              type="button"
              className="pe-tbtn"
              title="Дублировать поле"
              aria-label="Дублировать поле"
              onClick={() => dispatch({ t: 'dupNode', path })}
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          )}
          {changed && (
            <button
              type="button"
              className="pe-tbtn"
              title="Вернуть исходное значение"
              aria-label="Вернуть исходное значение"
              onClick={() => dispatch({ t: 'revertPath', path })}
            >
              <CornerUpLeft className="h-3.5 w-3.5" />
            </button>
          )}
          {builderLike && withDel && (
            <button
              type="button"
              className="pe-tbtn pe-tbtn-del"
              title="Удалить поле"
              aria-label="Удалить поле"
              onClick={() => {
                if (window.confirm(`Удалить поле ${pathText(path)}?`)) dispatch({ t: 'del', path });
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </span>
      </label>
      {!closed && control}
      {!closed &&
        (issues.length ? (
          issues.map((text) => (
            <p key={text} className="pe-issue">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {text}
            </p>
          ))
        ) : (
          <NodeHint k={k} path={path} fallback={!blank && typeof value === 'string' ? (hintOf(k) ?? undefined) : undefined} />
        ))}
    </div>
  );
}
