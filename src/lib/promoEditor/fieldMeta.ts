import {
  BadgeCheck,
  Bell,
  Box,
  Coins,
  Compass,
  Gift,
  Globe,
  Hash,
  LayoutList,
  Link,
  Link2,
  ListChecks,
  MessageSquare,
  MousePointerClick,
  Settings,
  Shield,
  Smartphone,
  Tag,
  TrendingUp,
  Type,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { JsonObject, ScreenDef } from './types';
import { BLANK_META } from './nodeMeta.ts';
import { FIELD_META } from './fieldLabels.ts';

export { FIELD_META };
export type { FieldMeta } from './fieldLabels';

/**
 * Подпись ключа: в режиме «с нуля» — словарь пустого документа (пользовательские ключи
 * не должны получать промо-подписи, решение 10 ТЗ), иначе — словарь промо-шаблона.
 */
export function labelOf(key: string, blank = false): string {
  return (blank ? BLANK_META[key] : FIELD_META[key]?.label) ?? key;
}

export function hintOf(key: string): string | null {
  return FIELD_META[key]?.hint ?? null;
}

export function placeholderOf(key: string): string {
  return FIELD_META[key]?.ph ?? '';
}

export function unitOf(key: string): string {
  return FIELD_META[key]?.unit ?? '';
}

/** Эмодзи-иконки прототипа заменены на lucide (стиль лендинга), fallback — Box. */
const FIELD_ICONS_MAP: Record<string, LucideIcon> = {
  siWebEnabled: Globe,
  name: Tag,
  startedVersion: Smartphone,
  defaultSettings: Settings,
  pushNotifications: Bell,
  checkReward: BadgeCheck,
  promotion: Gift,
  connection: Link2,
  progress: TrendingUp,
  limits: Shield,
  conditions: ListChecks,
  gifts: Coins,
  button: MousePointerClick,
  link: Link,
  titles: Type,
  subtitles: MessageSquare,
  value: Hash,
};

export function iconOf(key: string): LucideIcon {
  return FIELD_ICONS_MAP[key] ?? Box;
}

export const OVERVIEW_ICON: LucideIcon = Compass;
export const PARAMS_ICON: LucideIcon = LayoutList;

/** Подзаголовки экранов в боковой панели (по id экрана; id сборного экрана = его первый ключ). */
const RAIL_SUBTITLES: Record<string, string> = {
  name: 'Название, лимиты, версия, SI Web',
  defaultSettings: 'Базовые настройки документа',
  pushNotifications: 'Тексты и правила пушей',
  checkReward: 'Проверка и получение награды',
  promotion: 'Тексты промо-экрана',
  connection: 'Подключение к акции',
  progress: 'Прогресс и этапы',
  limits: 'Ограничения участия',
  conditions: 'Условия участия',
  gifts: 'Подарки и награды',
  button: 'Текст и поведение кнопки',
  link: 'Ссылки и переходы',
  titles: 'Заголовки экранов',
  subtitles: 'Подзаголовки экранов',
  value: 'Значения и константы',
};

export function railSubtitleOf(screenId: string, firstKey: string | undefined, blank = false): string {
  return RAIL_SUBTITLES[screenId] ?? (firstKey ? labelOf(firstKey, blank) : screenId);
}

/** «Сборный» экран из прототипа: эти ключи верхнего уровня живут на одном экране. */
export const SCREEN_GROUPS: { keys: string[]; label: string }[] = [
  { keys: ['name', 'limits', 'startedVersion', 'siWebEnabled'], label: 'Название акции' },
];

/**
 * Схема секций экрана «Название акции»: эти ключи документа показываем карточками с удобными
 * контролами (как колонки в «Параметрах промоакции»); прочие ключи экрана — JSON-блоки в «Прочеем».
 * `id` раздела — стабильный ключ: название редактируется пользователем, порядок в хранилище
 * (`useParamsLayout`) привязан к `id`, а не к `title`.
 */
export const NAME_GROUPS: { id: string; title: string; fields: string[] }[] = [
  { id: 'main', title: 'Основное', fields: ['name', 'siWebEnabled'] },
  { id: 'version', title: 'Версия приложения', fields: ['startedVersion'] },
];

/** Ключи, которые экран показывает карточками (свёрнутый список `NAME_GROUPS`). */
export const NAME_CARD_KEYS = new Set(NAME_GROUPS.flatMap((g) => g.fields));

/**
 * Имя узла для словаря метаданных: ключи макета — пути (`checkReward.secondDescription`),
 * словарь плоский — берём последний сегмент пути.
 */
export const metaKey = (key: string): string => (key.includes('.') ? key.slice(key.lastIndexOf('.') + 1) : key);

/**
 * Исходные тексты карточки экрана: словарь экрана — `FIELD_META`, а не `PARAM_META`.
 * Составной ключ (`startedVersion.android`) — подпись подполя карточки: словарь берём по своему ключу.
 */
export const nameTexts = (key: string): { label: string; hint: string } => {
  const meta = metaKey(key);
  return { label: labelOf(meta), hint: hintOf(meta) ?? '' };
};

/** Вкладки внутри отдельных экранов (из SCREEN_TABS прототипа). */
export const SCREEN_TABS: Record<string, { id: string; label: string; keys: string[] }[]> = {
  promotion: [
    { id: 'view', label: 'Вид', keys: [] },
    { id: 'alert', label: 'Алерт', keys: ['single', 'plural', 'daysLeft'] },
  ],
};

export function tabOfKey(cfg: { id: string; keys: string[] }[], key: string): string {
  const own = cfg.find((t) => t.keys.length && t.keys.includes(key));
  return own ? own.id : cfg[0].id;
}

export function keysInTab(
  cfg: { id: string; keys: string[] }[],
  obj: JsonObject,
  tabId: string,
): string[] {
  return Object.keys(obj).filter((k) => tabOfKey(cfg, k) === tabId);
}

/**
 * Список экранов документа в порядке ключей документа:
 * «сборный» экран встает на место своего самого раннего ключа, остальные ключи — по экрану.
 * Порядок документозависим, иначе перестановка блоков в UI ни на что бы не влияла.
 * `labels` — свои заголовки по ключу верхнего уровня (правка в «Обзоре»); «сборный» экран
 * получает своё название по первому ключу (его `id`) — прототипное равно подписи словаря.
 * Промо-документ (не blank): ключи вне словаря `FIELD_META` — свои, добавленные пользователем, —
 * живут на root и собираются на «сборный» экран («Название акции»), его «Прочее».
 */
export function screenList(doc: JsonObject, labels: Record<string, string> = {}, blank = false): ScreenDef[] {
  const docKeys = Object.keys(doc);
  const out: ScreenDef[] = [];
  const used = new Set<string>();
  const docOrder = new Map(docKeys.map((k, i) => [k, i]));
  const own = blank ? new Set<string>() : new Set(docKeys.filter((k) => !(k in FIELD_META) && !SCREEN_GROUPS.some((g) => g.keys.includes(k))));
  for (const k of docKeys) {
    if (used.has(k)) continue;
    // «сборный» экран — промо-конфигурация: в конструкторе «с нуля» каждый ключ = экран;
    // свой ключ тоже открывает группу — экран встанет на место самого раннего из своих ключей
    const group = blank ? undefined : SCREEN_GROUPS.find((g) => g.keys.includes(k)) ?? (own.has(k) ? SCREEN_GROUPS[0] : undefined);
    if (group) {
      // все ключи группы занимаем сразу — экран один и он встает по первому встреченному ключу;
      // порядок ключей — порядком документа: экран и «JSON страницы» идут за структурой settings
      const present = group.keys.filter((key) => key in doc);
      if (own.size) {
        present.push(...own);
        own.clear();
      }
      present.sort((a, b) => (docOrder.get(a) ?? 0) - (docOrder.get(b) ?? 0));
      present.forEach((key) => used.add(key));
      out.push({ id: present[0], label: labels[present[0]] ?? group.label, keys: present, group: true });
      continue;
    }
    used.add(k);
    out.push({ id: k, label: labels[k] ?? labelOf(k, blank), keys: [k], group: false });
  }
  return out;
}

/**
 * Группы полей формы колонок таблицы `promotions` (порт PROMO_SCHEMA).
 * `id` — стабильный ключ раздела: название редактируется пользователем, поэтому порядок
 * из хранилища (`useParamsLayout`) привязан к `id`, а не к `title`.
 */
export const PROMO_GROUPS: {
  id: string;
  title: string;
  fields: (keyof import('./types').PromoParams)[];
}[] = [
  { id: 'identity', title: 'Идентификатор и статус', fields: ['active', 'auto_consent', 'priority', 'version'] },
  { id: 'main', title: 'Основное', fields: ['type', 'name', 'description', 'extended_description'] },
  { id: 'campaign', title: 'Кампания и служебные', fields: ['campaign', 'technical_description', 'class', 'channel'] },
  {
    id: 'periods',
    title: 'Периоды',
    fields: ['duration', 'start_datetime', 'end_datetime', 'join_start_datetime', 'join_end_datetime'],
  },
];

export type ParamMeta = { label: string; hint: string; ph: string; max?: number };

export const PARAM_META: Record<keyof import('./types').PromoParams, ParamMeta> = {
  type: { label: 'Тип промоакции', hint: 'Например, BONUS', ph: 'напр. BONUS', max: 50 },
  name: { label: 'Название', hint: 'Обязательное колонка таблицы; в документе есть своё root.name — это настройка экрана', ph: '7 акций Сбера', max: 255 },
  description: { label: 'Краткое описание', hint: 'Что это за промоакция', ph: 'Семь акций за открытие брокерского счёта', max: 255 },
  extended_description: { label: 'Расширенное описание', hint: 'Расширенное описание промоакции', ph: 'Расширенное описание акции', max: 255 },
  campaign: { label: 'Кампания', hint: 'Кампания, по которой клиент присоединяется', ph: 'напр. SBPR-1126', max: 50 },
  technical_description: { label: 'Техническое описание', hint: 'Служебное описание для команды', ph: 'Служебное описание', max: 255 },
  active: { label: 'Активная', hint: 'Показывать ли промоакцию клиентам', ph: '' },
  auto_consent: { label: 'Авто-согласие', hint: 'Автоматическое согласие клиента', ph: '' },
  priority: { label: 'Приоритет', hint: 'Целое число; выше — показывается раньше', ph: '0' },
  version: { label: 'Версия', hint: 'Целое число; по умолчанию проставляет сервер (2)', ph: '2' },
  duration: { label: 'Длительность, дней', hint: 'Целое число не меньше 1', ph: 'напр. 90' },
  start_datetime: { label: 'Начало промоакции', hint: 'Не задано — не отправляем', ph: '' },
  end_datetime: { label: 'Окончание промоакции', hint: 'Не задано — не отправляем', ph: '' },
  join_start_datetime: { label: 'Начало присоединения', hint: 'Не задано — не отправляем', ph: '' },
  join_end_datetime: { label: 'Окончание присоединения', hint: 'Не задано — не отправляем', ph: '' },
  class: { label: 'Class', hint: 'Идентификатор класса промоакции', ph: 'напр. Stock7Promo' },
  channel: { label: 'Канал', hint: 'Не длиннее 10 символов', ph: 'напр. app', max: 10 },
};

/** Исходные тексты поля для `useParamsLayout`: с ними сравниваем свои формулировки и в них возвращаемся при сбросе. */
export const paramTexts = (key: keyof import('./types').PromoParams): { label: string; hint: string } => PARAM_META[key];
