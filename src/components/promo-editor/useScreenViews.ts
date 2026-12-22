'use client';

import { useMemo, type Dispatch } from 'react';
import { getByPath, isObj, parsePathText } from '@/lib/promoEditor/docModel';
import { cleanText, fieldText } from '@/lib/promoEditor/layoutView';
import { FIELD_HINT_MAX, FIELD_LABEL_MAX, LAYOUT_KEY_MAX } from '@/lib/promoEditor/layoutSchema';
import {
  SCREEN_ROOT_KEY,
  TEMPLATE_PLACEHOLDER,
  applyViewOrder,
  itemTitleOf,
  moveInViewKeys,
  toViewKey,
  viewBaseTexts,
  viewEditableKey,
  viewOrderKeyAllowed,
  viewTextKeyAllowed,
  type ScreenViews,
} from '@/lib/promoEditor/screenViews';
import { viewRecordOverflow } from '@/lib/promoEditor/viewStatus';
import type { JsonObject, JsonPath, ScreenDef } from '@/lib/promoEditor/types';
import type { EditorAction, OrderMode } from './state';

/** Что правят в строке узла: название или пояснение (§5.1 — один affordance, одно действие). */
export type ViewSlot = 'label' | 'hint';
/** Адрес записи вида: экран + относительный путь внутри него (§6.1). */
type Addr = { screen: string; key: string };

/**
 * Доступ к настройкам вида экранов для дерева узлов: чтение текстов и порядка, запись правок вида.
 *
 * Ключ записи — **относительный** путь внутри экрана (Д-3), поэтому путь документа сначала
 * превращается в адрес `{screen, key}`, и уже адрес проверяется единым правилом «индекс либо
 * отсутствует, либо последним сегментом» (`viewTextKeyAllowed`) — тем же, что у zod-схемы сервера
 * (Д-20, FR-24). Отсюда и скрытие карандаша: аффорданс показывается только там, где запись
 * физически сможет сохраниться — обещать сохранение, которого не будет, нельзя.
 *
 * Правки идут действиями редьюсера (`viewText`/`viewTemplate`/`viewOrder`), а не локальным
 * состоянием хука: вид должен откатываться ⌘Z вместе с документом (Р-9, AC-17) и уходить на сервер
 * одним diff'ом (FR-7).
 */
export type ScreenViewStore = {
  views: ScreenViews;
  blank: boolean;
  /** экран-владелец верхнего ключа пути (`null` — путь вне экрана документа) */
  screenOf: (path: JsonPath) => ScreenDef | null;
  /** адрес записи вида для пути документа; `null` — правки вида здесь нет */
  addr: (path: JsonPath) => Addr | null;
  /** можно ли править подпись/пояснение узла; именем корня экрана владеет «Обзор», не вид (§5.3) */
  canText: (path: JsonPath, slot: ViewSlot) => boolean;
  /** своя запись узла (`null` — текст словаря) */
  ownText: (path: JsonPath, slot: ViewSlot) => string | null;
  /** исходный текст (`FIELD_META` / `BLANK_META`) — подсказка и двойной клик (FR-15) */
  baseText: (path: JsonPath, slot: ViewSlot) => string;
  /** что показать в узле: своя запись либо словарь */
  textFor: (path: JsonPath, slot: ViewSlot) => string;
  /** правка текста: равный исходному или пустой снимает запись (§6.1); возврат — причина отказа (квота Д-6, FR-11) */
  setText: (path: JsonPath, slot: ViewSlot, raw: string) => string | null;
  /** то же по строковому пути («limits.maxAmount.mas») — ключ инлайн-редактора (useLabelEdit) */
  setTextByKey: (pathStr: string, slot: ViewSlot, raw: string) => string | null;
  /** порядок детей узла с учётом вида; новых ключей в списке нет — они дописываются в конец (§6.1) */
  orderedKeys: (nodePath: JsonPath, docKeys: readonly string[]) => string[];
  /** есть ли у узла собственный порядок (кнопка «вернуть исходный порядок») */
  hasOwnOrder: (nodePath: JsonPath) => boolean;
  /** дроп в режиме «интерфейс»: пишет новый список порядка детей; `false` — порядок здесь не настройка */
  writeDropOrder: (parentPath: JsonPath, from: string, to: string, after: boolean) => boolean;
  /** порядок детей этого узла — настройка вида: грипу можно вооружаться в режиме «интерфейс» (§5.2) */
  canOrderChildren: (parentPath: JsonPath) => boolean;
  /** чем является родитель: объектом (порядок — вид), массивом (порядок — данные, Д-11) или путём внутри элемента (Д-20) */
  parentKind: (parentPath: JsonPath) => 'object' | 'array' | 'insideElement' | 'unknown';
  /** шаблон заголовков элементов массива; `null` — шаблона нет */
  templateOf: (arrayPath: JsonPath) => string | null;
  /** можно ли задать шаблон этого массива */
  canTemplate: (arrayPath: JsonPath) => boolean;
  /** запись шаблона; возврат — строка с причиной отказа (текст без `{n}` схема не примет) */
  setTemplate: (arrayPath: JsonPath, raw: string) => string | null;
  /** заголовок карточки элемента: точечная подпись → шаблон с `{n}` → служебное `k[i]` (§5.3, Д-18) */
  itemTitle: (arrayPath: JsonPath, index: number, keyName: string) => string;
  /** есть ли у элемента собственная подпись (подсветка карандаша) */
  itemRenamed: (arrayPath: JsonPath, index: number) => boolean;
  /** можно ли подписать конкретный элемент (у скалярных чипсов точечной подписи нет, Д-18) */
  canItemLabel: (arrayPath: JsonPath, index: number) => boolean;
};

/** Тексты «сборного» экрана («Название акции»): они живут в макете scope `name`, не в виде (Д-4). */
export type LayoutTextSource = {
  own: (slot: ViewSlot, key: string) => string | null;
  base: (slot: ViewSlot, key: string) => string;
  set: (slot: ViewSlot, key: string, text: string | null) => void;
};

/**
 * Магазин вида экранов. Единственный источник ответа «что узел показывает и можно ли его править»:
 * рендер (`ObjectField`/`ArrayField`/`FieldLabel`/`NodeHint`) и маршрутизация дропа берут решение
 * отсюда, чтобы правило §5.3 не продублировалось в трёх местах и не разъехалось со схемой.
 */
export function useScreenViewStore(opts: {
  views: ScreenViews;
  screens: readonly ScreenDef[];
  blank: boolean;
  doc: JsonObject;
  dispatch: Dispatch<EditorAction>;
  /** режим порядка (Д-15): в «JSON» показываются ключи документа как есть, порядок вида не применяется */
  mode: OrderMode;
  /** сборный экран правит тексты через макет своего scope; без него у сборного экрана текстов нет */
  layoutText?: LayoutTextSource;
}): ScreenViewStore {
  const { views, screens, blank, doc, dispatch, mode, layoutText } = opts;

  return useMemo<ScreenViewStore>(() => {
    // экран опознаём по верхнему ключу пути: экран документа = один ключ, «сборный» = много
    const owners = new Map<string, ScreenDef>();
    for (const screen of screens) {
      for (const key of screen.keys) if (!owners.has(key)) owners.set(key, screen);
    }
    // Пустой/пользовательский экран (keys = [] или screen.id не в doc): сам корень экрана [screen.id]
    // должен резолвиться в этот ScreenDef, чтобы работали подзаголовок (hint под '@') и его правка.
    for (const screen of screens) {
      if (!screen.group && !owners.has(screen.id)) owners.set(screen.id, screen);
    }

    const screenOf = (path: JsonPath): ScreenDef | null =>
      path.length === 0 ? null : owners.get(String(path[0])) ?? null;

    const addr = (path: JsonPath): Addr | null => {
      const screen = screenOf(path);
      if (!screen) return null;
      const key = toViewKey(screen, path);
      return key === null ? null : { screen: screen.id, key };
    };

    const baseOf = (path: JsonPath, slot: ViewSlot): string => {
      const screen = screenOf(path);
      const at = addr(path);
      if (!screen || !at) return '';
      if (screen.group) return layoutText?.base(slot, at.key) ?? '';
      return viewBaseTexts(screen, at.key, blank)[slot];
    };

    const ownOf = (path: JsonPath, slot: ViewSlot): string | null => {
      const screen = screenOf(path);
      const at = addr(path);
      if (!at) return null;
      // сборный экран: своя подпись/пояснение — в макете его scope (Д-4)
      if (screen?.group) return layoutText?.own(slot, at.key) ?? null;
      const row = views[at.screen];
      return (slot === 'label' ? row?.labels[at.key] : row?.hints[at.key]) ?? null;
    };

    const canText = (path: JsonPath, slot: ViewSlot): boolean => {
      const screen = screenOf(path);
      const at = addr(path);
      if (!screen || !at) return false;
      // именем корня экрана владеют имена блоков «Обзора» (§5.3): пояснение внизу экрана — да, подпись — нет
      if (slot === 'label' && at.key === SCREEN_ROOT_KEY) return false;
      if (screen.group) {
        // тот же запрет индекса в середине пути (Д-20) плюс потолок ключа макета
        return !!layoutText && viewEditableKey(at.key) && at.key.length <= LAYOUT_KEY_MAX;
      }
      return viewTextKeyAllowed(screen, at.key);
    };

    /** ключ подписи элемента массива (`items.2`; у массива в корне экрана — просто `2`) */
    const itemKey = (at: Addr | null, index: number): string | null =>
      at === null ? null : at.key === SCREEN_ROOT_KEY ? String(index) : `${at.key}.${index}`;

    /** путь списка порядка: сам экран хранит порядок детей под пустым ключом (§6.1) */
    const orderTarget = (nodePath: JsonPath): { screen: string; path: string } | null => {
      const screen = screenOf(nodePath);
      if (!screen) return null;
      const key = toViewKey(screen, nodePath);
      if (key === null) return null;
      const path = key === SCREEN_ROOT_KEY ? '' : key;
      return viewOrderKeyAllowed(screen, path) ? { screen: screen.id, path } : null;
    };

    /** путь шаблона заголовков элементов: индекс и корень экрана для шаблона не годятся (Д-11) */
    const templateTarget = (arrayPath: JsonPath): { screen: string; key: string } | null => {
      const screen = screenOf(arrayPath);
      const at = addr(arrayPath);
      if (!screen || !at || at.key === SCREEN_ROOT_KEY) return null;
      return viewTextKeyAllowed(screen, at.key) && viewOrderKeyAllowed(screen, at.key)
        ? { screen: screen.id, key: at.key }
        : null;
    };

    const itemOwn = (arrayPath: JsonPath, index: number): string | null => {
      const screen = screenOf(arrayPath);
      const at = addr(arrayPath);
      const key = itemKey(at, index);
      if (!screen || !at || key === null || !viewTextKeyAllowed(screen, key)) return null;
      return views[at.screen]?.labels[key] ?? null;
    };

    const setText = (path: JsonPath, slot: ViewSlot, raw: string): string | null => {
      const screen = screenOf(path);
      const at = addr(path);
      if (!at || !canText(path, slot)) return null;
      const max = slot === 'label' ? FIELD_LABEL_MAX : FIELD_HINT_MAX;
      // равенство исходному = записи нет (тот же принцип, что `fieldText` у макетов экранов)
      const next = fieldText(raw, baseOf(path, slot), max);
      if (screen?.group) {
        layoutText?.set(slot, at.key, next);
        return null;
      }
      // квота Д-6 до создания записи (FR-11): сверх лимита новая подпись/пояснение не появляется,
      // снятие и замена разрешены всегда — иначе из переполнения не было бы выхода
      if (next !== null) {
        const reason = viewRecordOverflow(views, at.screen, slot === 'label' ? 'labels' : 'hints', at.key);
        if (reason) return reason;
      }
      dispatch({ t: 'viewText', screen: at.screen, slot, key: at.key, text: next });
      return null;
    };

    const setTextByKey = (pathStr: string, slot: ViewSlot, raw: string): string | null => {
      const path = parsePathText(pathStr);
      if (path.length === 0 || typeof path[0] !== 'string') return null;
      return setText(path, slot, raw);
    };

    return {
      views,
      blank,
      screenOf,
      addr,
      canText,
      ownText: ownOf,
      baseText: baseOf,
      textFor: (path, slot) => ownOf(path, slot) ?? baseOf(path, slot),
      setText,
      setTextByKey,
      orderedKeys: (nodePath, docKeys) => {
        // режим «JSON»: показывается порядок ключей документа, порядок вида не применяется (Д-15)
        if (mode === 'json') return [...docKeys];
        const target = orderTarget(nodePath);
        const list = target ? views[target.screen]?.order[target.path] : undefined;
        return applyViewOrder(docKeys, list);
      },
      hasOwnOrder: (nodePath) => {
        const target = orderTarget(nodePath);
        return !!target && !!views[target.screen]?.order[target.path];
      },
      writeDropOrder: (parentPath, from, to, after) => {
        const target = orderTarget(parentPath);
        if (!target) return false;
        const node = getByPath(doc, parentPath);
        if (!isObj(node)) return false;
        const list = moveInViewKeys(
          applyViewOrder(Object.keys(node), views[target.screen]?.order[target.path]),
          from,
          to,
          after,
        );
        if (!list) return false;
        dispatch({ t: 'viewOrder', screen: target.screen, path: target.path, keys: list });
        return true;
      },
      canOrderChildren: (parentPath) => orderTarget(parentPath) !== null && isObj(getByPath(doc, parentPath)),
      parentKind: (parentPath) => {
        // путь внутри элемента массива (`items[0].list`): правки вида там запрещены целиком (Д-20)
        if (parentPath.some((seg) => typeof seg === 'number')) return 'insideElement';
        const node = getByPath(doc, parentPath);
        if (Array.isArray(node)) return 'array';
        return isObj(node) ? 'object' : 'unknown';
      },
      templateOf: (arrayPath) => {
        const target = templateTarget(arrayPath);
        return target ? (views[target.screen]?.templates[target.key] ?? null) : null;
      },
      canTemplate: (arrayPath) => templateTarget(arrayPath) !== null,
      setTemplate: (arrayPath, raw) => {
        const target = templateTarget(arrayPath);
        if (!target) return 'Для этого массива шаблон недоступен';
        const text = cleanText(raw, FIELD_LABEL_MAX);
        // без `{n}` все карточки показали бы один и тот же текст — схема такой payload отклонит (§6.1)
        if (text !== '' && !text.includes(TEMPLATE_PLACEHOLDER))
          return `Нужен плейсхолдер номера элемента ${TEMPLATE_PLACEHOLDER}`;
        // квота Д-6 до создания записи (FR-11) — снятие шаблона («вернуть k[i]») доступно всегда
        if (text !== '') {
          const reason = viewRecordOverflow(views, target.screen, 'templates', target.key);
          if (reason) return reason;
        }
        dispatch({ t: 'viewTemplate', screen: target.screen, key: target.key, text: text === '' ? null : text });
        return null;
      },
      itemTitle: (arrayPath, index, keyName) => {
        const at = addr(arrayPath);
        const template = at ? (views[at.screen]?.templates[at.key] ?? null) : null;
        return itemTitleOf({ own: itemOwn(arrayPath, index), template, index, keyName });
      },
      itemRenamed: (arrayPath, index) => itemOwn(arrayPath, index) !== null,
      canItemLabel: (arrayPath, index) => {
        const screen = screenOf(arrayPath);
        const key = itemKey(addr(arrayPath), index);
        return !!screen && !!key && viewTextKeyAllowed(screen, key);
      },
    };
  }, [views, screens, blank, doc, dispatch, mode, layoutText]);
}
