import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDraftView,
  draftKeysOf,
  draftOverviewLabels,
  draftScreensLayers,
  DRAFT_KEY,
  DRAFT_KEYS_LEGACY,
  DRAFT_KEYS_READ,
  DRAFT_KEY_V1,
  DRAFT_KEY_V2,
  DRAFT_KEY_V3,
  hasDraftScreensDiff,
  isDraft,
  isDraftV4,
  isDraftViewEmpty,
  obsoleteDraftEntries,
  parseDraft,
  parseDraftV4,
  readStoredDraft,
  readStoredDraftV4,
  serializeDraftV4,
  type Draft,
  type DraftV4,
} from '../draft.ts';
import type { DocumentScreenState, PromoParams } from '../types.ts';

// минимальный черновик существует по признаку `isDraft`, полноценный набор колонок тесту не нужен
const P = {} as PromoParams;

const layout = (title: string) => ({ v: 1 as const, sections: [{ id: 's', title, keys: ['a'] }], labels: {}, hints: {} });
const screensOf = (label: string) => ({ v: 2 as const, screens: { checkReward: { labels: { secondDescription: label } } } });
const store = (entries: Record<string, string>): ((key: string) => string | null) => (key) => entries[key] ?? null;
const makeScreens = (title = 'Главный'): DocumentScreenState[] => [
  { screenId: 's1', title, content: { a: 1 } },
];

// ── форма и разбор (v4 и базовые проверки) ────────────────────────────────────────────────────

test('isDraft / isDraftV4: минимальные признаки v4 (v:4 + screens[] + params) и legacy', () => {
  const v4: DraftV4 = { v: 4, screens: makeScreens(), params: P, screen: 'overview' };
  assert.equal(isDraftV4(v4), true);
  assert.equal(isDraft(v4), true);
  assert.equal(isDraftV4({ v: 4, screens: [{ screenId: '', title: 'x', content: null }], params: {} }), false);
  assert.equal(isDraftV4({ v: 4, screens: [{ screenId: 's1', title: 'x', content: [1] }], params: {} }), false);
  assert.equal(isDraftV4({ doc: { a: 1 }, params: {}, screen: 'overview' }), false);

  assert.equal(isDraft({ doc: { a: 1 }, params: {}, screen: 'overview' }), true);
  assert.equal(isDraft({ doc: { a: 1 } }), false);
  assert.equal(isDraft({ params: {} }), false);
  assert.equal(isDraft(null), false);
  assert.equal(isDraft('doc'), false);
});

test('parseDraft / parseDraftV4 / serializeDraftV4: разбор, сериализация и отсев старых версий', () => {
  const v4: DraftV4 = {
    v: 4,
    screens: makeScreens('Экран 1'),
    baselineScreens: makeScreens('База'),
    params: P,
    screen: 'overview',
    savedAt: 1764300000000,
    edits: 2,
  };
  const raw = serializeDraftV4(v4);
  assert.deepEqual(parseDraftV4(raw), v4);
  assert.equal(parseDraftV4(JSON.stringify({ doc: { a: 1 }, params: {}, screen: 'o' })), null);
  assert.equal(parseDraftV4('{битый'), null);
  assert.equal(parseDraft('{битый'), null);
  assert.equal(parseDraft('{"doc": 5}'), null);
  assert.equal(parseDraft(''), null);
  assert.equal(parseDraft(null), null);
});

// ── ключи и чтение v4 (старые v1–v3 игнорируются при чтении) ──────────────────────────────────

test('ключи черновика v4: DRAFT_KEY = v4, старые v1–v3 не входят в DRAFT_KEYS_READ', () => {
  assert.equal(DRAFT_KEY, 'vibe:promo-editor-draft:v4');
  assert.deepEqual([...DRAFT_KEYS_READ], ['vibe:promo-editor-draft:v4']);
  assert.deepEqual([...DRAFT_KEYS_LEGACY], [
    'vibe:promo-editor-draft:v3',
    'vibe:promo-editor-draft:v2',
    'vibe:promo-editor-draft:v1',
  ]);
});

test('readStoredDraftV4 / readStoredDraft: читает только v4 и игнорирует v1–v3', () => {
  const v4Raw = serializeDraftV4({
    v: 4,
    screens: makeScreens('v4'),
    params: P,
    screen: 'overview',
    view: { overviewLabels: { a: 'A' } },
  });
  const onlyLegacy = store({
    [DRAFT_KEY_V3]: JSON.stringify({ doc: { v: 'v3' }, params: {}, screen: 'o' }),
    [DRAFT_KEY_V2]: JSON.stringify({ doc: { v: 'v2' }, params: {}, screen: 'o' }),
    [DRAFT_KEY_V1]: JSON.stringify({ doc: { v: 'v1' }, params: {}, screen: 'o' }),
  });
  assert.equal(readStoredDraftV4(onlyLegacy), null);
  assert.equal(readStoredDraft(onlyLegacy), null);

  const withV4 = store({
    [DRAFT_KEY]: v4Raw,
    [DRAFT_KEY_V3]: JSON.stringify({ doc: { v: 'v3' }, params: {}, screen: 'o' }),
  });
  const parsed = readStoredDraftV4(withV4);
  assert.equal(parsed?.v, 4);
  assert.equal(parsed?.screens[0]?.title, 'v4');
  assert.deepEqual(parsed?.view?.overviewLabels, { a: 'A' });
  assert.equal(readStoredDraftV4(store({})), null);
});

test('hasDraftScreensDiff: учитывает порядок, заголовки, состав и content экранов', () => {
  const base: DocumentScreenState[] = [
    { screenId: 's1', title: 'Один', content: { a: 1 } },
    { screenId: 's2', title: 'Два', content: null },
  ];
  assert.equal(hasDraftScreensDiff(base, [
    { screenId: 's1', title: 'Один', content: { a: 1 } },
    { screenId: 's2', title: 'Два', content: null },
  ]), false);
  assert.equal(hasDraftScreensDiff([base[1], base[0]], base), true);
  assert.equal(hasDraftScreensDiff([{ ...base[0], title: 'Другой' }, base[1]], base), true);
  assert.equal(hasDraftScreensDiff([{ ...base[0], content: { a: 2 } }, base[1]], base), true);
});

// ── сборка раздела view: только diff-правок (E1) ───────────────────────────────────────────────

test('buildDraftView: пустые источники в view не попадают — серверный сид остаётся началом', () => {
  const view = buildDraftView({
    paramsDirty: false,
    params: layout('Параметры'),
    nameDirty: false,
    name: layout('Название'),
    screens: { v: 2, screens: {} },
    overviewLabels: {},
  });
  assert.deepEqual(view, {});
  assert.equal(isDraftViewEmpty(view), true);
});

test('buildDraftView: каждый испачканный источник попадает целиком, чистые — нет', () => {
  const view = buildDraftView({
    paramsDirty: true,
    params: layout('Мои параметры'),
    nameDirty: false,
    name: layout('Название'),
    screens: screensOf('Описание на экране'),
    overviewLabels: { checkReward: 'Награда' },
  });
  assert.deepEqual(Object.keys(view).sort(), ['overviewLabels', 'params', 'screens']);
  assert.equal(view.params?.sections[0].title, 'Мои параметры');
  assert.deepEqual(view.screens?.screens.checkReward?.labels, { secondDescription: 'Описание на экране' });
  assert.deepEqual(view.overviewLabels, { checkReward: 'Награда' });
  assert.equal(isDraftViewEmpty(view), false);
});

// ── приоритет черновика над серверным сидом (E3/E4) ───────────────────────────────────────────

test('draftOverviewLabels: черновик сильнее глобального scope (E4, R-7)', () => {
  const draft: Draft = { doc: {}, params: P, screen: 'o', view: { overviewLabels: { progress: 'Мой прогресс' } } };
  assert.deepEqual(draftOverviewLabels(draft, false, { progress: 'Глобальное' }), { progress: 'Мой прогресс' });
  // пустой словарь в черновике — тоже решение оператора, а не «нет данных»
  const cleared: Draft = { doc: {}, params: P, screen: 'o', view: { overviewLabels: {} } };
  assert.deepEqual(draftOverviewLabels(cleared, false, { progress: 'Глобальное' }), {});
});

test('draftOverviewLabels: v2 без view и пустой черновик — прежний глобальный посев; blank — без словаря', () => {
  const legacy: Draft = { doc: {}, params: P, screen: 'o' };
  assert.deepEqual(draftOverviewLabels(legacy, false, { progress: 'Глобальное' }), { progress: 'Глобальное' });
  assert.deepEqual(draftOverviewLabels(null, false, undefined), {});
  const draftWithLabels: Draft = { doc: {}, params: P, screen: 'o', view: { overviewLabels: { a: 'A' } } };
  assert.deepEqual(draftOverviewLabels(draftWithLabels, true, { progress: 'Глобальное' }), {});
});

test('draftScreensLayers: черновик — сильнейший слой, глобальный вид и старая форма — начальная точка (E3)', () => {
  const draft: Draft = { doc: {}, params: P, screen: 'o', view: { screens: screensOf('Из черновика') } };
  const layers = draftScreensLayers(draft, screensOf('Глобальный'), { labels: { x: 'Y' } });
  assert.equal(layers.length, 3);
  assert.deepEqual((layers[0] as ReturnType<typeof screensOf>).screens, screensOf('Из черновика').screens);
});

test('draftScreensLayers: пустой screens черновика слой не создаёт и не затеняет глобальный', () => {
  const draft: Draft = { doc: {}, params: P, screen: 'o', view: { screens: { v: 2, screens: {} }, overviewLabels: { a: 'A' } } };
  const layers = draftScreensLayers(draft, screensOf('Глобальный'), null);
  assert.equal(layers.length, 1);
  assert.deepEqual(layers[0], screensOf('Глобальный'));
  assert.deepEqual(draftScreensLayers(null, null, null), []);
});

// ── черновик по сеансу: только свой ключ v4 (устаревшие v1–v3 игнорируются) ─────────────────

test('draftKeysOf: возвращает только свой ключ сеанса (без legacy)', () => {
  assert.deepEqual(draftKeysOf('vibe:promo-editor-draft:v4:p11'), [
    'vibe:promo-editor-draft:v4:p11',
  ]);
});

test('readStoredDraftV4: читает только свой ключ, чужой и старый общий не подмешиваются', () => {
  const raw27 = serializeDraftV4({ v: 4, screens: makeScreens('promo27'), params: P, screen: 'overview' });
  const get = store({
    'vibe:promo-editor-draft:v4:p27': raw27,
    [DRAFT_KEY]: serializeDraftV4({ v: 4, screens: makeScreens('shared'), params: P, screen: 'overview' }),
  });
  assert.equal(readStoredDraftV4(get, draftKeysOf('vibe:promo-editor-draft:v4:p27'))?.screens[0]?.title, 'promo27');
  assert.equal(readStoredDraftV4(get, draftKeysOf('vibe:promo-editor-draft:v4:blank')), null);
});

test('obsoleteDraftEntries: конструктор «с нуля» и новый документ расходятся по своим ключам (v3→v2→v1)', () => {
  const v3 = JSON.stringify({ doc: { b: 1 }, params: {}, screen: 'o', blank: true });
  const v2 = JSON.stringify({ doc: { n: 1 }, params: {}, screen: 'o' });
  const get = store({ [DRAFT_KEY_V3]: v3, [DRAFT_KEY_V2]: v2 });
  assert.deepEqual(obsoleteDraftEntries(get, (kind) => `K:${kind}`), [
    { key: 'K:blank', raw: v3 },
    { key: 'K:new', raw: v2 },
  ]);
});

test('obsoleteDraftEntries: битый ключ игнорируется, пустое хранилище даёт пустой список', () => {
  const v1 = JSON.stringify({ doc: { a: 1 }, params: {}, screen: 'o' });
  assert.deepEqual(obsoleteDraftEntries(store({ [DRAFT_KEY_V3]: 'не JSON', [DRAFT_KEY_V1]: v1 }), (kind) => `K:${kind}`), [
    { key: 'K:new', raw: v1 },
  ]);
  assert.deepEqual(obsoleteDraftEntries(store({}), (kind) => `K:${kind}`), []);
});

test('obsoleteDraftEntries: порядок от старшего формата к младшему — v3 перед v1', () => {
  const get = store({
    [DRAFT_KEY_V3]: JSON.stringify({ doc: { v: 'v3' }, params: {}, screen: 'o' }),
    [DRAFT_KEY_V1]: JSON.stringify({ doc: { v: 'v1' }, params: {}, screen: 'o' }),
  });
  const entries = obsoleteDraftEntries(get, () => 'K:new');
  assert.deepEqual(entries.map((e) => (JSON.parse(e.raw) as Draft).doc), [{ v: 'v3' }, { v: 'v1' }]);
  assert.deepEqual([...entries].reverse().map((e) => (JSON.parse(e.raw) as Draft).doc?.v), ['v1', 'v3']);
});

test('Draft.savedAt: время локальной записи переживает разбор — экрану возврата нужно сравнение с базой', () => {
  const v4 = serializeDraftV4({ v: 4, screens: makeScreens(), params: P, screen: 'o', savedAt: 1764300000000 });
  assert.equal(parseDraftV4(v4)?.savedAt, 1764300000000);
  assert.equal(parseDraft(JSON.stringify({ doc: { a: 1 }, params: {}, screen: 'o' }))?.savedAt, undefined);
});
