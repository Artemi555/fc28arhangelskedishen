// Списки бомбардиров и ассистентов Кубка Севера и решение о призах за них.
// Статистика кубка живёт в cup.playerStats[команда][игрок] = { g, a } —
// по ряду на каждый клуб, в порядке teamSquad(клуб).

// Строки рейтинга: ненулевая статистика, имя берётся из состава клуба.
function cupChartRows(playerStats, squads) {
  const out = [];
  if (!Array.isArray(playerStats)) return out;
  playerStats.forEach((rows, t) => {
    if (!Array.isArray(rows)) return;
    const squad = (squads && squads[t]) || [];
    rows.forEach((r, i) => {
      if (!r || (!r.g && !r.a)) return;
      out.push({ t, name: squad[i] || '—', g: r.g || 0, a: r.a || 0 });
    });
  });
  return out;
}

// Бомбардиры: больше голов, при равенстве — больше передач, дальше имя.
function cupSortScorers(rows) {
  return rows.slice().sort((a, b) =>
    b.g - a.g || b.a - a.a || String(a.name).localeCompare(String(b.name), 'ru'));
}

// Ассистенты: больше передач, при равенстве — больше голов, дальше имя.
function cupSortAssistants(rows) {
  return rows.slice().sort((a, b) =>
    b.a - a.a || b.g - a.g || String(a.name).localeCompare(String(b.name), 'ru'));
}

// Титул и призовые за списки выдаются нашему клубу, только если первое место
// занял контролируемый игрок (predicate isOurs) и у него есть статистика.
function cupChartAwardsFor(topScorer, topAssist, isOurs, prizes) {
  const keys = [];
  let money = 0;
  if (topScorer && topScorer.g > 0 && isOurs(topScorer)) {
    keys.push('cup-scorer');
    money += (prizes && prizes.scorer) || 0;
  }
  if (topAssist && topAssist.a > 0 && isOurs(topAssist)) {
    keys.push('cup-assistant');
    money += (prizes && prizes.assistant) || 0;
  }
  return { keys, money };
}

// В браузере эти объявления видны инлайн-скрипту как глобальные; в Node — через require.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { cupChartRows, cupSortScorers, cupSortAssistants, cupChartAwardsFor };
}
