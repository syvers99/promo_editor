'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, ExternalLink, FilePlus2, Loader2, PencilLine, RefreshCw, Trash2 } from 'lucide-react';
import Logo from '../Logo';
import ThemeToggle from '../promo-editor/ThemeToggle';
import DeleteConfirm from './DeleteConfirm';
import type { Promotion } from '@/types';

type SortKey = 'id' | 'name' | 'type' | 'channel' | 'class' | 'priority' | 'active' | 'start_datetime' | 'update_datetime';
type ActiveFilter = '' | '1' | '0';

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('ru-RU');
}

function fmtDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const COLUMNS: { key: SortKey; label: string; mono?: boolean }[] = [
  { key: 'id', label: 'id', mono: true },
  { key: 'name', label: 'name' },
  { key: 'type', label: 'type', mono: true },
  { key: 'channel', label: 'channel', mono: true },
  { key: 'class', label: 'class', mono: true },
  { key: 'active', label: 'active' },
  { key: 'priority', label: 'priority', mono: true },
  { key: 'start_datetime', label: 'кампания', mono: true },
  { key: 'update_datetime', label: 'обновлена', mono: true },
];

/**
 * Список промоакций таблицы promotions: поиск/фильтры/сортировка на клиенте,
 * переключение `active` (PATCH), удаление с подтверждением, переходы в редактор.
 * Тёмная тема — calm-стиль токенов `.pe-*`, светлая — текущий визуальный язык АРМ.
 */
export default function PromotionsTable() {
  const [items, setItems] = useState<Promotion[] | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [active, setActive] = useState<ActiveFilter>('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'priority', dir: -1 });
  const [busyId, setBusyId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Promotion | null>(null);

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
    const set = new Set((items ?? []).map((p) => p.type));
    return [...set].sort((a, b) => a.localeCompare(b, 'ru'));
  }, [items]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const rows = (items ?? []).filter((p) => {
      if (type && p.type !== type) return false;
      if (active === '1' && !p.active) return false;
      if (active === '0' && p.active) return false;
      if (!needle) return true;
      return p.name.toLowerCase().includes(needle) || String(p.id) === needle;
    });
    rows.sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      if (x === y) return a.id - b.id;
      if (x === null) return 1;
      if (y === null) return -1;
      const cmp = typeof x === 'boolean' ? Number(x) - Number(y) : String(x).localeCompare(String(y), 'ru', { numeric: true });
      return cmp * sort.dir;
    });
    return rows;
  }, [items, q, type, active, sort]);

  // PATCH колонки active; сервер вернёт обновлённую строку целиком
  const toggleActive = useCallback(async (p: Promotion) => {
    setBusyId(p.id);
    setError('');
    try {
      const res = await fetch(`/api/promotions/${p.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !p.active }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(`Не удалось переключить active для id=${p.id}: ${data.error ?? res.status}`);
        return;
      }
      const updated = (await res.json()) as Promotion;
      setItems((list) => (list ?? []).map((row) => (row.id === updated.id ? updated : row)));
    } catch {
      setError(`Нет соединения с сервером — active для id=${p.id} не изменён`);
    } finally {
      setBusyId(null);
    }
  }, []);

  const headClick = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === 'name' || key === 'id' ? 1 : -1 }));

  return (
    <div className="pe-root">
      <header className="pe-header">
        <div className="pe-header-in">
          <Link href="/" className="pe-logo" aria-label="TOPGEAR — главная">
            <Logo tone="light" size="sm" />
            <span className="pe-logo-sub">промоакции</span>
          </Link>
          <div className="pe-header-actions">
            <ThemeToggle />
            <Link href="/promo-editor" className="pe-btn-primary !h-10">
              <FilePlus2 className="h-4 w-4" />
              Создать промоакцию
            </Link>
          </div>
        </div>
      </header>

      <main className="pe-layout !block">
        <div className="pe-scr-head">
          <h1 className="pe-scr-title">Список промоакций</h1>
          <p className="pe-scr-keyline">
            Таблица promotions · всего {items ? items.length : '…'} · показано {visible.length}
          </p>
        </div>

        {error && (
          <div className="pe-banner pe-banner-err mb-4" role="alert">
            <div>
              <p>{error}</p>
              <button type="button" className="pe-mini-btn mt-2" onClick={() => setRetry((n) => n + 1)}>
                <RefreshCw className="h-3.5 w-3.5" />
                Повторить
              </button>
            </div>
          </div>
        )}

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <input
            className="pe-ctl !h-10 !w-64"
            placeholder="поиск по name или id"
            value={q}
            spellCheck={false}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Поиск по названию или id"
          />
          <select className="pe-ctl !h-10 !w-auto" value={type} onChange={(e) => setType(e.target.value)} aria-label="Фильтр по type">
            <option value="">Все типы{items ? ` · ${items.length}` : ''}</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            className="pe-ctl !h-10 !w-auto"
            value={active}
            onChange={(e) => setActive(e.target.value as ActiveFilter)}
            aria-label="Фильтр по active"
          >
            <option value="">Все статусы</option>
            <option value="1">Только активные</option>
            <option value="0">Только выключенные</option>
          </select>
        </div>

        <div className="pm-card">
          {!items ? (
            <p className="pe-meta flex items-center gap-2 p-5">
              <Loader2 className="h-4 w-4 animate-spin" />
              Загружаем список...
            </p>
          ) : visible.length === 0 ? (
            <p className="pe-meta p-5">{items.length === 0 ? 'В таблице promotions пока нет записей.' : 'Ничего не найдено.'}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    {COLUMNS.map((c) => (
                      <th key={c.key} className="pm-th" aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                        <button type="button" className="pm-sort" onClick={() => headClick(c.key)}>
                          {c.label}
                          {sort.key === c.key && (sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                        </button>
                      </th>
                    ))}
                    <th className="pm-th">
                      <span className="sr-only">Действия</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((p) => (
                    <tr key={p.id} className="pm-row">
                      <td className="pm-td pe-ctl-mono">{p.id}</td>
                      <td className="pm-td max-w-[26rem]">
                        <span className="block truncate" title={p.name}>
                          {p.name}
                        </span>
                      </td>
                      <td className="pm-td">
                        <span className="pe-badge pe-badge-obj">{p.type}</span>
                      </td>
                      <td className="pm-td pe-ctl-mono">{p.channel}</td>
                      <td className="pm-td pe-ctl-mono">{p.class}</td>
                      <td className="pm-td">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={p.active}
                          aria-label={`active промоакции id=${p.id}`}
                          title={p.active ? 'Выключить (PATCH active=false)' : 'Включить (PATCH active=true)'}
                          className={`pe-switch ${p.active ? 'pe-switch-on' : ''} ${busyId === p.id ? 'pointer-events-none opacity-50' : ''}`}
                          onClick={() => toggleActive(p)}
                        >
                          <span className="pe-switch-knob" />
                        </button>
                      </td>
                      <td className="pm-td pe-ctl-mono">{p.priority}</td>
                      <td className="pm-td pe-ctl-mono whitespace-nowrap">
                        {fmtDate(p.start_datetime)} — {fmtDate(p.end_datetime)}
                      </td>
                      <td className="pm-td pe-ctl-mono whitespace-nowrap">{fmtDateTime(p.update_datetime)}</td>
                      <td className="pm-td">
                        <span className="flex items-center justify-end gap-1">
                          <Link href={`/promo-editor?id=${p.id}`} className="pe-mini-btn" title="Открыть в редакторе">
                            <PencilLine className="h-3.5 w-3.5" />
                            Открыть
                          </Link>
                          <Link
                            href={`/promo-editor?template=${p.id}`}
                            className="pe-mini-btn"
                            title="Создать новую промоакцию на основе этой"
                          >
                            <FilePlus2 className="h-3.5 w-3.5" />
                            Дублировать
                          </Link>
                          <button
                            type="button"
                            className="pe-tbtn pe-tbtn-del"
                            title="Удалить запись"
                            aria-label={`Удалить id=${p.id}`}
                            onClick={() => setDeleteTarget(p)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                          <Link href={`/promo-editor?id=${p.id}`} className="pe-tbtn" aria-label={`Открыть id=${p.id} в новой задаче`} title="Открыть id">
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <p className="pe-meta mt-4">
          «Дублировать» открывает редактор с выбранной записью как шаблоном: сохранение создаст новую строку (POST).
        </p>
      </main>

      {deleteTarget && (
        <DeleteConfirm
          promotion={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onDeleted={(id) => {
            setItems((list) => (list ?? []).filter((p) => p.id !== id));
            setDeleteTarget(null);
          }}
        />
      )}
    </div>
  );
}
