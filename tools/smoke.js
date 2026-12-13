// Смоук-тесты игровых моментов через jsdom: грузим страницу как браузер
// (только скрипты — картинки и стили не нужны) и дёргаем реальные функции игры.
// Запуск: node tools/smoke.js [baseUrl]
const { JSDOM, VirtualConsole, requestInterceptor } = require('jsdom');

const BASE = process.argv[2] || 'http://127.0.0.1:3001/';
const PROFILE_KEY = 'fc28-profile-v1';

// Тесту нужны только HTML и скрипты: картинки и стили отдаём пустыми.
const scriptsOnly = requestInterceptor(request => {
  const url = request.url;
  if (/\.js(\?|$)/.test(url)) return undefined;
  if (url === BASE || /\.html?(\?|$)/.test(url)) return undefined;
  return new Response('', { headers: { 'Content-Type': 'text/plain' } });
});

function makeCtxStub(canvas) {
  const store = {};
  return new Proxy(store, {
    get(t, key) {
      if (key === 'canvas') return canvas;
      if (key === 'measureText') return () => ({ width: 0 });
      if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 });
      if (key === 'createImageData') return () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 });
      if (key in t) return t[key];
      // Градиенты и прочие «фабрики» объектов: возвращаем объект с addColorStop.
      return () => ({ addColorStop() {} });
    },
    set(t, key, value) { t[key] = value; return true; }
  });
}

async function main() {
  const pageErrors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', err => {
    const msg = String(err && err.message || err);
    if (/Could not load|Not implemented/.test(msg)) return;
    pageErrors.push('jsdomError: ' + msg);
  });
  vc.on('error', (...args) => pageErrors.push('console.error: ' + args.join(' ')));

  const dom = await JSDOM.fromURL(BASE, {
    resources: { interceptors: [scriptsOnly] },
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      window.addEventListener('error', e => pageErrors.push('window.error: ' + (e.message || e.error)));
      window.addEventListener('unhandledrejection', e =>
        pageErrors.push('unhandledrejection: ' + (e.reason && e.reason.message || e.reason)));
      const proto = window.HTMLCanvasElement.prototype;
      proto.getContext = function () { return makeCtxStub(this); };
      proto.toDataURL = () => 'data:image/png;base64,';
      proto.requestPointerLock = function () {};
      window.HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
      window.HTMLMediaElement.prototype.pause = function () {};
      window.HTMLMediaElement.prototype.load = function () {};
      window.Element.prototype.setPointerCapture = function () {};
      window.Element.prototype.releasePointerCapture = function () {};
      window.Element.prototype.requestPointerLock = function () {};
      window.scrollTo = () => {};
    }
  });

  const win = dom.window;
  await new Promise(resolve => {
    if (win.document.readyState === 'complete') resolve();
    else win.addEventListener('load', resolve);
  });
  await new Promise(r => setTimeout(r, 150));

  const results = [];
  const evalIn = code => {
    if (typeof win.__fc28Test !== 'function') throw new Error('нет хука __fc28Test');
    return win.__fc28Test(code);
  };
  const check = (name, fn) => {
    try {
      const detail = fn();
      results.push({ name, ok: true, detail: detail || '' });
    } catch (err) {
      results.push({ name, ok: false, detail: String(err && err.stack || err).split('\n').slice(0, 3).join(' | ') });
    }
  };
  const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

  check('T0 · страница загрузилась без ошибок', () => {
    assert(pageErrors.length === 0, pageErrors.slice(0, 5).join(' ;; '));
    assert(typeof evalIn('profileLoad') === 'function', 'нет profileLoad');
    return 'ошибок: 0';
  });

  check('T1 · внешность: сетка из17 спрайтов и выбор применяется', () => {
    evalIn('profileIdentityToggle()');
    const buttons = win.document.querySelectorAll('#profileLooksGrid .profile-look');
    assert(buttons.length === evalIn('HERO_LOOKS.length') && buttons.length >= 17,
      'в сетке ' + buttons.length + ' кнопок, ожидалось ' + evalIn('HERO_LOOKS.length'));
    const before = evalIn('profile.heroPortrait');
    const target = Array.from(buttons).find(b => (b.getAttribute('data-hero-look') || '') !== before);
    assert(target, 'нет альтернативного спрайта');
    target.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    const out = JSON.parse(evalIn(`JSON.stringify({
      after: profile.heroPortrait, applied: SQUAD_BY_KEY.hero.portrait })`));
    const saved = JSON.parse(win.localStorage.getItem(PROFILE_KEY) || '{}');
    assert(out.after !== before && out.after === out.applied, 'выбор не применился: ' + JSON.stringify(out));
    assert(saved.heroPortrait === out.after, 'выбор не сохранился в localStorage');
    return before.split('/').pop() + ' → ' + out.after.split('/').pop();
  });

  check('T2 · прокачка: покупка уровня повышает рейтинг и перки', () => {
    evalIn('profile.money = 500000; profileSave();');
    const control = evalIn(`squadTrainControl(SQUAD_CATALOG.find(p => p.key === 'kirill'))`);
    assert(control.includes('Прокачать'), 'кнопка прокачки не рендерится');
    const before = evalIn(`SQUAD_CATALOG.find(p => p.key === 'kirill').rating`);
    evalIn(`squadTrain('kirill')`);
    const out = JSON.parse(evalIn(`JSON.stringify({
      level: squadTrainingLevel('kirill'),
      rating: SQUAD_CATALOG.find(p => p.key === 'kirill').rating,
      perk: SQUAD_CATALOG.find(p => p.key === 'kirill').perkSpeed })`));
    assert(out.level === 1, 'уровень не поднялся: ' + out.level);
    assert(out.rating === before + 1, 'рейтинг не вырос: ' + before + ' → ' + out.rating);
    assert(Math.abs(out.perk - 1.12 * 1.02) < 1e-9, 'perkSpeed не масштабируется: ' + out.perk);
    return 'ур.1, рейтинг ' + before + '→' + out.rating + ', perkSpeed ' + out.perk.toFixed(4);
  });

  check('T3 · ассист: цепочка «пас → гол» записывает передавшего', () => {
    const out = JSON.parse(evalIn(`(() => {
      reset(); elapsed = 10;
      const m0 = teammates[0], m1 = teammates[1];
      ball.owner = null; ball.shooter = m0;
      ball.assistFrom = m1; ball.assistTime = elapsed - 3;
      creditGoal();
      const inside = { scorer: lastCredit.scorer, assist: lastCredit.assist };
      ball.assistTime = elapsed - 30;
      creditGoal();
      return JSON.stringify({ inside, late: lastCredit,
        names: [m0.full, m1.full] });
    })()`));
    assert(out.inside.scorer === out.names[0], 'бомбардир не совпал: ' + JSON.stringify(out));
    assert(out.inside.assist === out.names[1], 'ассист не записан: ' + JSON.stringify(out));
    assert(out.late.assist === null, 'вне9-секундного окна ассист засчитан: ' + JSON.stringify(out.late));
    return out.names[0] + ' ← ' + out.names[1] + '; вне окна — без ассиста';
  });

  check('T4 · распасовка: партнёр с мячом отдаёт второму партнёру', () => {
    const out = JSON.parse(evalIn(`(() => {
      reset(); elapsed = 10;
      const m0 = teammates[0], m1 = teammates[1];
      m0.x = 870; m0.y = 300; m0.aiThink = 0; m0.holdTime = 0;
      m0.cooldown = 0; m0.frozen = false; m0.crossRun = null;
      m1.x = 960; m1.y = 420; m1.frozen = false;
      hero.x = 420; hero.y = 520;
      defenders.forEach(d => { d.x = 300; d.y = 120; d.stun = 0; d.tackleState = 'normal'; });
      keeper.x = 1145; keeper.y = 360; keeper.rushing = false;
      ball.owner = m0; ball.kind = 'dribble'; ball.receiver = null;
      ball.assistFrom = null;
      updateTeammates(0.016);
      return JSON.stringify({ kind: ball.kind,
        toSecond: ball.receiver === m1, fromFirst: ball.assistFrom === m0,
        train: m0.trainLevel });
    })()`));
    assert(out.kind === 'pass' && out.toSecond, 'партнёр не отдал второму: ' + JSON.stringify(out));
    assert(out.fromFirst, 'пас не помечен передавшим: ' + JSON.stringify(out));
    return 'kind=pass, receiver=второй, assistFrom=первый (ур.' + out.train + ')';
  });

  check('T5 · прокачка: с уровнем5 ИИ бьёт там, где без уровня отдаёт', () => {
    const run = level => JSON.parse(evalIn(`(() => {
      // Состав тасуется при каждом reset — уровни ставим всем партнёрам.
      SQUAD_CATALOG.forEach(p => { if (p.key !== 'hero') profile.squadLevels[p.key] = ${level}; });
      reset(); elapsed = 10;
      const m0 = teammates[0], m1 = teammates[1];
      const key = SQUAD[m0.heroSlot] && SQUAD[m0.heroSlot].key;
      m0.x = 890; m0.y = 360; m0.aiThink = 0; m0.holdTime = 0;
      m0.cooldown = 0; m0.frozen = false; m0.crossRun = null;
      m1.x = 500; m1.y = 520; m1.frozen = false;
      hero.x = 420; hero.y = 520;
      defenders.forEach(d => { d.x = 300; d.y = 120; d.stun = 0; d.tackleState = 'normal'; });
      keeper.x = 1145; keeper.y = 360;
      ball.owner = m0; ball.kind = 'dribble'; ball.receiver = null;
      updateTeammates(0.016);
      return JSON.stringify({ kind: ball.kind, train: m0.trainLevel, key: key || '' });
    })()`));
    const noLevel = run(0);
    const maxLevel = run(5);
    assert(noLevel.train === 0, 'уровень0 не применился: ' + JSON.stringify(noLevel));
    assert(maxLevel.train === 5, 'уровень5 не применился: ' + JSON.stringify(maxLevel));
    assert(noLevel.kind !== 'shot', 'без уровня всё равно бьёт: ' + JSON.stringify(noLevel));
    assert(maxLevel.kind === 'shot', 'с уровнем5 не бьёт с x=890: ' + JSON.stringify(maxLevel));
    return 'без уровня — ' + noLevel.kind + ', ур.5 — shot (' + maxLevel.key + ')';
  });

  check('T6 · лимиты: матч сбрасывает «поцелуй/ночь», «300» — без ограничений', () => {
    const out = JSON.parse(evalIn(`(() => {
      const row = profileRoomRelationshipGuest();
      const rel = row ? row.relation : clubGuestState('raya');
      rel.score = 90; rel.trust = 80; rel.comfort = 80; rel.kissed = true;
      rel.roomActs = { night: clubState().night, kiss: clubState().night,
        game300: clubState().night, otkup: clubState().night };
      profileRoomActsRender();
      const before = profileRoomActState('kiss').locked + '/' + profileRoomActState('night').locked;
      const game300 = profileRoomActState('game300').locked;
      profileRoomActsRefresh();
      const after = profileRoomActState('kiss').locked + '/' + profileRoomActState('night').locked;
      return JSON.stringify({ before, after, game300, night: clubState().night });
    })()`));
    assert(out.before === 'true/true', 'до сброса не было лимита: ' + out.before);
    assert(out.after === 'false/false', 'после сброса лимит остался: ' + out.after);
    assert(out.game300 === false, '«300» под ночным лимитом: locked=' + out.game300);
    return 'ночь ' + out.night + ': до ' + out.before + ' → после ' + out.after + ', «300» свободна';
  });

  check('T7 · приглашение + победа → сцена поцелуя; поражение → удар', () => {
    const out = JSON.parse(evalIn(`(() => {
      const g = CLUB_GUESTS.find(x => x.cutscenes && x.cutscenes.kiss);
      const rel = clubGuestState(g.id);
      const setup = () => {
        rel.invited = true; rel.needsApology = false; rel.emotion = 'warm';
        rel.kissed = false; rel.pendingCutscene = null;
        rel.score = 50; rel.trust = 40; rel.comfort = 30;
      };
      setup();
      clubResolveMatchInvite({ league: true, us: 2, them: 1, credits: [] });
      const win = { cut: rel.pendingCutscene, kissed: rel.kissed, invited: rel.invited };
      setup();
      clubResolveMatchInvite({ league: true, us: 0, them: 2, credits: [] });
      const loss = { cut: rel.pendingCutscene, score: rel.score };
      setup();
      clubResolveMatchInvite({ league: true, us: 1, them: 1, credits: [] });
      const draw = { cut: rel.pendingCutscene };
      return JSON.stringify({ id: g.id, win, loss, draw });
    })()`));
    assert(out.win.cut === 'kiss' && out.win.kissed === true && out.win.invited === false,
      'победа без поцелуя: ' + JSON.stringify(out.win));
    assert(out.loss.cut === 'match-hit' || out.loss.cut === 'displeased',
      'поражение без реакции: ' + JSON.stringify(out.loss));
    assert(out.draw.cut === null, 'ничья неожиданно даёт сцену: ' + JSON.stringify(out.draw));
    return out.id + ': победа→kiss, поражение→' + out.loss.cut + ', ничья→без сцены';
  });

  check('T8 · ночь: арт девушки; церемония: слайд-сцена окончания сезона', () => {
    const night = evalIn(`(() => {
      const r = clubGuestState('raya');
      r.score = 90; r.trust = 85; r.comfort = 80;
      r.kissed = true;
      r.roomActs = { night: -1, kiss: -1, game300: -1, otkup: -1 };
      profileRoomActsRender();
      const close = profileRoomRelationshipGuest();
      if (!close) return '';
      profileRoomAct('night');
      return $('profileRoomActArt').getAttribute('src') || '';
    })()`);
    assert(night.indexOf('/night/') > -1, 'арт ночи не показан: ' + night);
    const ceremonySrc = evalIn(`(() => {
      ceremonyShow([], 'Итоги сезона 28', '', null, [{
        src: 'assets/club-cutscenes/season/no-trophies.webp',
        alt: 'Сезон без трофеев', caption: 'Тест.'
      }]);
      return $('ceremonyArt').hidden ? '' : ($('ceremonyArt').getAttribute('src') || '');
    })()`);
    assert(ceremonySrc.indexOf('no-trophies') > -1, 'слайд церемонии не показан: ' + ceremonySrc);
    evalIn(`(() => {
      ceremony.open = false; ceremony.arts = [];
      $('ceremonyOverlay').classList.add('hidden');
      $('ceremonyArt').hidden = true; $('ceremonyArt').removeAttribute('src');
      $('ceremonyStage').hidden = false;
      return 'ok';
    })()`);
    const seasonFiles = JSON.parse(evalIn(`(() => {
      const prev = league;
      league = { done: true, place: 1, awards: ['gold', 'ball'], div: 2, table: [] };
      const files = seasonEndArts().map(a => a.src.split('/').pop());
      league = prev;
      return JSON.stringify(files);
    })()`));
    assert(seasonFiles[0] === 'league-gold.webp', 'первой сценой должно быть золото: ' + seasonFiles.join(','));
    assert(seasonFiles.indexOf('personal-awards.webp') > -1 && seasonFiles.indexOf('afterparty-21.webp') > -1,
      'нет личных наград или афтепати: ' + seasonFiles.join(','));
    return 'ночь: ' + night.split('/').slice(-2).join('/') +
      '; сезон: ' + seasonFiles.join(' + ');
  });

  check('T9 · музыка: 20 треков, плеер, громкость, атмосферы, переключение', () => {
    const out = JSON.parse(evalIn(`(() => {
      const r = { moods: {} };
      r.count = FC28_MUSIC_TRACKS.length;
      for (const t of FC28_MUSIC_TRACKS) for (const m of t.moods) r.moods[m] = (r.moods[m] || 0) + 1;
      // ручной выбор и стрелки
      musicUserPick(5);
      r.pick = player.current; r.pinned = player.pinned;
      musicUserNext(false);
      r.next = player.current;
      musicUserNext(true);
      r.back = player.current;
      // громкость запоминается
      player.volume = .55;
      playerSave();
      r.savedVol = JSON.parse(localStorage.getItem('fc28-music-v1')).volume;
      // пауза / пуск
      musicPause(); r.paused = player.playing === false;
      musicPlay(); r.played = player.playing === true;
      // авто-подбор: атмосфера меняет пул треков
      player.pinned = false; player.auto = true;
      mode = 'playing'; musicSync(true);
      r.matchMood = player.mood;
      r.matchOk = FC28_MUSIC_TRACKS[player.current].moods.indexOf('match') > -1;
      mode = 'club'; musicSync(true);
      r.clubOk = FC28_MUSIC_TRACKS[player.current].moods.indexOf('club') > -1;
      mode = 'menu'; musicSync(true);
      r.menuOk = FC28_MUSIC_TRACKS[player.current].moods.indexOf('menu') > -1;
      // выключение и обратно
      r.mutedOff = musicToggle() === false;
      r.mutedOn = musicToggle() === true;
      // интерфейс плеера
      document.getElementById('playerButton').click();
      r.panelOpen = !document.getElementById('musicPlayer').classList.contains('hidden');
      r.title = document.getElementById('mpTitle').textContent;
      r.listCount = document.getElementById('mpList').childElementCount;
      const before = player.current;
      document.getElementById('mpNext').click();
      r.uiNext = player.current !== before;
      document.getElementById('mpPlay').click();
      r.uiPause = player.playing === false;
      document.getElementById('mpPlay').click();
      r.uiPlay = player.playing === true;
      // порядок: громкость и настройки переживут перезагрузку
      r.finalVol = JSON.parse(localStorage.getItem('fc28-music-v1')).volume;
      mode = 'menu'; musicSync(true);
      player.volume = 1; playerSave();
      document.getElementById('musicPlayer').classList.add('hidden');
      return JSON.stringify(r);
    })()`));
    assert(out.count === 20, 'треков: ' + out.count);
    assert(out.moods.menu >= 4 && out.moods.match >= 4 && out.moods.club >= 4,
      'пулы атмосфер: ' + JSON.stringify(out.moods));
    assert(out.pick === 5 && out.pinned === true, 'выбор трека: ' + JSON.stringify(out));
    assert(out.next !== out.pick && out.back !== out.next,
      'next/prev не двигают: ' + [out.pick, out.next, out.back].join(' > '));
    assert(out.savedVol === .55, 'громкость не сохранилась: ' + out.savedVol);
    assert(out.paused && out.played, 'пауза/пуск: ' + JSON.stringify(out));
    assert(out.matchMood === 'match' && out.matchOk, 'матч-пул: ' + JSON.stringify(out));
    assert(out.clubOk && out.menuOk, 'пулы club/menu: ' + JSON.stringify(out));
    assert(out.mutedOff && out.mutedOn, 'M-переключение: ' + JSON.stringify(out));
    assert(out.panelOpen && out.listCount === 20 && !!out.title, 'панель: ' + JSON.stringify(out));
    assert(out.uiNext && out.uiPause && out.uiPlay, 'кнопки плеера: ' + JSON.stringify(out));
    return '20 треков · пулы menu ' + out.moods.menu + ' / match ' + out.moods.match +
      ' / club ' + out.moods.club + ' · vol ' + out.finalVol;
  });

  check('T10 · честные подсказки и механика момента (шаги 1–4)', () => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    // Тексты: новые подсказки на месте, старые вводящие в заблуждение — нет.
    assert(src.includes('Линия уже не оставляет времени'), 'нет новой подсказки про подкат');
    assert(src.includes('Вблизи вратарь закрывает центр корпусом'), 'нет новой подсказки про сейв');
    assert(src.includes('бей раньше, как только он пошёл навстречу'), 'нет новой подсказки claimNote');
    assert(src.includes('Защитник перекрыл линию'), 'нет новой подсказки про линию паса');
    assert(!src.includes('Красная линия вспыхивает за мгновение до выпада'),
      'осталась ложная подсказка про красную линию подката');
    assert(!src.includes('Защитник прочитал направление передачи. Перед пасом'),
      'осталась старая фраза про стенку в подсказке паса');
    assert(!src.includes('Бей раньше или уводи мяч в сторону от его броска'),
      'осталась старая фраза claimNote');
    // Порог пробоя: полный заряд проходит 970 при любой прокачке,
    // половина — никогда (max lv5 даёт 930 без огненного удара).
    const brk = JSON.parse(evalIn('JSON.stringify([heroShotBreakSpeed(.5), heroShotBreakSpeed(1)])'));
    assert(brk[0] < 970, 'ползаряда не должен проходить порог: ' + brk[0]);
    assert(brk[1] > 970, 'полный заряд должен проходить порог: ' + brk[1]);
    // Вратарь: ушёл за него или отстал дальше 96 — обыгран; перед ним — нет.
    const b = JSON.parse(evalIn('JSON.stringify([' +
      'keeperBeatenValue({x:1150,y:360},{x:1140,y:360}),' +
      'keeperBeatenValue({x:1100,y:360},{x:1140,y:360}),' +
      'keeperBeatenValue({x:980,y:360},{x:1140,y:360})])'));
    assert(b[0] > 0, 'ушёл за вратарем → должен быть обыгран: ' + b[0]);
    assert(b[1] === 0, 'стоит перед вратарем → не обыгран: ' + b[1]);
    assert(b[2] > 0, 'отстал дальше 96 → обыгран: ' + b[2]);
    // Блокирующий: ближе к бьющему — раньше вступает в эпизод.
    const r = JSON.parse(evalIn('JSON.stringify([' +
      '+blockReactDelay({x:0,y:0},{x:60,y:0},.13).toFixed(3),' +
      '+blockReactDelay({x:0,y:0},{x:300,y:0},.13).toFixed(3)])'));
    assert(r[0] < r[1], 'ближний реагирует раньше: ' + r.join('/'));
    assert(Math.abs(r[1] - .13) < .001, 'дальний 300px — полная задержка: ' + r[1]);
    return 'тексты ок · порог ' + brk[0].toFixed(0) + '/' + brk[1].toFixed(0) +
      ' · beaten ' + b.join('/') + ' · react ' + r.join('/');
  });

  check('T11 · шаг 5–6: чтение замаха в дуэли, живой створ, прицел, скорый пас', () => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    // Источник: правки на месте, старые формулы выкинуты.
    assert(src.includes('52 - level.adapt * 8'), 'нет живого створа (амплитуда 52)');
    assert(!src.includes('34 - level.adapt * 11'), 'осталась старая амплитуда створа 34');
    assert(src.includes('keeper.duelReadY'), 'нет чтения замаха в дуэли');
    assert(src.includes('clamp(d * 3.4, 420, 1150)'), 'нет новой скорости паса');
    assert(!src.includes('clamp(d * 2.0, 540, 780)'), 'осталась старая скорость паса');
    assert(src.includes('aimCx = GOAL.x - 40'), 'нет перекрестия в точке прицела');
    // Поведение: вратарь в дуэли читает прицел в верхний угол.
    const out = JSON.parse(evalIn(`(() => {
      reset(); elapsed = 10;
      pointer.inside = true;
      hero.x = 950; hero.y = 360; hero.charging = true; hero.charge = .6;
      ball.owner = hero;
      // Прицел в верхний угол: проекция currentAimY уходит сильно выше центра.
      pointer.x = hero.x + 300; pointer.y = 60;
      keeper.x = 1150; keeper.y = 360;
      keeper.duel = 'out'; keeper.beaten = 0;
      keeper.duelClock = 5;      // не даём случайному сбросу затереть смещение
      keeper.duelBias = 0; keeper.duelY = 0; keeper.duelReadClock = 0;
      for (let i = 0; i < 40; i++) keeperDuel(.016, hero);   // ~0.64 с удержания
      return JSON.stringify({
        bias: +keeper.duelBias.toFixed(1),
        readY: keeper.duelReadY == null ? null : Math.round(keeper.duelReadY)
      });
    })()`));
    assert(out.readY != null && out.readY <= 300,
      'замах не прочитан (ожидали верхнюю зону ≤300): ' + JSON.stringify(out));
    assert(out.bias < -20, 'смещение вратаря не ушло к верхнему углу: ' + JSON.stringify(out));
    return 'замах прочитан readY=' + out.readY + ', duelBias=' + out.bias;
  });

  check('T12 · эпизод «Стенка»: расстановка и возврат паса партнёром', () => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert(src.includes('data-scenario="wall"'), 'нет кнопки сценария wall');
    assert(src.includes("wall: 'Стенка:"), 'нет SCENARIO_LEAD.wall');
    assert(src.includes("wall: '74-я минута · стенка'"), 'нет EPISODE_TAG.wall');
    const out = JSON.parse(evalIn(`(() => {
      gameMode = 'attack'; scenario = 'wall'; reset();
      const setup = { timeLeft, defs: defenders.length, owner: ball.owner === hero };
      // Партнёр с мячом, герой оторвался — линия возврата чистая.
      const m0 = teammates[0], m1 = teammates[1];
      ball.owner = m0; ball.kind = 'dribble'; ball.receiver = null;
      m0.x = 934; m0.y = 292; m0.aiThink = 0; m0.holdTime = 0; m0.cooldown = 0;
      m0.frozen = false; m0.crossRun = null;
      m1.x = 664; m1.y = 522; m1.frozen = false;
      hero.x = 1000; hero.y = 330;
      defenders.forEach((d, i) => {
        d.x = 620 + i * 36; d.y = 110 + i * 170;
        d.stun = 0; d.tackleState = 'normal'; d.tackleCooldown = 2;
      });
      keeper.x = 1150; keeper.y = 360;
      updateTeammates(0.016);
      return JSON.stringify({ setup, kind: ball.kind, toHero: ball.receiver === hero });
    })()`));
    assert(out.setup.timeLeft === 18, 'timeLeft: ' + out.setup.timeLeft);
    assert(out.setup.defs === 3 && out.setup.owner, 'расстановка: ' + JSON.stringify(out.setup));
    assert(out.kind === 'pass' && out.toHero, 'партнёр не вернул мяч герою: ' + JSON.stringify(out));
    return 'timeLeft 18 · возврат ' + out.kind + ' → герою';
  });

  check('T13 · эпизод «Вразрез»: пас в бег уводит партнёра за линию', () => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert(src.includes('data-scenario="through"'), 'нет кнопки сценария through');
    assert(src.includes("through: 'Вразрез:"), 'нет SCENARIO_LEAD.through');
    assert(src.includes("through: '74-я минута · вразрез'"), 'нет EPISODE_TAG.through');
    const out = JSON.parse(evalIn(`(() => {
      gameMode = 'attack'; scenario = 'through'; reset();
      const setup = { timeLeft, defs: defenders.length, owner: ball.owner === hero,
        run: teammates[0].targetX };
      // Механику проверяем отдельно от защиты: линию убираем в сторону,
      // чтобы перехват не маскировал судьбу самого паса в пространство.
      defenders.forEach((d, i) => {
        d.x = 480; d.y = 90 + i * 250;
        d.stun = 0; d.tackleState = 'normal'; d.tackleCooldown = 2;
      });
      const m0 = teammates[0];
      // Партнёр уже разбежался — как в игре: пас отдаётся ему в бег.
      for (let i = 0; i < 12; i++) updateTeammates(0.016);
      passBall(hero, m0);
      let steps = 0;
      while (ball.owner !== m0 && steps < 120) {
        updateTeammates(0.016); updateBall(0.016); steps++;
      }
      return JSON.stringify({ setup, got: ball.owner === m0, x: Math.round(m0.x), steps });
    })()`));
    assert(out.setup.timeLeft === 15, 'timeLeft: ' + out.setup.timeLeft);
    assert(out.setup.defs === 3 && out.setup.owner, 'расстановка: ' + JSON.stringify(out.setup));
    assert(out.setup.run > 1000, 'партнёр не настроен на забегание: ' + out.setup.run);
    assert(out.got && out.x > 904, 'вразрез не дошёл за линию обороны (904): ' + JSON.stringify(out));
    return 'забегание к x=' + out.setup.run + ', приём на x=' + out.x + ' (' + out.steps + ' шагов)';
  });

  check('T14 · эпизод «Второй мяч»: старт свободным отскоком, герой ближе всех', () => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert(src.includes('data-scenario="anticipate"'), 'нет кнопки сценария anticipate');
    assert(src.includes("anticipate: 'Второй мяч:"), 'нет SCENARIO_LEAD.anticipate');
    assert(src.includes("anticipate: '74-я минута · второй мяч'"), 'нет EPISODE_TAG.anticipate');
    const out = JSON.parse(evalIn(`(() => {
      gameMode = 'attack'; scenario = 'anticipate'; reset();
      const dh = dist(ball, hero);
      const dd = defenders.map(d => Math.round(dist(ball, d)));
      const dm = teammates.map(m => Math.round(dist(ball, m)));
      return JSON.stringify({
        timeLeft, defs: defenders.length,
        loose: ball.kind === 'loose', noOwner: !ball.owner,
        x: Math.round(ball.x), vx: ball.vx,
        dh: Math.round(dh), dd, dm
      });
    })()`));
    assert(out.timeLeft === 9, 'timeLeft: ' + out.timeLeft);
    assert(out.defs === 2, 'защитников должно быть 2: ' + out.defs);
    assert(out.loose && out.noOwner, 'мяч не свободный: ' + JSON.stringify(out));
    assert(out.x === 1010 && out.vx === -70, 'старт отскока: x=' + out.x + ' vx=' + out.vx);
    assert(out.dh < Math.min(...out.dd), 'герой не ближе защитников: ' + JSON.stringify(out));
    assert(out.dh < Math.min(...out.dm), 'герой ближе партнёров: ' + JSON.stringify(out));
    return 'loose x=' + out.x + ' · герой ' + out.dh + 'px · защитники ' + out.dd.join('/');
  });

  // ——— T15: бар — действия вечера, барная карта, атмосфера, репутация ———
  check('T15 · бар: напитки, действия вечера, атмосфера, репутация', () => {
    const out = JSON.parse(evalIn(`(() => {
      const res = {};
      profile.money = 100000;
      profile.club = clubNormalize(null);
      const c = clubState();
      c.night = 5;
      clubSelectedGuestId = 'raya';
      const r = clubGuestState('raya');
      r.emotion = 'warm';
      const comfort0 = r.comfort;
      const score0 = r.score;
      // Крепкий любимый напиток (пиво Рая): +к похмелью, +комфорт, −деньги
      clubDrink('beer');
      res.drink = { night: r.drinkNight === 5, hang: c.hang, comfortUp: r.comfort > comfort0,
        spent: c.spent, scoreUp: r.score - score0, actions: c.actions };
      // Второй напиток той же гостье в ту же ночь — блок до списания действий
      const spent1 = c.spent; const actions1 = c.actions;
      clubDrink('water');
      res.drinkAgain = { spentSame: c.spent === spent1, actionsSame: c.actions === actions1,
        nightStill: r.drinkNight === 5 };
      // Мягкий напиток другой гостье: репутация +1, похмелье не растёт
      clubSelectedGuestId = 'lina';
      clubDrink('coffee');
      res.soft = { rep: c.rep, hang: c.hang };
      // Лимит действий вечера
      c.actions = 0;
      res.actionsBlocked = clubSpendAction() === false;
      res.actionsAfter = c.actions;
      res.actionsMax = clubActionsMax();
      c.actions = res.actionsMax;
      res.spendWorks = clubSpendAction() === true && c.actions === res.actionsMax - 1;
      // Атмосфера после победы
      const rayaScore = r.score;
      c.lastOutcome = 'win'; c.outcomeShown = false;
      clubAtmosphereApply();
      res.atm = { shown: c.outcomeShown, rep: c.rep, line: !!c.atmosphereLine,
        rayaScoreUp: r.score - rayaScore };
      // Легенда вечера получает четвёртое действие
      c.rep = 70;
      res.legend = { status: clubRepStatus().key, max: clubActionsMax() };
      return JSON.stringify(res);
    })()`));
    assert(out.drink.night === true, 'напиток не записан на ночь');
    assert(out.drink.hang === 1, 'похмелье после крепкого: ' + out.drink.hang);
    assert(out.drink.comfortUp, 'комфорт не вырос');
    assert(out.drink.spent >= 450, 'траты: ' + out.drink.spent);
    assert(out.drink.actions === 2, 'действия после напитка: ' + out.drink.actions);
    assert(out.drink.scoreUp === 1, 'симпатия за любимый напиток: ' + out.drink.scoreUp);
    assert(out.drinkAgain.spentSame && out.drinkAgain.actionsSame && out.drinkAgain.nightStill,
      'повторный напиток не заблокирован: ' + JSON.stringify(out.drinkAgain));
    assert(out.soft.rep === 1 && out.soft.hang === 1,
      'мягкий напиток: rep=' + out.soft.rep + ' hang=' + out.soft.hang);
    assert(out.actionsBlocked && out.actionsAfter === 0, 'лимит действий не срабатывает');
    assert(out.actionsMax === 3 && out.spendWorks, 'максимум действий: ' + out.actionsMax);
    assert(out.atm.shown && out.atm.rep === 3 && out.atm.line && out.atm.rayaScoreUp === 1,
      'атмосфера победы: ' + JSON.stringify(out.atm));
    assert(out.legend.status === 'legend' && out.legend.max === 4,
      'легенда: ' + JSON.stringify(out.legend));
    return 'напиток +2 действия · реп ' + out.soft.rep + '→' + out.atm.rep + ' · легенда ' + out.legend.max;
  });

  // ——— T16: бар — викторина с Раей, караоке, настольный футбол ———
  check('T16 · бар: викторина, караоке, настольный футбол', () => {
    const out = JSON.parse(evalIn(`(() => {
      const res = {};
      profile.money = 100000;
      profile.club = clubNormalize(null);
      const c = clubState();
      c.night = 7;
      // Викторина: три верных ответа Рае
      const raya = clubGuestState('raya');
      const trust0 = raya.trust;
      clubQuizStart();
      res.quiz = { open: !!clubQuizState, actions: c.actions, night: c.quizNight === 7 };
      for (let i = 0; i < 3 && clubQuizState; i++) {
        clubQuizAnswer(clubQuizState.questions[clubQuizState.round].c);
        clubQuizNext();
      }
      res.quiz.done = !clubQuizState;
      res.quiz.trustUp = raya.trust - trust0;
      const actionsAfterQuiz = c.actions;
      clubQuizStart();
      res.quiz.blocked = c.actions === actionsAfterQuiz;
      // Караоке: три попадания подряд
      clubKaraokeStart();
      res.karaoke = { open: !!clubKaraokeState, night: c.karaokeNight === 7 };
      const moneyBefore = profile.money;
      for (let i = 0; i < 3 && clubKaraokeState; i++) {
        clubKaraokeState.marker = clubKaraokeState.zoneStart + 5;
        clubKaraokeHit();
      }
      res.karaoke.done = !clubKaraokeState;
      res.karaoke.prize = profile.money - moneyBefore;
      res.karaoke.best = c.karaokeBest;
      // Настольный футбол: до финального счёта
      clubFoosStart();
      res.foos = { open: !!clubFoosState, night: c.foosNight === 7 };
      let guard = 0;
      while (clubFoosState && guard++ < 60) clubFoosPick('242');
      res.foos.done = !clubFoosState;
      res.foos.games = c.foosWins + c.foosLosses;
      res.foos.momTouched = c.mom >= 0;
      return JSON.stringify(res);
    })()`));
    assert(out.quiz.open && out.quiz.night && out.quiz.actions === 2, 'старт викторины: ' + JSON.stringify(out.quiz));
    assert(out.quiz.done && out.quiz.trustUp === 4, 'итог викторины: ' + JSON.stringify(out.quiz));
    assert(out.quiz.blocked, 'повторный старт викторины не заблокирован');
    assert(out.karaoke.open && out.karaoke.night, 'старт караоке: ' + JSON.stringify(out.karaoke));
    assert(out.karaoke.done && out.karaoke.prize === 600 && out.karaoke.best === 3,
      'итог караоке: ' + JSON.stringify(out.karaoke));
    assert(out.foos.open && out.foos.night && out.foos.done && out.foos.games === 1,
      'итог настолки: ' + JSON.stringify(out.foos));
    return 'викторина 3/3 · караоке +' + out.karaoke.prize + ' · настолка ' + out.foos.games + ' игра';
  });

  // ——— T17: бар — случайные события вечера ———
  check('T17 · бар: события вечера — концерт, пресса, команда', () => {
    const out = JSON.parse(evalIn(`(() => {
      const res = {};
      profile.money = 100000;
      profile.club = clubNormalize(null);
      const c = clubState();
      c.night = 9;
      // Концерт: комфорт всем, настроение, репутация
      const raya = clubGuestState('raya');
      const comfort0 = raya.comfort;
      c.eventKind = 'concert'; c.eventNight = 9; c.eventResolved = false;
      clubEventShow();
      res.concert = { shown: !$('clubEventOverlay').classList.contains('hidden'),
        title: $('clubEventTitle').textContent, art: $('clubEventImage').getAttribute('src') };
      clubEventContinue();
      res.concert.done = c.eventResolved;
      res.concert.comfortUp = raya.comfort - comfort0;
      res.concert.rep = c.rep;
      res.concert.mom = c.mom;
      // Журналист: выбор «честно» → репутация +3
      c.eventResolved = false; c.eventKind = 'press';
      clubEventShow();
      res.press = { shown: !$('clubEventOverlay').classList.contains('hidden'),
        buttons: $('clubEventActions').querySelectorAll('[data-event-press]').length };
      clubEventPress('honest');
      res.press.done = c.eventResolved;
      res.press.rep = c.rep;
      // Команда после тренировки: настроение +3, репутация +2
      c.eventResolved = false; c.eventKind = 'team';
      clubEventShow();
      clubEventContinue();
      res.team = { done: c.eventResolved, mom: c.mom, rep: c.rep };
      // Ролл в ту же ночь повторно событие не накидывает
      const repBefore = c.rep;
      clubEventRoll();
      res.roll = { repSame: c.rep === repBefore, hidden: $('clubEventOverlay').classList.contains('hidden') };
      return JSON.stringify(res);
    })()`));
    assert(out.concert.shown && out.concert.art === 'assets/club-event-concert.webp',
      'оверлей концерта: ' + JSON.stringify(out.concert));
    assert(out.concert.done && out.concert.comfortUp === 2 && out.concert.rep === 2 && out.concert.mom === 2,
      'эффект концерта: ' + JSON.stringify(out.concert));
    assert(out.press.shown && out.press.buttons === 2 && out.press.done && out.press.rep === 5,
      'пресса с выбором: ' + JSON.stringify(out.press));
    assert(out.team.done && out.team.mom === 5 && out.team.rep === 7,
      'команда: ' + JSON.stringify(out.team));
    assert(out.roll.repSame && out.roll.hidden, 'повторный ролл: ' + JSON.stringify(out.roll));
    return 'концерт +2 · пресса честно +3 · команда +3 · реп ' + out.team.rep;
  });

  // ——— T18: плеер живёт поверх разделов игры и доступен в меню ———
  check('T18 · плеер: musicRoot вне кадра, список треков открывается в меню', () => {
    const out = JSON.parse(evalIn(`(() => {
      const res = {};
      const root = document.getElementById('musicRoot');
      const frame = document.querySelector('.game-frame');
      res.root = !!root;
      res.inRoot = ['soundButton', 'playerButton', 'musicPlayer']
        .filter(id => root && root.contains(document.getElementById(id))).length;
      res.inFrame = ['soundButton', 'playerButton', 'musicPlayer']
        .filter(id => frame && frame.contains(document.getElementById(id))).length;
      const panel = document.getElementById('musicPlayer');
      if (!panel.classList.contains('hidden')) document.getElementById('playerButton').click();
      document.getElementById('playerButton').click();
      res.panelOpen = !panel.classList.contains('hidden');
      res.listCount = document.getElementById('mpList').childElementCount;
      document.getElementById('playerButton').click();
      res.panelClosed = panel.classList.contains('hidden');
      return JSON.stringify(res);
    })()`));
    const fs = require('fs');
    const path = require('path');
    const css = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert(out.root && out.inRoot === 3 && out.inFrame === 0,
      'музыка-блок не в musicRoot: ' + JSON.stringify(out));
    assert(/#musicRoot\s*\{[^}]*z-index:\s*45/.test(css), 'у #musicRoot нет z-index:45');
    assert(css.includes('aspect-ratio: 16 / 9'), 'нет геометрии musicRoot16/9');
    assert(out.panelOpen && out.listCount === 20 && out.panelClosed,
      'плеер/список: ' + JSON.stringify(out));
    return 'musicRoot z45 · список ' + out.listCount + ' треков · плеер открывается';
  });

  // ——— T19: звук — шина выходит из нуля после первого жеста ———
  check('T19 · звук: синк до жеста не оставляет шину на нуле, контекст звучит', () => {
    const out = JSON.parse(evalIn(`(() => {
      const log = { resume: 0, oscStarted: 0 };
      const param = initial => ({
        value: initial,
        setValueAtTime(v) { this.value = v; },
        linearRampToValueAtTime(v) { this.value = v; },
        exponentialRampToValueAtTime(v) { this.value = v; },
        setTargetAtTime(v) { this.value = v; },
        cancelScheduledValues() {}
      });
      class MockGain {
        constructor() { this.gain = param(0); }
        connect(node) { return node; }
        disconnect() {}
      }
      class MockOsc {
        constructor() { this.frequency = param(440); this.detune = param(0); this.type = 'sine'; }
        connect(node) { return node; }
        start() { log.oscStarted++; }
        stop() {}
      }
      class MockFilter {
        constructor() { this.frequency = param(350); this.Q = param(1); this.type = 'lowpass'; }
        connect(node) { return node; }
      }
      class MockComp {
        constructor() {
          this.threshold = param(0); this.knee = param(0); this.ratio = param(12);
          this.attack = param(.003); this.release = param(.25);
        }
        connect(node) { return node; }
      }
      class MockAC {
        constructor() { this.state = 'suspended'; this.sampleRate = 44100; this.currentTime = 0; this.destination = {}; }
        resume() { log.resume++; this.state = 'running'; return Promise.resolve(); }
        createGain() { return new MockGain(); }
        createOscillator() { return new MockOsc(); }
        createBiquadFilter() { return new MockFilter(); }
        createDynamicsCompressor() { return new MockComp(); }
        createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
        createBufferSource() { return { buffer: null, connect: n => n, start() {}, stop() {} }; }
      }
      window.AudioContext = MockAC;
      if (MUS.timer) { clearInterval(MUS.timer); MUS.timer = null; }
      audio = null; MUS.bus = null; MUS.broken = false; MUS.decks = [];
      MUS.level = -1; MUS.currentDeck = null; MUS.cache = new Map();
      player.playing = true; player.pinned = false; player.auto = true;
      // Яд: синки до жеста — так делает игровой цикл каждый кадр
      mode = 'menu'; musicSync(); musicSync();
      const res = { poisonLevel: MUS.level };
      // Первый жест пользователя
      initAudio();
      res.state = audio.state;
      res.resumeCalls = log.resume;
      res.busGain = MUS.bus ? MUS.bus.gain.value : -1;
      res.broken = MUS.broken;
      res.decks = MUS.decks.length;
      res.level = MUS.level;
      res.osc = log.oscStarted;
      return JSON.stringify(res);
    })()`));
    assert(out.poisonLevel > 0, 'синк до жеста не выставил уровень: ' + out.poisonLevel);
    assert(out.state === 'running' && out.resumeCalls === 1,
      'контекст не проснулся: ' + JSON.stringify(out));
    assert(out.broken === false, 'движок помечен broken');
    assert(out.busGain > 0, 'ШИНА НА НУЛЕ — музыка неслышна: gain=' + out.busGain);
    assert(out.decks >= 1, 'колода не стартовала: ' + out.decks);
    return 'жест → gain ' + Number(out.busGain).toFixed(3) + ' · колоды ' + out.decks + ' · осцилляторов ' + out.osc;
  });

  // ——— T20: управление звуком — единый кластер, сохранение, честные значки ———
  check('T20 · звук: кнопки в musicRoot, вкл/выкл сохраняется, Esc закрывает плеер', () => {
    const out = JSON.parse(evalIn(`(() => {
      const res = {};
      const root = document.getElementById('musicRoot');
      const frame = document.querySelector('.game-frame');
      res.soundInRoot = root.contains(document.getElementById('soundButton'));
      res.soundInFrame = frame.contains(document.getElementById('soundButton'));
      res.playerInRoot = root.contains(document.getElementById('playerButton'));
      res.twoButtons = Array.from(root.children).filter(el => el.tagName === 'BUTTON').length === 2;
      // Вкл/выкл и пауза переживают перезагрузку: пишем в localStorage
      const wasSound = soundOn, wasPlaying = player.playing;
      soundToggle(); musicToggle();
      const saved = JSON.parse(localStorage.getItem('fc28-music-v1') || '{}');
      res.savedFlags = saved.soundOn === soundOn && saved.playing === player.playing;
      // Честный значок: выключен — 🔇, включен — 🔊 (обе кнопки звука)
      soundOn = false; soundButtonSync();
      res.iconOff = document.getElementById('soundButton').textContent === '🔇' &&
        document.getElementById('casinoSoundButton').textContent === '🔇';
      soundOn = true; soundButtonSync();
      res.iconOn = document.getElementById('soundButton').textContent === '🔊' &&
        document.getElementById('casinoSoundButton').textContent === '🔊';
      // Esc закрывает открытый плеер
      document.getElementById('playerButton').click();
      res.opened = !document.getElementById('musicPlayer').classList.contains('hidden');
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
      res.escClosed = document.getElementById('musicPlayer').classList.contains('hidden');
      // Вернуть состояние, как было до теста
      soundOn = wasSound; player.playing = wasPlaying;
      soundButtonSync(); playerSync(); playerSave();
      return JSON.stringify(res);
    })()`));
    assert(out.soundInRoot && !out.soundInFrame && out.playerInRoot && out.twoButtons,
      'кластер не из двух кнопок в musicRoot: ' + JSON.stringify(out));
    assert(out.savedFlags, 'вкл/выкл не сохраняется в localStorage: ' + JSON.stringify(out));
    assert(out.iconOff && out.iconOn, 'значок звука врёт: ' + JSON.stringify(out));
    assert(out.opened && out.escClosed, 'Esc не закрывает плеер: ' + JSON.stringify(out));
    return 'кластер ✓ · сохранение ✓ · значки ✓ · Esc ✓';
  });

  // ——— T21: выбор трека всегда звучит — будит паузу и выключенные флаги ———
  check('T21 · звук: выбор трека запускает воспроизведение, M включает музыку', () => {
    const out = JSON.parse(evalIn(`(() => {
      const param = initial => ({
        value: initial,
        setValueAtTime(v) { this.value = v; },
        linearRampToValueAtTime(v) { this.value = v; },
        exponentialRampToValueAtTime(v) { this.value = v; },
        setTargetAtTime(v) { this.value = v; },
        cancelScheduledValues() {}
      });
      class MockGain { constructor() { this.gain = param(0); } connect(n) { return n; } disconnect() {} }
      class MockOsc {
        constructor() { this.frequency = param(440); this.detune = param(0); this.type = 'sine'; }
        connect(n) { return n; } start() {} stop() {}
      }
      class MockFilter { constructor() { this.frequency = param(350); this.Q = param(1); this.type = 'lowpass'; } connect(n) { return n; } }
      class MockComp {
        constructor() {
          this.threshold = param(0); this.knee = param(0); this.ratio = param(12);
          this.attack = param(.003); this.release = param(.25);
        }
        connect(n) { return n; }
      }
      class MockAC {
        constructor() { this.state = 'suspended'; this.sampleRate = 44100; this.currentTime = 0; this.destination = {}; }
        resume() { this.state = 'running'; return Promise.resolve(); }
        createGain() { return new MockGain(); }
        createOscillator() { return new MockOsc(); }
        createBiquadFilter() { return new MockFilter(); }
        createDynamicsCompressor() { return new MockComp(); }
        createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
        createBufferSource() { return { buffer: null, connect: n => n, start() {}, stop() {} }; }
      }
      window.AudioContext = MockAC;
      if (MUS.timer) { clearInterval(MUS.timer); MUS.timer = null; }
      audio = null; MUS.bus = null; MUS.broken = false; MUS.decks = [];
      MUS.level = -1; MUS.currentDeck = null; MUS.cache = new Map();
      player.playing = true; player.pinned = false; player.auto = true;
      soundOn = true;
      soundButtonSync();
      initAudio(); // первый жест: контекст, шина, колода
      playerSync(); // отрисовать список треков
      const list = document.getElementById('mpList');
      const pick = n => list.querySelectorAll('button[data-track]')[n].click();
      const alive = () => !!(MUS.currentDeck && !MUS.currentDeck.dying);
      const res = {};
      // 1) пауза → клик по треку: должно начать играть
      musicPause();
      pick(7);
      res.pausedPick = { playing: player.playing, current: player.current, deck: alive() };
      // 2) звук выключен → клик по треку будит всё
      musicPause();
      soundOn = false; soundButtonSync();
      pick(2);
      res.mutedPick = { playing: player.playing, soundOn, deck: alive() };
      // 3) M (пауза/пуск) после паузы реально запускает трек
      musicPause();
      musicToggle();
      res.toggleOn = { playing: player.playing, deck: alive() };
      // Вернуть состояние, как было до теста
      player.playing = true; player.pinned = false; player.auto = true;
      soundOn = true;
      soundButtonSync(); playerSync(); playerSave();
      mode = 'menu'; musicSync(true);
      return JSON.stringify(res);
    })()`));
    assert(out.pausedPick.playing && out.pausedPick.deck && out.pausedPick.current === 7,
      'выбор на паузе не запустил трек: ' + JSON.stringify(out.pausedPick));
    assert(out.mutedPick.playing && out.mutedPick.soundOn && out.mutedPick.deck,
      'выбор при выключенном звуке не разбудил: ' + JSON.stringify(out.mutedPick));
    assert(out.toggleOn.playing && out.toggleOn.deck,
      'M не запускает музыку после паузы: ' + JSON.stringify(out.toggleOn));
    return 'пауза→выбор ✓ · звук off→выбор ✓ · M включает ✓';
  });

  // ——— T22: голоса всех треков живут в строгом WebAudio, движок не падает ———
  check('T22 · звук: все голоса 20 треков проходят строгий WebAudio, планировщик не умирает', () => {
    const out = JSON.parse(evalIn(`(() => {
      const errors = [];
      const finite = (v, what) => {
        if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError('не число: ' + what + '=' + v);
      };
      const param = initial => ({
        value: initial,
        setValueAtTime(v, t) { finite(v, 'value'); finite(t, 'time'); this.value = v; },
        linearRampToValueAtTime(v, t) { finite(v, 'value'); finite(t, 'time'); this.value = v; },
        exponentialRampToValueAtTime(v, t) {
          finite(v, 'value'); finite(t, 'time');
          if (v <= 0) throw new RangeError('экспоненциальный рамп <= 0: ' + v);
          this.value = v;
        },
        setTargetAtTime(v, t, c) { finite(v, 'value'); finite(t, 'time'); finite(c, 'tc'); this.value = v; },
        cancelScheduledValues(t) { finite(t, 'time'); }
      });
      const WAVES = new Set(['sine', 'square', 'sawtooth', 'triangle']);
      class StrictGain {
        constructor() { this.gain = param(1); }
        connect(n) { return n; } disconnect() {}
      }
      class StrictOsc {
        constructor() { this.frequency = param(440); this.detune = param(0); this._type = 'sine'; }
        get type() { return this._type; }
        set type(v) { if (!WAVES.has(v)) throw new TypeError('невалидная волна: ' + v); this._type = v; }
        connect(n) { return n; }
        start(when) { finite(when, 'start'); } stop(when) { finite(when, 'stop'); }
      }
      class StrictFilter {
        constructor() { this.frequency = param(350); this.Q = param(1); this._type = 'lowpass'; }
        get type() { return this._type; }
        set type(v) {
          const ok = ['lowpass', 'highpass', 'bandpass', 'lowshelf', 'highshelf', 'peaking', 'notch', 'allpass'];
          if (!ok.includes(v)) throw new TypeError('невалидный фильтр: ' + v);
          this._type = v;
        }
        connect(n) { return n; }
      }
      class StrictComp {
        constructor() {
          this.threshold = param(0); this.knee = param(0); this.ratio = param(12);
          this.attack = param(.003); this.release = param(.25);
        }
        connect(n) { return n; }
      }
      class StrictSource {
        constructor() { this.buffer = null; }
        connect(n) { return n; }
        start(when) { finite(when, 'src.start'); } stop(when) { finite(when, 'src.stop'); }
      }
      class StrictAC {
        constructor() { this.state = 'suspended'; this.sampleRate = 44100; this.currentTime = 0; this.destination = {}; }
        resume() { this.state = 'running'; return Promise.resolve(); }
        createGain() { return new StrictGain(); }
        createOscillator() { return new StrictOsc(); }
        createBiquadFilter() { return new StrictFilter(); }
        createDynamicsCompressor() { return new StrictComp(); }
        createBufferSource() { return new StrictSource(); }
        createBuffer(ch, len) {
          finite(len, 'buffer.len');
          if (len <= 0) throw new RangeError('буфер нулевой длины');
          return { getChannelData: () => new Float32Array(len) };
        }
      }
      window.AudioContext = StrictAC;
      if (MUS.timer) { clearInterval(MUS.timer); MUS.timer = null; }
      audio = null; MUS.bus = null; MUS.broken = false; MUS.decks = [];
      MUS.level = -1; MUS.currentDeck = null; MUS.cache = new Map();
      player.playing = true; player.pinned = false; player.auto = true;
      soundOn = true; soundButtonSync();
      try { initAudio(); } catch (e) { errors.push('initAudio: ' + e.message); }
      // 1) Каждый голос каждого трека — напрямую, строгие проверки на месте
      if (!errors.length) {
        for (let idx = 0; idx < FC28_MUSIC_TRACKS.length; idx++) {
          let deck;
          try {
            deck = musDeckStart(idx, audio.currentTime + .01, 0, .01);
          } catch (e) {
            errors.push('трек ' + idx + ' musDeckStart: ' + e.message);
            continue;
          }
          const step = deck.stepDur;
          const cycLen = deck.cycleDur;
          for (let c = 0; c < 3; c++) {
            for (const ev of deck.events) {
              const at = audio.currentTime + .05 + c * cycLen + ev.s * step;
              try {
                musVoice(deck, ev, at, c);
              } catch (e) {
                errors.push('трек ' + idx + ' [' + ev.v + ']: ' + e.message);
              }
            }
          }
        }
      }
      // 2) Планировщик с бегущим временем: ни одна нота не убивает движок
      for (let idx = 0; idx < FC28_MUSIC_TRACKS.length && !MUS.broken; idx++) {
        try { musicPlayIndex(idx, { fade: .01 }); } catch (e) { errors.push('playIndex ' + idx + ': ' + e.message); }
        for (let k = 0; k < 60 && !MUS.broken; k++) {
          audio.currentTime += .2;
          musicSchedule();
        }
        if (MUS.broken) errors.push('планировщик умер на треке ' + idx);
      }
      const res = { count: errors.length, errors: errors.slice(0, 8), broken: MUS.broken };
      // Вернуть состояние
      MUS.broken = false;
      player.playing = true; player.pinned = false;
      soundOn = true; soundButtonSync(); playerSync(); playerSave();
      mode = 'menu'; musicSync(true);
      return JSON.stringify(res);
    })()`));
    assert(out.count === 0 && !out.broken,
      'движок падает: ' + JSON.stringify(out.errors) + (out.broken ? ' [broken]' : ''));
    return '20 треков ✓ · строгий WebAudio ✓ · планировщик жив ✓';
  });

  const failed = results.filter(r => !r.ok);
  for (const r of results) {
    console.log((r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.detail ? '  [' + r.detail + ']' : ''));
  }
  console.log('---');
  console.log('Итого: ' + (results.length - failed.length) + '/' + results.length +
    (pageErrors.length ? '; ошибок страницы: ' + pageErrors.length : ''));
  if (pageErrors.length) pageErrors.slice(0, 8).forEach(e => console.log('  ' + e));
  win.close();
  process.exit(failed.length || pageErrors.length ? 1 : 0);
}

main().catch(err => { console.error('SMOKE CRASH:', err); process.exit(2); });
