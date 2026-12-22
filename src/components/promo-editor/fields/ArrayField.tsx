'use client';

import { useState } from 'react';
import { Check, ChevronRight, Copy, Pencil, Plus, SlidersHorizontal, Trash2, Type, X } from 'lucide-react';
import { pathText, summarizeVal } from '@/lib/promoEditor/docModel';
import { FIELD_LABEL_MAX } from '@/lib/promoEditor/layoutSchema';
import { arrayShowsItemCards } from '@/lib/promoEditor/nodeType';
import type { JsonPath, JsonScalar, JsonValue } from '@/lib/promoEditor/types';
import { useBuilderLike, useChanged, useCollapsed, useDispatch, useMetaIssues, useNodeMeta, useNodeProps, useScreenViews, useViewText } from './contexts';
import { cx, useDraggable } from './dragContext';
import DragHandle from './DragHandle';
import Entry from './Entry';
import FieldLabel from './FieldLabel';
import LabelEditor from './LabelEditor';
import NodeHint from './NodeHint';
import ScalarField from './ScalarField';

type Props = {
  k: string;
  value: JsonValue[];
  path: JsonPath;
  depth: number;
  onAddField?: (path: JsonPath) => void;
  /** ключи родителя по порядку — Alt+↑/↓ переставляет массив у соседей */
  parentKeys?: (string | number)[];
};

/** Размер порции рендера карточек массива (NFR: >100 элементов — порционный рендер). */
const CHUNK = 100;

/**
 * Карандаш шаблона заголовков элементов (`templates.<путь массива>`, Д-18): в поле обязателен
 * плейсхолдер `{n}` — без него все карточки показали бы один текст, и магазин вида такой текст
 * не принимает. У скалярных массивов это единственная доступная подпись (у чипса нет карточки, §5.3).
 */
function TemplatePencil({ arrPath }: { arrPath: JsonPath }) {
  const builderLike = useBuilderLike();
  const view = useScreenViews();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  if (!builderLike || !view || !view.canTemplate(arrPath)) return null;
  const tpl = view.templateOf(arrPath);

  const stop = (e: { preventDefault(): void; stopPropagation(): void }) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const close = () => {
    setEditing(false);
    setError('');
  };
  const commit = () => {
    const reason = view.setTemplate(arrPath, draft);
    if (reason) setError(reason);
    else close();
  };

  if (editing) {
    return (
      <span className="pe-tpl-edit" onClick={stop}>
        <input
          className="pe-tpl-input"
          value={draft}
          maxLength={FIELD_LABEL_MAX}
          autoFocus
          spellCheck={false}
          aria-label="Шаблон заголовков элементов массива"
          title="Нужен плейсхолдер {n} — он заменяется номером элемента"
          placeholder="Титул {n}"
          onChange={(e) => {
            setDraft(e.target.value);
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              close();
            }
          }}
        />
        <span className="pe-params-edit-btns">
          <button type="button" className="pe-tbtn" title="Сохранить шаблон" onMouseDown={stop} onClick={commit}>
            <Check className="h-3.5 w-3.5" />
          </button>
          <button type="button" className="pe-tbtn" title="Отменить" onMouseDown={stop} onClick={close}>
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
        {error && <span className="pe-issue">{error}</span>}
      </span>
    );
  }

  return (
    <button
      type="button"
      className={cx('pe-f-rename-btn', tpl && 'pe-f-renamed')}
      title={tpl ? `Шаблон заголовков: «${tpl}»` : 'Шаблон заголовков элементов'}
      aria-label="Шаблон заголовков элементов"
      onClick={(e) => {
        stop(e);
        setDraft(tpl ?? '');
        setError('');
        setEditing(true);
      }}
    >
      <Type className="h-3.5 w-3.5" />
    </button>
  );
}

export default function ArrayField({ k, value, path, depth, onAddField }: Props) {
  const dispatch = useDispatch();
  const changed = useChanged().has(pathText(path));
  const openProps = useNodeProps();
  const builderLike = useBuilderLike();
  const { isClosed, setClosed } = useCollapsed();
  const closed = builderLike ? isClosed(path, false) : false;
  const metaOf = useNodeMeta();
  // замечания меты массива (minItems/maxItems/unique) — у шапки, как у скаляров у поля
  const mIssues = useMetaIssues(path, value);
  const [draft, setDraft] = useState('');
  // дубль тега молча игнорировался — показываем замечание прямо под чипсами
  const [dupNotice, setDupNotice] = useState('');
  // NFR newjson.md §3: длинные массивы рендерим порциями — карточки переменной высоты,
  // классическое windowing не подходит, поэтому «показано 100 из 432» + дозагрузка
  const [limit, setLimit] = useState(CHUNK);

  const itemType = metaOf(path)?.itemType;
  // удаления узла у массива не было ни в одной раскладке — у объекта и скаляра оно есть всегда (§5.3 ТЗ)
  const delBtn = builderLike ? (
    <button
      type="button"
      className="pe-tbtn pe-tbtn-del"
      title="Удалить массив"
      aria-label="Удалить массив"
      onClick={() => {
        if (window.confirm(`Удалить массив ${pathText(path)}?`)) dispatch({ t: 'del', path });
      }}
    >
      <Trash2 className="h-3.5 w-3.5" />
    </button>
  ) : null;

  // карточки, а не чипсы: в массиве есть узлы ИЛИ тип элементов из меты их обещает (ТЗ §5.1).
  // Иначе пустой массив объектов оставался чипсами — без «+ элемент», удаления и пояснения
  if (!arrayShowsItemCards(value, itemType)) {
    const addTag = () => {
      const raw = draft.trim();
      setDraft('');
      if (!raw) return;
      const asNumber =
        (value.length === 0 || value.every((x) => typeof x === 'number')) && /^-?\d+(\.\d+)?$/.test(raw)
          ? Number(raw)
          : null;
      const v = asNumber !== null ? asNumber : raw;
      if (value.includes(v)) {
        setDupNotice(`Значение уже есть: ${String(v)}`);
        return;
      }
      setDupNotice('');
      dispatch({ t: 'snapshot' });
      dispatch({ t: 'set', path, value: [...value, v] });
    };
    return (
      <div className={cx('pe-f', closed && 'pe-f-closed')} data-p={pathText(path)}>
        <div className="pe-f-head">
          <span className="pe-f-label">
            {builderLike && (
              <button
                type="button"
                className="pe-tw-btn"
                aria-expanded={!closed}
                aria-label={closed ? 'Развернуть массив' : 'Свернуть массив'}
                title={closed ? 'Развернуть' : 'Свернуть'}
                onClick={() => setClosed(path, !closed)}
              >
                <ChevronRight className={cx('pe-tw', !closed && 'pe-tw-open')} aria-hidden />
              </button>
            )}
            <FieldLabel k={k} path={path} />
            {/* у чипсов нет строки-карточки, поэтому подпись массива скаляров — только шаблон (§5.3) */}
            <TemplatePencil arrPath={path} />
            <span className="pe-f-key">{k}</span>
            <span className="pe-badge pe-badge-arr">arr · {value.length}</span>
          </span>
          <span className="pe-tools">
            {openProps && (
              <button
                type="button"
                className="pe-tbtn"
                title="Свойства массива (тип элементов, длина, уникальность)"
                aria-label="Свойства массива"
                onClick={() => openProps(path)}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>
            )}
            {delBtn}
          </span>
        </div>
        {!closed && (
          <>
            <div className="pe-tags">
              {value.map((t, i) => (
                <span key={`${String(t)}:${i}`} className="pe-tag">
                  {String(t)}
                  <button
                    type="button"
                    aria-label={`Удалить ${String(t)}`}
                    onClick={() => dispatch({ t: 'del', path: [...path, i] })}
                  >
                    ✕
                  </button>
                </span>
              ))}
              <input
                className="pe-tagin"
                placeholder="+ значение ↵"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setDupNotice('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTag();
                  }
                }}
              />
            </div>
            {dupNotice && <p className="pe-issue">{dupNotice}</p>}
            {mIssues.map((text) => (
              <p key={text} className="pe-issue">
                {text}
              </p>
            ))}
            {/* §5.3: пояснение есть и у массива скаляров — раньше карандаш жил только в карточной раскладке */}
            <NodeHint k={k} path={path} />
          </>
        )}
      </div>
    );
  }

  return (
    <div className={cx('pe-arr', closed && 'pe-arr-closed')} data-p={pathText(path)}>
      <div className="pe-arr-head">
        {builderLike && (
          <button
            type="button"
            className="pe-tw-btn"
            aria-expanded={!closed}
            aria-label={closed ? 'Развернуть массив' : 'Свернуть массив'}
            title={closed ? 'Развернуть' : 'Свернуть'}
            onClick={() => setClosed(path, !closed)}
          >
            <ChevronRight className={cx('pe-tw', !closed && 'pe-tw-open')} aria-hidden />
          </button>
        )}
        <FieldLabel k={k} path={path} />
        <TemplatePencil arrPath={path} />
        <span className="pe-f-key">{k}</span>
        <span className="pe-meta">массив объектов · {value.length} шт.</span>
        {changed && <span className="pe-chgdot" title="есть изменения" />}
        {/* §5.3: пояснение массива — своим карандашом в той же шапке */}
        <NodeHint k={k} path={path} />
        <span className="pe-tools">
          {openProps && (
            <button
              type="button"
              className="pe-tbtn"
              title="Свойства массива (тип элементов, длина, уникальность)"
              aria-label="Свойства массива"
              onClick={() => openProps(path)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          )}
          {delBtn}
        </span>
      </div>
      {!closed && (
        <>
          {mIssues.map((text) => (
            <p key={text} className="pe-issue">
              {text}
            </p>
          ))}
          {value.slice(0, Math.min(limit, value.length)).map((it, i) => (
            <ArrayItem
              key={pathText([...path, i])}
              k={k}
              i={i}
              it={it}
              ip={[...path, i]}
              arrPath={path}
              arrKeys={value.map((_, idx) => idx)}
              depth={depth}
              onAddField={onAddField}
            />
          ))}
          {value.length > limit && (
            <button type="button" className="pe-addbtn" onClick={() => setLimit((n) => n + CHUNK)}>
              Показать ещё {Math.min(CHUNK, value.length - limit)} · всего {value.length}
            </button>
          )}
          <button
            type="button"
            className="pe-addbtn"
            onClick={() =>
              // `arrAdd` клонирует последний объект (или `{}`); для массива элементов-массивов заготовка — `[]`
              dispatch(itemType === 'array' ? { t: 'arrPush', path, value: [] } : { t: 'arrAdd', path })
            }
          >
            <Plus className="h-4 w-4" />
            элемент
          </button>
        </>
      )}
    </div>
  );
}

type ItemProps = {
  k: string;
  i: number;
  it: JsonValue;
  ip: JsonPath;
  arrPath: JsonPath;
  /** индексы массива по порядку — Alt+↑/↓ переставляет элемент (тот же reorder, что drag) */
  arrKeys: number[];
  depth: number;
  onAddField?: (path: JsonPath) => void;
};

/** Карточка элемента массива: сворачивание — в `EditorState.collapsed`, порядок — через drag. */
function ArrayItem({ k, i, it, ip, arrPath, arrKeys, depth, onAddField }: ItemProps) {
  const dispatch = useDispatch();
  const { isClosed, setClosed } = useCollapsed();
  const openProps = useNodeProps();
  const builderLike = useBuilderLike();
  const view = useScreenViews();
  const title = useViewText(ip, 'label');
  const ipText = pathText(ip);
  const isClosedItem = isClosed(ip, false);
  const itemObj = it !== null && typeof it === 'object' && !Array.isArray(it);
  const drag = useDraggable(ip, arrPath);

  const onMove = arrKeys.length > 1 ? (dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= arrKeys.length) return;
    dispatch({ t: 'reorder', parent: arrPath, from: i, to: j, after: dir === 1 });
  } : undefined;

  return (
    <div
      className={cx('pe-item', isClosedItem && 'pe-item-closed', drag.className)}
      data-p={ipText}
      {...drag.props}
    >
      <div className="pe-item-head">
        <DragHandle path={ip} onMove={onMove} />
        <button
          type="button"
          className="pe-item-toggle"
          aria-expanded={!isClosedItem}
          onClick={() => setClosed(ip, !isClosedItem)}
        >
          <ChevronRight
            className={`h-4 w-4 text-[var(--pe-text)] transition-transform ${isClosedItem ? '' : 'rotate-90'}`}
            strokeWidth={3}
          />
          <span className="pe-item-title">
            {/* каскад заголовка (§5.3): точечная подпись элемента → шаблон массива с `{n}` → `k[i]` */}
            {view ? view.itemTitle(arrPath, i, k) : `${k}[${i}]`}
          </span>
          <span className="pe-meta">{itemObj ? `${Object.keys(it).length} пол.` : summarizeVal(it)}</span>
        </button>
        {/* карандаш за заголовком — ровно одна подпись элемента; у полей внутри карточки его нет (Д-20) */}
        {title &&
          (title.editing ? (
            <LabelEditor initial={title.value} label="Название элемента" onCommit={title.commit} onCancel={title.cancel} />
          ) : title.can ? (
            <button
              type="button"
              className={cx('pe-f-rename-btn', title.own !== null && 'pe-f-renamed')}
              title={title.own !== null ? `Переименован из «${k}[${i}]»` : 'Подписать элемент'}
              aria-label={`Подписать элемент ${k}[${i}]`}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                title.start();
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          ) : null)}
        <span className="pe-tools">
          {openProps && (
            <button
              type="button"
              className="pe-tbtn"
              title="Свойства элемента (общая мета элементов массива)"
              aria-label="Свойства элемента"
              onClick={() => openProps(ip)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          )}
          {builderLike && (
            <button
              type="button"
              className="pe-tbtn"
              title="Дублировать элемент со всеми полями"
              aria-label="Дублировать элемент"
              onClick={() => dispatch({ t: 'dupNode', path: ip })}
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          )}
          {builderLike && onAddField && (
            <button
              type="button"
              className="pe-mini-btn"
              title="Добавить поле в элемент"
              onClick={() => onAddField(ip)}
            >
              <Plus className="h-3.5 w-3.5" />
              поле
            </button>
          )}
          {builderLike && (
            <button
              type="button"
              className="pe-tbtn pe-tbtn-del"
              title="Удалить элемент"
              aria-label="Удалить элемент"
              onClick={() => {
                if (window.confirm(`Удалить ${k}[${i}]?`)) dispatch({ t: 'del', path: ip });
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </span>
      </div>
      {builderLike && (
        <div className="pe-item-hint">
          <NodeHint k={`${k}[${i}]`} path={ip} />
        </div>
      )}
      {!isClosedItem &&
        (itemObj ? (
          <div className="pe-grid">
            {Object.entries(it).map(([ck, cv]) => (
              <Entry
                key={ck}
                k={ck}
                value={cv}
                path={[...ip, ck]}
                depth={depth + 1}
                onAddField={onAddField}
                siblings={Object.keys(it)}
              />
            ))}
          </div>
        ) : (
          // скаляр внутри элемента массива — редактируется на месте, как обычное поле
          <div className="pe-grid">
            <ScalarField
              k={`${k}[${i}]`}
              value={it as JsonScalar}
              path={ip}
              withDel={false}
              parentKeys={arrKeys}
            />
          </div>
        ))}
    </div>
  );
}
