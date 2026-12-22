import test from 'node:test';
import assert from 'node:assert/strict';
import { issueChipLabel, issuesForScreen, screenStats } from '../screenStats.ts';
import type { JsonObject, ScreenDef } from '../types.ts';

const screen: ScreenDef = { id: 'bonus', label: 'Бонус', keys: ['bonus'], group: false };
const group: ScreenDef = { id: 'g', label: 'Группа', keys: ['a', 'b'], group: true };

test('issuesForScreen оставляет только замечания своего экрана', () => {
  const issues = [
    { path: ['bonus', 'isin'], text: 'x' },
    { path: ['other', 'isin'], text: 'y' },
    { path: ['bonus[0]', 'v'], text: 'z' },
  ];
  assert.equal(issuesForScreen(issues, screen).length, 2);
});

test('issuesForScreen для сборного экрана учитывает все ключи', () => {
  const issues = [
    { path: ['a'], text: '1' },
    { path: ['b', 'c'], text: '2' },
    { path: ['c'], text: '3' },
  ];
  assert.equal(issuesForScreen(issues, group).length, 2);
});

test('screenStats считает узлы экрана и не мутирует документ', () => {
  const doc: JsonObject = { bonus: { a: 1, b: { c: 2 } }, other: { z: 1 } };
  const before = JSON.stringify(doc);
  const s = screenStats(doc, screen, []);
  // bonus, bonus.a, bonus.b, bonus.b.c — корень экрана тоже узел; `other` не считается
  assert.equal(s.nodes, 4);
  assert.equal(s.issues.length, 0);
  assert.equal(JSON.stringify(doc), before);
});

test('screenStats: пустой экран — ноль узлов', () => {
  assert.equal(screenStats({}, screen, []).nodes, 0);
});

test('issueChipLabel берёт последний строковый сегмент', () => {
  assert.equal(issueChipLabel(['bonus', 'isin']), 'isin');
  assert.equal(issueChipLabel(['bonus', 'items', 2]), 'items');
});
