'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Check, FileJson, FolderOpen, Pencil, Plus, SlidersHorizontal, Undo2, X } from 'lucide-react';
import { PARAM_META } from '@/lib/promoEditor/fieldMeta';
import { isCustomSection } from '@/lib/promoEditor/layoutView';
import { hasUnsavedParamChanges, validateDateRanges } from '@/lib/promoEditor/paramsImport';
import type { PromoParams } from '@/lib/promoEditor/types';
import ConfirmModal from './ConfirmModal';
import DateTimePicker from './DateTimePicker';
import ParamsJsonModal from './ParamsJsonModal';
import ParamsTemplateModal from './ParamsTemplateModal';
import ScreenHero, { type HeroPrimaryActions } from './ScreenHero';
import { useCollapsed, useDispatch } from './fields/contexts';
import { cx } from './fields/dragContext';
import { PARAMS } from './state';
import { FIELD_HINT_MAX, FIELD_LABEL_MAX, SECTION_TITLE_MAX, type ParamsLayoutApi } from './useParamsLayout';

type Props = {
  params: PromoParams;
  fieldErrors: Record<string, string>;
  /** id сохранённой промоакции — показать справочную строку */
  id: number | null;
  /** макет страницы: порядок разделов и полей, названия и подписи — им владеет `PromoEditor` */
  order: ParamsLayoutApi<keyof PromoParams>;
  /** edit-режим: хинт «куда уедут правки вида» (ТЗ Р-4) */
  editHint?: string;
  /** первичные действия hero: «Сохранить» и «Отменить» (как в DocScreen) */
  primary?: HeroPrimaryActions;
};

/** Что сейчас переименовывают: заголовок раздела, название поля или его пояснение — правка одна за раз. */
type Renaming = { kind: 'section'; id: string } | { kind: 'field'; key: keyof PromoParams } | { kind: 'hint'; key: keyof PromoParams };

const DATE_FIELDS = new Set(['start_datetime', 'end_datetime', 'join_start_datetime', 'join_end_datetime']);
const REQUIRED_FIELDS = new Set<keyof PromoParams>(['name', 'type', 'description', 'class', 'channel']);

export default function ParamsScreen({ params, fieldErrors, id, order, editHint, primary }: Props) {
  const dispatch = useDispatch();
  const snapshot = () => dispatch({ t: 'snapshot' });
  const collapsedApi = useCollapsed();
  const [renaming, setRenaming] = useState<Renaming | null>(null);
  const [draft, setDraft] = useState('');
  const renameInput = useRef<HTMLInputElement | null>(null);
  const focusPencil = useRef(false);

  const [layoutEditMode, setLayoutEditMode] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [pendingImport, setPendingImport] = useState<{ params: PromoParams; label: string } | null>(null);
  const baselineRef = useRef<PromoParams>(params);
  const prevIdRef = useRef<number | null>(id);

  useEffect(() => {
    if (prevIdRef.current !== id) {
      prevIdRef.current = id;
      baselineRef.current = params;
    }
  }, [id, params]);

  const dateRangeErrors = useMemo(() => validateDateRanges(params), [params]);

  const allErrors = useMemo(() => {
    const merged: Record<string, string> = {};
    for (const key of Object.keys(PARAM_META) as (keyof PromoParams)[]) {
      const msg = fieldErrors[key] ?? dateRangeErrors[key];
      if (msg) merged[key] = msg;
    }
    return merged;
  }, [fieldErrors, dateRangeErrors]);

  const errorKeys = useMemo(() => Object.keys(allErrors) as (keyof PromoParams)[], [allErrors]);

  const requiredStats = useMemo(() => {
    const reqKeys = (Object.keys(PARAM_META) as (keyof PromoParams)[]).filter((k) => REQUIRED_FIELDS.has(k));
    const filled = reqKeys.filter((k) => {
      const v = params[k];
      return typeof v === 'boolean' ? true : String(v ?? '').trim().length > 0;
    }).length;
    return { total: reqKeys.length, filled };
  }, [params]);

  const isDirty = useMemo(() => hasUnsavedParamChanges(params, baselineRef.current), [params]);

  const visibleSections = order.layout;

  const allExpanded = useMemo(
    () =>
      visibleSections.length > 0 &&
      visibleSections.every((sec, idx) => !collapsedApi.isClosed([PARAMS, sec.id], idx !== 0)),
    [visibleSections, collapsedApi],
  );

  const toggleAllSections = () => {
    const nextClosed = allExpanded;
    for (const sec of visibleSections) {
      collapsedApi.setClosed([PARAMS, sec.id], nextClosed);
    }
  };

  const jumpToField = useCallback(
    (key: keyof PromoParams) => {
      const sec = order.layout.find((s) => s.keys.includes(key));
      if (sec) collapsedApi.setClosed([PARAMS, sec.id], false);
      setTimeout(() => {
        const input = document.getElementById(`input-${key}`);
        const card = document.querySelector<HTMLElement>(`[data-p="params.${key}"]`);
        const target = input ?? card;
        if (!target) return;
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (input && typeof (input as HTMLInputElement).focus === 'function') {
          (input as HTMLInputElement).focus();
        }
      }, 30);
    },
    [order.layout, collapsedApi],
  );

  const applyImportedParams = (nextParams: PromoParams, label: string) => {
    if (hasUnsavedParamChanges(params, baselineRef.current)) {
      setPendingImport({ params: nextParams, label });
      return;
    }
    dispatch({ t: 'setParams', params: nextParams });
    setTplOpen(false);
    setJsonOpen(false);
  };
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

  /** Поле правки и его кнопки — общие для заголовка раздела и шапки поля, различаются только классы. */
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

  /** Шапка карточки поля: грип, название (в режиме вида — карандаш), обязательность, ключ колонки и счётчик символов. */
  const fieldHead = (key: keyof PromoParams, charCounter?: ReactNode) => {
    const custom = order.labels[key];
    const meta = PARAM_META[key];
    const editing = renaming?.kind === 'field' && renaming.key === key;
    return (
      <div className="pe-field-head">
        <div className="pe-field-labels">
          <span
            className="pe-layout-tool pe-grip"
            title="Перетащите поле, чтобы переставить или перенести в другой раздел"
            aria-hidden="true"
            {...order.fieldGripProps(key)}
          >
            ⋮⋮
          </span>
          {editing ? (
            <span className="pe-f-edit">
              {editText('pe-f-rename', 'Название поля', FIELD_LABEL_MAX)}
              {editButtons()}
            </span>
          ) : (
            <>
              <label
                className="pe-field-title"
                htmlFor={`input-${key}`}
                title={custom ? `Исходное название: «${meta.label}»` : undefined}
              >
                {order.labelFor(key)}
              </label>
              {REQUIRED_FIELDS.has(key) && (
                <>
                  <span className="pe-req-star" title="Обязательное поле">
                    *
                  </span>
                  <span className="pe-req-tag">обязат.</span>
                </>
              )}
              <span className="pe-field-key">{key}</span>
              <button
                type="button"
                ref={pencilRef}
                className={cx('pe-icon-btn pe-layout-tool', custom && 'is-custom')}
                title={custom ? `Переименовано из «${meta.label}»` : 'Переименовать поле'}
                aria-label={`Переименовать поле «${order.labelFor(key)}»`}
                onClick={() => startRename({ kind: 'field', key }, order.labelFor(key))}
              >
                ✎
              </button>
            </>
          )}
        </div>
        <div className="pe-field-right">{charCounter}</div>
      </div>
    );
  };

  /** Пояснение к полю: скрыто в покое, раскрывается при фокусе или в режиме «Настройка вида»; при ошибке строка занята ошибкой. */
  const hintNode = (key: keyof PromoParams, error?: string) => {
    if (error) return <div className="pe-issue">! {error}</div>;
    const hint = order.hintFor(key);
    const custom = order.hints[key];
    if (renaming?.kind === 'hint' && renaming.key === key) {
      return (
        <div className="pe-hint-edit mt-1.5">
          {editText('pe-hint-ctl', 'Пояснение к параметру', FIELD_HINT_MAX)}
          {editButtons()}
        </div>
      );
    }
    return (
      <div className="pe-hint">
        {hint && (
          <span title={custom ? `Исходное пояснение: «${PARAM_META[key].hint}»` : undefined}>
            {hint}
          </span>
        )}
        <button
          type="button"
          ref={pencilRef}
          className={cx('pe-icon-btn pe-layout-tool', custom && 'is-custom')}
          title={custom ? `Исходное пояснение: «${PARAM_META[key].hint}»` : hint ? 'Изменить пояснение' : 'Добавить пояснение'}
          aria-label={`Изменить пояснение к «${order.labelFor(key)}»`}
          onClick={() => startRename({ kind: 'hint', key }, hint)}
        >
          ✎
        </button>
      </div>
    );
  };

  return (
    <div className={cx('pe-params-screen', layoutEditMode && 'layout-edit-on')}>
      <ScreenHero
        icon={SlidersHorizontal}
        title="Параметры промоакции"
        description={
          <>
            Колонки таблицы promotions. То, что настроите на остальных экранах, уйдёт в <code>settings</code> целиком.
          </>
        }
        keyline={`${id !== null ? `Редактируется запись id=${id}` : 'Новая запись — сохранение создаст строку в promotions'} · ${isDirty ? 'есть несохранённые правки' : 'без несохранённых правок'}${editHint ? ` · ${editHint}` : ''}`}
        mode={{
          builder: layoutEditMode,
          onToggle: () => setLayoutEditMode((v) => !v),
          title: 'Режим конструктора: переименовывайте и переставляйте разделы и поля',
        }}
        primary={primary}
        statsContent={
          <>
            <span
              className={cx(
                'pe-stat-badge',
                requiredStats.filled === requiredStats.total ? 'pe-stat-ok' : 'pe-stat-warn',
              )}
            >
              Обязательные: {requiredStats.filled} из {requiredStats.total}
            </span>
            <span className={cx('pe-stat-badge', errorKeys.length === 0 ? 'pe-stat-ok' : 'pe-stat-err')}>
              {errorKeys.length === 0 ? 'Ошибок нет' : `Ошибок: ${errorKeys.length}`}
            </span>
            {errorKeys.length > 0 && (
              <div className="pe-error-chips">
                {errorKeys.map((k) => (
                  <button
                    key={k}
                    type="button"
                    className="pe-error-chip"
                    title={allErrors[k]}
                    onClick={() => jumpToField(k)}
                  >
                    {k}
                  </button>
                ))}
              </div>
            )}
          </>
        }
      >
        <button
          type="button"
          className="pe-hero-btn pe-hero-btn-ghost"
          title={allExpanded ? 'Свернуть все разделы' : 'Развернуть все разделы'}
          onClick={toggleAllSections}
        >
          {allExpanded ? 'Свернуть всё' : 'Развернуть всё'}
        </button>
      </ScreenHero>

      {layoutEditMode && (
        <div className="pe-constructor-bar" role="region" aria-label="Панель режима конструктора">
          <div className="pe-constructor-bar-info">
            <Pencil className="h-4 w-4 shrink-0" />
            <span>
              Режим конструктора: переименовывайте и переставляйте разделы и поля или используйте панель действий
            </span>
          </div>
          <div className="pe-constructor-bar-actions">
            <button
              type="button"
              className="pe-constructor-btn pe-constructor-btn-primary"
              title="Добавить пустой раздел"
              onClick={() => order.addSection()}
            >
              <Plus className="h-3.5 w-3.5" />
              Добавить раздел
            </button>
            <button
              type="button"
              className="pe-constructor-btn"
              onClick={() => setTplOpen(true)}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Из шаблона
            </button>
            <button
              type="button"
              className="pe-constructor-btn"
              onClick={() => setJsonOpen(true)}
            >
              <FileJson className="h-3.5 w-3.5" />
              Из JSON
            </button>
            {primary && (
              <button
                type="button"
                className="pe-constructor-btn"
                onClick={primary.onUndo}
                disabled={!primary.canUndo}
                title="Отменить последнее изменение (⌘Z)"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Отменить
              </button>
            )}
            <button
              type="button"
              className="pe-constructor-btn"
              onClick={() => setLayoutEditMode(false)}
            >
              Готово
            </button>
          </div>
        </div>
      )}

      {visibleSections.map((section, index) => {
        const open = !collapsedApi.isClosed([PARAMS, section.id], index !== 0);
        const errorCount = section.keys.filter((key) => allErrors[key]).length;
        const reqInGroup = section.keys.filter((key) => REQUIRED_FIELDS.has(key));
        const reqFilled = reqInGroup.filter((key) => {
          const v = params[key];
          return typeof v === 'boolean' ? true : String(v ?? '').trim().length > 0;
        }).length;
        const base = order.baseTitle(section.id);
        const renamed = section.title !== base;
        const canDeleteSection = isCustomSection(section.id) && section.keys.length === 0;
        const secGrip = order.sectionGripProps(section.id);

        return (
          <section
            key={section.id}
            className={cx('pe-section', order.sectionClass(section.id))}
            {...order.sectionProps(section.id)}
          >
            <div
              className="pe-section-head"
              onClick={() => collapsedApi.setClosed([PARAMS, section.id], open)}
            >
              <div className="pe-section-title-wrap">
                <span
                  className="pe-layout-tool pe-grip"
                  title="Переместить раздел"
                  aria-hidden="true"
                  {...secGrip}
                  onClick={(e) => {
                    e.stopPropagation();
                    secGrip.onClick?.(e);
                  }}
                >
                  ⋮⋮
                </span>
                <span className={cx('pe-section-chevron', open && 'open')}>▾</span>
                {renaming?.kind === 'section' && renaming.id === section.id ? (
                  <span className="pe-params-edit" onClick={(e) => e.stopPropagation()}>
                    {editText('pe-rename-ctl', 'Название раздела', SECTION_TITLE_MAX)}
                    {editButtons()}
                  </span>
                ) : (
                  <>
                    <h2
                      className="pe-section-title"
                      title={renamed ? `Исходное название: «${base}»` : undefined}
                    >
                      {section.title}
                    </h2>
                    <button
                      type="button"
                      ref={pencilRef}
                      className={cx('pe-icon-btn pe-layout-tool', renamed && 'is-custom')}
                      title={renamed ? `Переименовано из «${base}»` : 'Переименовать раздел'}
                      aria-label={`Переименовать раздел «${section.title}»`}
                      onClick={(e) => {
                        e.stopPropagation();
                        startRename({ kind: 'section', id: section.id }, section.title);
                      }}
                    >
                      ✎
                    </button>
                  </>
                )}
              </div>

              <div className="pe-section-meta">
                {reqInGroup.length > 0 && (
                  <span className="pe-req-counter">
                    Обязательные: {reqFilled}/{reqInGroup.length}
                  </span>
                )}
                {errorCount > 0 && (
                  <span className="pe-badge-warn" title={`Ошибок в разделе: ${errorCount}`}>
                    {errorCount}
                  </span>
                )}
                {canDeleteSection && (
                  <button
                    type="button"
                    className="pe-icon-btn"
                    title="Удалить пустой блок"
                    aria-label={`Удалить пустой раздел «${section.title}»`}
                    onClick={(e) => {
                      e.stopPropagation();
                      order.deleteSection(section.id);
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {!open && section.keys.length > 0 && (
              <div className="pe-collapsed-chips">
                {section.keys.map((key) => {
                  const hasErr = Boolean(allErrors[key]);
                  const val = params[key];
                  const filled =
                    typeof val === 'boolean' ? val : String(val ?? '').trim().length > 0;
                  const dotCls = hasErr ? 'err' : filled ? 'filled' : '';
                  return (
                    <button
                      key={key}
                      type="button"
                      className={cx('pe-collapsed-chip', hasErr && 'is-err')}
                      title={`Перейти к параметру ${key}`}
                      onClick={() => jumpToField(key)}
                    >
                      <span className={cx('pe-chip-dot', dotCls)} />
                      {order.labelFor(key)}
                    </button>
                  );
                })}
              </div>
            )}

            {open && (
              <div className="pe-section-body">
                {section.keys.length === 0 ? (
                  <div className="pe-empty-section">
                    Пустой блок. Переименуйте заголовок или перетащите сюда параметры в режиме настройки вида.
                  </div>
                ) : (
                  section.keys.map((key) => {
                    const meta = PARAM_META[key];
                    const value = params[key];
                    const error = allErrors[key];

                    if (typeof value === 'boolean') {
                      return (
                        <div
                          key={key}
                          data-pe-key={key}
                          data-p={`params.${key}`}
                          className={cx('pe-field', error && 'has-error', order.fieldClass(key))}
                        >
                          {fieldHead(key)}
                          <div className="pe-switch-row">
                            <div className="pe-chip-group" role="group" aria-label={order.labelFor(key)}>
                              <button
                                type="button"
                                className="pe-form-chip"
                                aria-pressed={value}
                                onClick={() => {
                                  if (!value) {
                                    snapshot();
                                    dispatch({ t: 'param', key, value: true });
                                  }
                                }}
                              >
                                Включено (true)
                              </button>
                              <button
                                type="button"
                                className="pe-form-chip"
                                aria-pressed={!value}
                                onClick={() => {
                                  if (value) {
                                    snapshot();
                                    dispatch({ t: 'param', key, value: false });
                                  }
                                }}
                              >
                                Выключено (false)
                              </button>
                            </div>
                          </div>
                          {hintNode(key, error)}
                        </div>
                      );
                    }

                    const isDate = DATE_FIELDS.has(key);
                    const isNumber = key === 'duration' || key === 'priority' || key === 'version';
                    const strVal = String(value ?? '');
                    const charCounter = meta.max ? (
                      <span className={cx('pe-char-count', strVal.length > meta.max && 'over')}>
                        {strVal.length}/{meta.max}
                      </span>
                    ) : null;

                    return (
                      <div
                        key={key}
                        data-pe-key={key}
                        data-p={`params.${key}`}
                        className={cx('pe-field', error && 'has-error', order.fieldClass(key))}
                      >
                        {fieldHead(key, charCounter)}
                        {isDate ? (
                          <DateTimePicker
                            id={`input-${key}`}
                            value={strVal}
                            placeholder={meta.ph}
                            hasError={Boolean(error)}
                            onSnapshot={snapshot}
                            onChange={(v) => dispatch({ t: 'param', key, value: v })}
                            relativeTo={
                              key === 'end_datetime'
                                ? { value: params.start_datetime, label: 'начала' }
                                : key === 'join_end_datetime'
                                  ? { value: params.join_start_datetime, label: 'начала заявок' }
                                  : undefined
                            }
                            rangeEnd={
                              key === 'start_datetime'
                                ? params.end_datetime
                                : key === 'join_start_datetime'
                                  ? params.join_end_datetime
                                  : undefined
                            }
                          />
                        ) : (
                          <input
                            id={`input-${key}`}
                            type={isNumber ? 'number' : 'text'}
                            step={isNumber ? 1 : undefined}
                            className="pe-input"
                            value={strVal}
                            placeholder={meta.ph}
                            spellCheck={false}
                            onFocus={snapshot}
                            onChange={(e) => dispatch({ t: 'param', key, value: e.target.value })}
                          />
                        )}
                        {hintNode(key, error)}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </section>
        );
      })}

      <p className="pe-footer-note">
        Поля <code>id</code>, <code>update_datetime</code> и документ <code>settings</code> на этой странице не изменяются.
      </p>

      <ParamsTemplateModal
        open={tplOpen}
        onClose={() => setTplOpen(false)}
        onSelect={(nextParams, sourceLabel) => applyImportedParams(nextParams, `шаблон «${sourceLabel}»`)}
      />

      <ParamsJsonModal
        open={jsonOpen}
        onClose={() => setJsonOpen(false)}
        onImport={(nextParams) => applyImportedParams(nextParams, 'импорт JSON')}
      />

      {pendingImport && (
        <ConfirmModal
          title="Перезаписать несохранённые параметры?"
          body={`Применить ${pendingImport.label}? Текущие несохранённые изменения в полях параметров будут заменены (действие можно отменить через Undo).`}
          confirmLabel="Перезаписать"
          onConfirm={() => {
            dispatch({ t: 'setParams', params: pendingImport.params });
            setPendingImport(null);
            setTplOpen(false);
            setJsonOpen(false);
          }}
          onClose={() => setPendingImport(null)}
        />
      )}
    </div>
  );
}

/** Кнопки «сохранить»/«отменить» не должны отнимать фокус у поля: иначе blur раньше схлопнет редактор. */
function keepFocus(e: MouseEvent) {
  e.preventDefault();
}
