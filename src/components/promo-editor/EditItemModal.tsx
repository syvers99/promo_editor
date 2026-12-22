'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { typeOf } from '@/lib/promoEditor/docModel';
import { labelOf } from '@/lib/promoEditor/fieldMeta';
import type { NodeMeta, NodeType } from '@/lib/promoEditor/nodeMeta';
import type { JsonValue } from '@/lib/promoEditor/types';
import { useFocusTrap } from './useFocusTrap';

/** Типы значения в модалке: скаляры + integer (флаг числа, решение 3 ТЗ) + структуры. */
type EditType = 'string' | 'number' | 'integer' | 'boolean' | 'null' | 'object' | 'array';

/** Смена типа с приведением значения — только скаляры; объект/массив создаются пустыми. */
const SCALAR_TYPES: { id: EditType; label: string }[] = [
  { id: 'string', label: 'строка' },
  { id: 'number', label: 'число' },
  { id: 'integer', label: 'целое число' },
  { id: 'boolean', label: 'логический' },
  { id: 'null', label: 'null' },
];

const CREATE_TYPES: { id: EditType; label: string }[] = [
  ...SCALAR_TYPES,
  { id: 'object', label: 'объект' },
  { id: 'array', label: 'массив' },
];

/** Тип элемента гомогенного массива спрашивается при создании (спецификация newjson.md §2.4). */
const ITEM_TYPE_OPTIONS: { id: NodeType; label: string }[] = [
  { id: 'string', label: 'строка' },
  { id: 'number', label: 'число' },
  { id: 'integer', label: 'целое число' },
  { id: 'boolean', label: 'да/нет' },
  { id: 'null', label: 'null' },
  { id: 'object', label: 'объект' },
  { id: 'array', label: 'массив' },
];

const NUM_RE = /^-?\d+(\.\d+)?$/;
const INT_RE = /^-?\d+$/;

export type EditItemResult = { key: string; value: JsonValue; label: string; meta?: NodeMeta };

type Props = {
  /** create — новый элемент (ключ пустой, доступны объект/массив); edit — правка существующего */
  mode?: 'create' | 'edit';
  /** куда вставляем (create): root — ключ верхнего уровня, object — поле объекта, array — элемент массива */
  target?: 'root' | 'object' | 'array';
  /** строка «куда» для вложения (object/array): путь родителя, напр. `settings.limits` */
  embedHint?: string;
  /** редактировать своё название (жирный заголовок) — только ключи верхнего уровня */
  withLabel?: boolean;
  /** только название блока («сборный» экран «Обзора»): ключ/тип/значение не показываются и не меняются */
  titleOnly?: boolean;
  /** полный путь элемента для шапки (edit), напр. `new.ser` */
  pathHint?: string;
  /** ключ верхнего уровня ('' для create) */
  itemKey: string;
  /** текущее название блока (своё или словарное); '' для create */
  label: string;
  /** текущее значение (для create не используется — значение собирается с нуля) */
  value: JsonValue;
  /** режим «с нуля»: словарь подписей пустого документа вместо промо-FIELD_META */
  blank?: boolean;
  onClose: () => void;
  /** валидирует ключ родителем (дубли); возвращает текст ошибки или null при успехе */
  onSubmit: (r: EditItemResult) => string | null;
};

/** Значение → скалярный тип: объект/массив/undefined правкам в модалке не подлежат. */
function editTypeOf(v: JsonValue): 'string' | 'number' | 'boolean' | 'null' | null {
  const t = typeOf(v);
  return t === 'string' || t === 'number' || t === 'boolean' || t === 'null' ? t : null;
}

/**
 * Модалка создания/правки элемента «Обзора»: своё название блока (жирный заголовок строки),
 * ключ параметра, его тип и значение. Скалярный тип меняется с приведением значения;
 * объект/массив создаются пустыми и наполняются на экране раздела — там построчные контролы.
 */
export default function EditItemModal({
  mode = 'edit',
  target = 'root',
  embedHint,
  withLabel = true,
  titleOnly = false,
  pathHint,
  itemKey,
  label,
  value,
  blank = false,
  onClose,
  onSubmit,
}: Props) {
  const create = mode === 'create';
  // вложение: object — поле объекта (ключ есть, жирного названия нет), array — элемент массива (ни того, ни другого);
  // в edit своё название доступно только ключам верхнего уровня (withLabel); titleOnly — только оно, без ключа/типа/значения
  const showName = titleOnly || (create ? target === 'root' : withLabel);
  const showKey = !titleOnly && (!create || target !== 'array');
  const editable = editTypeOf(value);
  const [name, setName] = useState(label === labelOf(itemKey, blank) ? '' : label);
  const [key, setKey] = useState(itemKey);
  const [type, setType] = useState<EditType>(create ? 'string' : editable ?? 'null');
  const [itemType, setItemType] = useState<NodeType>('string');
  const [text, setText] = useState(() => (typeof value === 'number' ? String(value) : typeof value === 'string' ? value : ''));
  const [bool, setBool] = useState(() => value === true);
  const [error, setError] = useState('');
  // ref получает фокус: название → ключ → тип (для массива названия и ключа нет)
  const inputRef = useRef<HTMLElement | null>(null);
  const setFocus = (el: HTMLElement | null) => {
    if (el) inputRef.current = el;
  };
  const trapRef = useFocusTrap<HTMLDivElement>();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const isNumber = type === 'number' || type === 'integer';
  const long = useMemo(() => text.length > 90 || text.includes('\n'), [text]);

  // смена типа приводит текущее значение — правка «число → строка» не должна обнулять поле
  const switchType = (next: EditType) => {
    if (next === type) return;
    if (next === 'number' || next === 'integer') {
      const n = Number(text);
      const finite = Number.isFinite(n) && text.trim() !== '';
      setText(next === 'integer' && finite ? String(Math.round(n)) : finite ? String(n) : '0');
    } else if (next === 'boolean') {
      setBool(text === 'true' || Number(text) === 1);
    } else if (next === 'string') {
      if (type === 'boolean') setText(String(bool));
    }
    setType(next);
    setError('');
  };

  type BuildResult = { ok: true; value: JsonValue } | { ok: false; error: string };

  const buildValue = (): BuildResult => {
    if (!create && editable === null) return { ok: true, value };
    switch (type) {
      case 'string':
        return { ok: true, value: text };
      case 'number': {
        const t = text.trim();
        if (!NUM_RE.test(t)) return { ok: false, error: 'Значение должно быть числом' };
        return { ok: true, value: Number(t) };
      }
      case 'integer': {
        const t = text.trim();
        if (!INT_RE.test(t)) return { ok: false, error: 'Значение должно быть целым числом' };
        return { ok: true, value: Number(t) };
      }
      case 'boolean':
        return { ok: true, value: bool };
      case 'null':
        return { ok: true, value: null };
      case 'object':
        return { ok: true, value: {} };
      case 'array':
        // у массива объектов сразу одна карточка-заготовка — пользователю видно, что наполнять (ТЗ §5.1)
        return { ok: true, value: itemType === 'object' ? [{}] : [] };
    }
  };

  const submit = () => {
    const k = key.trim();
    if (showKey) {
      if (!k) return setError('Введите имя параметра');
      if (/[.[\]]/.test(k)) return setError('Имя не должно содержать «. [ ]»');
    }
    // titleOnly: значение не трогаем — меняется только название блока
    const next: BuildResult = titleOnly ? { ok: true, value } : buildValue();
    if (!next.ok) return setError(next.error);
    // метаданные при создании: integer — флаг числа (значение остаётся number), массив — тип элемента
    const meta: NodeMeta | undefined = !create
      ? undefined
      : type === 'integer'
        ? { integer: true }
        : type === 'array'
          ? { itemType }
          : undefined;
    const err = onSubmit({
      key: showKey ? k : '',
      value: next.value,
      label: name.trim() || (k ? labelOf(k, blank) : ''),
      meta,
    });
    if (err) setError(err);
  };

  // в edit-режиме объект/массив не редактируются — только на экране раздела;
  // integer в правке скаляра не предлагается: флаг ставит панель свойств (иначе округлим без флага)
  const locked = !create && editable === null;
  const types = create ? CREATE_TYPES : SCALAR_TYPES.filter((t) => t.id !== 'integer');
  const title = titleOnly
    ? 'Переименование раздела'
    : !create
      ? 'Правка элемента'
      : target === 'array'
        ? 'Новый элемент массива'
        : target === 'object'
          ? 'Новое поле объекта'
          : 'Новый элемент';
  const meta = create ? embedHint || 'новый ключ на верхнем уровне документа' : pathHint ?? `root.${itemKey}`;

  return (
    <div className="pe-modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={trapRef}
        className="pe-modal animate-scale-in"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="mb-1 flex items-center justify-between">
          <h2 className="pe-scr-title !text-lg">{title}</h2>
          <button type="button" className="pe-tbtn" onClick={onClose} aria-label="Закрыть">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="pe-meta mb-4">{meta}</p>

        {showName && (
          <>
            <label className="pe-meta mb-1 block" htmlFor="pe-ei-name">
              Название — жирный заголовок блока
            </label>
            <input
              ref={setFocus}
              id="pe-ei-name"
              className="pe-ctl mb-3 font-semibold"
              placeholder={create ? 'Название (необязательно)' : labelOf(itemKey, blank)}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submit();
                }
                if (e.key === 'Escape') {
                  // закрываем только эту модалку: глобальный Esc не должен гасить остальные панели
                  e.stopPropagation();
                  onClose();
                }
              }}
            />
            <p className="pe-meta mb-3">
              {create ? 'Пусто — название равно имени параметра.' : `Пусто — название из словаря (${labelOf(itemKey, blank)}).`}
            </p>
          </>
        )}

        {showKey && (
          <>
            <label className="pe-meta mb-1 block" htmlFor="pe-ei-key">
              {create && target === 'object' ? 'Имя поля' : 'Параметр (ключ JSON)'}
            </label>
            <input
              id="pe-ei-key"
              ref={showName ? undefined : setFocus}
              className={`pe-ctl pe-ctl-mono mb-3 ${error ? 'pe-ctl-bad' : ''}`}
              spellCheck={false}
              placeholder="имя_параметра"
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
                setError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submit();
                }
                if (e.key === 'Escape') e.stopPropagation();
              }}
            />
          </>
        )}

        {!titleOnly && (
          <>
            <label className="pe-meta mb-1 block" htmlFor="pe-ei-type">
              Тип значения
            </label>
            <select
              id="pe-ei-type"
              ref={showName || showKey ? undefined : setFocus}
              className="pe-ctl mb-3"
              value={locked ? 'null' : type}
              disabled={locked}
              onChange={(e) => switchType(e.target.value as EditType)}
            >
              {locked ? (
                <option value="null">{typeOf(value)}</option>
              ) : (
                types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))
              )}
            </select>

            <label className="pe-meta mb-1 block" htmlFor="pe-ei-value">
              Значение
            </label>
            {locked ? (
              <p className="pe-meta">
                значение — {typeOf(value)}; правится на экране раздела, там для него построчные контролы
              </p>
            ) : type === 'object' ? (
              <p className="pe-meta">пустой объект {'{}'} — поля добавите на экране раздела</p>
            ) : type === 'array' ? (
              <div className="flex flex-wrap items-center gap-3">
                <select
                  className="pe-ctl"
                  value={itemType}
                  onChange={(e) => setItemType(e.target.value as NodeType)}
                  aria-label="Тип элементов массива"
                >
                  {ITEM_TYPE_OPTIONS.map((t) => (
                    <option key={t.id} value={t.id}>
                      элементы: {t.label}
                    </option>
                  ))}
                </select>
                <span className="pe-meta">
                  {itemType === 'object' ? 'пустой массив, первая карточка-заготовка {} добавится сразу' : 'пустой массив [] — элементы добавите на экране раздела'}
                </span>
              </div>
            ) : type === 'null' ? (
              <p className="pe-meta">null — значения нет</p>
            ) : type === 'boolean' ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  role="switch"
                  aria-checked={bool}
                  aria-label="Значение"
                  className={`pe-switch ${bool ? 'pe-switch-on' : ''}`}
                  onClick={() => setBool((v) => !v)}
                >
                  <span className="pe-switch-knob" />
                </button>
                <span className="pe-meta pe-bool-text">{bool ? 'true' : 'false'}</span>
              </div>
            ) : isNumber ? (
              <input
                id="pe-ei-value"
                type="text"
                inputMode="decimal"
                className="pe-ctl pe-ctl-mono"
                spellCheck={false}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setError('');
                }}
              />
            ) : long ? (
              <textarea
                id="pe-ei-value"
                className="pe-ctl pe-ctl-area"
                rows={Math.min(10, text.split('\n').length + 1)}
                spellCheck={false}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setError('');
                }}
              />
            ) : (
              <input
                id="pe-ei-value"
                type="text"
                className="pe-ctl"
                spellCheck={false}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setError('');
                }}
              />
            )}
        </>
        )}
        {error && <p className="pe-issue">{error}</p>}

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="pe-mini-btn" onClick={onClose}>
            Отмена
          </button>
          <button type="button" className="pe-primary-btn" onClick={submit}>
            {create ? 'Добавить' : 'Применить'}
          </button>
        </div>
      </div>
    </div>
  );
}
