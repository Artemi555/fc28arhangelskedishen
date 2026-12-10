// Тесты кубковых списков и призов: js/cup-charts.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  cupChartRows,
  cupSortScorers,
  cupSortAssistants,
  cupChartAwardsFor
} = require('../js/cup-charts.js');

const SQUADS = [
  ['Игрок А', 'Игрок Б'],
  ['Игрок В'],
  ['Игрок Г', 'Игрок Д', 'Игрок Е']
];

const STATS = [
  [{ g: 3, a: 1 }, { g: 0, a: 0 }],
  [{ g: 2, a: 4 }],
  [{ g: 3, a: 1 }, { g: 0, a: 5 }, { g: 0, a: 0 }]
];

test('cupChartRows: только ненулевая статистика, имена из составов', () => {
  const rows = cupChartRows(STATS, SQUADS);
  assert.equal(rows.length, 4);
  const first = rows[0];
  assert.deepEqual(first, { t: 0, name: 'Игрок А', g: 3, a: 1 });
  assert.ok(rows.some(r => r.t === 2 && r.name === 'Игрок Д' && r.a === 5));
  // Пустая или отсутствующая статистика не даёт строк.
  assert.deepEqual(cupChartRows(null, SQUADS), []);
  assert.deepEqual(cupChartRows([[{ g: 0, a: 0 }]], [['Пустой']]), []);
});

test('cupSortScorers: голы, затем передачи, затем имя', () => {
  const rows = cupSortScorers(cupChartRows(STATS, SQUADS));
  assert.deepEqual(rows.map(r => r.name),
    ['Игрок А', 'Игрок Г', 'Игрок В', 'Игрок Д']);
  // Ровные голы и передачи — решающее имя (русская локаль).
  const tie = cupSortScorers([
    { t: 1, name: 'Бета', g: 2, a: 0 },
    { t: 0, name: 'Альфа', g: 2, a: 0 }
  ]);
  assert.deepEqual(tie.map(r => r.name), ['Альфа', 'Бета']);
});

test('cupSortAssistants: передачи, затем голы, затем имя', () => {
  const rows = cupSortAssistants(cupChartRows(STATS, SQUADS));
  assert.deepEqual(rows.map(r => r.name),
    ['Игрок Д', 'Игрок В', 'Игрок А', 'Игрок Г']);
  const tie = cupSortAssistants([
    { t: 1, name: 'Бета', g: 0, a: 3 },
    { t: 0, name: 'Альфа', g: 5, a: 3 }
  ]);
  assert.deepEqual(tie.map(r => r.name), ['Альфа', 'Бета']);
});

test('cupChartAwardsFor: приз и титул только нашему игроку на первом месте', () => {
  const prizes = { scorer: 25000, assistant: 18000 };
  const ours = r => r.t === 0;
  const topG = { t: 0, name: 'Игрок А', g: 5, a: 0 };
  const topA = { t: 2, name: 'Игрок В', g: 0, a: 7 };

  const both = cupChartAwardsFor(topG, topA, ours, prizes);
  assert.deepEqual(both.keys, ['cup-scorer']);
  assert.equal(both.money, 25000);

  const bothA = cupChartAwardsFor(topG, Object.assign({}, topA, { t: 0 }), ours, prizes);
  assert.deepEqual(bothA.keys, ['cup-scorer', 'cup-assistant']);
  assert.equal(bothA.money, 43000);

  // Чужой клуб на вершине — ни титула, ни призовых.
  const foreign = cupChartAwardsFor(Object.assign({}, topG, { t: 1 }), topA, ours, prizes);
  assert.deepEqual(foreign.keys, []);
  assert.equal(foreign.money, 0);

  // Нулевая статистика не даёт наград даже своему.
  const empty = cupChartAwardsFor({ t: 0, name: 'Игрок А', g: 0, a: 0 }, null, ours, prizes);
  assert.deepEqual(empty.keys, []);
  assert.equal(empty.money, 0);
});
