import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLOCK_SLACK_MS,
  LAST_PROMO_KEY,
  RECENT_LIMIT,
  REMEMBER_LAST_KEY,
  REMEMBER_OFF,
  draftBriefs,
  formatClock,
  isRememberOn,
  lastPromoFromSession,
  parseDbTime,
  parseLastPromo,
  pluralRu,
  readLastPromo,
  recentPromos,
  relativeTime,
  resumeDraftText,
  resumePlan,
  serializeLastPromo,
  type DraftBrief,
  type LastPromo,
  type PromoBrief,
  type ResumeState,
} from '../lastPromo.ts';
import { parseDraft, type Draft } from '../draft.ts';
import { changedPaths } from '../docModel.ts';
import type { PromoParams } from '../types.ts';
import { draftKeyFor, type Session } from '../sessionUrl.ts';

const NOW = Date.UTC(2026, 10, 28, 13, 44, 0);
const iso = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`;

const edit = (promo: number, screen: string | null = null): Session => ({
  promo,
  mode: 'edit',
  from: null,
  screen,
  panel: null,
  tab: null,
});
const pointer = (over: Partial<LastPromo> = {}): LastPromo => ({
  promo: 11,
  name: 'За инвестиции от 1 000 ₽',
  screen: 'progress',
  screenName: 'Прогресс',
  at: NOW - 60_000,
  ...over,
});
const brief = (id: number, name = `#${id}`, updated: string | null = iso(NOW - 86_400_000)): PromoBrief => ({ id, name, updateDatetime: updated });
const draft = (promo: number, savedAt: number, edits = 12): DraftBrief => ({ promo, edits, savedAt });

/** План без указателя (§3.3) не имеет ни карточки, ни черновика: тестам нужен суженный вариант. */
const card = (plan: ResumeState): Extract<ResumeState, { pointer: LastPromo }> => {
  if (plan.kind === 'empty') return assert.fail('ожидалась карточка последней промоакции') as never;
  return plan;
};
/** Вариант плана, где черновик найден (любая из двух веток §3.2). */
const withDraft = (plan: ResumeState): Extract<ResumeState, { draft: DraftBrief }> => {
  if (!('draft' in plan)) return assert.fail('ожидался локальный черновик') as never;
  return plan;
};

test('ключ указателя и его разбор: толерантность к битому содержимому (§3.4)', () => {
  assert.equal(LAST_PROMO_KEY, 'vibe:promo-editor:last');

  const p = pointer();
  assert.deepEqual(parseLastPromo(serializeLastPromo(p)), p);

  assert.equal(parseLastPromo(null), null);
  assert.equal(parseLastPromo(''), null);
  assert.equal(parseLastPromo('{'), null);
  assert.equal(parseLastPromo('[]'), null);
  assert.equal(parseLastPromo(JSON.stringify({ ...p, promo: 0 })), null);
  assert.equal(parseLastPromo(JSON.stringify({ ...p, promo: 1.5 })), null);
  assert.equal(parseLastPromo(JSON.stringify({ ...p, promo: 2 ** 53 })), null);
  assert.equal(parseLastPromo(JSON.stringify({ ...p, name: 7 })), null);
  assert.equal(parseLastPromo(JSON.stringify({ ...p, at: 'вчера' })), null);
  // мусор в экране читается как «экрана нет», а не как произвольный путь (то же правило, что у адреса)
  assert.deepEqual(parseLastPromo(JSON.stringify({ ...p, screen: 'a/b' })), { ...p, screen: null });
  assert.deepEqual(parseLastPromo(JSON.stringify({ ...p, screen: null })), { ...p, screen: null });
  // длинная подпись экрана из чужого ключа не расплетает вёрстку карточки
  assert.equal(parseLastPromo(JSON.stringify({ ...p, screenName: 'x'.repeat(300) }))?.screenName?.length, 80);
});

test('указатель пишет только правка записи базы; новые сеансы описывает адрес (§3.4)', () => {
  assert.deepEqual(lastPromoFromSession(edit(11, 'progress'), { at: NOW, name: 'Лето', screenName: 'Прогресс' }), {
    promo: 11,
    name: 'Лето',
    screen: 'progress',
    screenName: 'Прогресс',
    at: NOW,
  });
  // имени ещё нет (промоакцию открыли впервые) — карточка назовёт объект номером
  assert.equal(lastPromoFromSession(edit(11), { at: NOW })?.name, '');

  const others: Session[] = [
    { promo: null, mode: 'blank', from: null, screen: null, panel: null, tab: null },
    { promo: null, mode: 'doc', from: null, screen: null, panel: null, tab: null },
    { promo: null, mode: 'none', from: null, screen: null, panel: null, tab: null },
    { promo: null, mode: 'template', from: 11, screen: null, panel: null, tab: null },
  ];
  for (const s of others) assert.equal(lastPromoFromSession(s, { at: NOW }), null, `режим ${s.mode} не пишет указатель`);
});

// ── resumePlan: пять комбинаций проверки шага 6 ────────────────────────────────────────────────

test('resumePlan ① пустой браузер (§3.3): указателя нет — списка хватает', () => {
  // порядок — по времени обновления записи, как просит §3.4 (`sort=-update_datetime&limit=5`)
  const list = [brief(5, 'Продажа 2 по цене 1', iso(NOW - 2 * 86_400_000)), brief(13, '5 причин открыть счёт', iso(NOW - 86_400_000))];
  const plan = resumePlan(null, [], list, NOW);
  assert.equal(plan.kind, 'empty');
  assert.deepEqual(plan.recent.map((p) => p.id), [13, 5]);
  assert.equal(plan.listUnavailable, false);
});

test('resumePlan ② есть последняя промоакция (§3.1): карточка + «Продолжить»', () => {
  const base = NOW - 3 * 3_600_000;
  const plan = card(resumePlan(pointer(), [], [brief(11, 'За инвестиции от 1 000 ₽', iso(base))], NOW));
  assert.equal(plan.kind, 'continue');
  assert.equal(plan.pointer.promo, 11);
  assert.equal(plan.baseAt, base);
  assert.equal('draft' in plan, false);
  // та же запись из «Недавних» исключена — она уже показана карточкой
  assert.deepEqual(plan.recent, []);
});

test('resumePlan ③ черновик новее базы (§3.2): выбор оператора, а не тихое восстановление', () => {
  const base = NOW - 3 * 3_600_000;
  const plan = withDraft(resumePlan(pointer(), [draft(11, NOW - 5 * 60_000)], [brief(11, 'Лето', iso(base))], NOW));
  assert.equal(plan.kind, 'draft-newer');
  assert.equal(plan.draft.edits, 12);
  assert.equal(plan.baseAt, base);
});

test('resumePlan ④ черновик старше базы: его правки уже в записи, выбора нет', () => {
  const base = NOW - 60_000;
  const plan = withDraft(resumePlan(pointer(), [draft(11, NOW - 2 * 3_600_000)], [brief(11, 'Лето', iso(base))], NOW));
  assert.equal(plan.kind, 'base-newer');
  assert.equal(plan.baseAt, base);
});

test('resumePlan ⑤ сервис недоступен: карточка остаётся, список становится пустым (§3.4)', () => {
  const plan = card(resumePlan(pointer(), [], null, NOW));
  assert.equal(plan.kind, 'continue');
  assert.equal(plan.listUnavailable, true);
  assert.deepEqual(plan.recent, []);
  assert.equal(plan.baseAt, null);
});

test('resumePlan: время записи неизвестно — черновик остаётся единственным основанием выбора', () => {
  // сервиса нет вообще
  const offline = withDraft(resumePlan(pointer(), [draft(11, NOW - 60_000)], null, NOW));
  assert.equal(offline.kind, 'draft-newer');
  assert.equal(offline.baseAt, null);
  // сервис жив, но записи в списке нет (её удалили после последнего открытия)
  const deleted = withDraft(resumePlan(pointer(), [draft(11, NOW - 60_000)], [brief(5)], NOW));
  assert.equal(deleted.kind, 'draft-newer');
  assert.equal(deleted.baseAt, null);
});

test('resumePlan: черновик из будущего не «новее базы» — часы и хранилище врут чаще, чем кажется', () => {
  const plan = card(resumePlan(pointer(), [draft(11, NOW + CLOCK_SLACK_MS + 1000)], [brief(11, 'Лето', iso(NOW - 3_600_000))], NOW));
  assert.equal(plan.kind, 'continue');
  assert.equal('draft' in plan, false);
});

test('resumePlan: черновик другой промоакции к указателю не относится (контракт 3)', () => {
  const plan = card(resumePlan(pointer({ promo: 27 }), [draft(11, NOW)], [brief(27, 'Другая', iso(NOW - 3_600_000))], NOW));
  assert.equal(plan.kind, 'continue');
  assert.equal('draft' in plan, false);
  // и ключи у них разные — та же гарантия, что проверяется в §8.5 на уровне адреса
  assert.notEqual(draftKeyFor(edit(11)), draftKeyFor(edit(27)));
});

// ── хранилище: указатель, переключатель приватности, черновики по ключам ───────────────────────

/** Хранилище как Map: `readLastPromo`/`draftBriefs` принимают читателя, а не `window`. */
const store = (entries: Record<string, string>): { get: (key: string) => string | null; keys: string[] } => {
  const map = new Map(Object.entries(entries));
  return { get: (key) => map.get(key) ?? null, keys: [...map.keys()] };
};

test('readLastPromo: указывает на записанный сеанс и молчит, когда ключа нет (§3.4)', () => {
  const p = pointer();
  const saved = store({ [LAST_PROMO_KEY]: serializeLastPromo(p) });
  assert.deepEqual(readLastPromo(saved.get), p);
  assert.equal(readLastPromo(store({}).get), null);
  assert.equal(readLastPromo(store({ [LAST_PROMO_KEY]: 'не json' }).get), null);
});

test('переключатель приватности гасит указатель, не удаляя его (§3.4)', () => {
  const saved = store({ [LAST_PROMO_KEY]: serializeLastPromo(pointer()), [REMEMBER_LAST_KEY]: REMEMBER_OFF });
  assert.equal(isRememberOn(saved.get(REMEMBER_LAST_KEY)), false);
  assert.equal(readLastPromo(saved.get), null, 'выключенный указатель не показывает карточку');
  // включённый обратно тот же ключ возвращает то же состояние: переключатель ничего не стирает
  assert.equal(isRememberOn(null), true);
  assert.deepEqual(readLastPromo(store({ [LAST_PROMO_KEY]: serializeLastPromo(pointer()) }).get)?.promo, 11);
});

test('draftBriefs: только свои черновики промоакций, с числом правок и временем (§3.2)', () => {
  const own = draftKeyFor(edit(11));
  const other = draftKeyFor(edit(27));
  const created = draftKeyFor({ promo: null, mode: 'doc', from: null, screen: null, panel: null, tab: null });
  const st = store({
    [own]: JSON.stringify({ doc: { v: 1 }, params: {}, screen: 'terms', savedAt: NOW - 60_000, edits: 12 }),
    [other]: JSON.stringify({ doc: { v: 1 }, params: {}, screen: 'terms', savedAt: NOW, edits: 3 }),
    // черновик create-сессии: объекта базы у него нет, в «Недавних» и в сравнении с базой он не участвует
    [created]: JSON.stringify({ doc: { v: 1 }, params: {}, screen: 'terms', savedAt: NOW, edits: 2 }),
    // без `edits` нечего сказать в строке §6; без `savedAt` не с чем сравнивать запись базы
    'vibe:promo-editor-draft:v3:p12': JSON.stringify({ doc: { v: 1 }, params: {}, screen: 'terms', savedAt: NOW }),
    'vibe:promo-editor-draft:v3:p13': JSON.stringify({ doc: { v: 1 }, params: {}, screen: 'terms', edits: 4 }),
    'vibe:promo-editor-draft:v3:p14': 'битый снимок',
    // общие ключи старых версий и чужие хранилища не имеют номера промоакции
    'vibe:promo-editor-draft:v2': JSON.stringify({ doc: { v: 1 }, params: {}, screen: 'terms', savedAt: NOW, edits: 9 }),
    'vibe:promo-editor:last': serializeLastPromo(pointer()),
    'theme-toggle': 'dark',
  });
  assert.deepEqual(draftBriefs(st.keys, st.get), [{ promo: 11, edits: 12, savedAt: NOW - 60_000 }, { promo: 27, edits: 3, savedAt: NOW }]);
});

test('снимок черновика сохраняет число правок и время: без них §3.2 не проверить', () => {
  const snap: Draft = {
    doc: { head: { name: 'new' } },
    params: {} as PromoParams,
    screen: 'terms',
    savedAt: NOW - 60_000,
    edits: 12,
  };
  const key = draftKeyFor(edit(11));
  const st = store({ [key]: JSON.stringify(snap) });
  assert.deepEqual(parseDraft(st.get(key)), snap);
  assert.deepEqual(draftBriefs([key], st.get), [{ promo: 11, edits: 12, savedAt: NOW - 60_000 }]);
  // черновик в самом деле отличается от базы — на этом различии и держится «правок N» после восстановления
  assert.equal(changedPaths({ head: { name: 'old' } }, snap.doc ?? {}).size, 1);
});

// ── «Недавние», времена и тексты ────────────────────────────────────────────────────────────────
test('recentPromos: сортировка по обновлению, без даты — в конец, потолок 5', () => {
  const items = [
    brief(1, 'без даты', null),
    brief(2, 'позавчера', iso(NOW - 2 * 86_400_000)),
    brief(3, 'вчера', iso(NOW - 86_400_000)),
    brief(4, 'сегодня', iso(NOW)),
    brief(5, 'три дня', iso(NOW - 3 * 86_400_000)),
    brief(6, 'четыре дня', iso(NOW - 4 * 86_400_000)),
  ];
  assert.equal(RECENT_LIMIT, 5);
  assert.deepEqual(recentPromos(items, 11).map((p) => p.id), [4, 3, 2, 5, 6]);
  assert.deepEqual(recentPromos(items, 4).map((p) => p.id), [3, 2, 5, 6, 1]);
  assert.deepEqual(recentPromos(null, null), []);
});

test('pluralRu: формы числительного для «N правок» (§6)', () => {
  const forms = ['правка', 'правки', 'правок'] as const;
  assert.deepEqual([1, 2, 5, 11, 12, 21, 22, 111].map((n) => `${n} ${pluralRu(n, forms)}`), [
    '1 правка',
    '2 правки',
    '5 правок',
    '11 правок',
    '12 правок',
    '21 правка',
    '22 правки',
    '111 правок',
  ]);
});

test('relativeTime: одна строка «3 минуты назад» для карточки (§3.1)', () => {
  assert.equal(relativeTime(NOW - 10_000, NOW), 'только что');
  assert.equal(relativeTime(NOW - 60_000, NOW), '1 минуту назад');
  assert.equal(relativeTime(NOW - 3 * 60_000, NOW), '3 минуты назад');
  assert.equal(relativeTime(NOW - 2 * 3_600_000, NOW), '2 часа назад');
  assert.equal(relativeTime(NOW - 2 * 86_400_000, NOW), '2 дня назад');
  assert.equal(relativeTime(NOW - 5 * 86_400_000, NOW), '5 дней назад');
  // будущее (сдвинутые часы) не показывает «-3 минуты назад»
  assert.equal(relativeTime(NOW + 60_000, NOW), 'только что');
});

test('parseDbTime: форма базы, форма без пояса читается как UTC, мусор — null', () => {
  const utc = Date.UTC(2026, 10, 28, 12, 41, 0);
  assert.equal(parseDbTime('2026-11-28T12:41:00Z'), utc);
  assert.equal(parseDbTime('2026-11-28 12:41:00'), utc);
  assert.equal(parseDbTime('2026-11-28T12:41:00.500Z'), utc);
  assert.equal(parseDbTime('2026-11-28T15:41:00+03:00'), utc);
  assert.equal(parseDbTime(null), null);
  assert.equal(parseDbTime('не дата'), null);
});

test('formatClock: HH:MM локального времени, нечитаемое значение — null', () => {
  assert.match(formatClock(NOW) ?? '', /^\d{2}:\d{2}$/);
  assert.equal(formatClock(null), null);
  assert.equal(formatClock(Number.NaN), null);
});

test('resumeDraftText: строка §6 дословно, второе предложение — только когда известно время базы', () => {
  const saved = Date.UTC(2026, 10, 28, 13, 5, 0);
  const base = Date.UTC(2026, 10, 28, 12, 41, 0);
  const text = resumeDraftText(draft(11, saved, 12), base);
  assert.match(text, /^Есть несохранённый черновик: 12 правок, сохранён локально в \d{2}:\d{2}\./);
  assert.match(text, / В базе документ от \d{2}:\d{2}\.$/);
  // одна правка — своя форма слова (§6 подставляет число в нужную форму)
  assert.match(resumeDraftText(draft(11, saved, 1), base), /^Есть несохранённый черновик: 1 правка,/);
  // время записи базы неизвестно (сервис недоступен) — выдумывать его нельзя
  assert.equal(resumeDraftText(draft(11, saved, 3), null).includes('В базе документ от'), false);
});
