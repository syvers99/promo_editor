'use client';

import { ChevronRight } from 'lucide-react';
import { pathText, summarizeVal } from '@/lib/promoEditor/docModel';
import type { JsonObject, JsonPath } from '@/lib/promoEditor/types';
import { useCollapse, useScreenViews } from './contexts';
import { cx, useDraggable } from './dragContext';
import DragHandle from './DragHandle';
import Entry from './Entry';
import FieldLabel from './FieldLabel';

type Props = {
  k: string;
  value: JsonObject;
  path: JsonPath;
  depth: number;
  onAddField?: (path: JsonPath) => void;
};

const SEG_COLORS: Record<string, string> = {
  mas: 'pe-seg-mas',
  mvs: 'pe-seg-mvs',
  vip: 'pe-seg-vip',
};

/** Карта сегментов/состояний (mas/mvs/vip, CREATED/IN_PROGRESS/…) — стек блоков, порт renderSeg. */
export default function SegmentField({ k, value, path, depth, onAddField }: Props) {
  const view = useScreenViews();
  // порядок сегментов — та же настройка вида, что у детей объекта (Д-16)
  const keys = view ? view.orderedKeys(path, Object.keys(value)) : Object.keys(value);
  const { closed, onToggle } = useCollapse(path, false);
  const drag = useDraggable(path, path.slice(0, -1));
  return (
    <details
      className={cx('pe-grp', drag.className)}
      open={!closed}
      onToggle={onToggle}
      data-p={pathText(path)}
      {...drag.props}
    >
      <summary className="pe-grp-summary" aria-expanded={!closed}>
        <DragHandle path={path} />
        <ChevronRight className={`pe-tw ${closed ? '' : 'pe-tw-open'}`} aria-hidden />
        <FieldLabel k={k} path={path} />
        <span className="pe-f-key">{k}</span>
        <span className="pe-badge pe-badge-arr">сегменты · {keys.length}</span>
      </summary>
      <div className="pe-seg-stack">
        {keys.map((seg) => (
          <div key={seg} className="pe-seg-block">
            <div className="pe-seg-head">
              <span className={`pe-seg-icon ${SEG_COLORS[seg] ?? 'pe-seg-default'}`}>
                {seg.toUpperCase().slice(0, 3)}
              </span>
              <FieldLabel k={seg} path={[...path, seg]} nameClass="pe-seg-title" />
              <span className="pe-f-key">{seg}</span>
              <span className="pe-meta">{summarizeVal(value[seg])}</span>
            </div>
            <div className="pe-seg-body">
              <Entry k={seg} value={value[seg]} path={[...path, seg]} depth={depth + 1} onAddField={onAddField} />
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
