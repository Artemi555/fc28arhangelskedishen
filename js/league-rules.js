// Константы сетки лиги и валидатор календаря.
// Вынесено из index.html: чистые функции без DOM/localStorage (tests/league-rules.test.js).
      const DIV_SIZE = 14;
      const LEAGUE_TOURS = DIV_SIZE - 1;
      function leagueScheduleValid(fixtures, ids) {
        if (!Array.isArray(fixtures) || fixtures.length !== LEAGUE_TOURS) return false;
        const expected = new Set(ids);
        return fixtures.every(round => {
          if (!Array.isArray(round) || round.length !== DIV_SIZE / 2) return false;
          const seen = new Set();
          for (const pair of round) {
            if (!Array.isArray(pair) || pair.length !== 2 || pair.some(i => !Number.isInteger(i) || !expected.has(i))) return false;
            if (seen.has(pair[0]) || seen.has(pair[1]) || pair[0] === pair[1]) return false;
            seen.add(pair[0]); seen.add(pair[1]);
          }
          return seen.size === DIV_SIZE;
        });
      }

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { DIV_SIZE, LEAGUE_TOURS, leagueScheduleValid };
}
