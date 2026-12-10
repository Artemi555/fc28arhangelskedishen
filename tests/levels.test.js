// Тесты лестницы сложности: js/levels.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { LEVELS, careerHardenLevel, careerMatchLevel } = require('../js/levels.js');

test('LEVELS: три уровня с одинаковым набором параметров', () => {
  assert.deepEqual(Object.keys(LEVELS).sort(), ['equal', 'favorite', 'strong']);
  const keys = Object.keys(LEVELS.equal).sort();
  for (const name of ['strong', 'favorite']) {
    assert.deepEqual(Object.keys(LEVELS[name]).sort(), keys, name);
  }
  assert.ok(Number.isFinite(LEVELS.equal.speed) && LEVELS.equal.speed > 0);
});

test('Д3 — базовая сложность, возвращается копия (LEVELS не мутирует)', () => {
  const d3 = careerMatchLevel('equal', 3);
  assert.deepEqual(d3, LEVELS.equal);
  assert.notEqual(d3, LEVELS.equal);
});

test('Д2 строже Д3 по ключевым параметрам ИИ', () => {
  const d3 = careerMatchLevel('equal', 3);
  const d2 = careerMatchLevel('equal', 2);
  assert.ok(d2.speed > d3.speed, 'скорость выше');
  // reaction — множитель упреждения в прессинге (index.html: anticipation = reaction * 1.25)
  assert.ok(Math.abs(d2.reaction - d3.reaction * 1.1) < 1e-12, 'reaction ×1.1');
  assert.ok(d2.aiThink < d3.aiThink, 'ИИ думает чаще');
  assert.ok(d2.tackleWindup < d3.tackleWindup, 'отбор быстрее');
  assert.ok(d2.gk < d3.gk, 'вратарь ошибается реже');
  assert.deepEqual(d2, careerHardenLevel(LEVELS.equal), 'Д2 = один шаг ужесточения');
});

test('Д1 — компаунд: два шага ужесточения от базы', () => {
  const base = LEVELS.equal;
  const d1 = careerMatchLevel('equal', 1);
  const d2 = careerMatchLevel('equal', 2);
  assert.ok(Math.abs(d1.speed - base.speed * 1.045 * 1.045) < 1e-9, 'скорость ×1.045²');
  assert.ok(Math.abs(d1.reaction - base.reaction * 1.1 * 1.1) < 1e-9, 'реакция ×1.1²');
  assert.ok(d1.speed > d2.speed, 'Д1 строже Д2 по скорости');
  assert.ok(d1.reaction > d2.reaction, 'reaction Д1 = base ×1.1² > Д2');
  assert.deepEqual(d1, careerHardenLevel(careerHardenLevel(base)));
});

test('Компаунд Д1 не нарушает ограничения (клампы)', () => {
  for (const key of ['equal', 'strong', 'favorite']) {
    const d1 = careerMatchLevel(key, 1);
    assert.ok(d1.laneRead <= 0.98, `${key}: laneRead`);
    assert.ok(d1.aiThink >= 0.04, `${key}: aiThink`);
    assert.ok(d1.tackleWindup >= 0.12, `${key}: tackleWindup`);
    assert.ok(d1.pressDelay >= 0.025, `${key}: pressDelay`);
    assert.ok(d1.gk >= 0.04, `${key}: gk`);
    assert.ok(Number.isFinite(d1.speed) && d1.speed > 0, `${key}: speed`);
    assert.ok(Number.isFinite(d1.gkShotReach), `${key}: gkShotReach`);
  }
});

test('Неизвестный уровень и нежурнейный режим (div 0) → база', () => {
  assert.equal(careerMatchLevel('nope', 0), LEVELS.equal);
  assert.deepEqual(careerMatchLevel('strong', 0), LEVELS.strong);
  assert.equal(careerMatchLevel('favorite', undefined), LEVELS.favorite);
});
