// Уровни сложности ИИ и лестница карьеры.
// Вынесено из index.html, чтобы логику можно было тестировать в Node (см. tests/levels.test.js).
// Лестница: Д3 — база; Д2 — одно ужесточение; Д1 — компаунд (два шага ужесточения);
// прочие режимы (товарищеские, витрины, div 0) — базовая сложность.
      const LEVELS = {
        equal:   { name: 'Равный', speed: 162, pressure: .38, reaction: .20, gk: .22, gkError: 62, adapt: 0,
          tackleWindup: .32, tackleCooldown: 1.30, tackleSpeed: 600, tackleRange: 152, tackleRecover: .62, tackleGap: .28,
          tackleTrack: .18, tackleLead: .05, tackleSlide: .44, gkRush: 205, gkMinX: 974, gkRushReact: .30,
          aiThink: .15, contain: 72, laneRead: .70, pressSpeed: 1.07, laneSpeed: .97,
          interceptReach: 8, pressDelay: .22, tackleCommit: .78,
          gkSetback: 24, gkSetSpeed: 3.9, gkShotReach: 27, gkShotSpeed: 7.8 },
        strong:  { name: 'Сильный', speed: 174, pressure: .30, reaction: .14, gk: .185, gkError: 58, adapt: 1,
          tackleWindup: .25, tackleCooldown: 1.05, tackleSpeed: 660, tackleRange: 166, tackleRecover: .52, tackleGap: .20,
          tackleTrack: .11, tackleLead: .05, tackleSlide: .46, gkRush: 232, gkMinX: 962, gkRushReact: .22,
          aiThink: .12, contain: 66, laneRead: .78, pressSpeed: 1.10, laneSpeed: 1.02,
          interceptReach: 10, pressDelay: .16, tackleCommit: .84,
          gkSetback: 36, gkSetSpeed: 4.3, gkShotReach: 28, gkShotSpeed: 8.2 },
        favorite:{ name: 'Фаворит', speed: 192, pressure: .24, reaction: .08, gk: .12, gkError: 55, adapt: 2,
          tackleWindup: .19, tackleCooldown: .82, tackleSpeed: 720, tackleRange: 180, tackleRecover: .42, tackleGap: .12,
          tackleTrack: .05, tackleLead: .05, tackleSlide: .48, gkRush: 260, gkMinX: 950, gkRushReact: .15,
          aiThink: .08, contain: 58, laneRead: .88, pressSpeed: 1.15, laneSpeed: 1.10,
          interceptReach: 12, pressDelay: .08, tackleCommit: .90,
          gkSetback: 50, gkSetSpeed: 4.9, gkShotReach: 29, gkShotSpeed: 8.6 }
      };

function careerHardenLevel(base) {
  return Object.assign({}, base, {
          speed: base.speed * 1.045, pressure: base.pressure * .90, reaction: base.reaction * 1.10,
          laneRead: Math.min(.98, base.laneRead * 1.10), pressSpeed: base.pressSpeed * 1.04,
          laneSpeed: base.laneSpeed * 1.04, aiThink: Math.max(.04, base.aiThink * .88),
          tackleWindup: Math.max(.12, base.tackleWindup - .035), tackleCooldown: base.tackleCooldown * .92,
          tackleSpeed: base.tackleSpeed * 1.05, tackleRange: base.tackleRange * 1.04,
          tackleRecover: base.tackleRecover * .93, tackleGap: base.tackleGap * .92,
          tackleTrack: Math.min(.95, base.tackleTrack * 1.12),
          interceptReach: Math.max(5, base.interceptReach * 1.08),
          pressDelay: Math.max(.025, base.pressDelay * .88), gk: Math.max(.04, base.gk * .90),
          gkError: base.gkError * .90, gkRush: base.gkRush * 1.04, gkMinX: base.gkMinX - 5,
          gkRushReact: Math.max(.08, base.gkRushReact * .90), gkSetback: base.gkSetback * 1.08,
          gkSetSpeed: base.gkSetSpeed * 1.05, gkShotSpeed: base.gkShotSpeed * 1.05,
          gkShotReach: base.gkShotReach * 1.05
  });
}

function careerMatchLevel(key, division) {
  const base = LEVELS[key] || LEVELS.equal;
  if (division === 3) return Object.assign({}, base);
  if (division === 2) return careerHardenLevel(base);
  if (division === 1) return careerHardenLevel(careerHardenLevel(base));
  return base;
}

// В браузере эти объявления видны инлайн-скрипту как глобальные; в Node — через require.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { LEVELS, careerHardenLevel, careerMatchLevel };
}
