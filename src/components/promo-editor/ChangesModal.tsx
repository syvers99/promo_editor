'use client';

import { CornerUpLeft, RotateCcw, X } from 'lucide-react';
import type { ScreenMetaChange } from '@/lib/promoEditor/changes';
import { getByPath, parsePathText } from '@/lib/promoEditor/docModel';
import { PARAM_META } from '@/lib/promoEditor/fieldMeta';
import type { JsonObject, JsonPath, PromoParams } from '@/lib/promoEditor/types';
import { useFocusTrap } from './useFocusTrap';

type Props = {
  baseline: JsonObject;
  doc: JsonObject;
  changed: ReadonlySet<string>;
  baselineParams: PromoParams;
  params: PromoParams;
  paramChanges: readonly (keyof PromoParams)[];
  screenMetaChanges: readonly ScreenMetaChange[];
  onClose: () => void;
  onJump: (path: JsonPath) => void;
  onRevert: (path: JsonPath) => void;
  onJumpParam: (key: keyof PromoParams) => void;
  onRevertParam: (key: keyof PromoParams) => void;
  onJumpScreen: (screenId: string) => void;
  onJumpOverview: () => void;
  onRevertScreenTitle: (screenId: string, title: string) => void;
  onRemoveAddedScreen: (screenId: string) => void;
  onResetAll: () => void;
};

function showVal(v: unknown): string {
  if (v === undefined) return '∅ нет';
  const s = JSON.stringify(v);
  return s.length > 46 ? s.slice(0, 46) + '…' : s;
}

/** Модалка «Изменения» — порт chgOvl/renderChanges: отличия от baseline, переход и возврат. */
export default function ChangesModal({
  baseline,
  doc,
  changed,
  baselineParams,
  params,
  paramChanges,
  screenMetaChanges,
  onClose,
  onJump,
  onRevert,
  onJumpParam,
  onRevertParam,
  onJumpScreen,
  onJumpOverview,
  onRevertScreenTitle,
  onRemoveAddedScreen,
  onResetAll,
}: Props) {
  const rows = [...changed].sort();
  const totalCount = paramChanges.length + rows.length + screenMetaChanges.length;
  const trapRef = useFocusTrap<HTMLDivElement>();

  return (
    <div className="pe-modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={trapRef} className="pe-modal pe-modal-wide animate-scale-in" role="dialog" aria-modal="true" aria-label="Изменения">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="pe-scr-title !text-lg">Изменения · {totalCount}</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="pe-mini-btn"
              disabled={totalCount === 0}
              onClick={() => {
                // опасное действие — как «Удалить»: без подтверждения не срабатывает
                if (window.confirm(`Сбросить все правки? Документ вернётся к исходному состоянию (${totalCount} изм.).`)) {
                  onResetAll();
                }
              }}
              title="Вернуть документ к исходному состоянию"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Сбросить все
            </button>
            <button type="button" className="pe-tbtn" onClick={onClose} aria-label="Закрыть">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        {totalCount === 0 ? (
          <p className="pe-meta py-4">Отличий от исходного состояния нет 🎉</p>
        ) : (
          <ul className="pe-chglist">
            {paramChanges.map((key) => (
              <li key={`param:${key}`} className="pe-chgrow">
                <span className="pe-chgpath" title={key}>
                  Параметры · {PARAM_META[key].label}
                </span>
                <span className="pe-chgvals">
                  <span className="pe-chg-was">{showVal(baselineParams[key])}</span> →{' '}
                  <span className="pe-chg-now">{showVal(params[key])}</span>
                </span>
                <span className="flex gap-1">
                  <button type="button" className="pe-mini-btn" onClick={() => onJumpParam(key)}>
                    перейти
                  </button>
                  <button type="button" className="pe-mini-btn" onClick={() => onRevertParam(key)}>
                    <CornerUpLeft className="h-3.5 w-3.5" />
                    вернуть
                  </button>
                </span>
              </li>
            ))}
            {rows.map((ps) => {
              const p = parsePathText(ps);
              return (
                <li key={ps} className="pe-chgrow">
                  <span className="pe-chgpath" title={ps}>
                    {ps}
                  </span>
                  <span className="pe-chgvals">
                    <span className="pe-chg-was">{showVal(getByPath(baseline, p))}</span> →{' '}
                    <span className="pe-chg-now">{showVal(getByPath(doc, p))}</span>
                  </span>
                  <span className="flex gap-1">
                    <button type="button" className="pe-mini-btn" onClick={() => onJump(p)}>
                      перейти
                    </button>
                    <button type="button" className="pe-mini-btn" onClick={() => onRevert(p)}>
                      <CornerUpLeft className="h-3.5 w-3.5" />
                      вернуть
                    </button>
                  </span>
                </li>
              );
            })}
            {screenMetaChanges.map((c) => {
              if (c.kind === 'rename') {
                return (
                  <li key={`rename:${c.screenId}`} className="pe-chgrow">
                    <span className="pe-chgpath" title={`Экран ${c.screenId}`}>
                      Экран «{c.toTitle}» (название)
                    </span>
                    <span className="pe-chgvals">
                      <span className="pe-chg-was">{showVal(c.fromTitle)}</span> →{' '}
                      <span className="pe-chg-now">{showVal(c.toTitle)}</span>
                    </span>
                    <span className="flex gap-1">
                      <button type="button" className="pe-mini-btn" onClick={() => onJumpScreen(c.screenId)}>
                        перейти
                      </button>
                      <button type="button" className="pe-mini-btn" onClick={() => onRevertScreenTitle(c.screenId, c.fromTitle)}>
                        <CornerUpLeft className="h-3.5 w-3.5" />
                        вернуть
                      </button>
                    </span>
                  </li>
                );
              }
              if (c.kind === 'addEmpty') {
                return (
                  <li key={`addEmpty:${c.screenId}`} className="pe-chgrow">
                    <span className="pe-chgpath" title={`Экран ${c.screenId}`}>
                      Экран «{c.title}»
                    </span>
                    <span className="pe-chgvals">
                      <span className="pe-chg-was">∅ нет</span> →{' '}
                      <span className="pe-chg-now">пустой экран</span>
                    </span>
                    <span className="flex gap-1">
                      <button type="button" className="pe-mini-btn" onClick={() => onJumpScreen(c.screenId)}>
                        перейти
                      </button>
                      <button type="button" className="pe-mini-btn" onClick={() => onRemoveAddedScreen(c.screenId)}>
                        <CornerUpLeft className="h-3.5 w-3.5" />
                        вернуть
                      </button>
                    </span>
                  </li>
                );
              }
              if (c.kind === 'removeEmpty') {
                return (
                  <li key={`removeEmpty:${c.screenId}`} className="pe-chgrow">
                    <span className="pe-chgpath" title={`Экран ${c.screenId}`}>
                      Экран «{c.title}»
                    </span>
                    <span className="pe-chgvals">
                      <span className="pe-chg-was">пустой экран</span> →{' '}
                      <span className="pe-chg-now">∅ удалён</span>
                    </span>
                    <span className="flex gap-1">
                      <button type="button" className="pe-mini-btn" onClick={onJumpOverview}>
                        перейти
                      </button>
                    </span>
                  </li>
                );
              }
              if (c.kind === 'reorder') {
                return (
                  <li key="reorderScreens" className="pe-chgrow">
                    <span className="pe-chgpath">Порядок экранов</span>
                    <span className="pe-chgvals">
                      <span className="pe-chg-was">{showVal(c.fromTitles.join(', '))}</span> →{' '}
                      <span className="pe-chg-now">{showVal(c.toTitles.join(', '))}</span>
                    </span>
                    <span className="flex gap-1">
                      <button type="button" className="pe-mini-btn" onClick={onJumpOverview}>
                        перейти
                      </button>
                    </span>
                  </li>
                );
              }
              return (
                <li key={`keyOrder:${c.screenId}`} className="pe-chgrow">
                  <span className="pe-chgpath" title={`Экран ${c.screenId}`}>
                    Экран «{c.title}» (порядок ключей)
                  </span>
                  <span className="pe-chgvals">
                    <span className="pe-chg-now">изменён порядок</span>
                  </span>
                  <span className="flex gap-1">
                    <button type="button" className="pe-mini-btn" onClick={() => onJumpScreen(c.screenId)}>
                      перейти
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
