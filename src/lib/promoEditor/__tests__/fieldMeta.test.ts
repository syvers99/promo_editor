import test from 'node:test';
import assert from 'node:assert/strict';
import { metaKey, nameTexts, screenList } from '../fieldMeta.ts';
import type { JsonObject } from '../types.ts';

test('screenList: «сборный» экран собирает промо-ключи, остальные — отдельные экраны', () => {
  const doc: JsonObject = { name: 'a', limits: {}, startedVersion: { android: 1 }, siWebEnabled: true, defaultSettings: {} };
  const list = screenList(doc);
  assert.deepEqual(list.map((s) => s.id), ['name', 'defaultSettings']);
  assert.deepEqual(list[0].keys, ['name', 'limits', 'startedVersion', 'siWebEnabled']);
  assert.ok(list[0].group && !list[1].group);
});

test('screenList: свои ключи (вне словаря) собираются на «сборный» экран в порядке документа', () => {
  const doc: JsonObject = { name: 'a', sale_code: 'x', limits: {}, myFlag: true, defaultSettings: {} };
  const list = screenList(doc);
  assert.deepEqual(list.map((s) => s.id), ['name', 'defaultSettings']);
  assert.deepEqual(list[0].keys, ['name', 'sale_code', 'limits', 'myFlag']);
});

test('screenList: свой ключ раньше промо-ключей — экран встает на его место и получает его id', () => {
  const doc: JsonObject = { sale_code: 'x', name: 'a', limits: {} };
  const list = screenList(doc);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'sale_code');
  assert.deepEqual(list[0].keys, ['sale_code', 'name', 'limits']);
});

test('screenList: документ без промо-ключей — все свои ключи на «сборном» экране', () => {
  const doc: JsonObject = { sale_code: 'x', myFlag: false };
  const list = screenList(doc);
  assert.equal(list.length, 1);
  assert.ok(list[0].group);
  assert.deepEqual(list[0].keys, ['sale_code', 'myFlag']);
  assert.equal(list[0].label, 'Название акции');
});

test('screenList: своё название блока по первому ключу группы', () => {
  const doc: JsonObject = { name: 'a', sale_code: 'x' };
  const list = screenList(doc, { name: 'Наша акция' });
  assert.equal(list[0].label, 'Наша акция');
});

test('screenList: blank — каждый ключ свой экран, промо-эвристики молчат', () => {
  const doc: JsonObject = { sale_code: 'x', name: 'a' };
  const list = screenList(doc, {}, true);
  assert.deepEqual(list.map((s) => s.id), ['sale_code', 'name']);
  assert.ok(list.every((s) => !s.group));
});

test('metaKey: ключу-пути макета сопоставляет имя из плоского словаря', () => {
  assert.equal(metaKey('checkReward'), 'checkReward');
  assert.equal(metaKey('checkReward.secondDescription'), 'secondDescription');
});

test('nameTexts: исходные тексты вложенного узла — по имени из последнего сегмента пути', () => {
  assert.deepEqual(nameTexts('startedVersion.android'), {
    label: 'Android',
    hint: 'Минимальная версия приложения для Android',
  });
});
