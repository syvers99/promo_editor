import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSessionUrl,
  draftKeyFor,
  DRAFT_PREFIX,
  EDITOR_PATH,
  historyModeFor,
  leaveAskText,
  LEAVE_HREF,
  needsLeaveConfirm,
  parseSession,
  sameObject,
  sameSession,
  sessionScreen,
  switchAskText,
  type Session,
} from '../sessionUrl.ts';

const sp = (qs: string) => new URLSearchParams(qs.startsWith('?') ? qs.slice(1) : qs);

/** canonical-сеанс: экран по умолчанию и закрытая панель — `null`, а не строковое значение. */
const S = (over: Partial<Session> = {}): Session => ({
  promo: null,
  mode: 'none',
  from: null,
  screen: null,
  panel: null,
  tab: null,
  ...over,
});

// ── разбор режимов ─────────────────────────────────────────────────────────────────────────────

test('parseSession: пять режимов входа', () => {
  assert.equal(parseSession(sp('')).mode, 'none');
  assert.deepEqual(parseSession(sp('new=blank')), S({ mode: 'blank' }));
  assert.deepEqual(parseSession(sp('new=doc')), S({ mode: 'doc' }));
  assert.deepEqual(parseSession(sp('id=11')), S({ mode: 'edit', promo: 11 }));
  assert.deepEqual(parseSession(sp('template=11')), S({ mode: 'template', from: 11 }));
});

/**
 * `?new=doc` появился вместе с экраном возврата: голый адрес занят им (§3), а пустой документ должен
 * переживать F5. Адрес и ключ черновика нового документа — то, на чём держится этот режим.
 */
test('новый документ живёт на ?new=doc, а не на голом адресе (§3)', () => {
  const doc = S({ mode: 'doc' });
  assert.equal(buildSessionUrl(doc), `${EDITOR_PATH}?new=doc`);
  assert.deepEqual(parseSession(sp('new=doc')), doc);
  assert.equal(draftKeyFor(doc), `${DRAFT_PREFIX}new`);
  assert.notEqual(draftKeyFor(doc), draftKeyFor(S({ mode: 'blank' })), 'у нового документа и конструктора разные черновики');
  // подтверждения и карточка называют режим одними словами (§6)
  assert.equal(
    switchAskText(doc, S({ mode: 'edit', promo: 27 })),
    'Открыть промоакцию #27? Текущие правки нового документа сохранятся в локальный черновик.',
  );
  assert.equal(
    switchAskText(S({ mode: 'blank' }), doc),
    'Открыть новый документ? Текущие правки конструктора «с нуля» сохранятся в локальный черновик.',
  );
});

test('parseSession: приоритет new=blank > id > template (прежний порядок старта)', () => {
  assert.equal(parseSession(sp('new=blank&id=7&template=9')).mode, 'blank');
  assert.deepEqual(parseSession(sp('new=blank&id=7')), S({ mode: 'blank' }));
  assert.deepEqual(parseSession(sp('id=7&template=9')), S({ mode: 'edit', promo: 7 }));
});

test('parseSession: чужие значения new не включают конструктор', () => {
  assert.equal(parseSession(sp('new=1')).mode, 'none');
  assert.equal(parseSession(sp('new=blank2&id=4')).mode, 'edit');
});

// ── мусор игнорируется, а не роняет страницу ───────────────────────────────────────────────────

test('parseSession: числа принимаются только десятицифровые', () => {
  for (const junk of ['abc', '1e9', '-3', '11.5', '', ' 11', '11 ', '+11']) {
    assert.equal(parseSession(sp(`id=${encodeURIComponent(junk)}`)).promo, null, `id=${junk}`);
    assert.equal(parseSession(sp(`id=${encodeURIComponent(junk)}`)).mode, 'none');
  }
  // переполнение safe integer — «такого id нет», а не округлённый номер
  assert.equal(parseSession(sp('id=99999999999999999999')).promo, null);
  assert.equal(parseSession(sp('id=0')).promo, null);
});

test('parseSession: мусор в экране, вкладке и панели читается как «параметра нет»', () => {
  const bad = parseSession(sp('screen=a/b&tab=%D0%BE%D1%82%D0%BA%D1%83%D0%B4%D0%B0&panel=nope'));
  assert.deepEqual(bad, S());
  assert.equal(parseSession(sp(`screen=${'x'.repeat(80)}`)).screen, null);
});

test('parseSession: экран и вкладка читаются, панель — по alias json', () => {
  assert.equal(parseSession(sp('screen=progress&tab=alert')).screen, 'progress');
  assert.equal(parseSession(sp('screen=progress&tab=alert')).tab, 'alert');
  assert.equal(parseSession(sp('screen=__params')).screen, '__params');
  assert.equal(parseSession(sp('panel=json')).panel, 'doc');
  assert.equal(parseSession(sp('panel=schema')).panel, 'schema');
});

test('parseSession: экран по умолчанию нормализуется в null — адрес и состояние сходятся', () => {
  assert.equal(parseSession(sp('id=11&screen=__overview')).screen, null);
  assert.equal(sessionScreen(parseSession(sp('id=11'))), '__overview');
  assert.equal(sessionScreen(parseSession(sp('id=11&screen=progress'))), 'progress');
});

// ── сборка адреса ──────────────────────────────────────────────────────────────────────────────

test('buildSessionUrl: дефолты в адрес не пишутся', () => {
  assert.equal(buildSessionUrl(S()), EDITOR_PATH);
  assert.equal(buildSessionUrl(S({ mode: 'edit', promo: 11 })), '/promo-editor?id=11');
  assert.equal(buildSessionUrl(S({ mode: 'edit', promo: 11, screen: '__overview' })), '/promo-editor?id=11');
  assert.equal(buildSessionUrl(S({ mode: 'blank' })), '/promo-editor?new=blank');
  assert.equal(buildSessionUrl(S({ mode: 'template', from: 11 })), '/promo-editor?template=11');
});

test('buildSessionUrl: примеры из макета §4 собираются дословно', () => {
  assert.equal(buildSessionUrl(S({ mode: 'edit', promo: 11, screen: 'progress' })), '/promo-editor?id=11&screen=progress');
  assert.equal(
    buildSessionUrl(S({ mode: 'edit', promo: 11, screen: 'progress', panel: 'doc' })),
    '/promo-editor?id=11&screen=progress&panel=doc',
  );
  assert.equal(buildSessionUrl(S({ mode: 'edit', promo: 11, screen: 'promotion', tab: 'alert' })), '/promo-editor?id=11&screen=promotion&tab=alert');
});

test('parseSession ↔ buildSessionUrl: корректный сеанс обратим', () => {
  const cases: Session[] = [
    S(),
    S({ mode: 'blank' }),
    S({ mode: 'template', from: 27 }),
    S({ mode: 'edit', promo: 11 }),
    S({ mode: 'edit', promo: 11, screen: 'checkReward' }),
    S({ mode: 'edit', promo: 11, screen: 'progress', panel: 'page' }),
    S({ mode: 'edit', promo: 11, screen: 'promotion', tab: 'view', panel: 'tab' }),
    S({ mode: 'blank', screen: '__save', panel: 'schema', tab: 'x1' }),
  ];
  for (const s of cases) {
    assert.deepEqual(parseSession(new URLSearchParams(buildSessionUrl(s).split('?')[1] ?? '')), s, buildSessionUrl(s));
  }
});

test('sameSession: различает промоакцию, режим, экран, вкладку и панель', () => {
  const base = S({ mode: 'edit', promo: 11, screen: 'progress' });
  assert.equal(sameSession(base, base), true);
  assert.equal(sameSession(base, { ...base, promo: 27 }), false);
  assert.equal(sameSession(base, { ...base, mode: 'template', promo: null, from: 11 }), false);
  assert.equal(sameSession(base, { ...base, screen: 'promotion' }), false);
  assert.equal(sameSession(base, { ...base, tab: 'alert' }), false);
  assert.equal(sameSession(base, { ...base, panel: 'doc' }), false);
});

// ── ключ черновика по сеансу (контракт 3) ──────────────────────────────────────────────────────

test('draftKeyFor: форма ключа по режиму', () => {
  assert.equal(draftKeyFor(S()), `${DRAFT_PREFIX}new`);
  assert.equal(draftKeyFor(S({ mode: 'blank' })), `${DRAFT_PREFIX}blank`);
  assert.equal(draftKeyFor(S({ mode: 'template', from: 11 })), `${DRAFT_PREFIX}tpl-11`);
  assert.equal(draftKeyFor(S({ mode: 'edit', promo: 11 })), `${DRAFT_PREFIX}p11`);
});

test('draftKeyFor: разные промоакции и режимы не делят один ключ', () => {
  const keys = [
    draftKeyFor(S()),
    draftKeyFor(S({ mode: 'blank' })),
    draftKeyFor(S({ mode: 'template', from: 11 })),
    draftKeyFor(S({ mode: 'edit', promo: 11 })),
    draftKeyFor(S({ mode: 'edit', promo: 27 })),
    draftKeyFor(S({ mode: 'template', from: 27 })),
  ];
  assert.equal(new Set(keys).size, keys.length);
  // черновик №11 не поднимется при открытой №27
  assert.notEqual(draftKeyFor(S({ mode: 'edit', promo: 11 })), draftKeyFor(S({ mode: 'edit', promo: 27 })));
});

test('draftKeyFor: шаблон без номера и правка без id — общий ключ нового документа', () => {
  assert.equal(draftKeyFor(S({ mode: 'template', from: null })), `${DRAFT_PREFIX}new`);
  assert.equal(draftKeyFor(S({ mode: 'edit', promo: null })), `${DRAFT_PREFIX}new`);
});

// ── внешний поток навигации: объект против экрана, история, подтверждение (план §Шаг 3) ────────

test('sameObject: экран, вкладка и панель объектом не считаются', () => {
  const at = S({ mode: 'edit', promo: 11 });
  assert.equal(sameObject(at, S({ mode: 'edit', promo: 11, screen: 'progress', tab: 'view', panel: 'doc' })), true);
  // «Назад» между экранами одного объекта не спрашивает подтверждения (§8.3)
  assert.equal(sameSession(at, S({ mode: 'edit', promo: 11, screen: 'progress' })), false);
});

test('sameObject: другой номер, другой режим, другой шаблон — другой объект', () => {
  const at = S({ mode: 'edit', promo: 11 });
  assert.equal(sameObject(at, S({ mode: 'edit', promo: 27 })), false);
  assert.equal(sameObject(at, S({ mode: 'blank' })), false);
  assert.equal(sameObject(at, S()), false);
  assert.equal(sameObject(S({ mode: 'template', from: 11 }), S({ mode: 'template', from: 27 })), false);
});

test('historyModeFor: экран — ступенька истории, смена объекта — замена адреса (§4 + §8.3)', () => {
  const at = S({ mode: 'edit', promo: 11 });
  assert.equal(historyModeFor(at, S({ mode: 'edit', promo: 11, screen: 'progress' })), 'push');
  assert.equal(historyModeFor(at, S({ mode: 'edit', promo: 11, screen: 'progress', panel: 'page' })), 'push');
  assert.equal(historyModeFor(at, S({ mode: 'edit', promo: 27 })), 'replace');
  // сохранение нового документа: `?new=blank` → `?id=27`, в истории фантомного адреса не остаётся
  assert.equal(historyModeFor(S({ mode: 'blank' }), S({ mode: 'edit', promo: 27 })), 'replace');
});

test('switchAskText: дословная форма §6 с именем известной промоакции', () => {
  assert.equal(
    switchAskText(S({ mode: 'edit', promo: 11 }), S({ mode: 'edit', promo: 27 }), { name: 'Лето' }),
    'Открыть промоакцию «Лето» #27? Текущие правки #11 сохранятся в локальный черновик.',
  );
  assert.equal(
    switchAskText(S({ mode: 'edit', promo: 11 }), S({ mode: 'edit', promo: 27 }), { lostEdits: 4 }),
    'Открыть промоакцию #27? Текущие правки #11 сохранятся в локальный черновик. Несохранных правок: 4.',
  );
});

test('switchAskText: оставляемый объект называется по своему ключу черновика', () => {
  assert.equal(
    switchAskText(S({ mode: 'blank' }), S({ mode: 'edit', promo: 27 })),
    'Открыть промоакцию #27? Текущие правки конструктора «с нуля» сохранятся в локальный черновик.',
  );
  assert.equal(
    switchAskText(S({ mode: 'template', from: 11 }), S({ mode: 'blank' })),
    'Открыть конструктор «с нуля»? Текущие правки шаблона #11 сохранятся в локальный черновик.',
  );
  assert.equal(
    switchAskText(S(), S({ mode: 'template', from: 11 })),
    'Открыть новый документ из шаблона #11? Текущие правки нового документа сохранятся в локальный черновик.',
  );
  assert.equal(
    switchAskText(S({ mode: 'blank' }), S()),
    'Вернуться к началу работы? Текущие правки конструктора «с нуля» сохранятся в локальный черновик.',
  );
});

// ── выход из редактора по ссылке (§5, §8.4, шаг 8) ────────────────────────────────────────────

test('выход по ссылке: вопрос называет цель и обещает черновик того же сеанса', () => {
  assert.equal(
    leaveAskText('list', S({ mode: 'edit', promo: 11 })),
    'Открыть список промоакций? Текущие правки #11 сохранятся в локальный черновик.',
  );
  assert.equal(
    leaveAskText('home', S({ mode: 'doc' })),
    'Вернуться на главную? Текущие правки нового документа сохранятся в локальный черновик.',
  );
  assert.equal(
    leaveAskText('list', S({ mode: 'template', from: 11 }), 3),
    'Открыть список промоакций? Текущие правки шаблона #11 сохранятся в локальный черновик. Несохранных правок: 3.',
  );
});

test('адрес цели отделён от текста: ссылка и подтверждение собираются из одного значения (§8.4)', () => {
  assert.deepEqual(LEAVE_HREF, { list: '/promotions', home: '/' });
});

test('подтверждение нужно при правках документа ИЛИ вида; чистый сеанс уходит молча (§5, Д-9)', () => {
  assert.equal(needsLeaveConfirm({ changes: 0, viewAtRisk: false }), false);
  assert.equal(needsLeaveConfirm({ changes: 1, viewAtRisk: false }), true);
  assert.equal(needsLeaveConfirm({ changes: 0, viewAtRisk: true }), true);
});
