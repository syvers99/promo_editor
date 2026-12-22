'use client';

import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { pathText, typeOf } from '@/lib/promoEditor/docModel';
import { DESC_MAX, pruneMetaForType, type NodeMeta, type NodeType } from '@/lib/promoEditor/nodeMeta';
import { convertValueToType, isLossyTypeChange } from '@/lib/promoEditor/nodeType';
import type { JsonPath, JsonValue } from '@/lib/promoEditor/types';
import { useDispatch, useNodeMeta } from './fields/contexts';
import { useFocusTrap } from './useFocusTrap';
import ConfirmModal from './ConfirmModal';

type Props = {
  path: JsonPath;
  value: JsonValue | undefined;
  /** валидация переименования + сам rename делает редактор: дубли ключей знает только он; null — успех */
  onRename: (to: string) => string | null;
  onClose: () => void;
};

const NODE_TYPES: { id: NodeType; label: string }[] = [
  { id: 'string', label: 'String — строка' },
  { id: 'number', label: 'Number — число' },
  { id: 'integer', label: 'Integer — целое число' },
  { id: 'boolean', label: 'Boolean — да/нет' },
  { id: 'null', label: 'Null — значения нет' },
  { id: 'object', label: 'Object — объект' },
  { id: 'array', label: 'Array — массив' },
];

const ITEM_TYPES: { id: NodeType; label: string }[] = [
  { id: 'string', label: 'строка' },
  { id: 'number', label: 'число' },
  { id: 'integer', label: 'целое' },
  { id: 'boolean', label: 'да/нет' },
  { id: 'null', label: 'null' },
  { id: 'object', label: 'объект' },
  { id: 'array', label: 'массив' },
];

const ALL_META_KEYS: (keyof NodeMeta)[] = [
  'required', 'default', 'desc', 'integer', 'format', 'minLen', 'maxLen',
  'min', 'max', 'multipleOf', 'minItems', 'maxItems', 'unique', 'itemType',
];

function nodeTypeOf(value: JsonValue | undefined, m: NodeMeta | undefined): NodeType {
  const t = typeOf(value === undefined ? null : value);
  if (t === 'number' && m?.integer) return 'integer';
  return t === 'undefined' ? 'null' : t;
}

/**
 * Панель свойств узла (ТЗ §6, спецификация newjson.md §2.3): ключ/значение, тип со сменой
 * через подтверждение, required/default/валидация/description. Мета — sidecar `EditorState.meta`
 * по `metaPath`: у узлов внутри массива показывается общая мета элементов (`*`).
 */
export default function NodePropsPanel({ path, value, onRename, onClose }: Props) {
  const dispatch = useDispatch();
  const metaOf = useNodeMeta();
  const m = metaOf(path);
  const trapRef = useFocusTrap<HTMLElement>();
  const [keyText, setKeyText] = useState(() => String(path[path.length - 1] ?? ''));
  const [keyError, setKeyError] = useState('');
  const [pendingType, setPendingType] = useState<NodeType | null>(null);

  // при переходе на другой узел (key панели меняется родителем) состояние ключа reseeds'ится
  // remount'ом — ключ-проп задан в PromoEditor; здесь только синк при смене пути без remount
  useEffect(() => {
    setKeyText(String(path[path.length - 1] ?? ''));
    setKeyError('');
  }, [pathText(path)]); // eslint-disable-line react-hooks/exhaustive-deps

  const type = nodeTypeOf(value, m);
  const isKeyed = typeof path[path.length - 1] === 'string';

  // undo-шаг снимает панель: текст правится с фокуса, тумблеры — дискретное действие
  const snapshot = () => dispatch({ t: 'snapshot' });
  const patch = (p: Partial<NodeMeta>) => dispatch({ t: 'metaSet', path, patch: p });
  const patchUndo = (p: Partial<NodeMeta>) => {
    snapshot();
    patch(p);
  };

  const applyType = (next: NodeType) => {
    if (next === type) return;
    const nv = convertValueToType(value ?? null, next) ?? (next === 'object' ? {} : next === 'array' ? [] : null);
    dispatch({ t: 'snapshot' });
    dispatch({ t: 'set', path, value: nv });
    // смена типа чистит несовместимую мету: полный патч — что осталось, что снялось
    const pruned = pruneMetaForType(m ?? {}, next === 'integer' ? 'number' : (next as Exclude<NodeType, 'integer'>));
    const full: Partial<NodeMeta> = {};
    for (const k of ALL_META_KEYS) Object.assign(full, { [k]: pruned[k] });
    if (next === 'integer') full.integer = true;
    if (next === 'number' && m?.integer) full.integer = false;
    if (next === 'array' && !pruned.itemType) full.itemType = 'string';
    patch(full);
  };

  const requestType = (next: NodeType) => {
    if (next === type) return;
    if (isLossyTypeChange(value, next)) {
      setPendingType(next);
      return;
    }
    applyType(next);
  };

  const commitKey = () => {
    const to = keyText.trim();
    const from = String(path[path.length - 1] ?? '');
    if (!to || to === from) {
      setKeyText(from);
      setKeyError('');
      return;
    }
    const err = onRename(to);
    if (err) setKeyError(err);
  };

  const sections = useMemo(() => {
    const isStr = type === 'string';
    const isNum = type === 'number' || type === 'integer';
    const isArr = type === 'array';
    return { isStr, isNum, isArr, isBool: type === 'boolean' };
  }, [type]);

  const valueEditor = (() => {
    if (sections.isStr && typeof value === 'string') {
      return (
        <textarea
          className="pe-ctl pe-ctl-area"
          rows={2}
          spellCheck={false}
          value={value}
          onFocus={snapshot}
          onChange={(e) => dispatch({ t: 'set', path, value: e.target.value })}
        />
      );
    }
    if (isNumLocal(type) && (typeof value === 'number' || value === null)) {
      return (
        <input
          type="number"
          className="pe-ctl pe-ctl-mono"
          value={typeof value === 'number' ? value : ''}
          step={type === 'integer' ? 1 : undefined}
          onFocus={snapshot}
          onChange={(e) => dispatch({ t: 'set', path, value: e.target.value === '' ? null : Number(e.target.value) })}
        />
      );
    }
    if (sections.isBool) {
      const b = value === true;
      return (
        <button
          type="button"
          role="switch"
          aria-checked={b}
          aria-label="Значение"
          className={`pe-switch ${b ? 'pe-switch-on' : ''}`}
          onClick={() => {
            snapshot();
            dispatch({ t: 'set', path, value: !b });
          }}
        >
          <span className="pe-switch-knob" />
        </button>
      );
    }
    return <p className="pe-meta">для объекта и массива значение блокировано — заполняется у дочерних узлов</p>;
  })();

  return (
    <>
      <div className="pe-scrim" onClick={onClose} aria-hidden="true" />
      <aside ref={trapRef} className="pe-drawer pe-drawer-props" aria-label="Свойства узла">
        <header className="pe-drawer-head">
          <div className="flex items-center justify-between gap-2">
            <h2 className="pe-scr-title !text-lg">Свойства узла</h2>
            <button type="button" className="pe-tbtn" onClick={onClose} aria-label="Закрыть панель свойств">
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="pe-drawer-path">{path.length ? `root.${pathText(path)}` : 'root'}</p>
        </header>
        <div className="pe-drawer-body pe-props-body">
          {isKeyed && (
            <label className="pe-props-row">
              <span className="pe-props-label">Ключ</span>
              <input
                className={`pe-ctl pe-ctl-mono ${keyError ? 'pe-ctl-bad' : ''}`}
                spellCheck={false}
                value={keyText}
                onChange={(e) => {
                  setKeyText(e.target.value);
                  setKeyError('');
                }}
                onBlur={commitKey}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitKey();
                  }
                  if (e.key === 'Escape') e.stopPropagation();
                }}
              />
              {keyError && <span className="pe-issue">{keyError}</span>}
            </label>
          )}

          <label className="pe-props-row">
            <span className="pe-props-label">Тип</span>
            <select className="pe-ctl" value={type} onChange={(e) => requestType(e.target.value as NodeType)}>
              {NODE_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>

          <div className="pe-props-row">
            <span className="pe-props-label">Значение</span>
            {valueEditor}
          </div>

          <label className="pe-props-row pe-props-row-inline">
            <span className="pe-props-label">Обязательное поле (required)</span>
            <button
              type="button"
              role="switch"
              aria-checked={!!m?.required}
              aria-label="Обязательность"
              className={`pe-switch ${m?.required ? 'pe-switch-on' : ''}`}
              onClick={() => patchUndo({ required: !m?.required || undefined })}
            >
              <span className="pe-switch-knob" />
            </button>
          </label>

          {(sections.isStr || sections.isNum || sections.isBool) && (
            <label className="pe-props-row">
              <span className="pe-props-label">Значение по умолчанию (для схемы)</span>
              {sections.isBool ? (
                <select
                  className="pe-ctl"
                  value={typeof m?.default === 'boolean' ? String(m.default) : ''}
                  onChange={(e) =>
                    patchUndo({ default: e.target.value === '' ? undefined : e.target.value === 'true' })
                  }
                >
                  <option value="">— не задано —</option>
                  <option value="true">true</option>
                  <option value="false">false</option>
                </select>
              ) : (
                <input
                  className="pe-ctl"
                  value={m?.default === undefined ? '' : String(m.default)}
                  onFocus={snapshot}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (sections.isNum) {
                      const n = Number(raw);
                      patch(raw.trim() === '' ? { default: undefined } : Number.isFinite(n) ? { default: n } : {});
                    } else {
                      patch({ default: raw === '' ? undefined : raw });
                    }
                  }}
                />
              )}
            </label>
          )}

          {sections.isStr && (
            <>
              <label className="pe-props-row">
                <span className="pe-props-label">Формат строки</span>
                <select
                  className="pe-ctl"
                  value={m?.format ?? ''}
                  onChange={(e) => patchUndo({ format: (e.target.value || undefined) as NodeMeta['format'] })}
                >
                  <option value="">— без формата —</option>
                  <option value="email">email</option>
                  <option value="uuid">uuid</option>
                  <option value="uri">uri</option>
                </select>
              </label>
              <div className="pe-props-pair">
                <NumField label="Мин. длина" value={m?.minLen} onFocus={snapshot} onCommit={(v) => patch({ minLen: v })} />
                <NumField label="Макс. длина" value={m?.maxLen} onFocus={snapshot} onCommit={(v) => patch({ maxLen: v })} />
              </div>
            </>
          )}

          {sections.isNum && (
            <>
              <label className="pe-props-row pe-props-row-inline">
                <span className="pe-props-label">Только целые (integer)</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={type === 'integer'}
                  aria-label="Только целые значения"
                  className={`pe-switch ${type === 'integer' ? 'pe-switch-on' : ''}`}
                  onClick={() => requestType(type === 'integer' ? 'number' : 'integer')}
                >
                  <span className="pe-switch-knob" />
                </button>
              </label>
              <div className="pe-props-pair">
                <NumField label="Минимум" value={m?.min} onFocus={snapshot} onCommit={(v) => patch({ min: v })} />
                <NumField label="Максимум" value={m?.max} onFocus={snapshot} onCommit={(v) => patch({ max: v })} />
              </div>
              <NumField
                label="Кратность (multipleOf)"
                value={m?.multipleOf}
                onFocus={snapshot}
                onCommit={(v) => patch({ multipleOf: v })}
              />
            </>
          )}

          {sections.isArr && (
            <>
              <label className="pe-props-row">
                <span className="pe-props-label">Тип элементов массива</span>
                <select
                  className="pe-ctl"
                  value={m?.itemType ?? ''}
                  onChange={(e) => patchUndo({ itemType: (e.target.value || undefined) as NodeType })}
                >
                  <option value="">— авто (по первому элементу) —</option>
                  {ITEM_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="pe-props-pair">
                <NumField label="Мин. элементов" value={m?.minItems} onFocus={snapshot} onCommit={(v) => patch({ minItems: v })} />
                <NumField label="Макс. элементов" value={m?.maxItems} onFocus={snapshot} onCommit={(v) => patch({ maxItems: v })} />
              </div>
              <label className="pe-props-row pe-props-row-inline">
                <span className="pe-props-label">Уникальные элементы</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!!m?.unique}
                  aria-label="Уникальность элементов"
                  className={`pe-switch ${m?.unique ? 'pe-switch-on' : ''}`}
                  onClick={() => patchUndo({ unique: !m?.unique || undefined })}
                >
                  <span className="pe-switch-knob" />
                </button>
              </label>
            </>
          )}

          <label className="pe-props-row">
            <span className="pe-props-label">Описание (уйдёт в description схемы)</span>
            <textarea
              className="pe-ctl pe-ctl-area"
              rows={3}
              maxLength={DESC_MAX}
              value={m?.desc ?? ''}
              onFocus={snapshot}
              onChange={(e) => patch({ desc: e.target.value || undefined })}
            />
          </label>
        </div>
      </aside>

      {pendingType && (
        <ConfirmModal
          title="Смена типа узла"
          body="Все вложенные данные будут удалены. Продолжить?"
          onConfirm={() => applyType(pendingType)}
          onClose={() => setPendingType(null)}
        />
      )}
    </>
  );
}

const isNumLocal = (t: NodeType): boolean => t === 'number' || t === 'integer';

/** Числовое поле меты: пустое = снять атрибут, нечисло = подсветка без записи. */
function NumField({
  label,
  value,
  onCommit,
  onFocus,
}: {
  label: string;
  value: number | undefined;
  onCommit: (v: number | undefined) => void;
  onFocus: () => void;
}) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setText(value === undefined ? '' : String(value));
    setBad(false);
  }, [value]);
  return (
    <label className="pe-props-row">
      <span className="pe-props-label">{label}</span>
      <input
        type="text"
        inputMode="decimal"
        className={`pe-ctl pe-ctl-mono ${bad ? 'pe-ctl-bad' : ''}`}
        value={text}
        onFocus={onFocus}
        onChange={(e) => {
          const raw = e.target.value.trim();
          if (raw === '') {
            setBad(false);
            setText('');
            onCommit(undefined);
            return;
          }
          const n = Number(raw);
          if (Number.isFinite(n)) {
            setBad(false);
            setText(raw);
            onCommit(n);
          } else {
            setBad(true);
            setText(raw);
          }
        }}
      />
    </label>
  );
}
