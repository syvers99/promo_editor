'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronRight, CornerUpLeft, GripVertical, Pencil, Plus, Trash2, Undo2, X } from 'lucide-react';
import { fieldIssue, isObj, pathText } from '@/lib/promoEditor/docModel';
import { NAME_CARD_KEYS, hintOf, iconOf, labelOf, metaKey, placeholderOf, unitOf } from '@/lib/promoEditor/fieldMeta';
import { LAYOUT_KEY_MAX } from '@/lib/promoEditor/layoutSchema';
import { viewEditableKey } from '@/lib/promoEditor/screenViews';
import type { JsonObject, JsonPath, ScreenDef } from '@/lib/promoEditor/types';
import CollapseControls from './CollapseControls';
import Entry from './fields/Entry';
import ScreenHero from './ScreenHero';
import { FieldLabelsContext, useChanged, useCollapsed, useDispatch, useOrderMode, type FieldLabelsApi } from './fields/contexts';
import { cx } from './fields/dragContext';
import { FIELD_HINT_MAX, FIELD_LABEL_MAX, SECTION_TITLE_MAX, CUSTOM_SECTION_PREFIX, type ParamsLayoutApi } from './useParamsLayout';

type Props = {
  /** «сборный» экран: его ключи верхнего уровня и показывает страница */
  screen: ScreenDef;
  doc: JsonObject;
  /** макет страницы: порядок разделов и полей, названия и подписи — как у «Параметров промоакции» */
  order: ParamsLayoutApi<string>;
  position: { index: number; total: number };
  /** новый элемент верхнего уровня (`root.name`-уровень): модалка создаёт ключ, экран покажет его в «Прочем» */
  onAddItem?: () => void;
  /** модалка «Добавить поле» — доступна внутри JSON-блоков «Прочего» (как в DocScreen) */
  onAddField?: (path: JsonPath) => void;
  /** edit-режим: хинт «куда уедут правки вида» (ТЗ Р-4) */
  editHint?: string;
};

/**
 * Что переименовывают: раздел, название поля или его пояснение — правка одна за раз (порт из ParamsScreen).
 * Подподписи карточек (`startedVersion`) используют `kind: 'field'` с составным ключом `родитель.подполе`.
 */
type Renaming = { kind: 'section'; id: string } | { kind: 'field'; key: string } | { kind: 'hint'; key: string };

/** Подполя карточки `startedVersion`: ключ → RU-подпись берётся из FIELD_META. */
const VERSION_PARTS = ['android', 'ios'] as const;

export default function NameScreen({ screen, doc, order, position, onAddItem, onAddField, editHint }: Props) {
  const dispatch = useDispatch();
  const changed = useChanged();
  // сворачивание JSON-блоков «Прочего» и аккордеонов секций — в EditorState.collapsed
  const collapsedApi = useCollapsed();
  // режим порядка (Д-15): пояснение в шапке экрана должно описывать то, что делает гриф
  const orderMode = useOrderMode();
  const snapshot = () => dispatch({ t: 'snapshot' });
  // «Свернуть/Развернуть всё» в hero заодно закрывает и раскрывает аккордеоны разделов —
  // иначе на странице кнопки выглядят неработающими (содержимое `limits` живёт под свёрнутой секцией)
  const setAllSections = useCallback(
    (closed: boolean) => {
      for (const s of order.layout) collapsedApi.setClosed([screen.id, s.id], closed);
    },
    [order.layout, screen.id, collapsedApi],
  );
  const [renaming, setRenaming] = useState<Renaming | null>(null);
  const [draft, setDraft] = useState('');
  const renameInput = useRef<HTMLInputElement | null>(null);
  const focusPencil = useRef(false);
  const pencilRef = useCallback((node: HTMLButtonElement | null) => {
    if (!node || !focusPencil.current) return;
    focusPencil.current = false;
    node.focus();
  }, []);

  useEffect(() => {
    if (renaming === null) return;
    const el = renameInput.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [renaming]);

  const startRename = (target: Renaming, text: string) => {
    focusPencil.current = false;
    setDraft(text);
    setRenaming(target);
  };

  /** `backToPencil` — клавиатура или кнопка: фокус возвращаем на карандаш, при blur он уже у другого элемента. */
  const commitRename = (backToPencil = false) => {
    if (renaming?.kind === 'section') order.rename(renaming.id, draft);
    if (renaming?.kind === 'field') order.renameField(renaming.key, draft);
    if (renaming?.kind === 'hint') order.renameHint(renaming.key, draft);
    focusPencil.current = backToPencil;
    setRenaming(null);
  };

  const cancelRename = () => {
    focusPencil.current = true;
    setRenaming(null);
  };

  const renameKeys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitRename(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelRename();
    }
  };

  const editText = (ctlClass: string, label: string, max: number) => (
    <input
      ref={renameInput}
      className={ctlClass}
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
      <button type="button" className="pe-tbtn" title="Сохранить" onMouseDown={keepFocus} onClick={() => commitRename(true)}>
        <Check className="h-3.5 w-3.5" />
      </button>
      <button type="button" className="pe-tbtn" title="Отменить" onMouseDown={keepFocus} onClick={cancelRename}>
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );

  /** Шапка карточки: грип, chevron JSON-блока, подпись (переименовывается), ключ, бейджи, revert/удаление, карандаш, tools. */
  const fieldHead = (key: string, badge?: ReactNode, toggle?: ReactNode, tools?: ReactNode) => {
    const custom = order.labels[key];
    const editing = renaming?.kind === 'field' && renaming.key === key;
    const isChanged = changed.has(pathText([key]));
    const missing = doc[key] === undefined;
    return (
      <div className="pe-f-head">
        <span className="pe-f-label">
          <span
            className="pe-grip"
            title="Перетащите поле, чтобы переставить или перенести в другой раздел"
            aria-hidden="true"
            {...order.fieldGripProps(key)}
          >
            <GripVertical className="h-3.5 w-3.5" />
          </span>
          {!editing && toggle}
          {editing ? (
            <span className="pe-f-edit">
              {editText('pe-f-rename', 'Название поля', FIELD_LABEL_MAX)}
              {editButtons()}
            </span>
          ) : (
            <>
              <span
                className="pe-f-name"
                onDoubleClick={custom ? () => order.renameField(key, labelOf(key)) : undefined}
                title={custom ? `Двойной клик — вернуть «${labelOf(key)}»` : undefined}
              >
                {order.labelFor(key)}
              </span>
              <span className="pe-f-key">{key}</span>
              {badge}
              {missing && <span className="pe-badge pe-badge-plain">нет</span>}
              <button
                type="button"
                ref={pencilRef}
                className={cx('pe-f-rename-btn', custom && 'pe-f-renamed')}
                title={custom ? `Переименовано из «${labelOf(key)}»` : 'Переименовать поле'}
                aria-label={`Переименовать поле «${order.labelFor(key)}»`}
                onClick={() => startRename({ kind: 'field', key }, order.labelFor(key))}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              {custom && (
                <button
                  type="button"
                  className="pe-tbtn"
                  title={`Вернуть исходное название «${labelOf(key)}»`}
                  aria-label={`Вернуть исходное название поля «${key}»`}
                  onClick={() => order.renameField(key, labelOf(key))}
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
              )}
              {isChanged && (
                <button
                  type="button"
                  className="pe-tbtn"
                  title="Вернуть исходное значение"
                  aria-label="Вернуть исходное значение"
                  onClick={() => dispatch({ t: 'revertPath', path: [key] })}
                >
                  <CornerUpLeft className="h-3.5 w-3.5" />
                </button>
              )}
              {!missing && (
                <button
                  type="button"
                  className="pe-tbtn pe-tbtn-del"
                  title="Удалить поле"
                  aria-label="Удалить поле"
                  onClick={() => dispatch({ t: 'del', path: [key] })}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
              {tools}
            </>
          )}
        </span>
      </div>
    );
  };

  /** Пояснение под полем со своим текстом: карандаш в строке; при проблеме строка занята её текстом. */
  const hintNode = (key: string, error?: string) => {
    if (error) {
      return (
        <p className="pe-issue">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      );
    }
    const hint = order.hintFor(key);
    const custom = order.hints[key];
    const baseHint = hintOf(key) ?? '';
    if (renaming?.kind === 'hint' && renaming.key === key) {
      return (
        <div className="pe-hint-edit">
          {editText('pe-hint-ctl', 'Пояснение к полю', FIELD_HINT_MAX)}
          {editButtons()}
        </div>
      );
    }
    const pencil = (
      <button
        type="button"
        ref={pencilRef}
        className={cx('pe-f-rename-btn', custom && 'pe-f-renamed')}
        title={custom ? `Исходное пояснение: «${baseHint}»` : hint ? 'Изменить пояснение' : 'Добавить пояснение'}
        aria-label={`Изменить пояснение к «${order.labelFor(key)}»`}
        onClick={() => startRename({ kind: 'hint', key }, hint)}
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
    );
    return (
      <div className="pe-hint-row">
        {hint && (
          <p
            className={cx('pe-hint', custom && 'pe-hint-own')}
            onDoubleClick={custom ? () => order.renameHint(key, baseHint) : undefined}
            title={custom ? `Двойной клик — вернуть «${baseHint}»` : undefined}
          >
            {hint}
          </p>
        )}
        {pencil}
      </div>
    );
  };

  /**
   * Карточка `startedVersion`: две версии в одном объекте — два инпута с подписями Android/iOS.
   * Подподписи переименовываются тем же механизмом макета, что и названия полей: ключ — путь `родитель.подполе`.
   */
  const versionControl = (key: string) => {
    const value = doc[key];
    const obj = isObj(value) ? (value as JsonObject) : {};
    return (
      <div className="pe-f-versions">
        {VERSION_PARTS.map((part) => {
          const sub = obj[part];
          const text = typeof sub === 'number' ? String(sub) : typeof sub === 'string' ? sub : '';
          const issue = fieldIssue([key, part], sub);
          const partKey = pathText([key, part]);
          const custom = order.labels[partKey];
          const editing = renaming?.kind === 'field' && renaming.key === partKey;
          return (
            <div key={part} className="pe-f-version">
              {editing ? (
                <span className="pe-f-edit flex-1">
                  {editText('pe-f-rename', 'Название версии', FIELD_LABEL_MAX)}
                  {editButtons()}
                </span>
              ) : (
                <>
                  <span className="pe-f-version-label" title={custom ? `Исходное название: «${labelOf(part)}»` : undefined}>
                    {order.labelFor(partKey)}
                  </span>
                  <button
                    type="button"
                    ref={pencilRef}
                    className={cx('pe-f-rename-btn', custom && 'pe-f-renamed')}
                    title={custom ? `Переименовано из «${labelOf(part)}»` : 'Переименовать'}
                    aria-label={`Переименовать «${order.labelFor(partKey)}»`}
                    onClick={() => startRename({ kind: 'field', key: partKey }, order.labelFor(partKey))}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <div className="pe-unwrap">
                    <input
                      type="text"
                      className={`pe-ctl ${issue ? 'pe-ctl-bad' : ''}`}
                      value={text}
                      placeholder={placeholderOf(part)}
                      spellCheck={false}
                      aria-label={labelOf(part)}
                      onFocus={snapshot}
                      onChange={(e) => dispatch({ t: 'set', path: [key, part], value: e.target.value })}
                    />
                    {unitOf(part) && <span className="pe-unit">{unitOf(part)}</span>}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  /** Контрол карточки по фактическому типу значения; незнакомая форма — JSON-блок на месте. */
  const control = (key: string) => {
    const value = doc[key];
    if (key === 'startedVersion') return versionControl(key);

    if (value === undefined || value === null || typeof value === 'string') {
      const issue = fieldIssue([key], value);
      return (
        <input
          type="text"
          className={`pe-ctl ${issue ? 'pe-ctl-bad' : ''}`}
          value={typeof value === 'string' ? value : ''}
          placeholder={placeholderOf(key)}
          spellCheck={false}
          onFocus={snapshot}
          onChange={(e) => dispatch({ t: 'set', path: [key], value: e.target.value })}
        />
      );
    }

    if (typeof value === 'boolean') {
      return (
        <div className="flex items-center gap-3">
          <button
            type="button"
            role="switch"
            aria-checked={value}
            aria-label={order.labelFor(key)}
            className={`pe-switch ${value ? 'pe-switch-on' : ''}`}
            onClick={() => {
              snapshot();
              dispatch({ t: 'set', path: [key], value: !value });
            }}
          >
            <span className="pe-switch-knob" />
          </button>
          <span className="pe-meta pe-bool-text">{value ? 'true' : 'false'}</span>
        </div>
      );
    }

    if (typeof value === 'number') {
      return (
        <input
          type="number"
          className="pe-ctl pe-ctl-mono"
          value={value}
          placeholder={placeholderOf(key)}
          onFocus={snapshot}
          onChange={(e) =>
            dispatch({ t: 'set', path: [key], value: e.target.value === '' ? null : Number(e.target.value) })
          }
        />
      );
    }

    // массив или объект неожиданной формы — редактируем JSON-блоком прямо в карточке-секции
    return <Entry k={key} value={value} path={[key]} depth={0} onAddField={onAddField} />;
  };

  /** Карточка известного поля: обёртка с data-p (jumpTo) и data-pe-key (drag макета). */
  const card = (key: string) => (
    <div
      key={key}
      data-pe-key={key}
      data-p={pathText([key])}
      className={cx('pe-f', order.fieldClass(key), changed.has(pathText([key])) && 'pe-changed')}
    >
      {fieldHead(key)}
      {control(key)}
      {hintNode(key, fieldIssue([key], doc[key]) ?? undefined)}
    </div>
  );

  /**
   * Поле «Прочего»: та же карточка макета (grip, переименование, revert/удаление), но вместо
   * контрола — JSON-блок `Entry`; дубли шапки самого блока скрыты стилями (`.pe-js-body`).
   * Chevron сворачивания объекта — в шапке карточки сразу за грипом, как у обычных
   * объектов (`maxAmount`): стрелка на одном уровне с названием, а не строкой ниже.
   * Порядок и положение между секциями наследуются от макета — как у карточек.
   */
  const jsCard = (key: string) => {
    const obj = isObj(doc[key]) ? (doc[key] as JsonObject) : null;
    const closed = collapsedApi.isClosed([key], false);
    const toggle = obj ? (
      <button
        type="button"
        className="pe-tbtn"
        title={closed ? 'Развернуть объект' : 'Свернуть объект'}
        aria-label={closed ? 'Развернуть объект' : 'Свернуть объект'}
        onClick={() => dispatch({ t: 'collapse', path: [key], closed: !closed })}
      >
        <ChevronRight
          className={`h-5 w-5 shrink-0 text-black transition-transform duration-200 ${closed ? '' : 'rotate-90'}`}
          strokeWidth={3}
          aria-hidden
        />
      </button>
    ) : undefined;
    const badge = obj ? <span className="pe-badge pe-badge-obj">obj · {Object.keys(obj).length}</span> : undefined;
    const tools =
      obj && onAddField ? (
        <button type="button" className="pe-mini-btn" title={`Добавить поле в ${key}`} onClick={() => onAddField([key])}>
          <Plus className="h-3.5 w-3.5" />
          поле
        </button>
      ) : undefined;
    return (
      <div
        key={key}
        data-pe-key={key}
        data-p={pathText([key])}
        className={cx('pe-f', order.fieldClass(key), changed.has(pathText([key])) && 'pe-changed')}
      >
        {fieldHead(key, badge, toggle, tools)}
        <div className="pe-js-body">
          <Entry k={key} value={doc[key]} path={[key]} depth={0} onAddField={onAddField} />
        </div>
        {hintNode(key)}
      </div>
    );
  };

  /**
   * Карточки известных ключей и скалярных «своих» (элементы, добавленные со страницы), JSON-блоки
   * структур («Прочее»: объекты/массивы) — перестановка одна на всех.
   */
  const itemOf = (k: string) => {
    const v = doc[k];
    const structural = v !== null && typeof v === 'object';
    return NAME_CARD_KEYS.has(k) || !structural ? card(k) : jsCard(k);
  };

  /** Секция макета: карточки известных ключей, JSON-карточки прочих — перестановка одна на всех. */
  const groupSection = (section: { id: string; title: string; keys: string[] }, index: number) => {
    // пустые пользовательские разделы («+ раздел») показываем и раскрываем: это зоны дропа для полей
    const own = section.id.startsWith(CUSTOM_SECTION_PREFIX);
    // показываем только ключи, которые реально есть на экране: ключ мог быть удалён из документа
    const keys = section.keys.filter((k) => screen.keys.includes(k));
    if (keys.length === 0 && !own) return null;
    const open = !collapsedApi.isClosed([screen.id, section.id], keys.length === 0 ? false : index !== 0);
    const base = order.baseTitle(section.id);
    const renamed = section.title !== base;
    return (
      <section
        key={section.id}
        className={cx('pe-params-group', open ? '' : 'pe-group-closed', order.sectionClass(section.id))}
        {...order.sectionProps(section.id)}
      >
        <h2 className="pe-params-title">
          {renaming?.kind === 'section' && renaming.id === section.id ? (
            <span className="pe-params-edit">
              {editText('pe-rename-ctl', 'Название раздела', SECTION_TITLE_MAX)}
              {editButtons()}
            </span>
          ) : (
            <>
              <button
                type="button"
                className="pe-params-toggle"
                aria-expanded={open}
                onClick={() => collapsedApi.setClosed([screen.id, section.id], open)}
              >
                <span className="pe-grip" title="Перетащите раздел, чтобы изменить порядок" aria-hidden="true" {...order.sectionGripProps(section.id)}>
                  <GripVertical className="h-3.5 w-3.5" />
                </span>
                <span className="pe-params-htext" title={renamed ? `Исходное название: «${base}»` : undefined}>
                  {section.title}
                </span>
                <span className="drop pe-drop-blue" aria-hidden="true" />
                <span className="drop pe-drop-yellow" aria-hidden="true" />
                <ChevronDown
                  className={`ml-[3ch] h-5 w-5 shrink-0 text-[var(--pe-text)] transition-transform duration-300 ${open ? 'rotate-180' : ''}`}
                  strokeWidth={3}
                />
              </button>
              <button
                type="button"
                ref={pencilRef}
                className={cx('pe-params-rename', renamed && 'pe-params-renamed')}
                title={renamed ? `Переименовано из «${base}»` : 'Переименовать раздел'}
                aria-label={`Переименовать раздел «${section.title}»`}
                onClick={() => startRename({ kind: 'section', id: section.id }, section.title)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </h2>
        <div className={`grid transition-all duration-300 ease-in-out ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
          <div className="overflow-hidden">
            <div className="pe-grid">
              {keys.map((k) => itemOf(k))}
            </div>
          </div>
        </div>
      </section>
    );
  };

  // подписи элементов внутри JSON-блоков живут в этом же макете под ключом-путём
  // (`limits.subtitleLimit`) — блок «Прочего» правится как карточки: тот же карандаш,
  // то же хранилище и общий сброс; редактор на странице один — состояние `renaming` общее
  const labelsApi: FieldLabelsApi = {
    custom: (p) => order.labels[pathText(p)] ?? null,
    labelFor: (p) => order.labelFor(pathText(p)),
    baseFor: (p) => labelOf(metaKey(pathText(p)), false),
    editing: renaming?.kind === 'field' ? renaming.key : null,
    // подпись внутри элемента массива (`limits[0].key`) не сохраняется ни в одном хранилище —
    // единое правило §5.3 скрывает и этот карандаш (Д-20)
    can: (p) => pathText(p).length <= LAYOUT_KEY_MAX && viewEditableKey(pathText(p)),
    start: (p) => startRename({ kind: 'field', key: pathText(p) }, order.labelFor(pathText(p))),
    commit: (p, text) => {
      order.renameField(pathText(p), text);
      setRenaming(null);
    },
    cancel: () => setRenaming(null),
  };

  const anyOpen = order.layout.some((section, index) => {
    const own = section.id.startsWith(CUSTOM_SECTION_PREFIX);
    const keys = section.keys.filter((k) => screen.keys.includes(k));
    if (keys.length === 0 && !own) return false;
    return !collapsedApi.isClosed([screen.id, section.id], keys.length === 0 ? false : index !== 0);
  });

  return (
    <FieldLabelsContext.Provider value={labelsApi}>
      <div>
        <ScreenHero
          icon={iconOf(screen.keys[0])}
          title={screen.label}
          description={hintOf(screen.keys[0]) ?? undefined}
          keyline={`${screen.keys.map((k) => `root.${k}`).join(' · ')} · экран ${position.index} из ${position.total}`}
        >
          <CollapseControls anyOpen={anyOpen} onSections={setAllSections} />
          <button
            type="button"
            className="pe-mini-btn"
            onClick={() => order.addSection()}
            title="Новый блок страницы (раздел) — как «Основное»: переименовывается и наполняется перетаскиванием полей"
          >
            <Plus className="h-3.5 w-3.5" />
            блок
          </button>
          {onAddItem && (
            <button
              type="button"
              className="pe-mini-btn"
              onClick={onAddItem}
              title="Новый параметр верхнего уровня документа — появится блоком в «Прочем» этой страницы"
            >
              <Plus className="h-3.5 w-3.5" />
              элемент
            </button>
          )}
        </ScreenHero>

        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <p className="pe-meta">
            Правки карточек идут в документ `settings`. {orderMode === 'json'
              ? 'Режим «Порядок: JSON»: перестановка поля меняет порядок ключей в `settings`.'
              : 'Режим «Порядок: интерфейс»: перестановка поля меняет только порядок отображения, ключи в `settings` остаются как есть.'}{' '}
            Внутри JSON-блоков («Прочее») порядок детей — настройка вида, его меняют грипы.
          </p>
          {/* индикатор состояния вида — один чип в header редактора на все источники (§5.4, Д-8) */}
          {editHint && <span className="pe-meta">{editHint}</span>}
        </div>

        {order.layout.map(groupSection)}
      </div>
    </FieldLabelsContext.Provider>
  );
}

/** Кнопки «сохранить»/«отменить» не должны отнимать фокус у поля: иначе blur раньше схлопнет редактор. */
function keepFocus(e: MouseEvent) {
  e.preventDefault();
}
