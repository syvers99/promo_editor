'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, Copy, FilePlus2, FileText, FolderDown, Repeat, Sparkles } from 'lucide-react';
import { sessionRows, type ObjectIdentity, type SessionFactRow, type SessionFactsInput } from '@/lib/promoEditor/objectCard';

/** Ширина панели по макету §2.5. */
const POP_WIDTH = 360;
const POP_GAP = 6;
/** Сколько места нужно под панель, чтобы раскрывать её вниз; иначе — вверх (§2.5). */
const POP_MIN_BELOW = 320;

type PopPos = { left: number; top?: number; bottom?: number };

/**
 * Карточка объекта — первый элемент левого рельса (§2.2). Она отвечает на вопрос «что открыто»,
 * которого весь остальной рельс («где я») не покрывает, и заменяет собой `id=` из шапки: на экране
 * ровно одно место, где написан номер (§2.1).
 *
 * Вся карточка — одна кнопка: вложенных интерактивных элементов в `<nav>` быть не может, иначе
 * ломается порядок обхода (§2.2). Поп-овер «Сеанс» (§2.5) открывается из неё же; на <1024 px карточка
 * скрыта тем же брейкпоинтом, и её место принимает компактный чип шапки (`IdentityChip`) — одно
 * правило брейкпоинта исключает дубль.
 */
export default function ObjectCard({
  facts,
  status,
  onCopyLink,
  onOtherPromo,
  onNewDoc,
  onOpenList,
}: {
  /** идентичность объекта (§2.2) плюс строки фактов «Сеанса» (§2.5) — один вход на весь блок */
  facts: SessionFactsInput;
  /** статус документа (перенесён в карточку объекта на десктопе) */
  status?: React.ReactNode;
  onCopyLink: () => void;
  onOtherPromo: () => void;
  onNewDoc: () => void;
  /** «Открыть список»: выход из редактора спрашивает подтверждение, поэтому это не `<Link>` (§8.4) */
  onOpenList: () => void;
}) {
  const identity = facts.identity;
  const pop = useSessionPop();
  return (
    <div className="pe-obj">
      <div className={`pe-obj-card ${identity.accent ? 'pe-obj-card-temp' : ''}`}>
        <button
          ref={pop.triggerRef}
          type="button"
          className="pe-obj-hit"
          onClick={pop.toggle}
          aria-haspopup="menu"
          aria-expanded={pop.open}
          aria-controls={pop.open ? pop.id : undefined}
          aria-label={identity.aria}
        />
        <span className="pe-obj-badge" aria-hidden="true">
          {identity.accent ? <Sparkles className="pe-obj-svg" strokeWidth={1.75} /> : <FileText className="pe-obj-svg" strokeWidth={1.75} />}
        </span>
        <span className="pe-obj-body">
          <span className="pe-obj-kicker">
            {identity.accent ? 'Новый сеанс' : identity.idLabel ? `Промоакция ${identity.idLabel}` : 'Промоакция'}
          </span>
          <span className="pe-obj-name" title={identity.title}>
            {/* правка `name` в документе ещё не стала именем объекта: оно из колонки `name` базы,
                а точка говорит, что сохранение название ещё не записало (§2.2) */}
            {identity.title}
            {identity.namePending ? <span className="pe-chgdot ml-1.5 align-middle" title="название правится и ещё не сохранено" /> : null}
          </span>
          {identity.kind !== 'edit' && identity.subtitle ? <span className="pe-obj-sub">{identity.subtitle}</span> : null}
          {status ? <span className="pe-obj-status">{status}</span> : null}
        </span>
        <ChevronDown
          className={`h-5 w-5 shrink-0 text-[var(--pe-text)] transition-transform duration-300 ${pop.open ? 'rotate-180' : ''}`}
          strokeWidth={3}
          aria-hidden="true"
        />
      </div>
      {pop.open ? (
        <SessionPop
          id={pop.id}
          pop={pop.pos}
          rows={sessionRows(facts)}
          panelRef={pop.panelRef}
          onKeyDown={pop.moveFocus}
          onCopyLink={() => pop.run(onCopyLink)}
          onOtherPromo={() => pop.run(onOtherPromo)}
          onNewDoc={() => pop.run(onNewDoc)}
          onOpenList={() => pop.run(onOpenList)}
        />
      ) : null}
    </div>
  );
}

/**
 * Компактный чип идентификатора для шапки на <1024 px (§2.6): там рельс — лента иконок, карточка
 * скрыта тем же брейкпоинтом, и без чипа объект и режим стало бы негде прочитать. Якорь поп-овера
 * переезжает на чип, панель раскрывается от него вниз.
 */
export function IdentityChip({
  identity,
  rows,
  onCopyLink,
  onOtherPromo,
  onNewDoc,
  onOpenList,
}: {
  identity: ObjectIdentity;
  /** те же строки фактов, что показывает карточка: на узком экране объект должен называться ровно так же */
  rows: SessionFactRow[];
  onCopyLink: () => void;
  onOtherPromo: () => void;
  onNewDoc: () => void;
  onOpenList: () => void;
}) {
  const pop = useSessionPop();
  return (
    <div className="pe-obj-sm">
      <button
        ref={pop.triggerRef}
        type="button"
        className="pe-chip-changed pe-obj-sm-btn"
        onClick={pop.toggle}
        aria-haspopup="menu"
        aria-expanded={pop.open}
        aria-controls={pop.open ? pop.id : undefined}
        aria-label={identity.aria}
        title={identity.subtitle}
      >
        {identity.chip}
      </button>
      {pop.open ? (
        <SessionPop
          id={pop.id}
          pop={pop.pos}
          rows={rows}
          panelRef={pop.panelRef}
          onKeyDown={pop.moveFocus}
          onCopyLink={() => pop.run(onCopyLink)}
          onOtherPromo={() => pop.run(onOtherPromo)}
          onNewDoc={() => pop.run(onNewDoc)}
          onOpenList={() => pop.run(onOpenList)}
        />
      ) : null}
    </div>
  );
}

/**
 * Один и тот же поп-овер для карточки и для чипа: строки фактов — обычным текстом, в `role=menu`
 * только переходы (§2.5), иначе экранный диктор читал бы список фактов как список действий.
 */
function SessionPop({
  id,
  pop,
  rows,
  panelRef,
  onKeyDown,
  onCopyLink,
  onOtherPromo,
  onNewDoc,
  onOpenList,
}: {
  id: string;
  pop: PopPos | null;
  rows: ReturnType<typeof sessionRows>;
  panelRef: React.RefObject<HTMLDivElement>;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onCopyLink: () => void;
  onOtherPromo: () => void;
  onNewDoc: () => void;
  onOpenList: () => void;
}) {
  return (
    <div
      id={id}
      ref={panelRef}
      className="pe-session-pop animate-scale-in"
      role="menu"
      aria-label="Сеанс редактирования"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      style={pop ? { left: pop.left, top: pop.top, bottom: pop.bottom, width: POP_WIDTH } : undefined}
    >
      <p className="pe-session-title">Сеанс редактирования</p>
      {/* строки фактов вне `role=menu`: это сведения, а не пункты меню (§2.5) */}
      <dl className="pe-session-facts">
        {rows.map((row) => (
          <div key={row.label} className="pe-session-row">
            <dt>{row.label}</dt>
            <dd title={row.value}>{row.value}</dd>
          </div>
        ))}
      </dl>
      <div className="pe-session-actions">
        <button type="button" role="menuitem" className="pe-menu-item" onClick={onCopyLink} title="Скопировать адрес текущего экрана">
          <Copy className="h-4 w-4" />
          Скопировать ссылку на экран
        </button>
        {/* не `<Link>`: уход из редактора с правками обязан спросить (§8.4), а `beforeunload`
            SPA-навигацию не ловит — решение принимает обработчик родителя */}
        <button type="button" role="menuitem" className="pe-menu-item" onClick={onOpenList} title="Список промоакций таблицы promotions">
          <FolderDown className="h-4 w-4" />
          Открыть список
        </button>
        <button type="button" role="menuitem" className="pe-menu-item" onClick={onOtherPromo} title="Выбрать другую промоакцию из базы">
          <Repeat className="h-4 w-4" />
          Другая промоакция…
        </button>
        <button type="button" role="menuitem" className="pe-menu-item" onClick={onNewDoc} title="Начать новый документ">
          <FilePlus2 className="h-4 w-4" />
          Новый документ
        </button>
      </div>
    </div>
  );
}

/**
 * Механика поп-овера «Сеанс»: позиционирование от якоря, закрытие по клику вне и Escape, ↑/↓ между
 * пунктами. ARIA и клавиатура — как у `HeaderMenu` (§2.5), включая `stopPropagation` на Escape:
 * без него редактор следом свернул бы открытую JSON-панель.
 */
function useSessionPop() {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopPos | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    // левый край по якорю (§2.5); у правого края окна панель придвигаем, чтобы влезли все 360 px
    const left = Math.max(8, Math.min(r.left, window.innerWidth - POP_WIDTH - 8));
    const below = window.innerHeight - r.bottom;
    // до нижнего края не хватает места — раскрываемся вверх (крепим за нижнюю грань якоря)
    setPos(below >= POP_MIN_BELOW || below >= window.innerHeight - r.top ? { left, top: r.bottom + POP_GAP } : { left, bottom: window.innerHeight - r.top + POP_GAP });
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  // прокрутка рельса или окна уносит якорь под панелью — координаты пересчитываются, а не замирают
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !triggerRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const show = useCallback(() => {
    setOpen(true);
    // открытая панель — составная область role=menu: фокус сразу на первом пункте
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus());
  }, []);

  const toggle = useCallback(() => {
    if (open) {
      setOpen(false);
      triggerRef.current?.focus();
    } else {
      show();
    }
  }, [open, show]);

  /** пункт перехода: панель закрываем молча — фокус заберёт модалка или сам редактор */
  const run = useCallback((action: () => void) => {
    setOpen(false);
    action();
  }, []);

  const moveFocus = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]'));
    if (items.length === 0) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const last = items.length - 1;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? last : e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    items[at === -1 && e.key === 'ArrowUp' ? last : next]?.focus();
  }, []);

  return { id, open, pos, triggerRef, panelRef, toggle, run, moveFocus };
}
