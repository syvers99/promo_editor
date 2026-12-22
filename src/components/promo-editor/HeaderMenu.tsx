'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  FilePlus,
  FilePlus2,
  FolderDown,
  List,
  ListTree,
  Menu,
  RotateCcw,
} from 'lucide-react';
import { cx } from './fields/dragContext';
import ThemeToggle from './ThemeToggle';
import type { OrderMode } from './state';

type Props = {
  /** правки вида, подлежащие сбросу (Д-19): пункт «Сбросить вид» показывается только при > 0 */
  resetCount: number;
  resetHint: string;
  onResetView: () => void;
  orderMode: OrderMode;
  onOrderMode: (mode: OrderMode) => void;
  /** дерево ключей есть только у конструктора «с нуля»; undefined — пункта нет */
  onToggleTree?: () => void;
  treeOpen?: boolean;
  onCreateBlank: () => void;
  onOpenTemplate: () => void;
  onOpenLoad: () => void;
  /**
   * «Список промоакций» — выход из редактора: `beforeunload` SPA-навигацию не ловит, поэтому
   * подтверждение вешается на ссылку здесь, а решение принимает редактор (§5, шаг 8).
   */
  onLeaveList: (e: React.MouseEvent<HTMLAnchorElement>) => void;
};

const ORDER_MODES = [
  ['ui', 'по настройкам интерфейса', 'Перестановка меняет только порядок отображения. Значения и порядок ключей в JSON не меняются.'],
  ['json', 'по порядку JSON', 'Перестановка меняет порядок ключей в JSON промоакции. Это правка документа.'],
] as const;

/**
 * Выпадающее меню шапки редактора: все действия, которые не помещаются рядом с «Сохранить».
 * Кнопка оформлена как главное сохранение (`pe-btn-primary`), чтобы шапка осталась из трёх
 * элементов: чип состояния вида, это меню и кнопка сохранения.
 */
export default function HeaderMenu({
  resetCount,
  resetHint,
  onResetView,
  orderMode,
  onOrderMode,
  onToggleTree,
  treeOpen = false,
  onCreateBlank,
  onOpenTemplate,
  onOpenLoad,
  onLeaveList,
}: Props) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // клик вне кнопки и панели закрывает меню
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Esc закрывает только меню: слушатель на document отрабатывает раньше window-обработчика
  // редактора, который вслед за меню свернул бы ещё и JSON-панель
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const openMenu = useCallback(() => {
    setOpen(true);
    // открытая панель — составная область role=menu: фокус сразу на первом пункте
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus());
  }, []);

  const moveFocus = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]'));
    if (items.length === 0) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const last = items.length - 1;
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? last : e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    items[at === -1 && e.key === 'ArrowUp' ? last : next]?.focus();
  };

  /** пункт действия: панель закрываем молча (фокус заберёт модалка или сам редактор) */
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div className="pe-menu-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="pe-btn-primary pe-menu-trigger"
        onClick={() => (open ? setOpen(false) : openMenu())}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? 'pe-header-menu' : undefined}
        title="Все действия редактора: разделы, создание и загрузка документа, настройки вида"
      >
        <Menu className="h-4 w-4" />
        Меню
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          className="pe-menu pe-menu-xl"
          id="pe-header-menu"
          ref={panelRef}
          role="menu"
          aria-label="Действия редактора"
          onKeyDown={moveFocus}
        >
          <Group>Разделы</Group>
          {/* панель закрываем сразу: под модальным подтверждением она уже не нужна, а отказ
              возвращает оператора в редактор, где меню можно открыть тем же кликом (§8.4) */}
          <Link
            href="/promotions"
            className="pe-menu-item"
            role="menuitem"
            title="Список промоакций таблицы promotions"
            onClick={(e) => {
              setOpen(false);
              onLeaveList(e);
            }}
          >
            <List className="h-4 w-4" />
            Список промоакций
          </Link>

          <Group>Документ</Group>
          <Item icon={<FilePlus className="h-4 w-4" />} hint="Новый документ с двумя предустановленными экранами" onClick={run(onCreateBlank)}>
            С нуля
          </Item>
          <Item icon={<FilePlus2 className="h-4 w-4" />} hint="Новая промоакция на основе записи из таблицы promotions" onClick={run(onOpenTemplate)}>
            По шаблону…
          </Item>
          <Item icon={<FolderDown className="h-4 w-4" />} hint="Загрузить сохранённую запись из таблицы promotions" onClick={run(onOpenLoad)}>
            Загрузить из базы…
          </Item>

          <Group>Порядок блоков</Group>
          {ORDER_MODES.map(([mode, label, tip]) => (
            <Item
              key={mode}
              role="menuitemradio"
              checked={orderMode === mode}
              icon={<ArrowUpDown className="h-4 w-4" />}
              hint={tip}
              onClick={run(() => onOrderMode(mode))}
            >
              {label}
            </Item>
          ))}

          <Group>Вид</Group>
          {onToggleTree && (
            <Item icon={<ListTree className="h-4 w-4" />} hint="Дерево ключей для перехода по вложенностям" pressed={treeOpen} onClick={onToggleTree}>
              Дерево ключей
            </Item>
          )}
          <ThemeToggle variant="menu" />

          {resetCount > 0 && (
            <>
              <Group>Правки</Group>
              <Item icon={<RotateCcw className="h-4 w-4" />} hint={resetHint} num={resetCount} onClick={run(onResetView)}>
                Сбросить вид
              </Item>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Group({ children }: { children: React.ReactNode }) {
  return (
    <p className="pe-menu-group" role="presentation">
      {children}
    </p>
  );
}

function Item({
  icon,
  hint,
  num,
  role = 'menuitem',
  checked,
  pressed,
  onClick,
  children,
}: {
  icon: React.ReactNode;
  hint?: string;
  /** счётчик справа (правки документа, правки вида) */
  num?: number;
  role?: 'menuitem' | 'menuitemradio';
  checked?: boolean;
  pressed?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={role === 'menuitemradio' ? !!checked : undefined}
      aria-pressed={pressed}
      className={cx('pe-menu-item', (pressed || (role === 'menuitemradio' && !!checked)) && 'pe-menu-on')}
      title={hint}
      onClick={onClick}
    >
      {icon}
      <span className="min-w-0 flex-1">{children}</span>
      {num !== undefined && <span className="pe-menu-num">{num}</span>}
      {role === 'menuitemradio' && !!checked && <Check className="h-4 w-4" />}
    </button>
  );
}
