// Правила сохранений: чистка имени, нормализация статистики, решение о миграции.
// Вынесено из index.html (tests/save-rules.test.js).
      // Имя и клуб попадают в innerHTML таблиц лиги и кубка, поэтому на входе
      // вырезаем '<', '>' и '"': теги и выход из атрибута становятся невозможны.
      function cleanProfileName(value, max) {
        return String(value === null || value === undefined ? '' : value)
          .replace(/[<>"]/g, '').trim().slice(0, max);
      }
      function careerStatsNormalize(v) {
        const out = {};
        for (const k of ['matches', 'wins', 'draws', 'losses', 'goals', 'assists']) {
          out[k] = v && Number.isFinite(v[k]) ? Math.max(0, Math.round(v[k])) : 0;
        }
        return out;
      }

// Чистое решение миграции «незапущенная карьера в Д2 → Д3» (см. migrateUnstartedD2CareerToD3).
// Вынесено из index.html и покрыто tests/save-rules.test.js.
function shouldMigrateUnstartedD2Career(input) {
  const season = input && input.season;
  const div = input && input.div;
  const careerStats = input && input.careerStats;
  const savedLeague = input && input.savedLeague;
  const noCareerMatches = !careerStats || Number(careerStats.matches) === 0;
  const noLeagueMatches = !savedLeague || (savedLeague.div === 2 && Number(savedLeague.round) === 0 &&
    (!Array.isArray(savedLeague.table) || !savedLeague.table[0] || Number(savedLeague.table[0].p) === 0));
  return season === 28 && div === 2 && noCareerMatches && noLeagueMatches;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { cleanProfileName, careerStatsNormalize, shouldMigrateUnstartedD2Career };
}
