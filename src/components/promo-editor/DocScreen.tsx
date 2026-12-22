'use client';

import { Pencil, Plus, Undo2, Upload } from 'lucide-react';
import { SCREEN_TABS, iconOf, tabOfKey } from '@/lib/promoEditor/fieldMeta';
import { resolveTabId } from '@/lib/promoEditor/jsonSlices';
import { summarizeVal } from '@/lib/promoEditor/docModel';
import type { JsonObject, JsonPath, ScreenDef } from '@/lib/promoEditor/types';
import ArrayField from './fields/ArrayField';
import CollapseControls from './CollapseControls';
import Entry from './fields/Entry';
import NodeHint from './fields/NodeHint';
import ScalarField from './fields/ScalarField';
import ScreenHero, { type HeroPrimaryActions } from './ScreenHero';
import { screenStats, type ScreenIssue } from '@/lib/promoEditor/screenStats';
import { useBlank, useBuilder, useBuilderLike, useCollapsed, useDispatch, useScreenViews } from './fields/contexts';

type Props = {
  screen: ScreenDef;
  doc: JsonObject;
  onAddField: (path: JsonPath) => void;
  position: { index: number; total: number };
  /** активная вкладка каждого экрана — в EditorState, чтобы о ней знала JSON-панель */
  vtabs: Record<string, string>;
  onTab: (screen: string, tab: string) => void;
  /** импорт JSON-фрагмента в экран (видна только в builder-режиме) */
  onImportJson?: () => void;
  /** первичные действия hero — те же колбэки, что у кнопок глобальной шапки (дублирование по ТЗ) */
  primary?: HeroPrimaryActions;
  /** замечания документа целиком: экран выбирает свои и показывает чипами в hero */
  issues?: ScreenIssue[];
  /** переход к полю с замечанием (раскрывает предков и скроллит) */
  onJumpIssue?: (path: JsonPath) => void;
  /** переименование заголовка экрана в режиме конструктора (возврат строки — ошибка валидации) */
  onRenameTitle?: (nextTitle: string) => string | null;
};

export default function DocScreen({
  screen,
  doc,
  onAddField,
  position,
  vtabs,
  onTab,
  onImportJson,
  primary,
  issues,
  onJumpIssue,
  onRenameTitle,
}: Props) {
  const value = doc[screen.id];
  const blank = useBlank();
  const builder = useBuilder();
  const builderLike = useBuilderLike();
  const collapsedApi = useCollapsed();
  const dispatch = useDispatch();
  const view = useScreenViews();
  // вкладки — промо-конфигурация SCREEN_TABS: в blank ИЛИ builder-режиме экрана — не показывать
  const cfg = builderLike ? undefined : SCREEN_TABS[screen.id];
  const isObjValue = value !== null && typeof value === 'object' && !Array.isArray(value);

  const docKeys = isObjValue ? Object.keys(value as JsonObject) : [];
  // порядок детей экрана — настройка вида (Д-16): на экранах с вкладками детей перечисляет сам
  // DocScreen, поэтому порядок применяется здесь; во всех остальных случаях это делает ObjectField
  const keys = view ? view.orderedKeys([screen.id], docKeys) : docKeys;
  // ключи «сборного» экрана показываем в порядке документа: иначе перестановка не будет видна
  const docOrder = Object.keys(doc);
  const groupKeys = screen.keys.slice().sort((a, b) => docOrder.indexOf(a) - docOrder.indexOf(b));
  const activeTab = cfg && isObjValue ? resolveTabId(cfg, value, vtabs[screen.id]) : null;
  const visibleKeys =
    cfg && activeTab && isObjValue
      ? keys.filter((k) => tabOfKey(cfg, k) === activeTab)
      : keys;

  const hasRootKey = value !== undefined;
  const keyline =
    screen.group || !hasRootKey
      ? groupKeys.length
        ? groupKeys.map((k) => `root.${k}`).join(' · ')
        : 'пустой экран'
      : `root.${screen.id}`;
  const summary =
    screen.group || !hasRootKey
      ? groupKeys.length
        ? groupKeys.map((k) => `${k}: ${summarizeVal(doc[k])}`).join(' · ')
        : '0 полей'
      : summarizeVal(value);
  const allowHeaderAdd = !screen.group && (isObjValue || !hasRootKey);
  // метрики hero: только если есть куда прыгать по чипу ошибки
  const stats = onJumpIssue
    ? { ...screenStats(doc, screen, issues ?? []), onJump: onJumpIssue }
    : undefined;

  const isNodeOpen = (v: unknown, path: JsonPath): boolean => {
    if (Array.isArray(v)) {
      return builderLike
        ? !collapsedApi.isClosed(path, false)
        : v.some((_, i) => !collapsedApi.isClosed([...path, i], false));
    }
    if (v !== null && typeof v === 'object') {
      return !collapsedApi.isClosed(path, false);
    }
    return builderLike && !collapsedApi.isClosed(path, false);
  };

  const anyOpen =
    screen.group || !hasRootKey
      ? groupKeys.some((k) => isNodeOpen(doc[k], [k]))
      : Array.isArray(value)
        ? isNodeOpen(value, [screen.id])
        : isObjValue && cfg && activeTab
          ? visibleKeys.some((k) => isNodeOpen((value as JsonObject)[k], [screen.id, k]))
          : isObjValue
            ? !collapsedApi.isClosed([screen.id], false)
            : builderLike && !collapsedApi.isClosed([screen.id], false);

  const heroDescription = !screen.group && view ? view.textFor([screen.id], 'hint') : '';
  const canEditHeroDesc = builderLike && !screen.group && !!view?.canText([screen.id], 'hint');

  // класс-неймспейс режима «Конструктор»: включает фон карточек «Параметров промоакции»
  // для блоков дерева (globals.css, html:not(.dark) .pe-builder-tree …). Blank и promo — без класса.
  return (
    <div className={builder ? 'pe-doc-screen pe-builder-tree' : 'pe-doc-screen'}>
      <ScreenHero
        icon={iconOf(screen.keys[0])}
        title={screen.label}
        description={heroDescription}
        descriptionText={heroDescription}
        onEditTitle={builderLike && !screen.group ? onRenameTitle : undefined}
        onEditDescription={canEditHeroDesc && view ? (next) => view.setText([screen.id], 'hint', next) : undefined}
        keyline={`${keyline} · ${summary} · экран ${position.index} из ${position.total}`}
        mode={
          !blank && !screen.group
            ? { builder, onToggle: () => dispatch({ t: 'toggleBuilder', screen: screen.id }) }
            : undefined
        }
        primary={primary}
        stats={stats}
      >
        <CollapseControls anyOpen={anyOpen} />
      </ScreenHero>

      {!blank && !screen.group && builder && (
        <div className="pe-constructor-bar" role="region" aria-label="Панель режима конструктора">
          <div className="pe-constructor-bar-info">
            <Pencil className="h-4 w-4 shrink-0" />
            <span>
              Режим конструктора: переименовывайте и переставляйте поля, настраивайте свойства узлов или используйте панель действий
            </span>
          </div>
          <div className="pe-constructor-bar-actions">
            {allowHeaderAdd && (
              <button
                type="button"
                className="pe-constructor-btn pe-constructor-btn-primary"
                onClick={() => onAddField(isObjValue ? [screen.id] : [])}
              >
                <Plus className="h-3.5 w-3.5" />
                Добавить поле
              </button>
            )}
            {onImportJson && (
              <button
                type="button"
                className="pe-constructor-btn"
                onClick={onImportJson}
                title="Импортировать JSON-фрагмент в экран"
              >
                <Upload className="h-3.5 w-3.5" />
                Из JSON
              </button>
            )}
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
              onClick={() => dispatch({ t: 'toggleBuilder', screen: screen.id })}
            >
              Готово
            </button>
          </div>
        </div>
      )}

      {cfg && isObjValue && (
        <div className="mb-4 flex flex-wrap gap-2" role="tablist">
          {cfg.map((t) => {
            const tabKeys = Object.keys(value as JsonObject).filter((k) => tabOfKey(cfg, k) === t.id);
            const on = t.id === activeTab;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                className={`pe-tab ${on ? 'pe-tab-on' : ''}`}
                onClick={() => onTab(screen.id, t.id)}
              >
                {t.label}
                <span className="pe-tab-n">{tabKeys.length}</span>
              </button>
            );
          })}
        </div>
      )}

      {screen.group ? (
        <div className="pe-grid">
          {groupKeys.map((k) => (
            <Entry key={k} k={k} value={doc[k]} path={[k]} depth={0} onAddField={onAddField} />
          ))}
        </div>
      ) : !hasRootKey ? (
        groupKeys.length > 0 ? (
          <div className="pe-grid">
            {groupKeys.map((k) => (
              <Entry key={k} k={k} value={doc[k]} path={[k]} depth={0} onAddField={onAddField} />
            ))}
          </div>
        ) : (
          <div className="pe-f flex flex-col items-start gap-3 py-5">
            <span className="pe-meta">Экран пока пуст — добавьте первое поле или импортируйте JSON-фрагмент.</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="pe-mini-btn" onClick={() => onAddField([])}>
                <Plus className="h-3.5 w-3.5" />
                Добавить поле
              </button>
              {onImportJson && (
                <button type="button" className="pe-mini-btn" onClick={onImportJson}>
                  <Upload className="h-3.5 w-3.5" />
                  Импорт JSON
                </button>
              )}
            </div>
          </div>
        )
      ) : Array.isArray(value) ? (
        <ArrayField k={screen.id} value={value} path={[screen.id]} depth={0} onAddField={onAddField} />
      ) : isObjValue && cfg && activeTab ? (
        // экран с вкладками: поля активной вкладки показываем напрямую, как задали вкладки;
        // узла-обёртки здесь нет, поэтому пояснение экрана рисуем в конце страницы (§5.3)
        <>
          <div className="pe-grid">
            {visibleKeys.map((k) => (
              <Entry key={k} k={k} value={(value as JsonObject)[k]} path={[screen.id, k]} depth={0} onAddField={onAddField} />
            ))}
          </div>
          <NodeHint k={screen.label} path={[screen.id]} />
        </>
      ) : isObjValue ? (
        // сам объект — параметр страницы: показываем его блоком (шапка `key · obj · N`),
        // поля внутри — страница = JSON: root.<screen> это и есть этот объект
        <Entry k={screen.id} value={value} path={[screen.id]} depth={0} onAddField={onAddField} />
      ) : (
        <ScalarField k={screen.id} value={value as string | number | boolean | null} path={[screen.id]} />
      )}
    </div>
  );
}
