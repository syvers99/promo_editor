'use client';

import type { ReactNode } from 'react';
import { Compass, LayoutList } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { OVERVIEW, PARAMS, type ScreenId } from './state';

type Props = {
  screen: ScreenId;
  onGoto: (screen: ScreenId) => void;
  /** число ошибок по ключу экрана или `screenId` (для «Параметров» — PARAMS) */
  errors: Record<string, number>;
  /**
   * Карточка объекта (§2.2) — первый элемент колонки, выше первого пункта. Рельс
   * отвечает «где я», то, **что** открыто, — часть того же ответа, поэтому живёт здесь, а не в шапке.
   */
  identity?: ReactNode;
};

/**
 * Подписи служебных разделов: они не приходят из документа, поэтому название живёт здесь. Экспорт
 * нужен карточке объекта (§2.2) — строка «Экран» в «Сеансе» обязана называть раздел теми же словами,
 * что и рельс.
 */
export const RAIL_STATIC_LABELS: Record<string, string> = { [PARAMS]: 'Параметры промоакции', [OVERVIEW]: 'Обзор документа' };

export default function NavRail({ screen, onGoto, errors, identity }: Props) {
  const steps = [
    {
      id: PARAMS,
      label: RAIL_STATIC_LABELS[PARAMS],
      sub: 'Поля записи в базе данных',
      Icon: LayoutList as LucideIcon,
      errorCount: errors[PARAMS] ?? 0,
      changedFlag: false,
    },
    {
      id: OVERVIEW,
      label: RAIL_STATIC_LABELS[OVERVIEW],
      sub: 'Экраны и сводка по правкам',
      Icon: Compass as LucideIcon,
      errorCount: 0,
      changedFlag: false,
    },
  ];

  return (
    <nav className="pe-rail-col" aria-label="Разделы редактора">
      {identity}
      <div className="pe-rail">
        <div className="pe-rail-steps">
          {steps.map((step) => (
            <RailItem
              key={step.id}
              {...step}
              active={screen === step.id}
              onGoto={onGoto}
            />
          ))}
        </div>
      </div>
    </nav>
  );
}

function RailItem({
  id,
  label,
  sub,
  Icon,
  active,
  onGoto,
  errorCount,
  changedFlag,
}: {
  id: ScreenId;
  label: string;
  sub: string;
  Icon: LucideIcon;
  active: boolean;
  onGoto: (screen: ScreenId) => void;
  errorCount: number;
  changedFlag: boolean;
}) {
  return (
    <button
      type="button"
      title={`${label}${errorCount > 0 ? ` · ошибок: ${errorCount}` : changedFlag ? ' · есть изменения' : ''}`}
      onClick={() => onGoto(id)}
      className={`pe-railstep ${active ? 'pe-railstep-on' : ''}`}
      aria-current={active ? 'page' : undefined}
    >
      <span className="pe-rail-icon">
        <Icon className="pe-rail-svg" strokeWidth={1.75} />
        {errorCount > 0 && <span className="pe-rail-orb pe-rail-orb-err" aria-hidden="true" />}
      </span>
      <span className="pe-rail-card">
        <span className="pe-rail-head">
          <span className="pe-rail-label">{label}</span>
          {errorCount > 0 && (
            <span className="pe-badge pe-badge-over shrink-0">
              {errorCount}
              <span className="sr-only"> ошибок</span>
            </span>
          )}
        </span>
        <span className="pe-rail-sub">{sub}</span>
      </span>
    </button>
  );
}

