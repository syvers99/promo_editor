'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, X } from 'lucide-react';
import { cx } from './fields/dragContext';

type DateTimeParts = {
  year: number;
  month: number; // 0..11
  day: number; // 1..31
  hours: number; // 0..23
  minutes: number; // 0..59
};

export type DateTimePickerProps = {
  id: string;
  value: string;
  placeholder?: string;
  hasError?: boolean;
  onSnapshot?: () => void;
  onChange: (nextValue: string) => void;
  /** Связанная дата начала (для полей окончания) — даёт контекст диапазона и быстрые пресеты +N дней. */
  relativeTo?: { value: string; label: string };
  /** Связанная дата окончания (для полей начала) — подсвечивает диапазон в календаре. */
  rangeEnd?: string;
};

const MONTHS_NOMINATIVE = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];

const MONTHS_SHORT = [
  'янв', 'фев', 'мар', 'апр', 'май', 'июн',
  'июл', 'авг', 'сен', 'окт', 'ноя', 'дек',
];

const WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const WEEKDAYS_DISPLAY = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

const TIME_PRESETS: Array<{ label: string; hours: number; minutes: number }> = [
  { label: '00:00', hours: 0, minutes: 0 },
  { label: '09:00', hours: 9, minutes: 0 },
  { label: '12:00', hours: 12, minutes: 0 },
  { label: '18:00', hours: 18, minutes: 0 },
  { label: '23:59', hours: 23, minutes: 59 },
];

const pad2 = (n: number) => String(n).padStart(2, '0');

function parseParts(value: string): DateTimeParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hours = m[4] !== undefined ? Number(m[4]) : 0;
  const minutes = m[5] !== undefined ? Number(m[5]) : 0;
  if (month < 0 || month > 11 || day < 1 || day > 31 || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }
  const d = new Date(year, month, day, hours, minutes);
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) return null;
  return { year, month, day, hours, minutes };
}

function formatParts(p: DateTimeParts): string {
  return `${p.year}-${pad2(p.month + 1)}-${pad2(p.day)}T${pad2(p.hours)}:${pad2(p.minutes)}`;
}

function toDate(p: DateTimeParts): Date {
  return new Date(p.year, p.month, p.day, p.hours, p.minutes, 0, 0);
}

function fromDate(d: Date): DateTimeParts {
  return {
    year: d.getFullYear(),
    month: d.getMonth(),
    day: d.getDate(),
    hours: d.getHours(),
    minutes: d.getMinutes(),
  };
}

function dayKey(year: number, month: number, day: number): number {
  return year * 10000 + (month + 1) * 100 + day;
}

function formatDuration(start: DateTimeParts, end: DateTimeParts): string | null {
  const diffMs = toDate(end).getTime() - toDate(start).getTime();
  if (diffMs < 0) return 'Раньше даты начала';
  const totalMinutes = Math.round(diffMs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  const chunks: string[] = [];
  if (days > 0) chunks.push(`${days} дн.`);
  if (hours > 0) chunks.push(`${hours} ч.`);
  if (days === 0 && mins > 0) chunks.push(`${mins} мин.`);
  if (chunks.length === 0) return '0 мин.';
  return chunks.join(' ');
}

export default function DateTimePicker({
  id,
  value,
  placeholder,
  hasError,
  onSnapshot,
  onChange,
  relativeTo,
  rangeEnd,
}: DateTimePickerProps) {
  const parsed = useMemo(() => parseParts(value), [value]);
  const anchorStart = useMemo(() => (relativeTo?.value ? parseParts(relativeTo.value) : null), [relativeTo?.value]);
  const anchorEnd = useMemo(() => (rangeEnd ? parseParts(rangeEnd) : null), [rangeEnd]);

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({ top: 0, left: 0, width: 344 });
  const [portalTarget, setPortalTarget] = useState<Element | null>(null);

  const initialView = parsed ?? anchorStart ?? fromDate(new Date());
  const [viewYear, setViewYear] = useState(initialView.year);
  const [viewMonth, setViewMonth] = useState(initialView.month);

  const [hourDraft, setHourDraft] = useState(() => (parsed ? pad2(parsed.hours) : '00'));
  const [minuteDraft, setMinuteDraft] = useState(() => (parsed ? pad2(parsed.minutes) : '00'));

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const snapshottedInSessionRef = useRef(false);

  const ensureSnapshot = useCallback(() => {
    if (!snapshottedInSessionRef.current) {
      snapshottedInSessionRef.current = true;
      onSnapshot?.();
    }
  }, [onSnapshot]);

  const syncTimeDrafts = useCallback((p: DateTimeParts | null) => {
    setHourDraft(p ? pad2(p.hours) : '00');
    setMinuteDraft(p ? pad2(p.minutes) : '00');
  }, []);

  useEffect(() => {
    if (!open) {
      syncTimeDrafts(parsed);
    }
  }, [parsed, open, syncTimeDrafts]);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popW = Math.min(352, window.innerWidth - 24);
    const popH = popoverRef.current?.offsetHeight || 420;
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;

    let top = rect.bottom + 6;
    if (spaceBelow < popH + 12 && spaceAbove > spaceBelow) {
      top = Math.max(12, rect.top - popH - 6);
    } else if (top + popH > window.innerHeight - 12) {
      top = Math.max(12, window.innerHeight - popH - 12);
    }

    let left = rect.left;
    if (left + popW > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - popW - 12);
    }

    setCoords({ top, left, width: popW });
  }, []);

  const openPopover = () => {
    const base = parsed ?? anchorStart ?? fromDate(new Date());
    setViewYear(base.year);
    setViewMonth(base.month);
    syncTimeDrafts(parsed);
    snapshottedInSessionRef.current = false;
    setPortalTarget(triggerRef.current?.closest('.pe-root') ?? document.body);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    const onResize = () => updatePosition();
    const onScroll = () => updatePosition();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const commitParts = useCallback(
    (next: DateTimeParts) => {
      ensureSnapshot();
      syncTimeDrafts(next);
      onChange(formatParts(next));
    },
    [ensureSnapshot, onChange, syncTimeDrafts],
  );

  const selectDay = (year: number, month: number, day: number) => {
    const hours = parsed ? parsed.hours : Number(hourDraft) || 0;
    const minutes = parsed ? parsed.minutes : Number(minuteDraft) || 0;
    commitParts({ year, month, day, hours, minutes });
    setViewYear(year);
    setViewMonth(month);
  };

  const setTime = (hours: number, minutes: number) => {
    const h = ((hours % 24) + 24) % 24;
    const m = ((minutes % 60) + 60) % 60;
    const base = parsed ?? anchorStart ?? fromDate(new Date());
    commitParts({ year: base.year, month: base.month, day: base.day, hours: h, minutes: m });
  };

  const stepMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const clearValue = () => {
    if (!value) return;
    ensureSnapshot();
    onChange('');
    syncTimeDrafts(null);
  };

  const applyPresetDate = (d: Date) => {
    const parts = fromDate(d);
    setViewYear(parts.year);
    setViewMonth(parts.month);
    commitParts(parts);
  };

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const gridStart = new Date(viewYear, viewMonth, 1 - startOffset);
    const cells: Array<{ year: number; month: number; day: number; outside: boolean; weekend: boolean }> = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const dow = d.getDay();
      cells.push({
        year: d.getFullYear(),
        month: d.getMonth(),
        day: d.getDate(),
        outside: d.getMonth() !== viewMonth,
        weekend: dow === 0 || dow === 6,
      });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const today = useMemo(() => fromDate(new Date()), []);
  const todayK = dayKey(today.year, today.month, today.day);
  const selectedK = parsed ? dayKey(parsed.year, parsed.month, parsed.day) : null;

  const rangeBounds = useMemo(() => {
    const a = anchorStart ?? (anchorEnd ? parsed : null);
    const b = anchorEnd ?? (anchorStart ? parsed : null);
    if (!a || !b) return null;
    const ka = dayKey(a.year, a.month, a.day);
    const kb = dayKey(b.year, b.month, b.day);
    return ka <= kb ? { min: ka, max: kb } : null;
  }, [anchorStart, anchorEnd, parsed]);

  const anchorK = anchorStart
    ? dayKey(anchorStart.year, anchorStart.month, anchorStart.day)
    : anchorEnd
      ? dayKey(anchorEnd.year, anchorEnd.month, anchorEnd.day)
      : null;

  const durationText = useMemo(() => {
    if (!anchorStart || !parsed) return null;
    return formatDuration(anchorStart, parsed);
  }, [anchorStart, parsed]);

  const displayDate = parsed
    ? `${parsed.day} ${MONTHS_SHORT[parsed.month]} ${parsed.year}, ${WEEKDAYS_DISPLAY[toDate(parsed).getDay()]}`
    : null;
  const displayTime = parsed ? `${pad2(parsed.hours)}:${pad2(parsed.minutes)}` : null;

  return (
    <div className="pe-dt-wrap">
      <div className={cx('pe-dt-control', open && 'is-open', hasError && 'has-error')}>
        <button
          ref={triggerRef}
          id={id}
          type="button"
          className="pe-dt-trigger"
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => (open ? setOpen(false) : openPopover())}
        >
          <Calendar className="pe-dt-ico" size={15} aria-hidden />
          {displayDate ? (
            <span className="pe-dt-val">
              <span className="pe-dt-val-date">{displayDate}</span>
              <span className="pe-dt-val-time">{displayTime}</span>
            </span>
          ) : (
            <span className="pe-dt-ph">{placeholder || 'Выберите дату и время…'}</span>
          )}
        </button>

        {value && (
          <button
            type="button"
            className="pe-dt-clear"
            aria-label="Очистить дату"
            title="Очистить"
            onClick={(e) => {
              e.stopPropagation();
              onSnapshot?.();
              onChange('');
              syncTimeDrafts(null);
            }}
          >
            <X size={14} aria-hidden />
          </button>
        )}
      </div>

      {open &&
        portalTarget &&
        createPortal(
          <div
            ref={popoverRef}
            className="pe-dt-popover"
            role="dialog"
            aria-label="Выбор даты и времени"
            style={{ top: coords.top, left: coords.left, width: coords.width }}
          >
            <div className="pe-dt-head">
              <button
                type="button"
                className="pe-dt-nav"
                aria-label="Предыдущий месяц"
                onClick={() => stepMonth(-1)}
              >
                <ChevronLeft size={16} aria-hidden />
              </button>
              <div className="pe-dt-month-title">
                {MONTHS_NOMINATIVE[viewMonth]} {viewYear}
              </div>
              <div className="pe-dt-head-actions">
                <button
                  type="button"
                  className="pe-dt-today-btn"
                  onClick={() => {
                    const now = new Date();
                    setViewYear(now.getFullYear());
                    setViewMonth(now.getMonth());
                  }}
                >
                  Сегодня
                </button>
                <button
                  type="button"
                  className="pe-dt-nav"
                  aria-label="Следующий месяц"
                  onClick={() => stepMonth(1)}
                >
                  <ChevronRight size={16} aria-hidden />
                </button>
              </div>
            </div>

            <div className="pe-dt-weekdays">
              {WEEKDAYS_SHORT.map((w, idx) => (
                <span key={w} className={cx('pe-dt-wd', idx >= 5 && 'is-weekend')}>
                  {w}
                </span>
              ))}
            </div>

            <div className="pe-dt-days">
              {calendarCells.map((c) => {
                const k = dayKey(c.year, c.month, c.day);
                const isSelected = selectedK === k;
                const isToday = todayK === k;
                const isAnchor = anchorK === k && !isSelected;
                const isInRange = Boolean(rangeBounds && k > rangeBounds.min && k < rangeBounds.max);
                return (
                  <button
                    key={`${c.year}-${c.month}-${c.day}`}
                    type="button"
                    className={cx(
                      'pe-dt-day',
                      c.outside && 'is-outside',
                      c.weekend && 'is-weekend',
                      isToday && 'is-today',
                      isInRange && 'is-in-range',
                      isAnchor && 'is-anchor',
                      isSelected && 'is-selected',
                    )}
                    onClick={() => selectDay(c.year, c.month, c.day)}
                  >
                    {c.day}
                  </button>
                );
              })}
            </div>

            <div className="pe-dt-time-block">
              <div className="pe-dt-time-row">
                <span className="pe-dt-time-label">
                  <Clock size={14} aria-hidden />
                  Время
                </span>
                <div className="pe-dt-time-spinners">
                  <div className="pe-dt-spin">
                    <button
                      type="button"
                      className="pe-dt-spin-btn"
                      aria-label="Увеличить час"
                      onClick={() => setTime((parsed?.hours ?? (Number(hourDraft) || 0)) + 1, parsed?.minutes ?? (Number(minuteDraft) || 0))}
                    >
                      <ChevronUp size={13} aria-hidden />
                    </button>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      aria-label="Часы"
                      className="pe-dt-spin-input"
                      value={hourDraft}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/\D/g, '').slice(0, 2);
                        setHourDraft(raw);
                        if (raw.length === 2) {
                          const h = Math.min(23, Number(raw));
                          setTime(h, parsed?.minutes ?? (Number(minuteDraft) || 0));
                        }
                      }}
                      onBlur={() => {
                        const h = Math.min(23, Math.max(0, Number(hourDraft) || 0));
                        setHourDraft(pad2(h));
                        if (parsed) setTime(h, parsed.minutes);
                      }}
                    />
                    <button
                      type="button"
                      className="pe-dt-spin-btn"
                      aria-label="Уменьшить час"
                      onClick={() => setTime((parsed?.hours ?? (Number(hourDraft) || 0)) - 1, parsed?.minutes ?? (Number(minuteDraft) || 0))}
                    >
                      <ChevronDown size={13} aria-hidden />
                    </button>
                  </div>
                  <span className="pe-dt-time-colon">:</span>
                  <div className="pe-dt-spin">
                    <button
                      type="button"
                      className="pe-dt-spin-btn"
                      aria-label="Увеличить минуты"
                      onClick={() => setTime(parsed?.hours ?? (Number(hourDraft) || 0), (parsed?.minutes ?? (Number(minuteDraft) || 0)) + 5)}
                    >
                      <ChevronUp size={13} aria-hidden />
                    </button>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      aria-label="Минуты"
                      className="pe-dt-spin-input"
                      value={minuteDraft}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/\D/g, '').slice(0, 2);
                        setMinuteDraft(raw);
                        if (raw.length === 2) {
                          const m = Math.min(59, Number(raw));
                          setTime(parsed?.hours ?? (Number(hourDraft) || 0), m);
                        }
                      }}
                      onBlur={() => {
                        const m = Math.min(59, Math.max(0, Number(minuteDraft) || 0));
                        setMinuteDraft(pad2(m));
                        if (parsed) setTime(parsed.hours, m);
                      }}
                    />
                    <button
                      type="button"
                      className="pe-dt-spin-btn"
                      aria-label="Уменьшить минуты"
                      onClick={() => setTime(parsed?.hours ?? (Number(hourDraft) || 0), (parsed?.minutes ?? (Number(minuteDraft) || 0)) - 5)}
                    >
                      <ChevronDown size={13} aria-hidden />
                    </button>
                  </div>
                </div>
              </div>

              <div className="pe-dt-presets">
                {TIME_PRESETS.map((tp) => {
                  const active = parsed && parsed.hours === tp.hours && parsed.minutes === tp.minutes;
                  return (
                    <button
                      key={tp.label}
                      type="button"
                      className={cx('pe-dt-chip', active && 'is-active')}
                      onClick={() => setTime(tp.hours, tp.minutes)}
                    >
                      {tp.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pe-dt-quick-block">
              <div className="pe-dt-quick-label">
                {anchorStart ? `Быстро от ${relativeTo?.label}` : 'Быстрый выбор'}
              </div>
              <div className="pe-dt-presets">
                {anchorStart ? (
                  <>
                    <button
                      type="button"
                      className="pe-dt-chip"
                      onClick={() => applyPresetDate(new Date(anchorStart.year, anchorStart.month, anchorStart.day, 23, 59))}
                    >
                      Тот же день 23:59
                    </button>
                    <button
                      type="button"
                      className="pe-dt-chip"
                      onClick={() => applyPresetDate(new Date(anchorStart.year, anchorStart.month, anchorStart.day + 7, 23, 59))}
                    >
                      +7 дн.
                    </button>
                    <button
                      type="button"
                      className="pe-dt-chip"
                      onClick={() => applyPresetDate(new Date(anchorStart.year, anchorStart.month, anchorStart.day + 14, 23, 59))}
                    >
                      +14 дн.
                    </button>
                    <button
                      type="button"
                      className="pe-dt-chip"
                      onClick={() => applyPresetDate(new Date(anchorStart.year, anchorStart.month, anchorStart.day + 30, 23, 59))}
                    >
                      +30 дн.
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="pe-dt-chip"
                      onClick={() => applyPresetDate(new Date())}
                    >
                      Сейчас
                    </button>
                    <button
                      type="button"
                      className="pe-dt-chip"
                      onClick={() => {
                        const n = new Date();
                        applyPresetDate(new Date(n.getFullYear(), n.getMonth(), n.getDate(), 0, 0));
                      }}
                    >
                      Сегодня 00:00
                    </button>
                    <button
                      type="button"
                      className="pe-dt-chip"
                      onClick={() => {
                        const n = new Date();
                        applyPresetDate(new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0));
                      }}
                    >
                      Завтра 00:00
                    </button>
                    <button
                      type="button"
                      className="pe-dt-chip"
                      onClick={() => applyPresetDate(new Date(viewYear, viewMonth + 1, 0, 23, 59))}
                    >
                      Конец месяца
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="pe-dt-foot">
              <div className="pe-dt-duration">
                {durationText ? (
                  <span className={cx(durationText === 'Раньше даты начала' && 'is-warn')}>
                    Период: {durationText}
                  </span>
                ) : (
                  <span>Локальное время</span>
                )}
              </div>
              <div className="pe-dt-foot-btns">
                {value && (
                  <button type="button" className="pe-dt-foot-clear" onClick={clearValue}>
                    Очистить
                  </button>
                )}
                <button type="button" className="pe-dt-foot-done" onClick={() => setOpen(false)}>
                  Готово
                </button>
              </div>
            </div>
          </div>,
          portalTarget,
        )}
    </div>
  );
}
