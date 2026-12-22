import test from 'node:test';
import assert from 'node:assert/strict';
import { DOC_REASON_MAX, computeDocChip, objectIdentity, shortReason, type ObjectIdentityInput } from '../objectCard.ts';

/** Сеанс правки №11 — точка отсчёта большинства проверок §2.2. */
const edit = (over: Partial<ObjectIdentityInput> = {}): ObjectIdentityInput => ({
  mode: 'edit',
  id: 11,
  name: 'За инвестиции от 1 000 ₽',
  ...over,
});

test('карточка объекта: четыре режима таблицы §2.2 дословно по §6', () => {
  assert.deepEqual(
    objectIdentity(edit()),
    {
      kind: 'edit',
      title: 'За инвестиции от 1 000 ₽',
      subtitle: 'правка записи базы',
      chip: '#11',
      modeText: 'правка записи базы',
      namePending: false,
      accent: false,
      idLabel: '#11',
      aria: 'Промоакция «За инвестиции от 1 000 ₽», #11, правка записи базы. Сведения о сеансе',
    },
  );

  const fresh = objectIdentity({ mode: 'create', id: null });
  assert.equal(fresh.title, 'Новый документ');
  assert.equal(fresh.subtitle, 'черновик · только этот браузер');
  assert.equal(fresh.chip, 'новый');
  assert.equal(fresh.modeText, 'новый документ · черновик');
  assert.equal(fresh.accent, false);

  const tpl = objectIdentity({ mode: 'create', id: null, from: 11 });
  assert.equal(tpl.title, 'Документ из шаблона');
  assert.equal(tpl.subtitle, 'основа #11 · в базе ещё нет');
  assert.equal(tpl.chip, 'шаблон #11');
  assert.equal(tpl.modeText, 'документ из шаблона #11');

  const temp = objectIdentity({ mode: 'create', id: null, tempFrom: 11 });
  assert.equal(temp.title, 'Временный документ');
  assert.equal(temp.subtitle, 'из базы #11 · не будет записано');
  assert.equal(temp.modeText, 'временный документ · из базы #11');
  // янтарная левая полоса — единственный акцент таблицы §2.2
  assert.equal(temp.accent, true);
});

test('конструктор «с нуля» — тот же режим, что новый документ (§6 отдельных ярлыков не имеет)', () => {
  const blank = objectIdentity({ mode: 'create', id: null, blank: true });
  assert.equal(blank.kind, 'new');
  assert.equal(blank.subtitle, 'черновик · только этот браузер');
  assert.equal(blank.chip, 'новый');
});

test('привязка к записи сильнее намерения: после «Сохранить как…» это правка, а не шаблон', () => {
  // «saved» ставит mode:'edit' и id, `from` остаётся — режим обязан смениться первым же кадром
  assert.equal(objectIdentity({ mode: 'edit', id: 12, name: 'Лето', from: 11 }).kind, 'edit');
  assert.equal(objectIdentity({ mode: 'edit', id: 12, name: 'Лето', from: 11 }).subtitle, 'правка записи базы');
  // а без id тот же сеанс остаётся документом из шаблона
  assert.equal(objectIdentity({ mode: 'create', id: null, from: 11 }).kind, 'template');
});

test('строка 1 — имя объекта, а не правка в документе (§2.2)', () => {
  // оператор правит `head.name` в несохранённом документе: название объекта не меняется, появляется точка
  const renamed = objectIdentity(edit({ nameDirty: true, name: 'За инвестиции от 1 000 ₽' }));
  assert.equal(renamed.title, 'За инвестиции от 1 000 ₽');
  assert.equal(renamed.namePending, true);
  // у нового документа точки нет: неотличимого «правок нет» здесь не бывает
  assert.equal(objectIdentity({ mode: 'create', id: null, nameDirty: true }).namePending, true);
  // имени ещё нет (запись открыта первой строкой без загрузки) — объект называется номером
  assert.equal(objectIdentity(edit({ name: '   ' })).title, 'Промоакция #11');
  assert.equal(objectIdentity(edit({ name: null })).aria, 'Промоакция #11, правка записи базы. Сведения о сеансе');
});

test('#id написан ровно в одном месте экрана: у create-режимов идентификатора нет вовсе (§2.1)', () => {
  for (const input of [
    { mode: 'create', id: null },
    { mode: 'create', id: null, from: 11 },
    { mode: 'create', id: null, tempFrom: 11 },
  ] as ObjectIdentityInput[]) {
    const o = objectIdentity(input);
    assert.equal(o.idLabel, '', `${o.kind}: строка «Идентификатор» пустая`);
    assert.ok(!o.aria.includes(', #'), `${o.kind}: в aria номера нашей записи нет`);
  }
  // номер источника при этом называется — оператор должен видеть, откуда взят документ
  assert.match(objectIdentity({ mode: 'create', id: null, from: 11 }).aria, /#11/);
});

test('пилюля документа: четыре состояния §2.4 и полный текст в aria', () => {
  assert.deepEqual(computeDocChip({ changes: 0 }), { kind: 'clean', text: 'документ сохранён', full: 'документ сохранён', count: 0 });
  assert.deepEqual(computeDocChip({ changes: 3 }), { kind: 'dirty', text: 'документ · 3 правки', full: 'документ · 3 правки', count: 3 });
  assert.equal(computeDocChip({ changes: 1 }).text, 'документ · 1 правка');
  assert.equal(computeDocChip({ changes: 11 }).text, 'документ · 11 правок');
  assert.deepEqual(computeDocChip({ changes: 2, saving: true }), { kind: 'saving', text: 'сохраняем…', full: 'сохраняем…', count: 2 });
  // правки во время записи никуда не деваются — счётчик остаётся
  assert.equal(computeDocChip({ changes: 0, saving: true }).kind, 'saving');
  // отказ важнее всего остального: он не гаснет молча, пока состояние не изменится
  const failed = computeDocChip({ changes: 2, saving: false, error: 'Сервер отклонил запрос: название раздела длиннее 60 символов.' });
  assert.equal(failed.kind, 'error');
  assert.match(failed.full, /название раздела длиннее 60 символов\.$/);
  assert.ok(failed.text.startsWith('не сохранено: '));
  // пустая причина не превращается в «не сохранено: »
  assert.equal(computeDocChip({ changes: 1, error: '   ' }).kind, 'dirty');
});

test('shortReason: причина в пилюле — первое предложение не длиннее 40 символов (§2.4)', () => {
  assert.equal(DOC_REASON_MAX, 40);
  // первое предложение берётся целиком, если оно короткое
  assert.equal(shortReason('Промоакция сохранена. Вид не сохранён — сервер отклонил запрос: название раздела длиннее 60 символов.'), 'Промоакция сохранена.');
  assert.equal(shortReason('Нет соединения с сервером'), 'Нет соединения с сервером');
  assert.equal(shortReason('Название раздела длиннее 60 символов; ключ должен быть уникальным'), 'Название раздела длиннее 60 символов.');

  const long = 'Сервер отклонил сохранение настроек вида, потому что payload превысил разрешённый размер';
  const short = shortReason(long);
  assert.ok(short.length <= DOC_REASON_MAX, `длина ${short.length}`);
  assert.ok(short.endsWith('…'));
  // обрезка идёт по границе слова: пилюля не может кончаться оборванным слогом
  assert.ok(!/[\w-]$/.test(short.slice(0, -1)) || short.slice(0, -1).endsWith(' '));
  assert.ok(long.startsWith(short.slice(0, -1).trim()));
});
