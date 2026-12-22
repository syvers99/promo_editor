'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { promotionToState } from '@/lib/promoEditor/payload';
import type { Promotion } from '@/types';
import type { PromoParams } from '@/lib/promoEditor/types';
import { useFocusTrap } from './useFocusTrap';

type Props = {
  open: boolean;
  onClose: () => void;
  onSelect: (params: PromoParams, sourceLabel: string) => void;
};

export default function ParamsTemplateModal({ open, onClose, onSelect }: Props) {
  const trapRef = useFocusTrap<HTMLDivElement>();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<Promotion[]>([]);
  const [query, setQuery] = useState('');

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/promotions');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as Promotion[] | { items?: Promotion[] };
      const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
      setItems(list);
    } catch {
      setError('Не удалось загрузить список промоакций. Проверьте соединение и повторите попытку.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    void loadList();
    const timer = window.setTimeout(() => searchRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open, loadList]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const name = (item.name ?? '').toLowerCase();
      const type = (item.type ?? '').toLowerCase();
      const campaign = (item.campaign ?? '').toLowerCase();
      return name.includes(q) || type.includes(q) || campaign.includes(q) || String(item.id).includes(q);
    });
  }, [items, query]);

  if (!open) return null;

  return (
    <div
      className="pe-params-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={trapRef}
        className="pe-params-modal animate-scale-in"
        role="dialog"
        aria-modal="true"
        aria-label="Загрузить шаблон параметров"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="pe-params-modal-head">
          <div>
            <h2 className="pe-scr-title !text-base">Загрузить шаблон параметров</h2>
            <p className="pe-meta mt-0.5">
              Будут заполнены только 17 полей параметров; экраны и структура документа не изменятся.
            </p>
          </div>
          <button type="button" className="pe-mini-btn !px-2" aria-label="Закрыть" onClick={onClose}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="pe-params-modal-body">
          <div className="pe-params-search-wrap mb-3">
            <Search className="pe-params-search-icon" aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              className="pe-params-search-input"
              placeholder="Поиск по названию, типу, кампании или ID..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" className="pe-params-search-clear" aria-label="Очистить поиск" onClick={() => setQuery('')}>
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-[var(--pe-text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Загрузка промоакций...</span>
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-[var(--pe-danger)]/30 bg-[var(--pe-danger)]/5 p-4 text-sm">
              <p className="text-[var(--pe-danger)]">{error}</p>
              <button type="button" className="pe-mini-btn mt-3" onClick={() => void loadList()}>
                Повторить
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-8 text-center text-sm text-[var(--pe-text-muted)]">
              {items.length === 0 ? 'В базе пока нет сохранённых промоакций.' : 'Ничего не найдено по вашему запросу.'}
            </div>
          ) : (
            <div className="pe-params-tpl-list">
              {filtered.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="pe-params-tpl-item"
                  onClick={() => onSelect(promotionToState(item).params, item.name || `ID ${item.id}`)}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[var(--pe-text)]">
                        {item.name || 'Без названия'}
                      </span>
                      <span className="pe-badge pe-badge-plain shrink-0">#{item.id}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--pe-text-muted)]">
                      {item.type && <span>Тип: {item.type}</span>}
                      {item.campaign && <span>Кампания: {item.campaign}</span>}
                      {item.channel && <span>Канал: {item.channel}</span>}
                    </div>
                  </div>
                  <span className={`pe-badge shrink-0 ${item.active ? 'pe-badge-ok' : 'pe-badge-plain'}`}>
                    {item.active ? 'Активна' : 'Выкл.'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="pe-params-modal-foot">
          <button type="button" className="pe-mini-btn" onClick={onClose}>
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
}
