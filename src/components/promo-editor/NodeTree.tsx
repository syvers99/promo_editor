'use client';

import { useCallback, useRef, useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { isObj, pathText } from '@/lib/promoEditor/docModel';
import type { JsonObject, JsonPath, JsonValue } from '@/lib/promoEditor/types';
import { useFocusTrap } from './useFocusTrap';

type Props = {
  doc: JsonObject;
  /** переход к узлу: редактор делает goto + раскрытие предков + подсветку (паттерн «Перейти» из «Изменений») */
  onJump: (path: JsonPath) => void;
  onClose: () => void;
};

type Row = { path: JsonPath; label: string; hasKids: boolean; depth: number };

/** Дерево строится по ключам документа (спецификация newjson.md §2.5) — значения не показываем. */
function collect(obj: JsonObject, base: JsonPath, depth: number, collapsed: Record<string, boolean>, out: Row[]): void {
  for (const [k, v] of Object.entries(obj)) {
    const p = [...base, k];
    const kids = isObj(v) && Object.keys(v).length > 0;
    out.push({ path: p, label: k, hasKids: kids, depth });
    if (kids && !collapsed[pathText(p)]) collect(v as JsonObject, p, depth + 1, collapsed, out);
    // узлы-массивы не раскрываем по элементам: клик — скролл к первой карточке экрана (§8 ТЗ)
  }
}

/**
 * Дерево-навигация: упрощённая структура документа (только ключи) для перехода по глубоким
 * вложенностям. A11y: role=tree/treeitem, ↑/↓ — видимые узлы, →/← — раскрыть/свернуть,
 * Enter — перейти, Esc — закрыть (глобальный обработчик редактора).
 */
export default function NodeTree({ doc, onJump, onClose }: Props) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const trapRef = useFocusTrap<HTMLElement>();

  const rows: Row[] = [];
  collect(doc, [], 0, collapsed, rows);

  const focusRow = useCallback((index: number) => {
    const el = rootRef.current?.querySelectorAll<HTMLButtonElement>('[data-trow]')[index];
    el?.focus();
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const btn = (e.target as HTMLElement).closest?.('button[data-trow]') as HTMLButtonElement | null;
    if (!btn) return;
    const idx = Number(btn.dataset.trow);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusRow(Math.min(idx + 1, rows.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusRow(Math.max(idx - 1, 0));
    } else if (e.key === 'ArrowRight' && btn.dataset.kids === '1') {
      e.preventDefault();
      setCollapsed((c) => ({ ...c, [pathText(rows[idx].path)]: false }));
    } else if (e.key === 'ArrowLeft' && btn.dataset.kids === '1') {
      e.preventDefault();
      setCollapsed((c) => ({ ...c, [pathText(rows[idx].path)]: true }));
    }
  };

  return (
    <>
      <div className="pe-scrim" onClick={onClose} aria-hidden="true" />
      <aside ref={trapRef} className="pe-drawer pe-drawer-props" aria-label="Дерево документа" onKeyDown={onKeyDown}>
        <header className="pe-drawer-head">
          <div className="flex items-center justify-between gap-2">
            <h2 className="pe-scr-title !text-lg">Дерево документа</h2>
            <button type="button" className="pe-tbtn" onClick={onClose} aria-label="Закрыть дерево">
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="pe-drawer-path">только ключи · клик ведёт к узлу на экране</p>
        </header>
        <div ref={rootRef} className="pe-drawer-body pe-tree" role="tree" aria-label="Структура документа">
          {rows.length === 0 && <p className="pe-meta">Документ пуст.</p>}
          {rows.map((r, i) => {
            const key = pathText(r.path);
            const isClosed = !!collapsed[key];
            const value: JsonValue | undefined = r.path.reduce<JsonValue | undefined>(
              (cur, seg) => (cur !== null && typeof cur === 'object' ? (cur as Record<string, JsonValue>)[seg as string] : undefined),
              doc,
            );
            return (
              <div
                key={key}
                className="pe-tree-row"
                role="treeitem"
                aria-selected={false}
                aria-expanded={r.hasKids ? !isClosed : undefined}
                aria-level={r.depth + 1}
              >
                <button
                  type="button"
                  data-trow={i}
                  data-kids={r.hasKids ? 1 : 0}
                  className="pe-tree-jump"
                  style={{ paddingLeft: `${r.depth * 16}px` }}
                  onClick={() => onJump(r.path)}
                >
                  <span className="pe-tree-tw" aria-hidden="true">
                    {r.hasKids && <ChevronRight className={`h-3.5 w-3.5 ${isClosed ? '' : 'rotate-90'}`} />}
                  </span>
                  <span className="pe-tree-key">{r.label}</span>
                  {Array.isArray(value) && <span className="pe-tree-n">[{value.length}]</span>}
                  {isObj(value) && <span className="pe-tree-n">{Object.keys(value).length} пол.</span>}
                </button>
                {r.hasKids && !isClosed && (
                  <button
                    type="button"
                    className="pe-tree-fold"
                    aria-label={`Свернуть ${r.label}`}
                    onClick={() => setCollapsed((c) => ({ ...c, [key]: true }))}
                  >
                    −
                  </button>
                )}
                {r.hasKids && isClosed && (
                  <button
                    type="button"
                    className="pe-tree-fold"
                    aria-label={`Раскрыть ${r.label}`}
                    onClick={() => setCollapsed((c) => ({ ...c, [key]: false }))}
                  >
                    +
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </aside>
    </>
  );
}
