'use client';

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Braces, Loader2, Info, X } from 'lucide-react';
import Logo from '../Logo';
import { promotionCreateSchema, toPromotionFieldErrors } from '@/lib/promotionSchema';
import type { Promotion } from '@/types';
import {
  changedPaths,
  flattenFields,
  fieldIssue,
  getByPath,
  isObj,
  pathText,
} from '@/lib/promoEditor/docModel';
import { changedParamKeys, collectScreenMetaChanges } from '@/lib/promoEditor/changes';
import { labelOf } from '@/lib/promoEditor/fieldMeta';
import { metaIssues, metaPath, type NodeMeta } from '@/lib/promoEditor/nodeMeta';
import { generateJsonSchema } from '@/lib/promoEditor/jsonSchema';
import { docStats, parseImport } from '@/lib/promoEditor/jsonImport';
import { compileDocument, validateScreenTitle } from '@/lib/promoEditor/documentScreens';
import { initializeEditorSession } from '@/lib/promoEditor/sessionInit';
import {
  NAME_CARD_KEYS,
  NAME_GROUPS,
  PROMO_GROUPS,
  SCREEN_TABS,
  hintOf,
  metaKey,
  nameTexts,
  paramTexts,
  screenList,
  tabOfKey,
} from '@/lib/promoEditor/fieldMeta';
import {
  NAME_LAYOUT_SCOPE,
  resolveLayoutFor,
  type GlobalLayouts,
  type LayoutPayload,
  type OverviewLayoutPayload,
  type PromotionLayouts,
  type ScreensPayload,
} from '@/lib/promoEditor/layoutSchema';
import { fetchPromotionLayouts, savePromotionLayouts } from '@/lib/promoEditor/layoutApi';
import {
  legacyFromNameLayout,
  pruneScreenViews,
  screensPayloadOf,
  type ScreenViews,
} from '@/lib/promoEditor/screenViews';
import {
  buildDraftView,
  DRAFT_KEYS_OBSOLETE,
  draftKeysOf,
  draftOverviewLabels,
  draftScreensLayers,
  obsoleteDraftEntries,
  readStoredDraft,
  type Draft,
} from '@/lib/promoEditor/draft';
import {
  checkScreensQuota,
  computeViewChip,
  diffScreenViews,
  VIEW_LOCAL_BANNER,
  viewDiffTotal,
  viewGuardText,
  viewPillView,
  type ChipSource,
} from '@/lib/promoEditor/viewStatus';
import { computeDocChip, objectIdentity, sessionRows, type SessionFactsInput } from '@/lib/promoEditor/objectCard';
import {
  availableModes,
  defaultMode,
  effectiveMode,
  pathFor,
  sliceFor,
  titleFor,
  type SliceCtx,
} from '@/lib/promoEditor/jsonSlices';
import { buildPromotionPayload, initialParams, promotionColumns, promotionToState } from '@/lib/promoEditor/payload';
import {
  formatClock,
  isRememberOn,
  lastPromoFromSession,
  LAST_PROMO_KEY,
  parseDbTime,
  REMEMBER_LAST_KEY,
  serializeLastPromo,
} from '@/lib/promoEditor/lastPromo';
import {
  buildSessionUrl,
  draftKeyFor,
  historyModeFor,
  leaveAskText,
  LEAVE_HREF,
  needsLeaveConfirm,
  parseSession,
  sameObject,
  sameSession,
  sessionScreen,
  switchAskText,
  type LeaveTarget,
  type Session,
} from '@/lib/promoEditor/sessionUrl';
import type { JsonObject, JsonPath, JsonValue, PromoParams, ScreenDef } from '@/lib/promoEditor/types';
import {
  createInitialState,
  editorReducer,
  OVERVIEW,
  PARAMS,
  SAVE,
  selectChangedScreenIds,
  selectCompiledDocument,
  selectIsDirty,
  type OrderMode,
  type ScreenId,
} from './state';
import {
  BlankContext,
  BuilderContext,
  ChangedContext,
  CollapsedContext,
  DispatchContext,
  EntryEditContext,
  MetaContext,
  NodePropsContext,
  OrderModeContext,
  ScreenViewContext,
  type CollapsedApi,
} from './fields/contexts';
import { DragContext } from './fields/dragContext';
import NodeTextProvider from './fields/NodeTextProvider';
import { useDragReorder, type DropRoute } from './useDragReorder';
import { useParamsLayout } from './useParamsLayout';
import { useOverviewLayout } from './useOverviewLayout';
import { useScreensLayout } from './useScreensLayout';
import { useScreenViewStore, type LayoutTextSource, type ViewSlot } from './useScreenViews';
import NavRail, { RAIL_STATIC_LABELS } from './NavRail';
import LoadRecordModal from './LoadRecordModal';
import OverviewScreen from './OverviewScreen';
import DocScreen from './DocScreen';
import NameScreen from './NameScreen';
import ParamsScreen from './ParamsScreen';
import SaveScreen, { type SaveResult } from './SaveScreen';
import JsonPanel from './JsonPanel';
import EditItemModal, { type EditItemResult } from './EditItemModal';
import ChangesModal from './ChangesModal';
import NodePropsPanel from './NodePropsPanel';
import NodeTree from './NodeTree';
import ImportJsonModal from './ImportJsonModal';
import ScreenImportModal from './ScreenImportModal';
import JsonErrorModal from './JsonErrorModal';
import StatusStats from './StatusStats';
import HeaderMenu from './HeaderMenu';
import ResultToast from './ResultToast';
import ActionToast from './ActionToast';
import IssuesModal from './IssuesModal';
import ConfirmDialog from './ConfirmDialog';
import ViewStatusChip, { ViewIssuesModal } from './ViewStatusChip';
import { ViewStatusContext } from './ScreenHero';
import DocStatusChip from './DocStatusChip';
import ObjectCard, { IdentityChip } from './ObjectCard';

// Черновик v3 (Д-7): документ + колонки + мета конструктора + флаг «с нуля» + режим порядка (Д-15)
// + раздел `view` (diff-правок вида). v2/v1 читаются один раз на миграцию и удаляются после первой
// успешной записи v3 (ядро и миграционное чтение — в `lib/promoEditor/draft.ts`, покрыто тестами).
/** Пауза перед автосохранением вида в edit-режиме — тот же дебаунс, что у глобального автосейва (NFR-2). */
const VIEW_AUTOSAVE_MS = 700;

/**
 * Тело PUT настроек вида: три базовых scope редактор строит всегда, `screens` опционален —
 * при превышении лимитов Д-6 этот слот в запрос не попадает (FR-11). Строже, чем
 * `PromotionLayoutsPatch` (там все поля опциональны), и позволяет не кастовать payload'ы обратно.
 */
type ViewPatch = { params: LayoutPayload; name: LayoutPayload; overview: OverviewLayoutPayload; screens?: ScreensPayload };

/**
 * Результат записи снапшота черновика: момент локальной записи либо размер снимка, когда
 * хранилище отказало. Разделён с записью затем, чтобы `setState` ушёл только туда, где React
 * снова нам принадлежит (см. `persistDraft`).
 */
type DraftWrite = { ok: true; at: number } | { ok: false; kb?: number };

/**
 * Сеансы-таргеты для миграции прежнего общего ключа черновика: create-сессия была либо
 * конструктором «с нуля», либо новым документом — других вариантов у старого снапшота нет.
 */
const BLANK_SESSION: Session = { promo: null, mode: 'blank', from: null, screen: null, panel: null, tab: null };
const NEW_SESSION: Session = { promo: null, mode: 'doc', from: null, screen: null, panel: null, tab: null };

export default function PromoEditor({ session, initialLayouts: serverLayouts }: { session: Session; initialLayouts: GlobalLayouts }) {
  /**
   * Серверный снапшот глобальных настроек вида — семя первого рендера. Адрес пишет роутер, поэтому
   * серверная компонента перечитывается на каждой смене экрана, а новая **идентичность** снапшота для
   * layout-хуков означает «сменился контекст вида» и сбросил бы несохранённые правки (reseed устроен
   * по сверке ссылок). Фиксируем снапшот на время жизни экземпляра.
   */
  const seedRef = useRef(serverLayouts);
  const initialLayouts = seedRef.current;
  const [state, dispatch] = useReducer(editorReducer, undefined, createInitialState);
  const [loading, setLoading] = useState(false);
  /**
   * Начальная загрузка (`?id=`/`?template=`/черновик) завершена: до этого эффект черновика
   * не работает — иначе дебаунс 500 мс перезапишет созданный черновик дефолтным документом
   * во время медленного fetch (R-10, FR-8)
   */
  const [booted, setBooted] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<SaveResult>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState('');
  const [changesOpen, setChangesOpen] = useState(false);
  const [loadOpen, setLoadOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [addFieldBase, setAddFieldBase] = useState<JsonPath | null>(null);
  /** путь элемента, который правят в модалке («Обзор» и экраны разделов) */
  const [editPath, setEditPath] = useState<JsonPath | null>(null);
  /** модалка нового элемента «Обзора» */
  const [addItemOpen, setAddItemOpen] = useState(false);
  /** вложенный элемент: key — блок-структура, kind — объект (поле) или массив (элемент) */
  const [childAdd, setChildAdd] = useState<{ key: string; kind: 'object' | 'array' } | null>(null);
  /** ключ добавленного элемента — «Обзор» раскроет и подсветит блок, затем сбросим */
  const [revealKey, setRevealKey] = useState<string | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  /**
   * Имя открытой записи (колонка `name`) и время её последнего обновления — строки карточки объекта
   * и поп-овера «Сеанс» (§2.2, §2.5). Правка названия в документе их не переписывает: имя объекта —
   * то, что лежит в базе, а расхождение показывается только точкой.
   */
  const [loadedName, setLoadedName] = useState<string | null>(null);
  const [baseUpdatedAt, setBaseUpdatedAt] = useState<string | null>(null);
  /**
   * Локальный черновик, которым открыта текущая промоакция (§3.2): ключ и момент локальной записи.
   * Пока открыт этот объект, «Забыть» остаётся доступным — правки черновика не записаны в базу, и
   * оператор должен успеть передумать.
   */
  const [restoredDraft, setRestoredDraft] = useState<{ key: string; at: number } | null>(null);
  const restoredDraftRef = useRef(restoredDraft);
  restoredDraftRef.current = restoredDraft;
  /**
   * Черновик не пишется, пока сеанс перезапускается («Забыть» §3.2): дебаунс правок иначе вернулся бы
   * на тот же ключ и вернул в хранилище только что снятый снимок.
   */
  const draftHoldRef = useRef(false);
  /**
   * Номер промоакции-источника, если документ создан из записи («По шаблону…», `?template=`), и до
   * «Сохранить в базу» в базе её ещё нет. Нужен адресу (`?template=`) и ключу черновика (`tpl-<id>`).
   */
  const [tplSource, setTplSource] = useState<number | null>(session.mode === 'template' ? session.from : null);
  /** черновик не влез в хранилище браузера: причина показывается вместо прежнего молчаливого `catch` */
  const [draftNotice, setDraftNotice] = useState<{ text: string } | null>(null);
  const [issuesOpen, setIssuesOpen] = useState(false);
  /** панель свойств узла: путь узла или null (только режим «с нуля») */
  const [propsPath, setPropsPath] = useState<JsonPath | null>(null);
  const [treeOpen, setTreeOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  /** импорт JSON-фрагмента в конкретный экран (builder-режим) — id экрана или null */
  const [screenImportOpen, setScreenImportOpen] = useState<string | null>(null);
  /** невалидный JSON активного раскрытого экрана на «Обзоре документа» (RULE-009, AC-8) */
  const [overviewJsonError, setOverviewJsonError] = useState<{ screenId: string; title: string; error: string } | null>(null);
  const [jsonErrorModalOpen, setJsonErrorModalOpen] = useState(false);
  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const changed = useMemo(() => changedPaths(state.baseline, state.doc), [state.baseline, state.doc]);
  const changedScreens = useMemo(() => selectChangedScreenIds(state), [state]);
  const paramChanges = useMemo(
    () => changedParamKeys(state.baselineParams, state.params),
    [state.baselineParams, state.params],
  );
  const screenMetaChanges = useMemo(
    () => collectScreenMetaChanges(state.baselineScreens, state.screens),
    [state.baselineScreens, state.screens],
  );
  const isDirty = useMemo(() => selectIsDirty(state), [state]);
  const changesCount = useMemo(
    () => Math.max(changed.size + paramChanges.length + screenMetaChanges.length, isDirty ? 1 : 0),
    [changed.size, paramChanges.length, screenMetaChanges.length, isDirty],
  );
  // ── настройки вида: своя строка промоакции → глобальный editor_layout → дефолты схемы (Д-4) ──
  /** Свой вид загруженной промоакции; id null — create-режим, глобальный автосейв жив (FR-7) */
  const [promoLayouts, setPromoLayouts] = useState<{ id: number | null; layouts: PromotionLayouts }>({
    id: null,
    layouts: {},
  });
  /** баннер «промо сохранена, вид нет» (FR-2): failed — «Повторить», deleted — промо успели удалить */
  const [layoutWarn, setLayoutWarn] = useState<'' | 'failed' | 'deleted'>('');
  /** вид не ушёл вместе с кнопкой сохранения промоакции: включает формулировку «Промоакция сохранена…» */
  const [layoutWarnFromSave, setLayoutWarnFromSave] = useState(false);
  /**
   * Макеты вида из восстановленного черновика (E3): сильнейший сид для хуков «Параметров» и
   * «Названия акции» в create — серверный сид остаётся только начальной точкой. Снимается при
   * любой смене контекста (загрузка промо, «С нуля», импорт); в edit-режиме не действует.
   */
  const [draftLayouts, setDraftLayouts] = useState<{ params?: LayoutPayload; name?: LayoutPayload } | null>(null);
  /** PUT вернулся, а экран уже правится дальше: счётчик заново заряжает таймер автосейва */
  const [viewChase, setViewChase] = useState(0);
  const layoutRetryRef = useRef<{ id: number; patch: ViewPatch } | null>(null);
  /** id контекста вида: PUT из handleSave, прилетевший после переключения промо, в чужой контекст не пишет */
  const activeLayoutIdRef = useRef<number | null>(null);

  const editMode = state.mode === 'edit' && promoLayouts.id !== null;
  // ── контекст вида (Д-9, FR-14): эпоха пересевается при каждой смене промоакции/документа,
  // а reseed-токен передаётся всем хукам вида — пересборка не зависит от удачи «поменялись ли ссылки» ──
  const [viewSeed, setViewSeed] = useState<{ epoch: number; layers: unknown[] }>({ epoch: 0, layers: [] });
  /** смена промоакции/документа: новый контекст вида пересевается целиком, по номеру эпохи (FR-14, Д-9) */
  const bumpViewSeed = useCallback((layers: unknown[]) => setViewSeed((prev) => ({ epoch: prev.epoch + 1, layers })), []);
  const seedViews = useCallback((views: ScreenViews) => dispatch({ t: 'seedViews', views }), []);
  const reseedToken = `${state.id ?? 'new'}:${state.mode}:${state.blank ? 'blank' : 'promo'}:${viewSeed.epoch}`;
  // черновик create сильнее серверного сида (E3, FR-8): F5 восстанавливает рабочий макет, а не
  // глобальный вид; в edit-режиме черновика нет и не бывает (свои строки промоакции — старше)
  const paramsInitial = useMemo(
    () => (!editMode && draftLayouts?.params ? { payload: draftLayouts.params, rev: 0 } : resolveLayoutFor(promoLayouts.layouts.params, initialLayouts.params)),
    [editMode, draftLayouts, promoLayouts.layouts, initialLayouts.params],
  );
  const nameInitial = useMemo(
    () => (!editMode && draftLayouts?.name ? { payload: draftLayouts.name, rev: 0 } : resolveLayoutFor(promoLayouts.layouts.name, initialLayouts.name)),
    [editMode, draftLayouts, promoLayouts.layouts, initialLayouts.name],
  );
  const overviewInitial = useMemo(
    () => resolveLayoutFor(promoLayouts.layouts.overview, initialLayouts.overview),
    [promoLayouts.layouts, initialLayouts.overview],
  );

  // макет «Параметров промоакции» живёт здесь: он нужен и JSON-панели, чтобы «Параметры»
  // шли в том же порядке, что поля на странице (и чтобы хук был один на весь редактор).
  // Гейт записи вида (§7 решение №2, §5 матрица): PUT в глобальные scope `promo-editor:*` выключен
  // всегда — такая строка живёт под owner='shared' и переписала бы дефолты всем операторам.
  // Локальный кэш остаётся только вне edit-режима: правка вида обязана переживать F5 у того, кто её
  // сделал (AC-6), а в edit глобальный кэш чужой — свою промоакцию пишет кнопка (Д-2/Д-3).
  const paramsOrder = useParamsLayout(PROMO_GROUPS, paramTexts, paramsInitial, {
    pushServer: false,
    persistLocal: !editMode,
    serverInitial: initialLayouts.params,
    reseedToken,
  });
  const compiledDoc = useMemo(() => selectCompiledDocument(state), [state]);
  const payload = useMemo(
    () => buildPromotionPayload(state.params, compiledDoc.doc, state.screens),
    [state.params, compiledDoc.doc, state.screens],
  );
  const payloadText = useMemo(() => JSON.stringify(payload, null, 2), [payload]);
  // «Параметры» панели: те же колонки, что уйдут в запрос, но без JSON-строки `settings`
  const promotionParams = useMemo(
    () => promotionColumns(state.params, compiledDoc.doc, paramsOrder.layout),
    [state.params, compiledDoc.doc, paramsOrder.layout],
  );
  const paramsText = useMemo(() => JSON.stringify(promotionParams, null, 2), [promotionParams]);
  const docText = useMemo(() => JSON.stringify(compiledDoc.doc, null, 2), [compiledDoc.doc]);
  // «Схема» строится по документу + метаданным узлов; считаем только когда режим открыт
  const schemaText = useMemo(
    () => (state.jsonMode === 'schema' ? JSON.stringify(generateJsonSchema(compiledDoc.doc, state.meta), null, 2) : ''),
    [state.jsonMode, compiledDoc.doc, state.meta],
  );
  const settingsLength = typeof payload.settings === 'string' ? payload.settings.length : 0;
  const screens = useMemo<ScreenDef[]>(
    () =>
      state.screens.map((sc) => {
        const keys = sc.content ? Object.keys(sc.content) : [];
        const isNameGroup =
          !state.blank && sc.screenId === 'name' && keys.some((k) => NAME_GROUPS.some((g) => g.fields.includes(k)));
        return {
          id: sc.screenId,
          label: sc.title,
          keys,
          group: isNameGroup,
        };
      }),
    [state.screens, state.blank],
  );
  // NFR (newjson.md §3): в конструкторе предупреждаем о выходе за заявленные лимиты
  const nfrWarn = useMemo(() => {
    if (!state.blank) return '';
    const { nodes, depth } = docStats(state.doc);
    const parts: string[] = [];
    if (depth > 10) parts.push(`вложенность ${depth} уровней (рекомендуется ≤ 10)`);
    if (nodes > 500) parts.push(`${nodes} узлов (рекомендуется ≤ 500)`);
    return parts.length ? `Документ вышел за пределы комфортных лимитов: ${parts.join(', ')}. Редактор может стать менее отзывчивым.` : '';
  }, [state.blank, state.doc]);
  // схема секций «Названия акции»: карточные секции + «Прочее» с фактическими прочими ключами экрана —
  // тогда «Прочее» настоящая секция макета, и её поля переставляются наравне с карточками
  const nameGroups = useMemo(() => {
    const group = screens.find((s) => s.group);
    const other = group ? group.keys.filter((k) => !NAME_CARD_KEYS.has(k)) : [];
    return [...NAME_GROUPS, { id: 'other', title: 'Прочее', fields: other }];
  }, [screens]);
  // ── короткий ответ на дроп в `aria-live` (§5.2): что именно изменилось оператором ────────────
  const announceRef = useRef<number | null>(null);
  const [announce, setAnnounce] = useState('');
  const say = useCallback((text: string) => {
    setAnnounce(text);
    if (announceRef.current !== null) window.clearTimeout(announceRef.current);
    announceRef.current = window.setTimeout(() => setAnnounce(''), 2600);
  }, []);
  useEffect(() => () => { if (announceRef.current !== null) window.clearTimeout(announceRef.current); }, []);

  // «Название акции» — сборный экран: его порядок секций и подписи полей живут в макете scope `name`
  // (тот же хук, что у «Параметров», но другой scope — ключ кэша выводится из scope, А-4).
  // Effect «порядок страницы = порядок JSON» (Д-16) удалён: настройка вида больше никогда не пишет
  // в документ, иначе режим «интерфейс» отменял бы сам себя на следующем рендере (R-3, R-4)
  const nameOrder = useParamsLayout(nameGroups, nameTexts, nameInitial, {
    scope: NAME_LAYOUT_SCOPE,
    pushServer: false,
    persistLocal: !editMode,
    serverInitial: initialLayouts.name,
    reseedToken,
    // режим «JSON»: карточка экрана переставляет ключи `settings`, а не разделы макета (Д-15, FR-4)
    onFieldMove: (moved, to, after) => {
      if (state.orderMode !== 'json') return false;
      dispatch({ t: 'reorderKeys', keys: [moved], to, after });
      say('Порядок ключей изменён');
      return true;
    },
  });

  // ── вид экранов документа (порядок отображения, подписи, пояснения, шаблоны заголовков) ──────
  // Рабочий набор живёт в редьюсере (`state.views`): правка вида и правка `settings` должны
  // откатываться одним ⌘Z (Р-9). Хук добавляет границу с сервером: посев цепочки источников,
  // diff-`dirty`, дебаунс и разбор отказов (FR-5…FR-10)
  const screensLayout = useScreensLayout({
    doc: state.doc,
    screens,
    blank: state.blank,
    views: state.views,
    onSeed: seedViews,
    pushServer: false,
    persistLocal: !editMode,
    seed: viewSeed,
    serverInitial: initialLayouts.screens,
  });
  // Имена блоков «Обзора» (FR-9в): на сервер они уезжают только вместе со своей промоакцией (кнопка),
  // в create — остаются локальными (Гейт §7 №2). Конструктор «с нуля» промо-словаря не имеет (O-1) и
  // глобальный кэш имён не трогает: пустой словарь «с нуля» стёр бы чужую настройку.
  // Результат присвоен переменной (Д-1/D2): раньше saveState/retrySave/acceptServer «Обзора»
  // терялись — их отказы и 409 не показывались нигде (R-8)
  const seedLabels = useCallback((labels: Record<string, string>) => dispatch({ t: 'setLabels', labels }), []);
  const overviewOrder = useOverviewLayout(state.labels, seedLabels, overviewInitial, {
    pushServer: false,
    persistLocal: !editMode && !state.blank,
    serverInitial: initialLayouts.overview,
    reseedToken,
  });
  // Тексты «сборного» экрана («Название акции») живут в его макете (scope `name`, Д-4): магазин вида
  // отдаёт их по тому же пути, что и записи вида, — рендеру все источники безразличны
  const groupTexts = useMemo<LayoutTextSource>(
    () => ({
      own: (slot, key) => (slot === 'label' ? nameOrder.labels[key] : nameOrder.hints[key]) ?? null,
      base: (slot, key) => (slot === 'label' ? labelOf(metaKey(key), state.blank) : state.blank ? '' : hintOf(metaKey(key)) ?? ''),
      set: (slot, key, text) => (slot === 'label' ? nameOrder.renameField(key, text ?? '') : nameOrder.renameHint(key, text ?? '')),
    }),
    [nameOrder, state.blank],
  );
  const view = useScreenViewStore({
    views: state.views,
    screens,
    blank: state.blank,
    doc: state.doc,
    dispatch,
    mode: state.orderMode,
    layoutText: groupTexts,
  });
  // квота Д-6 на ввод правки: магазин не создаёт записей сверх лимита, причина — в aria-live (FR-11)
  const viewUi = useMemo(
    () => ({
      ...view,
      setText: (p: JsonPath, slot: ViewSlot, raw: string) => {
        const why = view.setText(p, slot, raw);
        if (why) say(why);
        return why;
      },
      setTextByKey: (pathStr: string, slot: ViewSlot, raw: string) => {
        const why = view.setTextByKey(pathStr, slot, raw);
        if (why) say(why);
        return why;
      },
    }),
    [view, say],
  );

  // ── чип состояния вида в header (§5.4, Д-8): одна модель на все четыре источника ─────────────
  // Edit-режим без автосейва тоже виден: diff считается от снимка открытия/последнего PUT (Д-3).
  const screensDiff = useMemo(() => diffScreenViews(screensLayout.baseline, state.views), [screensLayout.baseline, state.views]);
  const quotaReport = useMemo(() => checkScreensQuota(screensLayout.payload), [screensLayout.payload]);
  const paramsEdits = paramsOrder.stats.orders + paramsOrder.stats.titles + paramsOrder.stats.labels + paramsOrder.stats.hints;
  const nameEdits = nameOrder.stats.orders + nameOrder.stats.titles + nameOrder.stats.labels + nameOrder.stats.hints;
  /** счётчик чипа N — сумма diff-записей, а не число кликов (§5.4) */
  const viewN = viewDiffTotal(screensDiff) + paramsEdits + nameEdits + overviewOrder.dirtyCount;
  /** есть несохранённые правки вида в любом источнике — основа чипа, подтверждений и beforeunload (Д-8/Д-9) */
  const viewDirty = screensLayout.dirty || paramsOrder.viewDirty || nameOrder.viewDirty || overviewOrder.dirty;
  /**
   * Вне открытой промоакции (`localOnly`) PUT в глобальные scope нет (§7 №2), поэтому спрашивать
   * «выйти без сохранения?» было бы враньём: правки вида уже лежат в черновике сеанса и вернутся
   * вместе с ним (§3.1). Тревога про несохранённый вид остаётся только там, где есть серверная запись.
   */
  const viewAtRisk = editMode && viewDirty;
  const viewChip = useMemo(
    () =>
      computeViewChip({
        sources: [
          { id: 'screens', state: screensLayout.saveState, reason: screensLayout.failure.reason, fields: screensLayout.failure.fields },
          { id: 'overview', state: overviewOrder.saveState, reason: overviewOrder.failure.reason },
          { id: 'params', state: paramsOrder.saveState, reason: paramsOrder.failure.reason, fields: paramsOrder.failure.fields },
          { id: 'name', state: nameOrder.saveState, reason: nameOrder.failure.reason, fields: nameOrder.failure.fields },
        ] satisfies ChipSource[],
        dirty: viewDirty,
        n: viewN,
        violations: quotaReport.violations,
        localOnly: !editMode,
      }),
    [screensLayout.saveState, screensLayout.failure, overviewOrder.saveState, overviewOrder.failure, paramsOrder.saveState, paramsOrder.failure, nameOrder.saveState, nameOrder.failure, viewDirty, viewN, quotaReport.violations, editMode],
  );
  const issueRows = useMemo(
    () =>
      quotaReport.violations.length > 0
        ? quotaReport.violations.map((v) => ({ path: v.path, reason: v.reason }))
        : Object.entries(viewChip.fields ?? {}).map(([path, reason]) => ({ path, reason })),
    [quotaReport.violations, viewChip.fields],
  );

  // ── карточка объекта и пилюля документа (§2.1, §2.2, §2.4) ─────────────────────────────────
  /**
   * Название объекта — колонка `name` загруженной записи, а не то, что сейчас набрано в форме:
   * несохранённая правка помечается точкой, но чужое имя ещё не стало именем объекта (§2.2).
   */
  const namePending = loadedName !== null && state.params.name.trim() !== loadedName.trim();
  const identity = useMemo(
    () => objectIdentity({ mode: state.mode, blank: state.blank, id: state.id, from: tplSource, name: loadedName, nameDirty: namePending }),
    [state.mode, state.blank, state.id, tplSource, loadedName, namePending],
  );
  const docChip = useMemo(
    () => computeDocChip({ changes: changesCount, saving, error: result?.kind === 'error' ? result.message : null }),
    [changesCount, saving, result],
  );
  /** подпись текущего экрана — теми же словами, что и пункт рельса (§2.2, строка «Экран») */
  const screenLabel = RAIL_STATIC_LABELS[state.screen] ?? screens.find((s) => s.id === state.screen)?.label ?? state.screen;
  const sessionFacts = useMemo<SessionFactsInput>(
    () => ({
      identity,
      baseUpdatedAt,
      screenName: screenLabel,
      draftAt: draftSavedAt,
      // той же формулировкой, что пилюля: «Сеанс» и шапка не могут называть состояние по-разному (§2.4)
      viewText: viewPillView(viewChip).text,
    }),
    [identity, baseUpdatedAt, screenLabel, draftSavedAt, viewChip],
  );
  const sessionRowsList = useMemo(() => sessionRows(sessionFacts), [sessionFacts]);
  // действия чипа: «Повторить»/«Показать серверный»/«Записать мой» зовутся по всем источникам —
  // состояние сведено в один чип, оператор не ищет, какой из хуков отказал
  const retryViewSources = useCallback(() => {
    screensLayout.retrySave();
    overviewOrder.retrySave();
    paramsOrder.retrySave();
    nameOrder.retrySave();
  }, [screensLayout, overviewOrder, paramsOrder, nameOrder]);
  const acceptViewServer = useCallback(() => {
    screensLayout.acceptServer();
    overviewOrder.acceptServer();
    paramsOrder.acceptServer();
    nameOrder.acceptServer();
  }, [screensLayout, overviewOrder, paramsOrder, nameOrder]);
  const overwriteView = useCallback(() => {
    screensLayout.retrySave(true);
    overviewOrder.retrySave(true);
    paramsOrder.retrySave(true);
    nameOrder.retrySave(true);
  }, [screensLayout, overviewOrder, paramsOrder, nameOrder]);

  // Д-9 + §8.4: закрытие вкладки спрашивает по тому же основанию, что и ссылки редактора, — правки
  // документа ИЛИ вида. Перед нативным вопросом черновик дописывается сразу: дебаунс 500 мс иначе
  // съел бы последние полсекунды набора, а localStorage во время выгрузки ещё доступен
  useEffect(() => {
    if (!needsLeaveConfirm({ changes: changesCount, viewAtRisk })) return;
    const ask = (e: BeforeUnloadEvent) => {
      // только запись в `localStorage`: этот обработчик браузер зовёт и посреди рендера роутера
      // (Next уходит в hard-навигацию из тела рендера `Router`), где правка состояния запрещена
      const written = persistDraftRef.current();
      // отказ и время записи сообщаются позже: таймаут стреляет, когда стек размотался, — если
      // оператор отменил уход, метка черновика и плашка догонят реальность вне чужого рендера
      window.setTimeout(() => reportDraftWriteRef.current(written), 0);
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [changesCount, viewAtRisk]);

  // состояния подтверждений (§5.5): навигация с несохранёнными правками (Д-9) и «Сбросить вид» (Д-19)
  const [navAsk, setNavAsk] = useState<{ docText: string; resolve: (leave: boolean) => void } | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [viewIssuesOpen, setViewIssuesOpen] = useState(false);

  // ── «Сбросить вид» (Д-19): одна операция и одно подтверждение на все скоупы вида ─────────────
  const resetCats = useMemo(
    () => [
      { title: 'порядок секций', n: paramsOrder.stats.orders + nameOrder.stats.orders + screensDiff.orders },
      {
        title: 'подписи и пояснения экранов',
        n: screensDiff.labels + screensDiff.hints + paramsOrder.stats.titles + nameOrder.stats.titles + paramsOrder.stats.labels + paramsOrder.stats.hints + nameOrder.stats.labels + nameOrder.stats.hints,
      },
      { title: 'шаблоны элементов', n: screensDiff.templates },
      { title: 'имена блоков «Обзора»', n: Object.keys(state.labels).length },
    ],
    [paramsOrder.stats, nameOrder.stats, screensDiff, state.labels],
  );
  const resetTotal = resetCats.reduce((sum, cat) => sum + cat.n, 0);
  /** подсказка пункта «Сбросить вид»: какие категории и сколько правок в каждой */
  const resetHint = `Сбросить настройки вида: ${resetCats.filter((c) => c.n > 0).map((c) => `${c.title} — ${c.n}`).join(', ')}`;
  const applyViewReset = useCallback(() => {
    // одна операция: рабочий вид и имена обнуляются разом, хуки макетов возвращаются к дефолтам схемы
    dispatch({ t: 'seedViews', views: {} });
    dispatch({ t: 'setLabels', labels: {} });
    paramsOrder.reset();
    nameOrder.reset();
    setResetOpen(false);
    say('Вид сброшен к настройкам по умолчанию');
  }, [dispatch, paramsOrder, nameOrder, say]);

  // ── чистка осиротевших записей вида (Д-10, FR-12) ───────────────────────────────────────────
  // Причина — изменение документа (удалили узел, импорнули другой состав, ключ переехал в другой
  // экран). Чистка детерминирована, но оператор должен видеть, что сняли, и успеть отменить
  // до сохранения: «Отменить» возвращает рабочий вид целиком (`seedViews` не трогает undo-стек).
  const lastPruneDocRef = useRef(state.doc);
  const [pruneNotice, setPruneNotice] = useState<{ text: string; action: string; prev: ScreenViews } | null>(null);
  const [modeNotice, setModeNotice] = useState<{ text: string; action?: string } | null>(null);
  // смена контекста вида (загрузка, «Создать», импорт): старый рабочий вид относится к другой
  // промоакции, и чистить его по новому документу — значит показать ложный toast (FR-14, AC-10)
  useEffect(() => {
    lastPruneDocRef.current = state.doc;
    setPruneNotice(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewSeed.epoch]);
  useEffect(() => {
    if (lastPruneDocRef.current === state.doc) return;
    lastPruneDocRef.current = state.doc;
    if (Object.keys(state.views).length === 0) return;
    const pruned = pruneScreenViews(state.doc, screens, state.views, { blank: state.blank });
    if (pruned.removed.length === 0) return;
    const nodes = new Set(pruned.removed.map((r) => `${r.screen}|${r.key}`)).size;
    dispatch({ t: 'seedViews', views: pruned.views });
    setPruneNotice({ text: `Настройки вида удалены для ${nodes} узлов`, action: 'Отменить', prev: state.views });
  }, [state.doc, state.views, state.blank, screens, dispatch]);

  // ── переключатель «Порядок: интерфейс · JSON» (Д-15): один на редактор, в его header ─────────
  const setOrderMode = useCallback(
    (mode: OrderMode) => {
      if (state.orderMode === mode) return;
      dispatch({ t: 'orderMode', mode });
      // позиции блоков меняются (порядок вида против порядка ключей) — говорим об этом прямо (§5.2)
      setModeNotice(
        mode === 'json' ? { text: 'Показан порядок из JSON', action: 'Отменить' } : { text: 'Показан порядок из настроек интерфейса' },
      );
    },
    [state.orderMode, dispatch],
  );

  const collapsedApi = useMemo<CollapsedApi>(
    () => ({
      isClosed: (path, defaultClosed) => state.collapsed[pathText(path)] ?? defaultClosed,
      setClosed: (path, closed) => dispatch({ t: 'collapse', path, closed }),
    }),
    [state.collapsed],
  );

  // ── JSON-панель: доступные режимы и активный срез ────────────────────────
  const sliceCtx = useMemo<SliceCtx>(
    () => ({ doc: state.doc, screen: state.screen, screens, vtabs: state.vtabs, blank: state.blank }),
    [state.doc, state.screen, screens, state.vtabs, state.blank],
  );
  const jsonModes = useMemo(() => availableModes(sliceCtx), [sliceCtx]);
  const jsonDefault = useMemo(() => defaultMode(sliceCtx), [sliceCtx]);
  // недоступный на новом экране режим не «чиним» диспатчем: закрытая панель не переоткрывается,
  // а открытая показывает корректный срез и вернётся вместе с экраном
  const jsonMode = state.jsonMode === null ? null : effectiveMode(state.jsonMode, jsonModes, jsonDefault);
  const jsonText = useMemo(() => {
    if (!jsonMode) return '';
    if (jsonMode === 'payload') return payloadText;
    if (jsonMode === 'params') return paramsText;
    if (jsonMode === 'doc') return docText;
    if (jsonMode === 'schema') return schemaText;
    return JSON.stringify(sliceFor(jsonMode, sliceCtx), null, 2);
  }, [jsonMode, payloadText, paramsText, docText, schemaText, sliceCtx]);
  const jsonPathLabel = useMemo(
    () => (jsonMode ? pathFor(jsonMode, sliceCtx, Object.keys(payload), Object.keys(promotionParams)) : ''),
    [jsonMode, sliceCtx, payload, promotionParams],
  );

  // ── «Порядок: интерфейс · JSON» (Д-15, Д-16): маршрутизация дропа дерева документа ───────────
  const routeDrop = useCallback<DropRoute>(
    ({ parent, from, to, after }) => {
      // На «Обзоре» (parent = []) нет порядка отображения — перестановка всегда меняет порядок ключей JSON.
      if (parent.length === 0 || state.orderMode !== 'ui') {
        say('Порядок ключей изменён');
        return false;
      }
      if (view.writeDropOrder(parent, String(from), String(to), after)) {
        say('Порядок отображения изменён');
        return true;
      }
      say(view.parentKind(parent) === 'array'
        ? 'Порядок элементов массива — это данные. Включите режим JSON'
        : 'Порядка отображения здесь нет — это порядок ключей JSON. Включите режим JSON');
      return true;
    },
    [state.orderMode, view, say],
  );
  const drag = useDragReorder(dispatch, routeDrop);

  const clientParsed = useMemo(() => promotionCreateSchema.safeParse(payload), [payload]);
  const clientErrors = useMemo(
    () => (clientParsed.success ? {} : toPromotionFieldErrors(clientParsed.error)),
    [clientParsed],
  );
  const fieldErrors = useMemo(
    () => ({ ...clientErrors, ...serverErrors }),
    [clientErrors, serverErrors],
  );

  // список замечаний: в промо-режиме — эвристики fieldIssue; в конструкторе — замечания меты
  // (integer/формат/границы/required): обе дают некритичные подсказки, не блокирующие сохранение.
  // Builder-экраны получают fieldIssue + metaIssues наравне (FR-3, FR-5).
  const issueList = useMemo(() => {
    const out: { path: JsonPath; text: string }[] = [];
    for (const f of flattenFields(state.doc)) {
      if (state.blank) {
        for (const text of metaIssues(getByPath(state.doc, f.path), state.meta[metaPath(f.path)])) {
          out.push({ path: f.path, text });
        }
      } else {
        const text = fieldIssue(f.path, getByPath(state.doc, f.path));
        if (text) out.push({ path: f.path, text });
        // FR-5: metaIssues builder-screen'а показываются наравне с fieldIssue
        const top = String(f.path[0]).replace(/\[.*/, '');
        if (state.builderScreens[top]) {
          for (const mt of metaIssues(getByPath(state.doc, f.path), state.meta[metaPath(f.path)])) {
            out.push({ path: f.path, text: mt });
          }
        }
      }
    }
    return out;
  }, [state.doc, state.meta, state.blank, state.builderScreens]);

  // стабильный адрес мете для полей: пересоздаём только при изменении меты
  const metaApi = useMemo(() => ({ has: (p: JsonPath) => state.meta[metaPath(p)] }), [state.meta]);
  const openNodeProps = useCallback((p: JsonPath) => setPropsPath(p), []);

  // статусы для рельса: экран ошибок (doc-замечания — своему экрану, ошибки колонок — «Параметрам»)
  // и точки «изменено» по верхнему ключу изменённого пути
  const railErrors = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const it of issueList) {
      const top = String(it.path[0]).replace(/\[.*/, '');
      counts[top] = (counts[top] ?? 0) + 1;
    }
    const n = Object.keys(fieldErrors).length;
    if (n) counts[PARAMS] = n;
    return counts;
  }, [issueList, fieldErrors]);

  // ── сеанс как его видит редактор: он же адрес, он же ключ черновика (контракты 1 и 3) ─────────
  const liveSession = useMemo<Session>(
    () => ({
      promo: state.mode === 'edit' ? state.id : null,
      // «новый документ» — режим `doc` (`?new=doc`), а не голый вход: пустой адрес значит «экран
      // возврата» (§3), и F5 на нём открыл бы не документ (шаг 6)
      mode: state.blank ? 'blank' : state.mode === 'edit' ? 'edit' : tplSource !== null ? 'template' : 'doc',
      from: tplSource,
      screen: state.screen === OVERVIEW ? null : state.screen,
      panel: state.jsonMode,
      tab: state.vtabs[state.screen] ?? null,
    }),
    [state.mode, state.id, state.blank, state.screen, state.jsonMode, state.vtabs, tplSource],
  );
  /** Черновик принадлежит промоакции: у №11, №27, «с нуля», шаблона №11 и нового документа — свои ключи. */
  const draftKey = useMemo(() => draftKeyFor(liveSession), [liveSession]);

  // ── адрес пишет роутер и читается обратно тем же разбором (ТЗ §4, план §Шаг 3) ───────────────
  const router = useRouter();
  /** адрес глазами браузера: источник внешней навигации — «Назад», «Вперёд», клик по ссылке */
  const address = useSearchParams();
  /**
   * Единственная точка записи адреса (план §Шаг 3): все прежние `history.replaceState` убраны,
   * иначе адрес расходился бы с историей и Back/Forward не работали бы вовсе. Смена объекта —
   * `replace` (§4: `id` пишет редактор), смена экрана/вкладки/панели — `push`, чтобы «Назад» вернул
   * прежний экран (§8.3), а не выбросил из редактора.
   */
  const applySession = useCallback(
    (next: Session, kind: 'push' | 'replace') => {
      const url = buildSessionUrl(next);
      const query = url.includes('?') ? url.slice(url.indexOf('?')) : '';
      if (window.location.search === query) return;
      if (kind === 'push') router.push(url, { scroll: false });
      else router.replace(url, { scroll: false });
    },
    [router],
  );
  const liveSessionRef = useRef(liveSession);
  liveSessionRef.current = liveSession;
  /** имена промоакций, открытые в этом экземпляре: §6 требует имя в подтверждении смены объекта */
  const knownNamesRef = useRef(new Map<number, string>());
  /** сеанс, который редактор сам положил в адрес: по нему сверяемся с эффектом обратной навигации */
  const writtenSessionRef = useRef<Session | null>(null);
  useEffect(() => {
    // до конца стартовой загрузки адрес не трогаем: `?id=11` ещё не стало состоянием, а запись
    // раньше времени обозначила бы «сеанс уже открыт» при несостоявшейся загрузке (R-10)
    if (!booted) {
      writtenSessionRef.current = liveSession;
      return;
    }
    const prev = writtenSessionRef.current;
    if (prev && sameSession(prev, liveSession)) return;
    // самопроверка вместо петли: адрес, который читается не этим сеансом (например, `edit` без id),
    // обратный эффект принял бы за внешнюю навигацию и гонял бы редактор туда-сюда
    const url = buildSessionUrl(liveSession);
    if (!sameSession(parseSession(new URLSearchParams(url.slice(url.indexOf('?') + 1))), liveSession)) return;
    writtenSessionRef.current = liveSession;
    applySession(liveSession, prev ? historyModeFor(prev, liveSession) : 'replace');
  }, [booted, liveSession, applySession]);

  /**
   * Указатель «последней промоакции» (§3.4): пишет его редактор на каждом осмысленном переходе,
   * читает экран возврата. Переключатель приватности выключает запись, не удаляя сохранённое:
   * включённый обратно, он продолжает с того же места. Конструктор, шаблон и новый документ указатель
   * не двигают — их сеанс целиком описан адресом, память о прошлом им не нужна.
   */
  useEffect(() => {
    if (!booted) return;
    const pointer = lastPromoFromSession(liveSession, {
      at: Date.now(),
      name: liveSession.promo !== null ? knownNamesRef.current.get(liveSession.promo) : undefined,
      screenName: screens.find((def) => def.id === state.screen)?.label,
    });
    if (!pointer) return;
    try {
      if (!isRememberOn(window.localStorage.getItem(REMEMBER_LAST_KEY))) return;
      window.localStorage.setItem(LAST_PROMO_KEY, serializeLastPromo(pointer));
    } catch {
      /* приватный режим: экран возврата просто не найдёт указатель */
    }
  }, [booted, liveSession, screens, state.screen]);

  // ── Единая загрузка промоакции: документ + её настройки вида (все пути: ?id=, модалка, ?template) ──
  /** create-сессия («С нуля», импорт): своей промо нет — глобальный автосейв снова жив (FR-7) */
  const resetPromoContext = useCallback(() => {
    activeLayoutIdRef.current = null;
    layoutRetryRef.current = null;
    setLayoutWarn('');
    setPromoLayouts({ id: null, layouts: {} });
    // сид черновика переживает только F5: новая промоакция/импорт/«С нуля» начинают с сервера (E3)
    setDraftLayouts(null);
    // документа из записи больше нет: ни своей промо, ни источника-шаблона (адрес и ключ черновика)
    setTplSource(null);
    // своего вида больше нет (новая промоакция, «С нуля», импорт): контекст пересевается заново (FR-14)
    bumpViewSeed([]);
    // черновик, которым был открыт предыдущий объект, к этому отношения больше не имеет (§3.2)
    setRestoredDraft(null);
    // имени и времени записи больше нет: карточка объекта (§2.2) не имеет права показывать чужие
    setLoadedName(null);
    setBaseUpdatedAt(null);
  }, [bumpViewSeed]);

  /**
   * Загрузка промоакции и сборка контекста вида. `ownDraftKey` — ключ локального черновика этой же
   * промоакции (§3.2): если он новее записи базы, документ и правки вида берутся из него, а базисом
   * diff'а остаётся база — восстановленные правки остаются «несохранёнными» и видны кнопкой. Без
   * ключа (модалка «Загрузка из базы», шаблон) черновик не читается: там оператор выбрал запись руками.
   */
  const loadPromotion = useCallback(
    async (promotion: Promotion, mode: 'edit' | 'create', ownDraftKey?: string) => {
      let own: PromotionLayouts = {};
      try {
        own = (await fetchPromotionLayouts(promotion.id)) ?? {};
      } catch {
        // Вид не критичен: продолжаем редактировать на глобальном фолбэке, но предупреждаем (ТЗ §11)
        setLoadError('Не удалось загрузить вид — показан глобальный');
      }
      const snap = promotionToState(promotion);
      knownNamesRef.current.set(promotion.id, promotion.name);
      // имя и время записи — факты о объекте, а не о документе: они питают карточку рельса (§2.2)
      // и строку «Обновлена в базе» в «Сеансе» (§2.5)
      setLoadedName(promotion.name ?? '');
      setBaseUpdatedAt(promotion.update_datetime ?? null);
      // Fallback-цепочка имён «Обзора»: своя → глобальная → {} (словарь FIELD_META)
      const labels = own.overview?.payload.labels ?? initialLayouts.overview?.payload.labels ?? {};
      // Цепочка вида экранов (FR-5): своя промоакция → её старая форма в scope `name` → глобальный
      // вид → его старая форма. Нормализацию и чистку делает useScreensLayout по новому документу
      const loadedScreens = screenList(snap.doc, labels, false);
      // читается ровно свой ключ сеанса: миграционная цепочка старых ключов относится к create-сессии,
      // иначе чужой черновик подмешался бы в открытую промоакцию (§8.5)
      const local = ownDraftKey ? readStoredDraft((k) => window.localStorage.getItem(k), [ownDraftKey]) : null;
      const baseAt = parseDbTime(promotion.update_datetime);
      // «черновик новее базы» определяется только временем локальной записи (§3.2); снимок без него
      // (написан до появления поля) с базой не сравнивается и не предлагается
      const adopt = local !== null && typeof local.savedAt === 'number' && (baseAt === null || local.savedAt > baseAt);
      setRestoredDraft(adopt && ownDraftKey ? { key: ownDraftKey, at: local.savedAt as number } : null);
      const view = adopt ? local.view : undefined;
      const initSession = initializeEditorSession({
        mode: mode === 'create' ? 'template' : 'edit',
        settings: snap.doc,
        document: promotion.document,
        overviewLabels: labels,
        blank: false,
      });
      const adoptScreens = adopt ? (local.screens ?? initSession.screens) : initSession.screens;
      const adoptDoc = adopt ? (local.doc ?? compileDocument(adoptScreens).doc) : compileDocument(initSession.screens).doc;
      setOverviewJsonError(null);
      setJsonErrorModalOpen(false);
      dispatch({
        t: 'load',
        snap: adopt ? { doc: adoptDoc, params: local.params, meta: local.meta ?? {} } : snap,
        screens: adoptScreens,
        baselineScreens: initSession.baselineScreens,
        // база остаётся точкой отсчёта правок: черновик не «сохранённое состояние», он не записан (§3.2)
        baseline: snap.doc,
        baselineParams: snap.params,
        mode,
        id: mode === 'edit' ? promotion.id : null,
        labels: view?.overviewLabels ?? labels,
      });
      if (adopt && local.orderMode === 'json') dispatch({ t: 'orderMode', mode: 'json' });
      bumpViewSeed([
        ...(view?.screens && Object.keys(view.screens.screens ?? {}).length > 0 ? [view.screens] : []),
        own.screens?.payload ?? null,
        legacyFromNameLayout(own.name?.payload, loadedScreens),
        initialLayouts.screens?.payload ?? null,
        legacyFromNameLayout(initialLayouts.name?.payload, loadedScreens),
      ]);
      activeLayoutIdRef.current = promotion.id;
      layoutRetryRef.current = null;
      setLayoutWarn('');
      setPromoLayouts({ id: promotion.id, layouts: own });
      // у загруженной промоакции свой вид в строках promotion_layouts — сид черновика больше не хозяин (E3)
      setDraftLayouts(adopt && (view?.params || view?.name) ? { params: view?.params, name: view?.name } : null);
      // «документ из записи» остаётся источником черновика только пока в базе его нет (`create`)
      setTplSource(mode === 'create' ? promotion.id : null);
      if (adopt) {
        const saved = formatClock(local.savedAt as number);
        const base = formatClock(baseAt);
        say(`Восстановлен локальный черновик${saved ? ` от ${saved}` : ''}${base ? ` — в базе документ от ${base}` : ''}.`);
      }
    },
    [initialLayouts, bumpViewSeed, say],
  );

  /**
   * Адрес → состояние: экран, вкладка и JSON-панель, с которыми открыт сеанс (F5, ссылка, «Назад»).
   * Авторитетный: адрес без `tab`/`panel` значит «по умолчанию», поэтому вкладка и панель снимаются,
   * иначе состояние разошлось бы с адресом и следующий переход записал бы их обратно.
   */
  const applySessionView = useCallback((s: Session) => {
    const screen = sessionScreen(s);
    dispatch({ t: 'goto', screen });
    dispatch({ t: 'vtab', screen, tab: s.tab });
    dispatch({ t: 'json', mode: s.panel });
  }, []);

  /**
   * Восстановление create-документа из локального черновика сеанса: сначала свой ключ, затем снятые
   * с поддержки (v3 общий, v2, v1 — миграционное чтение). `true` — черновик применён; повреждённый
   * ключ игнорируется.
   */
  const restoreDraft = useCallback((key: string): boolean => {
    try {
      const parsed = readStoredDraft((k) => window.localStorage.getItem(k), draftKeysOf(key));
      if (!parsed) return false;
      const blank = parsed.blank ?? false;
      // E4/R-7: имена блоков «Обзора» больше не засеваются безусловно из глобального scope —
      // у черновика с разделом `view` приоритет, серверный сид только начальная точка (FR-8)
      const labels = draftOverviewLabels(parsed, blank, initialLayouts.overview?.payload.labels);
      const parsedDoc = parsed.doc ?? compileDocument(parsed.screens ?? []).doc;
      setOverviewJsonError(null);
      setJsonErrorModalOpen(false);
      dispatch({
        t: 'load',
        snap: { doc: parsedDoc, params: parsed.params, meta: parsed.meta ?? {} },
        screens: parsed.screens,
        baselineScreens: parsed.baselineScreens,
        mode: 'create',
        id: null,
        blank,
        labels,
        builderScreens: parsed.builderScreens ?? {},
      });
      // E3: вид экранов черновика — сильнейший слой, глобальный вид и старая форма `name` —
      // начальная точка для узлов, которых в черновике нет (FR-8, AC-2)
      bumpViewSeed(
        draftScreensLayers(
          parsed,
          initialLayouts.screens?.payload ?? null,
          legacyFromNameLayout(initialLayouts.name?.payload, screenList(parsedDoc, labels, blank)),
        ),
      );
      setDraftLayouts(parsed.view?.params || parsed.view?.name ? { params: parsed.view?.params, name: parsed.view?.name } : null);
      if (parsed.orderMode === 'json') dispatch({ t: 'orderMode', mode: 'json' });
      setDraftSavedAt(Date.now());
      return true;
    } catch {
      /* повреждённый черновик игнорируем */
      return false;
    }
  }, [initialLayouts, bumpViewSeed]);

  /**
   * Перенос прежнего общего черновика (он был один на все промоакции) на ключи сеанса — один раз
   * на экземпляр, до любого чтения. Свой ключ перезаписи не требует: если там уже лежит более
   * свежий снапшот этого сеанса, миграция только снимает старые ключи.
   */
  const migrateObsoleteDrafts = useCallback(() => {
    try {
      const entries = obsoleteDraftEntries(
        (k) => window.localStorage.getItem(k),
        (kind) => draftKeyFor(kind === 'blank' ? BLANK_SESSION : NEW_SESSION),
      );
      let moved = true;
      // пишем от слабейшего к сильнейшему, чтобы v3 не затёрся более старым v1
      for (const e of [...entries].reverse()) {
        if (window.localStorage.getItem(e.key)) continue;
        try {
          window.localStorage.setItem(e.key, e.raw);
        } catch {
          moved = false;
        }
      }
      // старые ключи снимаем только когда всё разложено: иначе документ потерялся бы в переезде
      if (moved) for (const k of DRAFT_KEYS_OBSOLETE) window.localStorage.removeItem(k);
    } catch {
      /* приватный режим: миграция не критична, редактор работает с черновиком сеанса */
    }
  }, []);

  // ── загрузка сеанса: «с нуля», промоакция из базы, шаблон или локальный черновик ──────────────
  /**
   * Перезапуск сеанса по адресу (ТЗ §5): один и тот же путь у холодного старта и у внешней
   * навигации — ссылка `?id=27`, кликнутая во время работы над №11, обязана привести ровно к тому
   * состоянию, что и открытая в новой вкладке. Спрос подтверждения и досыл вида — на вызывающем
   * (`handleExternalSession`), здесь только загрузка.
   */
  const startSession = useCallback(
    async (s: Session) => {
      // ключ черновика берётся из адреса, а не из состояния: до `load` состояние ещё «новый документ»
      const ownDraft = draftKeyFor(s);
      // конструктор «с нуля»: раньше шаблона, но черновик create сильнее — иначе F5 по адресу
      // `?new=blank` каждый раз возвращал бы пустой документ вместо правок оператора
      if (s.mode === 'blank') {
        resetPromoContext();
        setOverviewJsonError(null);
        setJsonErrorModalOpen(false);
        if (!restoreDraft(ownDraft)) {
          const init = initializeEditorSession({ mode: 'new-blank' });
          const doc = compileDocument(init.screens).doc;
          dispatch({
            t: 'load',
            snap: { doc, params: initialParams(doc) },
            screens: init.screens,
            baselineScreens: init.baselineScreens,
            mode: 'create',
            id: null,
            blank: true,
          });
        }
        applySessionView(s);
        return;
      }
      if (s.mode === 'edit' && s.promo !== null) {
        setLoading(true);
        try {
          const res = await fetch(`/api/promotions/${s.promo}`);
          if (res.ok) {
            // свой черновик участвует в решении §3.2: новее записи базы — открывается он
            await loadPromotion((await res.json()) as Promotion, 'edit', ownDraft);
            applySessionView(s);
          } else if (res.status === 404) {
            setLoadError('Промоакция не найдена — редактор открыт с новым документом.');
          } else {
            setLoadError('Не удалось загрузить промоакцию — редактор открыт с новым документом.');
          }
        } catch {
          setLoadError('Нет соединения с сервером — редактор открыт с новым документом.');
        } finally {
          // черновик размораживается только после конца начальной загрузки (R-10, FR-8)
          setLoading(false);
        }
        return;
      }
      // запись из базы используется как шаблон новой промоакции
      // (тот же сценарий, что «Создать JSON» из шапки)
      if (s.mode === 'template' && s.from !== null) {
        // черновик сильнее записи: адрес `?template=` переживает F5 именно как «верни мои правки»,
        // иначе правки документа и вида, ради которых держат вкладку, пропали бы на перезагрузке
        if (restoreDraft(ownDraft)) {
          applySessionView(s);
          return;
        }
        setLoading(true);
        try {
          const res = await fetch(`/api/promotions/${s.from}`);
          if (res.ok) {
            // Д-8: черновик наследует вид промоакции-источника (своя → глобальный → дефолты)
            await loadPromotion((await res.json()) as Promotion, 'create');
            applySessionView(s);
          } else if (res.status === 404) {
            setLoadError('Промоакция-шаблон не найдена — редактор открыт с новым документом.');
          } else {
            setLoadError('Не удалось загрузить шаблон — редактор открыт с новым документом.');
          }
        } catch {
          setLoadError('Нет соединения с сервером — редактор открыт с новым документом.');
        } finally {
          setLoading(false);
        }
        return;
      }
      // новый документ (`?new=doc`): локальный черновик этого ключа, иначе 2 пустых экрана по умолчанию;
      // голый адрес сюда не доходит — на нём страница отдаёт экран возврата (§3)
      resetPromoContext();
      setOverviewJsonError(null);
      setJsonErrorModalOpen(false);
      if (!restoreDraft(ownDraft)) {
        const init = initializeEditorSession({ mode: 'new-doc' });
        const doc = compileDocument(init.screens).doc;
        dispatch({
          t: 'load',
          snap: { doc, params: initialParams(doc) },
          screens: init.screens,
          baselineScreens: init.baselineScreens,
          mode: 'create',
          id: null,
          blank: false,
        });
      }
      applySessionView(s);
    },
    [resetPromoContext, restoreDraft, applySessionView, loadPromotion],
  );
  /** сам перезапуск сеанса нужен обработчику «Забыть», который объявлен после самого старта */
  const startSessionRef = useRef(startSession);
  startSessionRef.current = startSession;

  /**
   * «Забыть» (§3.2): снять локальный снимок и открыть то, что в базе. Кнопка остаётся доступной, пока
   * открыт тот же объект, — решение «жить по черновику» оператор должен успеть отозвать.
   */
  const discardRestoredDraft = useCallback(() => {
    const restored = restoredDraftRef.current;
    if (!restored) return;
    try {
      window.localStorage.removeItem(restored.key);
    } catch {
      /* приватный режим: снимать нечего, перезагрузка и так покажет базу */
    }
    setRestoredDraft(null);
    say('Черновик снят — открыт документ из базы.');
    // дебаунс черновика не имеет права вернуть только что снятый снимок
    draftHoldRef.current = true;
    void Promise.resolve(startSessionRef.current(liveSessionRef.current)).finally(() => {
      draftHoldRef.current = false;
    });
  }, [say]);

  // Адрес разобран на сервере (план §Шаг 2): первый кадр уже знает, какую промоакцию открывать,
  // пустая форма не мигает. Эффект делает ровно один старт на экземпляре: адрес с тех пор пишет
  // роутер, а сменой объекта заведует эффект внешней навигации ниже — только он может успеть
  // спросить подтверждение («Назад» между промоакциями, ТЗ §4).
  const bootOnceRef = useRef(false);
  useEffect(() => {
    if (bootOnceRef.current) return;
    bootOnceRef.current = true;
    migrateObsoleteDrafts();
    void (async () => {
      try {
        await startSession(session);
      } finally {
        setBooted(true);
      }
    })();
    // `session` здесь — адрес первого монтирования: эффект защищён `bootOnceRef` и больше не бегает
  }, [session, startSession, migrateObsoleteDrafts]);

  // ── черновик: только режим создания ─────────────────────────────────────
  // Снимок черновика — один объект: состав полей меняется чаще, чем должен меняться список
  // зависимостей эффекта, а React требует постоянной длины массива зависимостей между рендерами
  const draftSnapshot = useMemo<Draft>(
    () => ({
      v: 4,
      screens: state.screens,
      baselineScreens: state.baselineScreens,
      doc: compiledDoc.doc,
      params: state.params,
      screen: state.screen,
      meta: state.meta,
      blank: state.blank,
      builderScreens: state.builderScreens,
      orderMode: state.orderMode,
      // число несохранённых правок — строка §6 на экране возврата («N правок»); без него черновик
      // там не предлагается, потому что сказать про него нечего
      edits: changesCount,
      // раздел `view` — только diff-правок вида (Д-7): пустые источники не пишутся, при
      // восстановлении их берёт на себя серверный сид (E3)
      view: buildDraftView({
        paramsDirty: paramsOrder.dirty,
        params: { v: 1, sections: paramsOrder.layout, labels: paramsOrder.labels, hints: paramsOrder.hints },
        nameDirty: nameOrder.dirty,
        name: { v: 1, sections: nameOrder.layout, labels: nameOrder.labels, hints: nameOrder.hints },
        screens: screensLayout.payload,
        overviewLabels: state.labels,
      }),
    }),
    [
      state.screens,
      state.baselineScreens,
      compiledDoc.doc,
      state.params,
      state.screen,
      state.meta,
      state.blank,
      state.builderScreens,
      state.orderMode,
      state.labels,
      paramsOrder.dirty,
      paramsOrder.layout,
      paramsOrder.labels,
      paramsOrder.hints,
      nameOrder.dirty,
      nameOrder.layout,
      nameOrder.labels,
      nameOrder.hints,
      screensLayout.payload,
      changesCount,
    ],
  );
  /**
   * Снимок в ref: записать черновик нужно не только по дебаунсу, но и в момент, когда редактор уже
   * не рендерится (уход со страницы, смена объекта), — а колбэк не должен пересоздаваться на правку.
   */
  const draftSnapshotRef = useRef(draftSnapshot);
  draftSnapshotRef.current = draftSnapshot;
  const draftKeyRef = useRef(draftKey);
  draftKeyRef.current = draftKey;
  /** ключ, под которым снапшот записан последний раз: по нему же черновик и снимается после успеха */
  const writtenKeyRef = useRef<string | null>(null);
  /** дебаунс записи взведён: размонтирование обязано дописать снапшот, а не молча снять таймер */
  const draftPendingRef = useRef(false);
  /**
   * Запись снапшота в `localStorage` — без единой правки состояния React. Её зовут оттуда, где
   * React нам не хозяин: из нативного `beforeunload` и из флеша на размонтировании. Роутер Next
   * уходит в hard-навигацию (`location.assign`) прямо из тела рендера `Router`, и браузер успевает
   * вызвать `beforeunload` посреди этого рендера — `setState` отсюда дал бы
   * «Cannot update a component (`PromoEditor`) while rendering a different component (`Router`)».
   * Возвращает `ok: false` с размером снимка, когда хранилище отказало (E6): текстом плашки
   * распоряджается вызывающий, у которого есть право на `setState`.
   */
  const persistDraft = useCallback((): DraftWrite => {
    // сеанс перезапускается («Забыть» §3.2): дебаунс не имеет права вернуть только что снятый снимок
    if (draftHoldRef.current) return { ok: false };
    const key = draftKeyRef.current;
    const at = Date.now();
    try {
      window.localStorage.setItem(key, JSON.stringify({ ...draftSnapshotRef.current, savedAt: at } satisfies Draft));
      writtenKeyRef.current = key;
      return { ok: true, at };
    } catch {
      return { ok: false, kb: Math.round(JSON.stringify(draftSnapshotRef.current).length / 1024) };
    }
  }, []);
  /** зеркало для `beforeunload` и размонтирования: у этих эффектов пустой список зависимостей (тот же приём, что у `saveViewNowRef`) */
  const persistDraftRef = useRef(persistDraft);
  persistDraftRef.current = persistDraft;
  /** чем ответить на результат записи: метка черновика и плашка отказа — только правами вызывающего */
  const reportDraftWrite = useCallback((written: DraftWrite) => {
    if (written.ok) {
      setDraftSavedAt(written.at);
      setDraftNotice(null);
      return;
    }
    if (written.kb !== undefined) {
      // прежнее молчаливое «переполнение не ломает редактор» оставляло оператора без объяснений (E6)
      setDraftNotice({
        text: `Черновик не сохранён локально: снимок ${written.kb} КиB не помещается в хранилище браузера. Правки живут до закрытия вкладки.`,
      });
    }
  }, []);
  const reportDraftWriteRef = useRef(reportDraftWrite);
  reportDraftWriteRef.current = reportDraftWrite;
  /** Черновик без дебаунса: уход из редактора и смена промоакции не имеют права терять снапшот. */
  const writeDraftNow = useCallback((): boolean => {
    const written = persistDraft();
    reportDraftWrite(written);
    return written.ok;
  }, [persistDraft, reportDraftWrite]);
  /** Снять черновик конкретного сеанса — не «вообще черновик»: чужие ключи не при чём. */
  const removeDraftNow = useCallback((key: string) => {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* приватный режим: нечего и снимать */
    }
    if (writtenKeyRef.current === key) writtenKeyRef.current = null;
  }, []);
  useEffect(() => {
    // начальная загрузка не окончена — не пишем: медленный `?id=` не должен затереть черновик
    // дефолтным документом (R-10, FR-8)
    if (!booted) return;
    // в edit-режиме черновик нужен ровно одному — правкам документа: они переживают смену
    // промоакции и F5 (§4 «черновик №11 сохранится локально»). Чистый просмотр снапшот не плодит:
    // копия каждой открытой промоакции съела бы квоту localStorage (Д-6)
    if (state.mode === 'edit' && changesCount === 0) {
      // правок нет — флеша на размонтировании нечего ждать: иначе снятый после успеха ключ
      // воскрес бы снимком с нулём правок
      draftPendingRef.current = false;
      return;
    }
    draftPendingRef.current = true;
    const timer = setTimeout(() => {
      draftPendingRef.current = false;
      writeDraftNow();
    }, 500);
    return () => clearTimeout(timer);
  }, [booted, state.mode, changesCount, draftSnapshot, draftKey, writeDraftNow]);

  const goto = useCallback(
    (screen: ScreenId) => {
      if (state.screen === OVERVIEW && screen !== OVERVIEW && overviewJsonError !== null) {
        setJsonErrorModalOpen(true);
        return;
      }
      dispatch({ t: 'goto', screen });
      setResult(null);
      setServerErrors({});
      setGeneralError('');
    },
    [state.screen, overviewJsonError],
  );

  // ── переходы поп-овера «Сеанс» (§2.5): только факты и переходы, действия остаются в «Меню» ──
  /**
   * Адрес уже описывает сеанс целиком (контракт 1), поэтому «ссылка на экран» — это текущий URL,
   * без своей сборки. Буфер обмена может отказать (небезопасный контекст, отказ браузера) — тогда
   * оператор узнаёт об этом сразу, а не молча получает пустой буфер.
   */
  const copySessionLink = useCallback(() => {
    const clip = navigator.clipboard;
    if (!clip) {
      say('Браузер не дал доступ к буферу обмена — адрес скопируйте из строки вручную.');
      return;
    }
    clip.writeText(window.location.href).then(
      () => say('Ссылка на текущий экран скопирована.'),
      () => say('Браузер не дал доступ к буферу обмена — адрес скопируйте из строки вручную.'),
    );
  }, [say]);
  /** «Другая промоакция…» = прежний выбор записи: `loadRecord` сам спрашивает подтверждение (§5) */
  const openOtherPromotion = useCallback(() => setLoadOpen(true), []);
  /**
   * «Новый документ» пишется в адрес, а не в состояние (контракт 1): эффект обратной навигации
   * увидит смену объекта, спросит подтверждение и сохранит черновик до перехода (§4, §5).
   */
  const startNewDocument = useCallback(() => {
    applySession({ promo: null, mode: 'doc', from: null, screen: null, panel: null, tab: null }, 'push');
  }, [applySession]);

  // устаревший результат и ошибки сервера гаснут при любой правке:
  // шапка возвращается к «Сохранить · N изм.», тост под шапкой не врёт о прошлом сохранении
  useEffect(() => {
    setResult(null);
    setServerErrors({});
    setGeneralError('');
  }, [state.doc, state.params]);

  // ── «исправить» из чек-листа экрана Save: экран «Параметры», скролл и фокус к колонке ──
  const gotoParamField = useCallback(
    (key: string) => {
      const root = key.split('.')[0] as keyof PromoParams;
      const section = paramsOrder.layout.find((s) => s.keys.includes(root));
      if (section) dispatch({ t: 'collapse', path: [PARAMS, section.id], closed: false });
      dispatch({ t: 'goto', screen: PARAMS });
      if (revealTimer.current) clearTimeout(revealTimer.current);
      revealTimer.current = setTimeout(() => {
        const el = document.querySelector<HTMLElement>(`#pe-main [data-p="params.${root}"]`);
        if (!el) return;
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.classList.add('pe-flash');
        setTimeout(() => el.classList.remove('pe-flash'), 2200);
        el.querySelector<HTMLElement>('input, textarea, [role="switch"]')?.focus();
      }, 80);
    },
    [paramsOrder.layout],
  );

  // ── «перейти» из списка изменений ───────────────────────────────────────
  const jumpTo = useCallback(
    (p: JsonPath) => {
      setChangesOpen(false);
      setIssuesOpen(false);
      setTreeOpen(false);
      const top = String(p[0]);
      const sc = screenList(state.doc, {}, state.blank).find((s) => s.id === top || s.keys.includes(top));
      dispatch({ t: 'goto', screen: sc ? sc.id : OVERVIEW });
      // цель могла лежать на другой вкладке экрана-вкладки — переключаем до скролла (вкладки — только у промо)
      if (!state.blank && sc && p.length > 1 && SCREEN_TABS[sc.id] && isObj(getByPath(state.doc, [sc.id]))) {
        dispatch({ t: 'vtab', screen: sc.id, tab: tabOfKey(SCREEN_TABS[sc.id], String(p[1])) });
      }
      // разворачиваем предков и сам узел по пути — контролируемые блоки через DOM не открыть
      for (let i = 1; i <= p.length; i++) dispatch({ t: 'collapse', path: p.slice(0, i), closed: false });
      const target = pathText(p);
      if (revealTimer.current) clearTimeout(revealTimer.current);
      revealTimer.current = setTimeout(() => {
        const el = document.querySelector<HTMLElement>(`#pe-main [data-p="${target.replace(/"/g, '\\"')}"]`);
        if (!el) return;
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.classList.add('pe-flash');
        setTimeout(() => el.classList.remove('pe-flash'), 2200);
      }, 80);
    },
    [state.doc, state.blank],
  );

  // ── сохранение ──────────────────────────────────────────────────────────
  /** настройки вида из текущего состояния: diff экранов вычищается от осиротевшего (Д-10); переполненный
   *  слот `screens` в PUT не попадает — причины уже в чипе и модалке квоты (FR-11) */
  const buildViewPatch = useCallback((): ViewPatch => {
    const paramsPayload: LayoutPayload = { v: 1, sections: paramsOrder.layout, labels: paramsOrder.labels, hints: paramsOrder.hints };
    const namePayload: LayoutPayload = { v: 1, sections: nameOrder.layout, labels: nameOrder.labels, hints: nameOrder.hints };
    const overviewPayload: OverviewLayoutPayload = { v: 1, labels: state.labels };
    const patch: ViewPatch = { params: paramsPayload, name: namePayload, overview: overviewPayload };
    if (quotaReport.violations.length > 0) {
      console.error('Вид экранов не отправлен: превышены лимиты настроек вида', quotaReport.violations.slice(0, 6));
    } else {
      // перед PUT вычищаем осиротевшее — payload = только живые правки (§6.1)
      patch.screens = screensPayloadOf(pruneScreenViews(state.doc, screens, state.views, { blank: state.blank }).views);
    }
    return patch;
  }, [
    state.doc,
    state.views,
    state.blank,
    state.labels,
    screens,
    paramsOrder.layout,
    paramsOrder.labels,
    paramsOrder.hints,
    nameOrder.layout,
    nameOrder.labels,
    nameOrder.hints,
    quotaReport.violations,
  ]);

  /**
   * Снимок вида, который уходит в PUT, — он же страж автосейва: ответ сервера имеет право
   * пересадить контекст на отправленный снимок только пока экран не уехал вперёд (иначе
   * посев макетов откатил бы правки, сделанные во время полёта запроса).
   */
  const viewSig = useMemo(() => (editMode ? JSON.stringify(buildViewPatch()) : ''), [editMode, buildViewPatch]);
  const viewSigRef = useRef('');
  viewSigRef.current = viewSig;

  /** применённый успешный PUT: контекст переезжает на свои строки вида (edit-режим гасит глобальный
   * автосейв, FR-8), а diff экранов обнуляется относительно отправленного (markSaved, FR-7) */
  const applyViewContext = useCallback((promotionId: number, patch: ViewPatch) => {
    setPromoLayouts((prev) => {
      const layouts: PromotionLayouts = {
        params: { payload: patch.params, updatedAt: '' },
        name: { payload: patch.name, updatedAt: '' },
        overview: { payload: patch.overview, updatedAt: '' },
      };
      // при квоте (FR-11) слота screens в PUT не было — свою строку оставляем как есть
      if (patch.screens) layouts.screens = { payload: patch.screens, updatedAt: '' };
      else if (prev.layouts.screens) layouts.screens = prev.layouts.screens;
      return { id: promotionId, layouts };
    });
    if (patch.screens) screensLayout.markSaved(JSON.stringify(patch.screens));
  }, [screensLayout]);

  /** PUT своих настроек вида по id промоакции: одно место, где живут id-гейт (ТЗ §11) и баннер FR-2.
   *  `fromPromoSave` — вызов идёт кнопкой «Сохранить в базу»: отказ показывает «Промоакция сохранена…» */
  const putOwnLayouts = useCallback(async (promotionId: number, patch: ViewPatch, fromPromoSave = false): Promise<boolean> => {
    layoutRetryRef.current = { id: promotionId, patch };
    activeLayoutIdRef.current = promotionId;
    setLayoutWarn('');
    const outcome = await savePromotionLayouts(promotionId, patch);
    if (activeLayoutIdRef.current !== promotionId) return false; // контекст сменился — результат чужого запроса молча мимо
    if (outcome.kind === 'saved') {
      layoutRetryRef.current = null;
      setLayoutWarn('');
      // сервер подтвердил ровно то, что на экране: пересаживаем контекст. Если за время полёта
      // добавились правки — оставляем dirty и заряжаем повтор уже новым снимком. Пустой снимок
      // (`viewSig` считается только в edit) — первый PUT после создания промоакции: подтверждаем
      const current = viewSigRef.current;
      const confirmed = current === '' || current === JSON.stringify(patch);
      if (confirmed) applyViewContext(promotionId, patch);
      else setViewChase((n) => n + 1);
      return true;
    }
    // промо не откатываем (Д-7): только янтарный баннер с «Повторить» (FR-2)
    setLayoutWarn(outcome.kind === 'missing' ? 'deleted' : 'failed');
    setLayoutWarnFromSave(fromPromoSave);
    return false;
  }, [applyViewContext]);

  const handleSave = useCallback(async (): Promise<boolean> => {
    setGeneralError('');
    setServerErrors({});
    if (overviewJsonError !== null) {
      setJsonErrorModalOpen(true);
      return false;
    }
    if (compiledDoc.conflicts.length > 0) {
      const details = compiledDoc.conflicts
        .map((c) => `«${c.key}» (${c.screens.map((s) => s.title).join(', ')})`)
        .join('; ');
      const msg = `Конфликт корневых ключей между экранами: ${details}. Удалите или переименуйте дублирующиеся ключи перед сохранением.`;
      setGeneralError(msg);
      setResult({ kind: 'error', message: msg });
      return false;
    }
    if (!clientParsed.success) {
      setGeneralError('Некоторые обязательные параметры не заполнены — исправьте их на экране «Параметры промоакции».');
      return false;
    }
    setSaving(true);
    try {
      const url = state.mode === 'create' ? '/api/promotions' : `/api/promotions/${state.id}`;
      const res = await fetch(url, {
        method: state.mode === 'create' ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: payloadText,
      });
      if (res.ok) {
        const promotion = (await res.json()) as Promotion;
        dispatch({ t: 'saved', id: promotion.id, doc: compiledDoc.doc, params: state.params, screens: state.screens });
        setResult({ kind: 'success', promotion });
        // документ уехал в базу под своим id — черновик create-сессии больше не нужен и не должен
        // вернуться подсказкой «есть несохранённый черновик»
        if (writtenKeyRef.current) removeDraftNow(writtenKeyRef.current);
        setTplSource(null);
        // адрес сменится эффектом: состояние стало `edit`/№id → канонический `?id=` через replace (§4)
        // FR-1: вид — продолжение «Сохранить в базу» (Д-2): промо сохранена → PUT всех настроек вида.
        // Настройки в `settings` не попадают (FR-12); отказ вида — баннер, промо не откатывается (Д-7).
        await putOwnLayouts(promotion.id, buildViewPatch(), true);
        return true;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string; fields?: Record<string, string> };
      if (data.fields) {
        setServerErrors(data.fields);
        setGeneralError('Ошибка валидации на сервере.');
      } else {
        setGeneralError(data.error ?? 'Не удалось сохранить промоакцию.');
        setResult({ kind: 'error', message: data.error ?? 'Не удалось сохранить промоакцию.' });
      }
      return false;
    } catch {
      setResult({ kind: 'error', message: 'Нет соединения с сервером. Попробуйте ещё раз.' });
      return false;
    } finally {
      setSaving(false);
    }
  }, [overviewJsonError, compiledDoc.conflicts, compiledDoc.doc, clientParsed.success, payloadText, state.mode, state.id, state.params, state.screens, putOwnLayouts, buildViewPatch, removeDraftNow]);

  /** edit-режим без правок документа: клик по чипу сохраняет только вид (Д-3 — вид ждал кнопки) */
  const saveViewNow = useCallback(async (): Promise<boolean> => {
    if (state.mode !== 'edit' || state.id === null || !viewDirty) return false;
    return putOwnLayouts(state.id, buildViewPatch());
  }, [state.mode, state.id, viewDirty, putOwnLayouts, buildViewPatch]);

  // ── автосохранение вида в edit-режиме ────────────────────────────────────────────────────────
  // Д-3 («вид ждал кнопки») заменён паузой в вводе: правки названий, пояснений и порядка уходят
  // в свою строку promotion_layouts сами — пережившие паузу правки не зависят ни от F5, ни от
  // перехода по ссылке. Таймер перезаряжается только реальной правкой (viewSig), а не любым
  // рендером: иначе фоновые ререндеры бесконечно откладывали бы PUT. Отказ сервера сам не
  // повторяется — повтор по «Повторить» из баннера или следующей правкой.
  const saveViewNowRef = useRef(saveViewNow);
  saveViewNowRef.current = saveViewNow;
  /** есть правки вида, а PUT ещё не отправлен — на размонтировании их нельзя терять */
  const viewPendingRef = useRef(false);
  useEffect(() => {
    if (!editMode || state.id === null || !viewDirty || !viewSig || saving || loading) {
      viewPendingRef.current = false;
      return;
    }
    viewPendingRef.current = true;
    const timer = setTimeout(() => {
      viewPendingRef.current = false;
      void saveViewNowRef.current();
    }, VIEW_AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [editMode, state.id, viewDirty, viewSig, saving, loading, viewChase]);

  // размонтирование снимает оба таймера, поэтому недосделанное дорабатывается сразу: черновик —
  // синхронно в localStorage, PUT вида — запросом, пока документ ещё жив. Ссылки из шапки при этом
  // спрашивают оператора (`leaveTo`), а «Назад» по истории — через эффект внешней навигации (§8.4)
  useEffect(
    () => () => {
      if (draftPendingRef.current) persistDraftRef.current();
      if (viewPendingRef.current) void saveViewNowRef.current();
    },
    [],
  );

  // «Повторить» из баннера FR-2: тот же PUT, но АКТУАЛЬНЫМ снимком — после отказа правки могли
  // добавиться, а повтор старого патча сохранил бы устаревший вид и оставил dirty
  const retryLayoutSave = useCallback(async () => {
    const job = layoutRetryRef.current;
    if (!job) return;
    const fresh = state.mode === 'edit' && state.id === job.id;
    await putOwnLayouts(job.id, fresh ? buildViewPatch() : job.patch);
  }, [putOwnLayouts, state.mode, state.id, buildViewPatch]);

  // клик по «dirty»-чипу (§5.4): edit — PUT только вида, create — переход на экран сохранения
  const onViewChipClick = useCallback(() => {
    if (editMode) {
      void saveViewNow();
      return;
    }
    goto(SAVE);
  }, [editMode, saveViewNow, goto]);

  // ── гейт навигации (§5.5, Д-9): основание расширено с `changed.size` на правки вида тоже ─────
  /** true = выпускать можно (нет ни правок документа, ни правок вида); иначе — модальное подтверждение */
  const askLeaveWithViews = useCallback(
    async (docText: string): Promise<boolean> => {
      if (!needsLeaveConfirm({ changes: changesCount, viewAtRisk })) return true;
      return new Promise<boolean>((resolve) => setNavAsk({ docText, resolve }));
    },
    [changesCount, viewAtRisk],
  );
  /** «Сохранить и выйти»: сначала документ кнопкой (в нём уедет и вид), иначе только вид (Д-3) */
  const saveAllForLeave = useCallback(async (): Promise<string | null> => {
    if (changesCount > 0) {
      return (await handleSave()) ? null : 'Не удалось сохранить — правки остались в редакторе, попробуйте ещё раз.';
    }
    if (editMode && viewDirty) {
      return (await saveViewNow()) ? null : 'Вид не сохранён — правки остались в редакторе, попробуйте ещё раз.';
    }
    // create-режим без правок документа: вид уже зеркалится автосейвом и черновиком, терять нечего
    return null;
  }, [changesCount, editMode, viewDirty, handleSave, saveViewNow]);

  // ── выход из редактора по ссылке (§5, шаг 8) ────────────────────────────────────────────────
  /**
   * `beforeunload` SPA-навигацию не ловит (§0), поэтому вопрос задаёт обработчик ссылки. После
   * согласия черновик пишется сразу, без дебаунса 500 мс: обещание второго предложения («сохранятся
   * в локальный черновик») обязано выполняться до того, как экземпляр редактора исчезнет.
   */
  const leaveTo = useCallback(
    async (target: LeaveTarget) => {
      if (!(await askLeaveWithViews(leaveAskText(target, liveSessionRef.current, changesCount)))) return;
      // недосланный PUT вида дорабатываем здесь: размонтирование снимет таймер, а страница ещё жива
      if (viewPendingRef.current) {
        viewPendingRef.current = false;
        void saveViewNowRef.current();
      }
      writeDraftNow();
      router.push(LEAVE_HREF[target], { scroll: false });
    },
    [askLeaveWithViews, changesCount, router, writeDraftNow],
  );
  /** ссылка не уезжает сама: сначала `preventDefault`, потом решение оператора (§8.4) */
  const onLeaveList = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      e.preventDefault();
      void leaveTo('list');
    },
    [leaveTo],
  );
  const onLeaveHome = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      e.preventDefault();
      void leaveTo('home');
    },
    [leaveTo],
  );
  /** тот же выход из поп-овера «Сеанс», где клика нет у `<Link>`, а есть пункт меню */
  const openPromotionList = useCallback(() => void leaveTo('list'), [leaveTo]);

  // ── обратный поток: адрес изменился не нами («Назад», «Вперёд», внешняя ссылка) ───────────────
  /**
   * Внешней навигацией считается только смена самого адреса между запусками эффекта. Сверка «адрес
   * ≠ состояние» сюда не годится: запись роутера доезжает до `useSearchParams` позже, чем редактор
   * меняет состояние, и на любом чужом ререндере (набранное поле меняет `changed`) эффект увидел бы
   * устаревший адрес как внешнюю навигацию и вернул бы экран назад.
   */
  const seenAddressRef = useRef<string | null>(null);
  /** одна внешняя навигация за раз: подтверждение может висеть, а «Назад» тем временем нажмут ещё */
  const navBusyRef = useRef(false);
  /** внешняя смена объекта в разгаре: в форме должно быть ожидание, а не документ предыдущей промоакции */
  const [switching, setSwitching] = useState(false);
  useEffect(() => {
    const addrKey = address?.toString() ?? '';
    const fresh = seenAddressRef.current !== null && seenAddressRef.current !== addrKey;
    seenAddressRef.current = addrKey;
    if (!booted || !fresh || navBusyRef.current) return;
    const target = parseSession(new URLSearchParams(addrKey));
    const current = liveSessionRef.current;
    // адрес совпал с состоянием — значит это доехала наша собственная запись
    if (sameSession(target, current)) return;
    void (async () => {
      navBusyRef.current = true;
      try {
        // тот же объект: «Назад» между экранами правок не теряет — просто берём экран из адреса (§8.3)
        if (sameObject(target, current)) {
          applySessionView(target);
          return;
        }
        // адрес стал голым («Назад» к входу в редактор): страницу отдаёт серверная компонента экрану
        // возврата (§3), здесь важно успеть спросить и записать черновик, а не успеть загрузить
        // дефолтный документ под размонтированием
        if (target.mode === 'none') {
          if (!(await askLeaveWithViews(switchAskText(current, target, { lostEdits: changesCount })))) {
            applySession(current, 'replace');
            return;
          }
          writeDraftNow();
          return;
        }
        // смена объекта — опасное действие: черновик текущего остаётся в браузере, спрашиваем (§4, §6)
        const ask = switchAskText(current, target, {
          name: target.promo !== null ? knownNamesRef.current.get(target.promo) : undefined,
          lostEdits: changesCount,
        });
        if (!(await askLeaveWithViews(ask))) {
          applySession(current, 'replace'); // отказ = откат адреса, а не «зависшая кнопка Назад»
          return;
        }
        setSwitching(true);
        try {
          // недосланный автосохранённый PUT вида иначе ушёл бы уже в новый контекст (план §Шаг 3)
          if (viewPendingRef.current) {
            viewPendingRef.current = false;
            await saveViewNowRef.current();
          }
          // черновик оставляемого объекта пишется сразу, без дебаунса: обещание в тексте диалога
          writeDraftNow();
          setPropsPath(null);
          setResult(null);
          setServerErrors({});
          setGeneralError('');
          await startSession(target);
        } finally {
          setSwitching(false);
        }
      } finally {
        navBusyRef.current = false;
      }
    })();
  }, [booted, address, changesCount, applySessionView, applySession, askLeaveWithViews, writeDraftNow, startSession]);

  // ── загрузка сохранённой записи из таблицы promotions в документ и параметры ───
  const loadRecord = useCallback(
    async (promotion: Promotion) => {
      // опасное действие: текущие правки (документ и вид) будут потеряны — подтверждаем с именем записи
      const leave = await askLeaveWithViews(
        `Загрузить «${promotion.name}» (id=${promotion.id})? Текущие несохранённые правки (${changesCount}) будут потеряны.`,
      );
      if (!leave) return;
      setLoadOpen(false);
      setLoading(true);
      try {
        // вид промоакции подтягивается в том же helper'е, что и ?id= (FR-3); переход А→Б
        // пересобирает layout-хуки через reseed — без следов предыдущей промоакции (FR-6, AC-2)
        await loadPromotion(promotion, 'edit');
        setResult(null);
        setServerErrors({});
        setGeneralError('');
      } finally {
        setLoading(false);
      }
    },
    [askLeaveWithViews, changesCount, loadPromotion],
  );

  // ── «Создать JSON»: выбранная запись используется как шаблон новой промоакции ──
  const createFromTemplate = useCallback(
    async (promotion: Promotion) => {
      setTemplateOpen(false);
      setLoading(true);
      try {
        // Д-8: черновик наследует вид промоакции-источника, а сохранится он за новым id (FR-11)
        await loadPromotion(promotion, 'create');
        setResult(null);
        setServerErrors({});
        setGeneralError('');
      } finally {
        setLoading(false);
      }
    },
    [loadPromotion],
  );

  // ── «С нуля»: новый документ с двумя предустановленными экранами («Настройки», «Базовый экран») ──
  const createBlank = useCallback(async () => {
    const leave = await askLeaveWithViews(
      `Создать новый документ? Текущие несохранённые правки (${changesCount}) будут потеряны.`,
    );
    if (!leave) return;
    const init = initializeEditorSession({ mode: 'new-doc' });
    const doc = compileDocument(init.screens).doc;
    setOverviewJsonError(null);
    setJsonErrorModalOpen(false);
    dispatch({
      t: 'load',
      snap: { doc, params: initialParams(doc) },
      screens: init.screens,
      baselineScreens: init.baselineScreens,
      mode: 'create',
      id: null,
      blank: false,
    });
    setPropsPath(null);
    setResult(null);
    setServerErrors({});
    setGeneralError('');
    resetPromoContext();
  }, [askLeaveWithViews, changesCount, resetPromoContext]);

  // ── импорт JSON: разбор уже сделан, остаётся подтвердить замену непустого документа ──
  const doImport = useCallback(
    async (doc: JsonObject, nodes: number): Promise<string | null> => {
      const leave = await askLeaveWithViews(
        `Заменить текущий документ импортированным (${nodes} узлов)? Несохранных правок: ${changesCount}.`,
      );
      if (!leave) return 'Замена документа отменена.';
      const init = initializeEditorSession({ mode: 'edit', settings: doc, blank: true });
      setOverviewJsonError(null);
      setJsonErrorModalOpen(false);
      dispatch({
        t: 'load',
        snap: { doc, params: initialParams(doc), meta: {} },
        screens: init.screens,
        baselineScreens: init.baselineScreens,
        mode: 'create',
        id: null,
        blank: true,
      });
      setImportOpen(false);
      setPropsPath(null);
      setResult(null);
      setServerErrors({});
      setGeneralError('');
      resetPromoContext();
      return null;
    },
    [askLeaveWithViews, changesCount, resetPromoContext],
  );

  // ── импорт JSON-объекта в экран (TASK-08, FR-015): замена содержимого экрана ──
  const handleScreenImport = useCallback(
    (screenId: string, value: JsonObject): string | null => {
      if (state.screens.some((s) => s.screenId === screenId)) {
        dispatch({ t: 'setScreenContent', screenId, content: value });
      } else {
        dispatch({ t: 'snapshot' });
        dispatch({ t: 'set', path: [screenId], value });
        dispatch({ t: 'metaClearPrefix', path: [screenId] });
      }
      setScreenImportOpen(null);
      return null;
    },
    [state.screens],
  );

  // drop .json файла на рабочую область (только конструктор «с нуля»)
  const onMainDrop = useCallback(
    (e: React.DragEvent) => {
      if (!state.blank) return;
      e.preventDefault();
      const file = e.dataTransfer.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const res = parseImport(String(reader.result ?? ''));
        if (!res.ok) {
          setLoadError(`Импорт не удался: ${res.error}`);
          return;
        }
        setLoadError('');
        doImport(res.doc, res.nodes);
      };
      reader.onerror = () => setLoadError('Импорт не удался: не удалось прочитать файл');
      reader.readAsText(file);
    },
    [state.blank, doImport],
  );

  // переименование ключа из панели свойств: дубли отсекаем здесь же (AC2)
  const renameFromPanel = useCallback(
    (to: string): string | null => {
      if (propsPath === null) return null;
      const from = propsPath[propsPath.length - 1];
      if (typeof from !== 'string') return null;
      const parentP = propsPath.slice(0, -1);
      if (to !== from) {
        const scope = parentP.length ? getByPath(state.doc, parentP) : state.doc;
        if (isObj(scope) && to in scope) return 'Ключ должен быть уникальным';
      }
      const value = getByPath(state.doc, propsPath) as JsonValue;
      const label = parentP.length === 0 ? (state.labels[from] ?? labelOf(from, true)) : '';
      dispatch({ t: 'editEntry', path: propsPath, to, value, label });
      setPropsPath([...parentP, to]);
      return null;
    },
    [propsPath, state.doc, state.labels],
  );

  // ── горячие клавиши: ⌘Z / ⌘⇧Z вне полей ввода, Esc закрывает панели ─────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField = !!target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !inField) {
        e.preventDefault();
        dispatch({ t: e.shiftKey ? 'redo' : 'undo' });
      }
      if (e.key === 'Escape') {
        setChangesOpen(false);
        setLoadOpen(false);
        setTemplateOpen(false);
        setIssuesOpen(false);
        setAddFieldBase(null);
        setEditPath(null);
        setAddItemOpen(false);
        setChildAdd(null);
        setPropsPath(null);
        setTreeOpen(false);
        setImportOpen(false);
        setScreenImportOpen(null);
        dispatch({ t: 'json', mode: null });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // метаданные из модалки создания (integer/itemType) — тем же undo-шагом, что и само добавление
  const applyItemMeta = useCallback((path: JsonPath, meta?: NodeMeta) => {
    if (meta) dispatch({ t: 'metaSet', path, patch: meta });
  }, []);

  // «+ поле» на экране документа: ключ + тип + значение одним undo-шагом (ТЗ json-builder.md §5.1).
  // Раньше поле создавалось только строкой, а объект или массив приходилось выкручивать сменой
  // типа в панели свойств — там она требовала подтверждения потери данных
  const submitAddField = useCallback(
    (r: EditItemResult): string | null => {
      if (addFieldBase === null) return null;
      const target = getByPath(state.doc, addFieldBase);
      if (!isObj(target)) return 'Родитель не является объектом';
      if (r.key in target) return 'Ключ должен быть уникальным';
      dispatch({ t: 'addChild', base: addFieldBase, key: r.key, value: r.value });
      applyItemMeta([...addFieldBase, r.key], r.meta);
      setAddFieldBase(null);
      return null;
    },
    [addFieldBase, state.doc, applyItemMeta],
  );

  // ── правка элемента: ключ + значение + тип + (верхний уровень) своё название одним шагом ──
  const submitEditItem = useCallback(
    (r: EditItemResult): string | null => {
      if (editPath === null) return null;
      const from = editPath[editPath.length - 1];
      if (typeof from !== 'string') return null;
      if (r.key !== from) {
        const scope = editPath.length > 1 ? getByPath(state.doc, editPath.slice(0, -1)) : state.doc;
        if (isObj(scope) && r.key in scope) return 'Ключ должен быть уникальным';
      }
      dispatch({ t: 'editEntry', path: editPath, to: r.key, value: r.value, label: r.label });
      applyItemMeta([...editPath.slice(0, -1), r.key], r.meta);
      setEditPath(null);
      return null;
    },
    [editPath, state.doc, applyItemMeta],
  );

  // карандаш у поля на экране раздела — та же модалка, путь любой глубины
  const openEntryEdit = useCallback((p: JsonPath) => setEditPath(p), []);

  // ── новый элемент «Обзора»: дубль ключа отсекаем здесь, формат — в модалке ──
  const submitAddItem = useCallback(
    (r: EditItemResult): string | null => {
      if (r.key in state.doc) return 'Ключ должен быть уникальным';
      dispatch({ t: 'addItem', key: r.key, value: r.value, label: r.label });
      applyItemMeta([r.key], r.meta);
      // свои ключи показывает «Прочее» экрана «Название акции» — раскрываем секцию, чтобы элемент был виден
      const nameSc = screens.find((s) => s.group);
      if (nameSc) dispatch({ t: 'collapse', path: [nameSc.id, 'other'], closed: false });
      setAddItemOpen(false);
      setRevealKey(r.key);
      return null;
    },
    [state.doc, applyItemMeta, screens],
  );

  // ── вложенный элемент раскрытого блока: поле объекта или элемент массива ──
  const submitAddChild = useCallback(
    (r: EditItemResult): string | null => {
      if (!childAdd) return null;
      const target = state.doc[childAdd.key];
      if (childAdd.kind === 'object') {
        if (!isObj(target)) return 'Родитель не является объектом';
        if (r.key in target) return 'Ключ должен быть уникальным';
        dispatch({ t: 'addChild', base: [childAdd.key], key: r.key, value: r.value });
        applyItemMeta([childAdd.key, r.key], r.meta);
      } else {
        if (!Array.isArray(target)) return 'Родитель не является массивом';
        dispatch({ t: 'arrPush', path: [childAdd.key], value: r.value });
        // метаданные элемента живут под `*` — индекс в пути нормализуется самим metaSet
        applyItemMeta([childAdd.key, 0], r.meta);
      }
      setChildAdd(null);
      return null;
    },
    [childAdd, state.doc, applyItemMeta],
  );

  // revealKey — разовая подсказка: сбрасываем, чтобы повторное добавление того же ключа
  // (после удаления) снова раскрыло блок
  useEffect(() => {
    if (!revealKey) return;
    const t = setTimeout(() => setRevealKey(null), 500);
    return () => clearTimeout(t);
  }, [revealKey]);

  const screenDef = screens.find((s) => s.id === state.screen);
  /**
   * Сеанс с объектом из базы ещё не открыт: показать в это время документ по умолчанию — значит
   * соврать про то, что открыто (контракт 4 и «чужой документ не открывается ни при каком
   * переходе», ТЗ §8.2). До ответа сервера в колонке формы — ожидание, а не шаблон. То же и для
   * внешней смены промоакции: адрес уже говорит «#27», а в состоянии ещё лежит №11 (`switching`).
   */
  const sessionPending = (session.mode === 'edit' || session.mode === 'template') && (!booted || switching);
  // edit-режим: хинт «куда уедут правки вида» (ТЗ Р-4, шаг 9) — в create вида пишется автосейвом
  const editHint = editMode ? 'Настройки вида сохраняются вместе с промоакцией' : undefined;
  /**
   * Плашка над формой (§2.3): одна за раз, порядок важности — отказ сохранения → временный документ
   * (не нашли запись, не загрузили вид) → информационная (вне промоакции вид живёт только в этом
   * браузере). Живёт в колонке формы, а не через всю ширину над ней: относится к тому, что слева,
   * и не должна уезжать за горизонт скролла рельса. Снимается крестиком до следующего входа в то же
   * состояние — `key` равен идентификатору состояния, поэтому смена плашки пересоздаёт компонент.
   */
  const banner: { id: string; tone: 'warn' | 'info'; role: 'alert' | 'status'; body: React.ReactNode } | null = layoutWarn
    ? {
        id: `layout:${layoutWarn}:${layoutWarnFromSave ? 'save' : 'auto'}`,
        tone: 'warn',
        role: 'alert',
        // Д-7/FR-2: вид не ушёл — промоакцию не откатываем, предлагаем повтор тем же PUT
        body:
          layoutWarn === 'deleted' ? (
            'Промоакция уже удалена — сохранение вида невозможно'
          ) : (
            <>
              {layoutWarnFromSave ? 'Промоакция сохранена. Вид не сохранён —' : 'Настройки вида не сохранены —'}
              <button type="button" className="pe-mini-btn" onClick={retryLayoutSave}>
                Повторить
              </button>
            </>
          ),
      }
    : loadError
      ? { id: `load:${loadError}`, tone: 'warn', role: 'alert', body: loadError }
      : nfrWarn
        ? { id: `nfr:${nfrWarn}`, tone: 'warn', role: 'status', body: nfrWarn }
        : !editMode
          ? { id: 'view-local', tone: 'info', role: 'status', body: VIEW_LOCAL_BANNER }
          : null;
  // «Обзор» рендерится и своим экраном, и запасной веткой для неизвестного screenId:
  // пропсы держим в одном месте, иначе правки вида уезжают только в одну из веток
  const overviewProps = {
    screens: state.screens,
    changedScreens,
    conflicts: compiledDoc.conflicts,
    revealKey,
    blank: state.blank,
    promoEdit: editMode,
    onOpen: goto,
    onAddScreen: () => dispatch({ t: 'addScreen' }),
    onRenameScreen: (screenId: string, title: string) => dispatch({ t: 'renameScreen', screenId, title }),
    onReorderScreens: (fromIndex: number, toIndex: number) =>
      dispatch({ t: 'reorderScreens', fromIndex, toIndex }),
    onRemoveScreen: (screenId: string) => dispatch({ t: 'removeScreen', screenId }),
    onSetScreenContent: (screenId: string, content: JsonObject | null) =>
      dispatch({ t: 'setScreenContent', screenId, content }),
    onOpenImport: (screenId: string) => setScreenImportOpen(screenId),
    onImportDocument: () => setImportOpen(true),
    onJsonErrorChange: setOverviewJsonError,
    onRequestJsonErrorModal: () => setJsonErrorModalOpen(true),
  };
  const main =
    state.screen === OVERVIEW ? (
      <OverviewScreen {...overviewProps} />
    ) : state.screen === PARAMS ? (
      <ParamsScreen
        params={state.params}
        fieldErrors={fieldErrors}
        id={state.id}
        order={paramsOrder}
        editHint={editHint}
        primary={{
          onSave: () => goto(SAVE),
          saving,
          dirty: changesCount > 0 && !loading,
          onUndo: () => dispatch({ t: 'undo' }),
          canUndo: state.past.length > 0,
        }}
      />
    ) : state.screen === SAVE ? (
      <SaveScreen
        mode={state.mode}
        id={state.id}
        payloadText={payloadText}
        settingsLength={settingsLength}
        fieldErrors={fieldErrors}
        generalError={generalError}
        conflicts={compiledDoc.conflicts}
        saving={saving}
        result={result}
        onSave={handleSave}
        onGotoParams={() => goto(PARAMS)}
        onGotoParam={gotoParamField}
        onGotoOverview={() => goto(OVERVIEW)}
      />
    ) : screenDef?.group ? (
      // «сборный» экран («Название акции») redesigned по образцу «Параметров промоакции»
      <NameScreen
        screen={screenDef}
        doc={state.doc}
        order={nameOrder}
        position={{ index: screens.indexOf(screenDef) + 2, total: screens.length + 3 }}
        onAddItem={() => setAddItemOpen(true)}
        onAddField={(base) => setAddFieldBase(base)}
        editHint={editHint}
      />
    ) : screenDef ? (
      <EntryEditContext.Provider value={state.blank || state.builderScreens[screenDef.id] ? openEntryEdit : null}>
        <NodeTextProvider view={viewUi} canEdit={state.blank || !!state.builderScreens[screenDef.id]}>
          <DocScreen
            screen={screenDef}
            doc={state.doc}
            onAddField={(base) => setAddFieldBase(base)}
            position={{ index: screens.indexOf(screenDef) + 2, total: screens.length + 3 }}
            vtabs={state.vtabs}
            onTab={(screen, tab) => dispatch({ t: 'vtab', screen, tab })}
            onImportJson={state.builderScreens[screenDef.id] ? () => setScreenImportOpen(screenDef.id) : undefined}
            primary={{
              onSave: () => goto(SAVE),
              saving,
              dirty: changesCount > 0 && !loading,
              onUndo: () => dispatch({ t: 'undo' }),
              canUndo: state.past.length > 0,
            }}
            issues={issueList}
            onJumpIssue={jumpTo}
            onRenameTitle={(nextTitle) => {
              const res = validateScreenTitle(nextTitle, state.screens, screenDef.id);
              if (!res.ok) return res.error;
              dispatch({ t: 'renameScreen', screenId: screenDef.id, title: res.title });
              return null;
            }}
          />
        </NodeTextProvider>
      </EntryEditContext.Provider>
    ) : (
      <OverviewScreen {...overviewProps} />
    );

  return (
    <DispatchContext.Provider value={dispatch}>
      <CollapsedContext.Provider value={collapsedApi}>
        <DragContext.Provider value={drag}>
          <ChangedContext.Provider value={changed}>
            <BlankContext.Provider value={state.blank}>
              <BuilderContext.Provider value={!!state.builderScreens[state.screen]}>
              <MetaContext.Provider value={metaApi}>
                <NodePropsContext.Provider value={state.blank || state.builderScreens[state.screen] ? openNodeProps : null}>
                  <div className="pe-root">
              <header className="pe-header">
                <div className="pe-header-in">
                  <Link href="/" className="pe-logo" aria-label="TOPGEAR — главная" onClick={onLeaveHome}>
                    <Logo tone="light" size="sm" />
                    {/* `id=` в шапке больше нет: объект и режим читаются из карточки рельса (§2.1, §2.2),
                        а на <1024 px их показывает компактный чип ниже — ровно одно место на экране.
                        Ссылка спрашивает подтверждение: SPA-навигацию `beforeunload` не ловит (§8.4) */}
                  </Link>

                  <div className="pe-header-actions">
                    {/* роль карточки объекта на узких экранах (§2.6): тот же поп-овер «Сеанс», другой якорь */}
                    <IdentityChip
                      identity={identity}
                      rows={sessionRowsList}
                      onCopyLink={copySessionLink}
                      onOtherPromo={openOtherPromotion}
                      onNewDoc={startNewDocument}
                      onOpenList={openPromotionList}
                    />
                    {/* документ открыт локальным черновиком (§3.2): пока он открыт, снятие доступно —
                        правки черновика не записаны, и передумать можно в любой момент */}
                    {restoredDraft && (
                      <button
                        type="button"
                        className="pe-ghost-btn"
                        onClick={discardRestoredDraft}
                        title="Снять локальный черновик и открыть то, что в базе"
                      >
                        Забыть черновик
                      </button>
                    )}
                    {/* пилюля документа (§2.1): состояние правок и сохранения промоакции;
                        статус настроек вида (ViewStatusChip) отображается в заглавном блоке экрана (ScreenHero) */}
                    {/* На >=1024 px статус документа живёт в карточке объекта слева; на узких экранах остаётся в шапке */}
                    <span className="lg:hidden">
                      <DocStatusChip model={docChip} onShowChanges={() => setChangesOpen(true)} />
                    </span>
                    <button
                      type="button"
                      className="pe-ghost-btn"
                      aria-pressed={!!state.jsonMode}
                      onClick={() => dispatch({ t: 'json', mode: state.jsonMode ? null : jsonDefault })}
                      title={state.jsonMode ? 'Скрыть JSON-панель' : 'Показать JSON-панель'}
                    >
                      <Braces className="h-4 w-4" aria-hidden="true" />
                      <span>JSON</span>
                    </button>
                    {/* всё, что не помещается рядом с «Сохранить»: разделы, документ, вид и правки */}
                    <HeaderMenu
                      resetCount={resetTotal}
                      resetHint={resetHint}
                      onResetView={() => setResetOpen(true)}
                      orderMode={state.orderMode}
                      onOrderMode={setOrderMode}
                      treeOpen={treeOpen}
                      onToggleTree={state.blank ? () => setTreeOpen((v) => !v) : undefined}
                      onCreateBlank={() => void createBlank()}
                      onOpenTemplate={() => setTemplateOpen(true)}
                      onOpenLoad={() => setLoadOpen(true)}
                      onLeaveList={onLeaveList}
                    />
                  </div>
                </div>
              </header>

              <ResultToast result={result} />
              {/* снятые осиротевшие записи вида (FR-12) — с «Отменить» до сохранения промоакции */}
              <ActionToast
                notice={pruneNotice}
                onAction={() => {
                  if (pruneNotice) dispatch({ t: 'seedViews', views: pruneNotice.prev });
                  setPruneNotice(null);
                }}
              />
              {/* чем обернулось переключение режима порядка (§5.2) */}
              <ActionToast
                notice={modeNotice}
                onAction={() => {
                  setOrderMode('ui');
                  setModeNotice(null);
                }}
              />
              {/* черновик не влез в хранилище браузера: правки есть, а пережить F5 они не смогут */}
              <ActionToast notice={draftNotice} onAction={() => setDraftNotice(null)} />

              <div className="pe-layout">
                <NavRail
                  screen={state.screen}
                  onGoto={goto}
                  errors={railErrors}
                  identity={
                    <ObjectCard
                      facts={sessionFacts}
                      status={<DocStatusChip model={docChip} onShowChanges={() => setChangesOpen(true)} />}
                      onCopyLink={copySessionLink}
                      onOtherPromo={openOtherPromotion}
                      onNewDoc={startNewDocument}
                      onOpenList={openPromotionList}
                    />
                  }
                />
                <ScreenViewContext.Provider value={viewUi}>
                  <OrderModeContext.Provider value={state.orderMode}>
                    <ViewStatusContext.Provider
                      value={
                        <ViewStatusChip
                          model={viewChip}
                          onDirtyClick={onViewChipClick}
                          onRetry={retryViewSources}
                          onAcceptServer={acceptViewServer}
                          onOverwrite={overwriteView}
                          onOpenIssues={() => setViewIssuesOpen(true)}
                          hasIssues={issueRows.length > 0}
                        />
                      }
                    >
                      <main
                      className="pe-main"
                      id="pe-main"
                      onDragOver={(e) => {
                        if (state.blank && e.dataTransfer.types.includes('Files')) e.preventDefault();
                      }}
                      onDrop={onMainDrop}
                    >
                      {banner ? <SessionBanner key={banner.id} tone={banner.tone} role={banner.role} body={banner.body} /> : null}
                      {sessionPending ? (
                        <p className="pe-meta flex items-center gap-2 py-6 text-sm" role="status">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          {session.mode === 'edit' ? `Открываем промоакцию #${session.promo}…` : `Готовим документ из шаблона #${session.from}…`}
                        </p>
                      ) : (
                        main
                      )}
                      {/* чем закончился дроп (§5.2): «Порядок отображения изменён» / «Порядок ключей изменён» */}
                      <p className="pe-sr-live" role="status" aria-live="polite">
                        {announce}
                      </p>
                  <StatusStats
                    payloadBytes={new TextEncoder().encode(payloadText).length}
                    screens={screens.length + 3}
                    issues={issueList.length}
                    draftSavedAt={state.mode === 'create' ? draftSavedAt : null}
                    onShowIssues={() => setIssuesOpen(true)}
                  />
                    </main>
                    </ViewStatusContext.Provider>
                  </OrderModeContext.Provider>
                </ScreenViewContext.Provider>
              </div>

              {jsonMode && (
                <JsonPanel
                  mode={jsonMode}
                  modes={jsonModes}
                  text={jsonText}
                  title={titleFor(jsonMode)}
                  path={jsonPathLabel}
                  blank={state.blank}
                  onMode={(mode) => dispatch({ t: 'json', mode })}
                  onClose={() => dispatch({ t: 'json', mode: null })}
                />
              )}
              {loadOpen && (
                <LoadRecordModal
                  hasChanges={changesCount > 0}
                  onClose={() => setLoadOpen(false)}
                  onLoad={loadRecord}
                />
              )}
              {templateOpen && (
                <LoadRecordModal
                  mode="template"
                  hasChanges={changesCount > 0}
                  onClose={() => setTemplateOpen(false)}
                  onLoad={createFromTemplate}
                />
              )}
              {changesOpen && (
                <ChangesModal
                  baseline={state.baseline}
                  doc={state.doc}
                  changed={changed}
                  baselineParams={state.baselineParams}
                  params={state.params}
                  paramChanges={paramChanges}
                  screenMetaChanges={screenMetaChanges}
                  onClose={() => setChangesOpen(false)}
                  onJump={jumpTo}
                  onRevert={(p) => dispatch({ t: 'revertPath', path: p })}
                  onJumpParam={(key) => {
                    setChangesOpen(false);
                    gotoParamField(key);
                  }}
                  onRevertParam={(key) => dispatch({ t: 'revertParam', key })}
                  onJumpScreen={(screenId) => {
                    setChangesOpen(false);
                    goto(screenId);
                  }}
                  onJumpOverview={() => {
                    setChangesOpen(false);
                    goto(OVERVIEW);
                  }}
                  onRevertScreenTitle={(screenId, title) => dispatch({ t: 'renameScreen', screenId, title })}
                  onRemoveAddedScreen={(screenId) => dispatch({ t: 'removeScreen', screenId })}
                  onResetAll={() => dispatch({ t: 'resetAll' })}
                />
              )}
              {issuesOpen && (
                <IssuesModal issues={issueList} onClose={() => setIssuesOpen(false)} onJump={jumpTo} />
              )}
              {addFieldBase !== null && (
                <EditItemModal
                  mode="create"
                  target="object"
                  embedHint={addFieldBase.length ? `в ${pathText(addFieldBase)}` : 'новый ключ на верхнем уровне документа'}
                  itemKey=""
                  label=""
                  value=""
                  blank={state.blank}
                  onClose={() => setAddFieldBase(null)}
                  onSubmit={submitAddField}
                />
              )}
              {editPath !== null && getByPath(state.doc, editPath) !== undefined && (
                <EditItemModal
                  mode="edit"
                  withLabel={editPath.length === 1}
                  pathHint={pathText(editPath)}
                  itemKey={String(editPath[editPath.length - 1])}
                  label={editPath.length === 1 ? (state.labels[String(editPath[0])] ?? '') : ''}
                  value={getByPath(state.doc, editPath) as JsonValue}
                  blank={state.blank}
                  onClose={() => setEditPath(null)}
                  onSubmit={submitEditItem}
                />
              )}
              {addItemOpen && (
                <EditItemModal
                  mode="create"
                  target="root"
                  itemKey=""
                  label=""
                  value=""
                  blank={state.blank}
                  onClose={() => setAddItemOpen(false)}
                  onSubmit={submitAddItem}
                />
              )}
              {childAdd !== null && childAdd.key in state.doc && (
                <EditItemModal
                  mode="create"
                  target={childAdd.kind}
                  embedHint={`в root.${childAdd.key}`}
                  itemKey=""
                  label=""
                  value=""
                  blank={state.blank}
                  onClose={() => setChildAdd(null)}
                  onSubmit={submitAddChild}
                />
              )}
              {propsPath !== null && getByPath(state.doc, propsPath) !== undefined && (
                <NodePropsPanel
                  key={pathText(propsPath)}
                  path={propsPath}
                  value={getByPath(state.doc, propsPath)}
                  onRename={renameFromPanel}
                  onClose={() => setPropsPath(null)}
                />
              )}
              {treeOpen && <NodeTree doc={state.doc} onJump={jumpTo} onClose={() => setTreeOpen(false)} />}
              {importOpen && <ImportJsonModal onClose={() => setImportOpen(false)} onImport={doImport} />}
              {screenImportOpen && (
                <ScreenImportModal
                  screenLabel={screens.find((s) => s.id === screenImportOpen)?.label ?? screenImportOpen}
                  changedCount={changesCount}
                  hasExistingContent={
                    (state.screens.find((s) => s.screenId === screenImportOpen)?.content ?? null) !== null
                  }
                  viewNotice={
                    // записи вида этого экрана, которые осиротеют после замены (FR-12) — в confirm
                    (() => {
                      const v = state.views[screenImportOpen];
                      if (!v) return 0;
                      return (
                        Object.keys(v.labels).length +
                        Object.keys(v.hints).length +
                        Object.keys(v.templates).length +
                        Object.values(v.order).reduce((n, list) => n + list.length, 0)
                      );
                    })()
                  }
                  onClose={() => setScreenImportOpen(null)}
                  onSubmit={(value) => handleScreenImport(screenImportOpen, value)}
                />
              )}
              {/* §5.5: навигация при несохранённых правках — документ и/или вид; «Сохранить и выйти»
                  не выпускает из окна, пока сохранение не прошло (ошибка остаётся в диалоге) */}
              {navAsk && (
                <ConfirmDialog
                  title="Есть несохранённые правки"
                  lines={[navAsk.docText, ...(viewAtRisk ? [viewGuardText(screensDiff)] : [])]}
                  actions={[
                    {
                      label: 'Сохранить и выйти',
                      tone: 'primary',
                      onClick: async () => {
                        const fail = await saveAllForLeave();
                        if (fail) return fail;
                        navAsk.resolve(true);
                        setNavAsk(null);
                        return null;
                      },
                    },
                    {
                      label: 'Выйти без сохранения',
                      tone: 'danger',
                      onClick: () => {
                        navAsk.resolve(true);
                        setNavAsk(null);
                        return null;
                      },
                    },
                    {
                      label: 'Отмена',
                      onClick: () => {
                        navAsk.resolve(false);
                        setNavAsk(null);
                        return null;
                      },
                    },
                  ]}
                  onClose={() => {
                    navAsk.resolve(false);
                    setNavAsk(null);
                  }}
                />
              )}
              {/* Д-19: «Сбросить вид» — одно подтверждение на все скоупы со счётчиками категорий */}
              {resetOpen && (
                <ConfirmDialog
                  title="Сбросить вид"
                  lines={[
                    'Настройки вида вернутся к значениям по умолчанию:',
                    ...resetCats.filter((c) => c.n > 0).map((c) => `— ${c.title} — ${c.n}`),
                    'Документ промоакции не изменится.',
                  ]}
                  actions={[
                    { label: 'Сбросить вид', tone: 'danger', onClick: () => { applyViewReset(); return null; } },
                    { label: 'Отмена', onClick: () => { setResetOpen(false); return null; } },
                  ]}
                  onClose={() => setResetOpen(false)}
                />
              )}
              {/* FR-10/FR-11: список проблемных записей — квота Д-6 или `fields` из отказа сервера */}
              {viewIssuesOpen && (
                <ViewIssuesModal
                  title={quotaReport.violations.length > 0 ? 'Нет места в настройках вида' : 'Сервер отклонил правки вида'}
                  rows={issueRows}
                  onClose={() => setViewIssuesOpen(false)}
                />
              )}
              {jsonErrorModalOpen && overviewJsonError && (
                <JsonErrorModal
                  screenTitle={overviewJsonError.title}
                  error={overviewJsonError.error}
                  onClose={() => setJsonErrorModalOpen(false)}
                />
              )}
                  </div>
                </NodePropsContext.Provider>
              </MetaContext.Provider>
              </BuilderContext.Provider>
            </BlankContext.Provider>
          </ChangedContext.Provider>
        </DragContext.Provider>
      </CollapsedContext.Provider>
    </DispatchContext.Provider>
  );
}

/**
 * Плашка над экраном формы (§2.3): текст состояния + крестик. Снятая крестиком, она не возвращается,
 * пока состояние активно, — а при следующем входе в него (смена плашки пересоздаёт компонент по
 * `key`) появляется снова. Компонент живёт отдельно от редактора, чтобы своё состояние «скрыто»
 * не мешать редьюсеру и не плодить пропсов.
 */
function SessionBanner({ tone, role, body }: { tone: 'warn' | 'info'; role: 'alert' | 'status'; body: React.ReactNode }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div className={`pe-banner pe-banner-${tone} mb-3`} role={role}>
      {tone === 'info' ? <Info className="h-4 w-4 shrink-0" /> : null}
      <span className="min-w-0 flex-1">{body}</span>
      <button type="button" className="pe-tbtn shrink-0" onClick={() => setHidden(true)} aria-label="Скрыть сообщение">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
