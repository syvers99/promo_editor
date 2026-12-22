'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, FilePlus2, FolderDown, Loader2, RefreshCw, X } from 'lucide-react';
import type { Promotion } from '@/types';
import { useFocusTrap } from './useFocusTrap';

type Props = {
  /** в редакторе есть несохранённые правки — предупредим, что они будут заменены */
  hasChanges: boolean;
  /**
   * 'load' — выбор заменяет документ и сохранится в ту же запись (PATCH);
   * 'template' — выбор используется как шаблон, сохранение создаст новую запись (POST).
   */
  mode?: 'load' | 'template';
  onClose: () => void;
  onLoad: (promotion: Promotion) => void;
};

function fmtDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('ru-RU');
}

/**
 * Модалка «Загрузка из базы» / «Создание по шаблону»: список записей таблицы promotions
 * с выбором по параметру `type`. В режиме 'load' выбор заменяет документ и колонки
 * в «Параметрах промоакции»; в режиме 'template' выбранная запись — основа нового документа.
 */
export default function LoadRecordModal({ hasChanges, mode = 'load', onClose, onLoad }: Props) {
  const [items, setItems] = useState<Promotion[] | null>(null);
  const [error, setError] = useState('');
  const [type, setType] = useState('');
  const [retry, setRetry] = useState(0);
  const trapRef = useFocusTrap<HTMLDivElement>();

  useEffect(() => {
    let alive = true;
    setError('');
    (async () => {
      try {
        const res = await fetch('/api/promotions');
        if (!res.ok) {
          if (alive) setError(`Сервер ответил ${res.status} — список промоакций не получен`);
          return;
        }
        const list = (await res.json()) as Promotion[];
        if (alive) setItems(list);
      } catch {
        if (alive) setError('Нет соединения с сервером — список промоакций не получен');
      }
    })();
    return () => {
      alive = false;
    };
  }, [retry]);

  const types = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of items ?? []) counts.set(p.type, (counts.get(p.type) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ru'));
  }, [items]);

  const visible = useMemo(() => (items ?? []).filter((p) => !type || p.type === type), [items, type]);

  return (
    <div className="pe-modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={trapRef}
        className="pe-modal pe-modal-wide animate-scale-in"
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'template' ? 'Выбор промоакции-шаблона' : 'Загрузка сохранённой промоакции'}
      >
        <div className="mb-1 flex items-center justify-between">
          <h2 className="pe-scr-title !text-lg">{mode === 'template' ? 'Создание по шаблону' : 'Загрузка из базы'}</h2>
          <button type="button" className="pe-tbtn" onClick={onClose} aria-label="Закрыть">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="pe-meta mb-4">
          {mode === 'template'
            ? 'Выбранная запись станет основой нового документа: `settings` — документ, колонки — параметры промоакции. Сохранение создаст новую запись в таблице promotions (POST).'
            : 'Выберите запись таблицы promotions: `settings` станет документом, колонки — параметрами промоакции. Дальше сохранение пойдёт в эту же запись (PATCH).'}
        </p>

        {hasChanges && (
          <div className="pe-banner pe-banner-warn mb-4 py-3" role="status">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <p>Текущие правки будут заменены выбранной записью.</p>
          </div>
        )}

        <div className="pe-load-filter">
          <span className="pe-f-name" id="pe-load-type">
            Тип (type)
          </span>
          <select
            className="pe-ctl"
            aria-labelledby="pe-load-type"
            value={type}
            disabled={!items?.length}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="">Все типы{items ? ` · ${items.length}` : ''}</option>
            {types.map(([value, count]) => (
              <option key={value} value={value}>
                {value} · {count}
              </option>
            ))}
          </select>
        </div>

        {error ? (
          <div className="pe-banner pe-banner-err mt-4 py-3" role="alert">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <div>
              <p>{error}</p>
              <button type="button" className="pe-mini-btn mt-2" onClick={() => setRetry((n) => n + 1)}>
                <RefreshCw className="h-3.5 w-3.5" />
                Повторить
              </button>
            </div>
          </div>
        ) : !items ? (
          <p className="pe-meta mt-6 flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Загружаем список...
          </p>
        ) : visible.length === 0 ? (
          <p className="pe-meta mt-6">
            {items.length === 0 ? 'В таблице promotions пока нет записей.' : 'Для этого типа записей нет.'}
          </p>
        ) : (
          <ul className="pe-loadlist mt-4">
            {visible.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="pe-loadrow"
                  onClick={() => onLoad(p)}
                  title={
                    mode === 'template'
                      ? `Создать новую промоакцию на основе id=${p.id}`
                      : `Загрузить id=${p.id}`
                  }
                >
                  <span className="pe-loadrow-main">
                    <span className="pe-loadrow-name">{p.name}</span>
                    <span className="pe-loadrow-sub">
                      {p.class}
                      {p.update_datetime ? ` · обновлена ${fmtDate(p.update_datetime)}` : ''}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center justify-end gap-1">
                    <span className="pe-badge pe-badge-obj">type={p.type}</span>
                    <span className="pe-badge pe-badge-plain">id={p.id}</span>
                    {p.active && <span className="pe-badge pe-badge-bool">active</span>}
                  </span>
                  <span className="pe-loadrow-go">
                    {mode === 'template' ? <FilePlus2 className="h-3.5 w-3.5" /> : <FolderDown className="h-3.5 w-3.5" />}
                    {mode === 'template' ? 'Использовать как шаблон' : 'Загрузить'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
