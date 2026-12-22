'use client';

import { createContext, useContext, type Dispatch, type SyntheticEvent } from 'react';
import { pathText } from '@/lib/promoEditor/docModel';
import type { JsonPath, JsonValue } from '@/lib/promoEditor/types';
import { metaIssues, type NodeMeta } from '@/lib/promoEditor/nodeMeta';
import type { EditorAction, OrderMode } from '../state';
import type { ScreenViewStore, ViewSlot } from '../useScreenViews';
import type { UseLabelEditResult } from './useLabelEdit';

/** Пути («docName.limits.maxAmount») всех полей, отличных от исходного документа. */
export const ChangedContext = createContext<ReadonlySet<string>>(new Set<string>());

/**
 * Режим «с нуля»: выключает промо-эвристики (словарь `FIELD_META`, сегментные карты,
 * подсказки/единицы/проверки `fieldIssue`) — пользовательские ключи документообразованы.
 */
export const BlankContext = createContext(false);

/**
 * Режим «Конструктор» per-screen (ТЗ builder-mode-per-screen.md Д-2): включает честное
 * JSON-дерево, панель свойств и импорт в экран — **сохранив** промо-словарь `FIELD_META`.
 * Отличается от `BlankContext`: не глобален (один экран), подписи/хинты/`fieldIssue` не гаснет.
 */
export const BuilderContext = createContext(false);

/** Метаданные узлов (`EditorState.meta`): доступ к мете узла по его пути. */
export const MetaContext = createContext<{ has: (path: JsonPath) => NodeMeta | undefined }>({
  has: () => undefined,
});

/** Открыть панель свойств узла («…» в шапке блока); не даётся вне режима «с нуля». */
export const NodePropsContext = createContext<((path: JsonPath) => void) | null>(null);

export function useBlank(): boolean {
  return useContext(BlankContext);
}

export function useBuilder(): boolean {
  return useContext(BuilderContext);
}

/** Единый гейт «конструкторскости»: blank ИЛИ per-screen builder. Потребители (вкладки, сегменты, панель свойств) используют его. */
export function useBuilderLike(): boolean {
  const blank = useContext(BlankContext);
  const builder = useContext(BuilderContext);
  return blank || builder;
}

export function useNodeMeta(): (path: JsonPath) => NodeMeta | undefined {
  const ctx = useContext(MetaContext);
  return ctx.has;
}

export function useNodeProps(): ((path: JsonPath) => void) | null {
  return useContext(NodePropsContext);
}

export function useMetaIssues(path: JsonPath, value: JsonValue | undefined): string[] {
  const metaOf = useNodeMeta();
  return metaIssues(value, metaOf(path));
}

export const DispatchContext = createContext<Dispatch<EditorAction>>(() => undefined);

export type CollapsedApi = {
  /** свёрнут ли блок; `defaultClosed` — дефолт по глубине/типу блока */
  isClosed: (path: JsonPath, defaultClosed: boolean) => boolean;
  setClosed: (path: JsonPath, closed: boolean) => void;
};

/** Состояние сворачиваний живёт в `EditorState`, а не в полях: тогда оно переживает смену экрана. */
export const CollapsedContext = createContext<CollapsedApi>({
  isClosed: (_path, defaultClosed) => defaultClosed,
  setClosed: () => undefined,
});

/**
 * Правка подписей элементов внутри карточек (JSON-блоки «Прочего»): подписи живут в настройках
 * вида экранов под ключом-путём (`limits.maxAmount.mas`) — как названия полей карточек. Экран,
 * который правку не поддерживает, контекста не даёт — поля тогда показывают только словарь.
 */
export type FieldLabelsApi = {
  /** своя подпись пути в виде; `null` — исходная */
  custom: (path: JsonPath) => string | null;
  /** что показать: своя подпись или словарь `FIELD_META` */
  labelFor: (path: JsonPath) => string;
  /** исходный текст словаря — возврат по двойному клику (FR-15) */
  baseFor: (path: JsonPath) => string;
  /** `pathText` подписи в правке — редактор на странице один за раз */
  editing: string | null;
  /** путь влезает в ключ вида — правка сохранится (Д-20) */
  can: (path: JsonPath) => boolean;
  start: (path: JsonPath) => void;
  commit: (path: JsonPath, text: string) => void;
  cancel: () => void;
};

export const FieldLabelsContext = createContext<FieldLabelsApi | null>(null);

export function useFieldLabels(): FieldLabelsApi | null {
  return useContext(FieldLabelsContext);
}

/**
 * Правка элемента на экране раздела: карандаш у каждого именованного поля открывает модалку
 * (переименование ключа, тип, значение; своё название — только для ключей верхнего уровня).
 * Экраны со своим механизмом правки («Название акции», «Параметры») контекст не дают.
 */
export const EntryEditContext = createContext<((path: JsonPath) => void) | null>(null);

export function useEntryEdit(): ((path: JsonPath) => void) | null {
  return useContext(EntryEditContext);
}

export function useChanged(): ReadonlySet<string> {
  return useContext(ChangedContext);
}

export function useDispatch(): Dispatch<EditorAction> {
  return useContext(DispatchContext);
}

export function useCollapsed(): CollapsedApi {
  return useContext(CollapsedContext);
}

/**
 * Контролируемое сворачивание `<details>`: `open={!closed}` + `onToggle`.
 * В стор пишем только при рассогласовании DOM и состояния: `onToggle` приходит и на
 * программный разворот от «Развернуть всё», где состояние уже верное.
 */
export function useCollapse(path: JsonPath, defaultClosed: boolean) {
  const { isClosed, setClosed } = useCollapsed();
  const closed = isClosed(path, defaultClosed);
  return {
    closed,
    onToggle: (e: SyntheticEvent<HTMLDetailsElement>) => {
      const el = e.currentTarget;
      if (el.open === !closed) return;
      setClosed(path, !el.open);
    },
  };
}

/**
 * Настройки вида экранов, к которым обращается дерево узлов (тексты, порядок, шаблоны заголовков).
 * Вне редактора документа контекста нет — поля тогда живут только на словарях.
 */
export const ScreenViewContext = createContext<ScreenViewStore | null>(null);

export function useScreenViews(): ScreenViewStore | null {
  return useContext(ScreenViewContext);
}

/**
 * Что означает перетаскивание сейчас: «интерфейс» — порядок показа (запись вида), «JSON» — порядок
 * ключей в документе (Д-15). Значение одно на сессию редактора и делится всеми тремя экранами (Д-16).
 */
export const OrderModeContext = createContext<OrderMode>('ui');

export function useOrderMode(): OrderMode {
  return useContext(OrderModeContext);
}

/**
 * Короткое сообщение скринридеру о том, чем закончилось действие (§5.6): редактор держит
 * `aria-live`-зону в шапке и отдаёт её вниз через контекст, чтобы клавиатурная перестановка
 * озвучивалась тем же текстом, что и мышиный дроп (`routeDrop` в `PromoEditor.tsx`).
 */
export const AnnounceContext = createContext<(text: string) => void>(() => undefined);

export function useAnnounce(): (text: string) => void {
  return useContext(AnnounceContext);
}

/**
 * Общий инлайн-редактор текстов узла для экранов-деревьев (`DocScreen`). Состояние правки
 * живёт над деревом, а не в каждом поле: тогда название и пояснение не редактируются
 * одновременно, а «Сбросить вид» снимает правки целиком. Тексты берутся из вида экранов.
 */
export type NodeTextApi = { view: ScreenViewStore; edit: UseLabelEditResult; canEdit: boolean };

export const NodeTextContext = createContext<NodeTextApi | null>(null);

export function useNodeText(): NodeTextApi | null {
  return useContext(NodeTextContext);
}

/** Инлайн-правка одного слота текста узла: что показать и как записать (общая логика подписи и пояснения). */
export function useViewText(path: JsonPath, slot: ViewSlot): {
  can: boolean;
  own: string | null;
  base: string;
  value: string;
  editing: boolean;
  start: () => void;
  commit: (text: string) => void;
  cancel: () => void;
} | null {
  const nt = useNodeText();
  if (!nt) return null;
  const { view, edit, canEdit } = nt;
  const at = pathText(path);
  const kind = slot === 'label' ? 'field' : 'hint';
  const open = edit.renaming;
  const value = view.textFor(path, slot);
  return {
    can: canEdit && view.canText(path, slot),
    own: view.ownText(path, slot),
    base: view.baseText(path, slot),
    value,
    editing: !!open && open.kind === kind && open.key === at,
    start: () => edit.startRename({ kind, key: at }, value),
    commit: (text: string) => {
      view.setText(path, slot, text);
      edit.finish();
    },
    cancel: () => edit.cancelRename(),
  };
}
