// Тесты правил сохранений: js/save-rules.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  cleanProfileName,
  careerStatsNormalize,
  shouldMigrateUnstartedD2Career,
} = require('../js/save-rules.js');

test('cleanProfileName вырезает <, > и " (защита innerHTML и атрибутов)', () => {
  const dirty = 'x" onmouseover="alert(1)" <b>злой</b>';
  const clean = cleanProfileName(dirty, 40);
  assert.ok(!/[<>"]/.test(clean), `остались опасные символы: ${clean}`);
  assert.ok(clean.includes('onmouseover'), 'обычные буквы сохраняются');
  assert.ok(clean.includes('злой'), 'кириллица сохраняется');
});

test('cleanProfileName: обрезка, пробелы и лимиты', () => {
  assert.equal(cleanProfileName('  Вова  ', 18), 'Вова');
  assert.equal(cleanProfileName('А'.repeat(50), 18).length, 18);
  assert.equal(cleanProfileName('А'.repeat(50), 20).length, 20);
  assert.equal(cleanProfileName(null, 18), '');
  assert.equal(cleanProfileName(undefined, 18), '');
  // пробелы внутри названия клуба должны сохраняться («Краб Тим»)
  assert.equal(cleanProfileName('«Краб Тим»', 20), '«Краб Тим»');
});

test('careerStatsNormalize: нули, мусор и отрицательные значения', () => {
  assert.deepEqual(careerStatsNormalize(null), {
    matches: 0, wins: 0, draws: 0, losses: 0, goals: 0, assists: 0,
  });
  assert.deepEqual(careerStatsNormalize({ matches: -5, wins: 'x', draws: 3.6 }), {
    matches: 0, wins: 0, draws: 4, losses: 0, goals: 0, assists: 0,
  });
  assert.deepEqual(
    Object.keys(careerStatsNormalize({ matches: 1, hack: 2 })).sort(),
    ['assists', 'draws', 'goals', 'losses', 'matches', 'wins'],
    'посторонние ключи не копируются'
  );
});

const fresh = { season: 28, div: 2, careerStats: null, savedLeague: null };

test('миграция Д2→Д3: незапущенная карьера без сейва — мигрируем', () => {
  assert.equal(shouldMigrateUnstartedD2Career(fresh), true);
  assert.equal(shouldMigrateUnstartedD2Career({ ...fresh, careerStats: { matches: 0 } }), true);
  assert.equal(shouldMigrateUnstartedD2Career({ ...fresh, careerStats: { matches: '0' } }), true);
});

test('миграция Д2→Д3: сыгранная карьера не трогается', () => {
  assert.equal(shouldMigrateUnstartedD2Career({ ...fresh, careerStats: { matches: 1 } }), false);
});

test('миграция Д2→Д3: только сезон 28 и только Д2', () => {
  assert.equal(shouldMigrateUnstartedD2Career({ ...fresh, season: 27 }), false);
  assert.equal(shouldMigrateUnstartedD2Career({ ...fresh, div: 3 }), false);
  assert.equal(shouldMigrateUnstartedD2Career({ ...fresh, div: 1 }), false);
});

test('миграция Д2→Д3: сыгранная сетка лигy останавливает', () => {
  assert.equal(
    shouldMigrateUnstartedD2Career({ ...fresh, savedLeague: { div: 2, round: 1, table: [{ p: 0 }] } }),
    false
  );
  assert.equal(
    shouldMigrateUnstartedD2Career({ ...fresh, savedLeague: { div: 2, round: 0, table: [{ p: 3 }] } }),
    false
  );
  assert.equal(
    shouldMigrateUnstartedD2Career({ ...fresh, savedLeague: { div: 2, round: '0', table: [{ p: 1 }] } }),
    false
  );
});

test('миграция Д2→Д3: пустая или битая сетка не блокирует', () => {
  assert.equal(
    shouldMigrateUnstartedD2Career({ ...fresh, savedLeague: { div: 2, round: 0, table: [] } }),
    true
  );
  assert.equal(
    shouldMigrateUnstartedD2Career({ ...fresh, savedLeague: { div: 2, round: 0 } }),
    true,
    'отсутствующая таблица = несыгранная'
  );
});

test('миграция Д2→Д3: чужой дивизион в сейве не трогаем', () => {
  assert.equal(
    shouldMigrateUnstartedD2Career({ ...fresh, savedLeague: { div: 3, round: 0, table: [] } }),
    false
  );
});

test('миграция Д2→Д3: особенность — пустой объект статистики без matches не мигрирует', () => {
  // Число(undefined) = NaN, NaN === 0 ложно — поведение исходного кода сохранено.
  assert.equal(shouldMigrateUnstartedD2Career({ ...fresh, careerStats: {} }), false);
});
