/**
 * Чистое ядро карточки объекта и пилюли документа (ТЗ plan-editor-session.md §2.1, §2.2, §2.4, §6).
 * Здесь нет React и сети: режим сеанса, тексты карточки, компактный чип и текст статусной пилюли
 * собираются из фактов сеанса аргументами, поэтому таблица §2.2 и правила длины §2.4 покрываются
 * unit-тестами (`__tests__/objectCard.test.ts`) без рендера, а компоненты только рисуют результат.
 *
 * Правило §2.0/§2.1: на экране ровно одно место, где написан `#id` — карточка объекта. Шапка имени,
 * номера и режима не содержит вовсе, а на узких экранах роль карточки принимает компактный чип
 * (`chip`), собранный здесь же — иначе два места неизбежно разошлись бы по формулировкам.
 */

import { formatClock, parseDbTime, pluralRu } from './lastPromo.ts';

/** Что открыто. Четыре режима таблицы §2.2; «временный» — запись из базы, в которую ничего непишется. */
export type ObjectKind = 'edit' | 'new' | 'template' | 'temp';

export type ObjectIdentityInput = {
  /** режим редьюсера: `create` — записи в базе ещё нет, `edit` — правим существующую */
  mode: 'create' | 'edit';
  /** конструктор «с нуля» (`?new=blank`): правый режим тот же, что у нового документа (§6) */
  blank?: boolean;
  /** номер записи в базе; после «Сохранить как…» он уже есть */
  id: number | null;
  /** запись-источник (`?template=` / «По шаблону…») */
  from?: number | null;
  /** запись, документ которой открыт без привязки: правки в неё не пойдут (строка §2.2 «временный») */
  tempFrom?: number | null;
  /** значение колонки `name` загруженной записи — имя объекта, а не правка в документе */
  name?: string | null;
  /** `name` правился и не сохранён: справа от названия появляется точка (§2.2) */
  nameDirty?: boolean;
};

export type ObjectIdentity = {
  kind: ObjectKind;
  /** строка 1 карточки: имя объекта, 14 px, `line-clamp-2`, `title` с полным текстом */
  title: string;
  /** строка 2 (моно, `text-xs`): `#11 · правка записи базы` и т. д. (§6) */
  subtitle: string;
  /** компактный чип <1024 px и квадрат свёрнутого рельса: `#11` · `новый` · `шаблон #11` (§2.6) */
  chip: string;
  /** режим для строки «Режим» поп-овера «Сеанс» (§6) */
  modeText: string;
  /** точка ● рядом с названием: несохранённая правка `name` ещё не стала именем объекта */
  namePending: boolean;
  /** янтарная левая полоса — только у временного документа (§2.2) */
  accent: boolean;
  /** `#11` для строки «Идентификатор»; пустая строка, если записи в базе ещё нет */
  idLabel: string;
  /** `aria-label` карточки и чипа (§6) */
  aria: string;
};

/** Имена объектов, которых нет в базе (§2.2, строка 1). */
const TITLE_NEW = 'Новый документ';
const TITLE_TEMPLATE = 'Документ из шаблона';
const TITLE_TEMP = 'Временный документ';

/**
 * Идентичность открытого объекта — таблица §2.2 с текстами §6. Порядок распознавания важен:
 * привязка к записи (`id`) сильнее намерения, потому что «Сохранить как…» превращает новый документ
 * или шаблон в правку, не меняя остального сеанса.
 */
export function objectIdentity(i: ObjectIdentityInput): ObjectIdentity {
  const from = i.from ?? null;
  const tempFrom = i.tempFrom ?? null;
  if (i.mode === 'edit' && i.id !== null) {
    const name = (i.name ?? '').trim();
    const modeText = 'правка записи базы';
    return {
      kind: 'edit',
      title: name || `Промоакция #${i.id}`,
      subtitle: modeText,
      chip: `#${i.id}`,
      modeText,
      namePending: !!i.nameDirty,
      accent: false,
      idLabel: `#${i.id}`,
      // §6: с именем — «Промоакция «{name}», #{id}, {режим}. Сведения о сеансе»
      aria: `${name ? `Промоакция «${name}», #${i.id}` : `Промоакция #${i.id}`}, ${modeText}. Сведения о сеансе`,
    };
  }
  if (tempFrom !== null) {
    const modeText = `временный документ · из базы #${tempFrom}`;
    return {
      kind: 'temp',
      title: TITLE_TEMP,
      subtitle: `из базы #${tempFrom} · не будет записано`,
      chip: 'временный',
      modeText,
      namePending: !!i.nameDirty,
      accent: true,
      idLabel: '',
      aria: `${modeText}. Сведения о сеансе`,
    };
  }
  if (!i.blank && from !== null) {
    const modeText = `документ из шаблона #${from}`;
    return {
      kind: 'template',
      title: TITLE_TEMPLATE,
      subtitle: `основа #${from} · в базе ещё нет`,
      chip: `шаблон #${from}`,
      modeText,
      namePending: !!i.nameDirty,
      accent: false,
      idLabel: '',
      aria: `${modeText}. Сведения о сеансе`,
    };
  }
  return {
    kind: 'new',
    title: TITLE_NEW,
    subtitle: 'черновик · только этот браузер',
    chip: 'новый',
    modeText: 'новый документ · черновик',
    namePending: !!i.nameDirty,
    accent: false,
    idLabel: '',
    aria: 'новый документ · черновик. Сведения о сеансе',
  };
}

// ── факты сеанса для поп-овера «Сеанс» (§2.5) ─────────────────────────────────────────────────

export type SessionFactRow = { label: string; value: string };

export type SessionFactsInput = {
  /** идентичность открытого объекта — та же, что показывает карточка (§2.2) */
  identity: ObjectIdentity;
  /** `update_datetime` открытой записи; `null` — записи в базе ещё нет */
  baseUpdatedAt?: string | null;
  /** подпись текущего экрана («Прогресс») — id экрана оператору ничего не говорит */
  screenName: string;
  /** момент последней локальной записи черновика (мс); `null` — черновика нет */
  draftAt?: number | null;
  /** состояние настроек вида той же формулировкой, что пилюля (§2.4) */
  viewText: string;
};

/**
 * «28.11.2026 13:41» из колонки `update_datetime`; нечитаемое значение и `null` — `null`, строка
 * «Обновлена в базе» тогда просто не показывается. Пояс вычитывается как UTC (`parseDbTime`), а
 * на экран выходит в местном времени оператора — с ним он сравнивает свои часы.
 */
export function formatBaseStamp(value: string | null | undefined): string | null {
  const ms = parseDbTime(value);
  if (ms === null) return null;
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Строки фактов поп-овера «Сеанс» (§2.5): только то, что можно назвать, без действий. Порядок —
 * от объекта к его состоянию; пустых строк нет, «время базы неизвестно» не выдаётся за ноль.
 */
export function sessionRows(i: SessionFactsInput): SessionFactRow[] {
  const identity = i.identity;
  const rows: SessionFactRow[] = [];
  if (identity.kind === 'edit') rows.push({ label: 'Промоакция', value: identity.title });
  if (identity.idLabel) rows.push({ label: 'Идентификатор', value: identity.idLabel });
  rows.push({ label: 'Режим', value: identity.modeText });
  const stamp = formatBaseStamp(i.baseUpdatedAt);
  if (stamp) rows.push({ label: 'Обновлена в базе', value: stamp });
  rows.push({ label: 'Экран', value: i.screenName });
  rows.push({
    label: 'Локальный черновик',
    value: i.draftAt ? `сохранён в ${formatClock(i.draftAt) ?? '?'}` : 'нет',
  });
  rows.push({ label: 'Вид', value: i.viewText });
  return rows;
}

// ── пилюля состояния документа (§2.1, §2.4) ───────────────────────────────────────────────────
export type DocChipKind = 'clean' | 'dirty' | 'saving' | 'error';

export type DocChipModel = {
  kind: DocChipKind;
  /** текст пилюли (§2.4); при отказе — уже обрезанная причина (правило длины ниже) */
  text: string;
  /** полный текст для `title` и `aria-label`: при отказе — причина целиком */
  full: string;
  /** число правок — оно живёт в пилюле всегда (§2.4), на ≤1280 сворачивается в точку со счётчиком */
  count: number;
};

/** Причина отказа в пилюле: первое предложение и не длиннее 40 символов (§2.4). Целиком — в плашке. */
export const DOC_REASON_MAX = 40;

/**
 * Короткая форма причины отказа: первое предложение (точка, точка с запятой или конец строки), затем
 * обрезка по 40 симворам на границу слова с многоточием. Полная формулировка остаётся в `full` —
 * в плашке над формой (§2.3) и в поп-овере «Сеанс» (§2.5).
 */
export function shortReason(reason: string, max: number = DOC_REASON_MAX): string {
  const first = reason.trim().split(/[.;]\s+|;/)[0]?.trim() ?? '';
  const sentence = first.length < reason.trim().length && first ? `${first}.` : first || reason.trim();
  if (sentence.length <= max) return sentence;
  const cut = sentence.slice(0, max);
  const word = cut.lastIndexOf(' ');
  return `${(word > max * 0.6 ? cut.slice(0, word) : cut).replace(/[,;:\s]+$/, '')}…`;
}

/**
 * Пилюля документа — отдельная от пилюли вида (§2.1: статусы документа и вида разделены).
 * Правило честности §2.4: «сохранён» показывается только когда правок больше нет — состояние
 * `clean` вызывающий ставит по факту подтверждённой записи, поэтому здесь достаточно `count === 0`.
 */
export function computeDocChip(input: { changes: number; saving?: boolean; error?: string | null }): DocChipModel {
  const count = Math.max(0, input.changes);
  const plural = `${count} ${pluralRu(count, ['правка', 'правки', 'правок'])}`;
  // пробельная строка — не причина: иначе пилюля показалась бы «не сохранено:» без объяснения
  const error = input.error?.trim();
  if (error) {
    const short = shortReason(error);
    return { kind: 'error', text: `не сохранено: ${short}`, full: `не сохранено: ${error}`, count };
  }
  if (input.saving) return { kind: 'saving', text: 'сохраняем…', full: 'сохраняем…', count };
  if (count > 0) return { kind: 'dirty', text: `документ · ${plural}`, full: `документ · ${plural}`, count };
  return { kind: 'clean', text: 'документ сохранён', full: 'документ сохранён', count };
}
