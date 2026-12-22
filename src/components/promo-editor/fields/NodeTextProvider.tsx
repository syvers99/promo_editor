'use client';

import type { ReactNode } from 'react';
import { pathText } from '@/lib/promoEditor/docModel';
import type { ScreenViewStore } from '../useScreenViews';
import { FieldLabelsContext, NodeTextContext, ScreenViewContext, type FieldLabelsApi } from './contexts';
import { useLabelEdit } from './useLabelEdit';

type Props = {
  /** настройки вида экранов: свои подписи, пояснения и порядок детей */
  view: ScreenViewStore;
  /** разрешена ли правка подписей и пояснений (выключено в режиме «Обычный») */
  canEdit?: boolean;
  children: ReactNode;
};

/**
 * Правка названий и пояснений узлов дерева узлов (`DocScreen`, карточки «Названия блоков»).
 * Тексты живут в настройках вида экранов под относительным ключом (`checkReward.secondDescription`):
 * правка вложенного поля переживает перезагрузку и не сталкивается с одноимёнными полями других
 * экранов (Д-3). Инлайн-редактор на экран один — состояние правки общее для названия и пояснения,
 * поэтому они не редактируются одновременно (§5.1).
 */
export default function NodeTextProvider({ view, canEdit = true, children }: Props) {
  const edit = useLabelEdit((kind, key, text) => view.setTextByKey(key, kind === 'field' ? 'label' : 'hint', text));
  const labels: FieldLabelsApi = {
    custom: (p) => view.ownText(p, 'label'),
    labelFor: (p) => view.textFor(p, 'label'),
    baseFor: (p) => view.baseText(p, 'label'),
    editing: edit.renaming?.kind === 'field' ? edit.renaming.key : null,
    can: (p) => canEdit && view.canText(p, 'label'),
    start: (p) => edit.startRename({ kind: 'field', key: pathText(p) }, view.textFor(p, 'label')),
    commit: (p, text) => {
      view.setText(p, 'label', text);
      edit.finish();
    },
    cancel: () => edit.cancelRename(),
  };
  return (
    <ScreenViewContext.Provider value={view}>
      <FieldLabelsContext.Provider value={labels}>
        <NodeTextContext.Provider value={{ view, edit, canEdit }}>{children}</NodeTextContext.Provider>
      </FieldLabelsContext.Provider>
    </ScreenViewContext.Provider>
  );
}
