// Тесты валидатора сетки лиги: js/league-rules.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { DIV_SIZE, LEAGUE_TOURS, leagueScheduleValid } = require('../js/league-rules.js');

// Круговой метод: каждая пара команд играет ровно один раз за сезон.
function makeSchedule(ids) {
  const arr = ids.slice();
  const rounds = [];
  for (let r = 0; r < arr.length - 1; r++) {
    const round = [];
    for (let i = 0; i < arr.length / 2; i++) {
      const a = arr[i];
      const b = arr[arr.length - 1 - i];
      round.push(r % 2 ? [b, a] : [a, b]);
    }
    rounds.push(round);
    arr.splice(1, 0, arr.pop());
  }
  return rounds;
}

// Произвольные id — валидатор не зависит от конкретных команд.
const ids = Array.from({ length: DIV_SIZE }, (_, i) => i + 100);
const valid = makeSchedule(ids);

function clone(schedule) {
  return schedule.map(round => round.map(pair => pair.slice()));
}

test('константы сетки согласованы', () => {
  assert.equal(DIV_SIZE, 14);
  assert.equal(LEAGUE_TOURS, DIV_SIZE - 1);
  assert.equal(valid.length, LEAGUE_TOURS);
});

test('валидная круговая сетка проходит проверку', () => {
  assert.equal(leagueScheduleValid(valid, ids), true);
});

test('отклоняет неполное число туров', () => {
  assert.equal(leagueScheduleValid(valid.slice(0, -1), ids), false);
  assert.equal(leagueScheduleValid(valid.concat([valid[0]]), ids), false);
});

test('отклоняет повторную игру в одном туре', () => {
  const bad = clone(valid);
  bad[0][1] = bad[0][0].slice(); // первая пара сыграла дважды
  assert.equal(leagueScheduleValid(bad, ids), false);
});

test('отклоняет неизвестные id команд', () => {
  const bad = clone(valid);
  bad[3][2][1] = 9999;
  assert.equal(leagueScheduleValid(bad, ids), false);
});

test('отклоняет игру команды самой с собой', () => {
  const bad = clone(valid);
  bad[5][4] = [bad[5][4][0], bad[5][4][0]];
  assert.equal(leagueScheduleValid(bad, ids), false);
});

test('отклоняет мусор вместо сетки', () => {
  assert.equal(leagueScheduleValid(null, ids), false);
  assert.equal(leagueScheduleValid('nope', ids), false);
  assert.equal(leagueScheduleValid([[[1]]], ids), false);
  assert.equal(leagueScheduleValid(valid.map(r => r.slice(0, DIV_SIZE / 2 - 1)), ids), false);
});
