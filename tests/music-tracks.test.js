// Тесты музыкальной библиотеки: js/music-tracks.js
// Двадцать треков должны быть разными, полными и пригодными для планировщика.
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  FC28_MUSIC_TRACKS,
  fc28MusicEvents,
  fc28MusicDuration,
  fc28MusicDegToMidi,
  fc28MusicExpand
} = require('../js/music-tracks.js');

test('ровно20 треков с уникальными id и стилями', () => {
  assert.equal(FC28_MUSIC_TRACKS.length, 20);
  const ids = new Set(FC28_MUSIC_TRACKS.map(t => t.id));
  assert.equal(ids.size, 20);
  for (const t of FC28_MUSIC_TRACKS) {
    assert.ok(t.name && t.style, 'у ' + t.id + ' нет имени или стиля');
    assert.ok(t.bpm >= 90 && t.bpm <= 180, t.id + ': bpm ' + t.bpm);
    assert.ok(t.bars >= 8, t.id + ': мало баров');
    assert.ok(Array.isArray(t.prog) && t.prog.length >= 4, t.id + ': гармония короткая');
    assert.ok(t.moods && t.moods.length >= 1, t.id + ': нет атмосферы');
    assert.ok(t.drums && t.drums.kick, t.id + ': нет бочки');
  }
});

test('пулы атмосфер закрывают меню, матч и клуб (минимум по4 трека)', () => {
  const pools = { menu: 0, match: 0, club: 0 };
  for (const t of FC28_MUSIC_TRACKS) {
    for (const m of t.moods) {
      assert.ok(pools[m] !== undefined, t.id + ': неизвестная атмосфера ' + m);
      pools[m]++;
    }
  }
  for (const key of ['menu', 'match', 'club']) {
    assert.ok(pools[key] >= 4, 'пул ' + key + ': ' + pools[key] + ' треков');
  }
});

test('каждый трек даёт события: барабаны, бас и хотя бы один мелодический голос', () => {
  for (const t of FC28_MUSIC_TRACKS) {
    const { steps, events } = fc28MusicEvents(t);
    assert.equal(steps, t.bars * 16, t.id + ': длина цикла');
    assert.ok(events.length > 100, t.id + ': слишком мало событий (' + events.length + ')');
    const voices = new Set(events.map(e => e.v));
    assert.ok(voices.has('kick') && (voices.has('snare') || voices.has('clap')), t.id + ': нет ритма');
    assert.ok(voices.has('bass'), t.id + ': нет баса');
    const melodic = ['lead', 'brass', 'strings', 'arp'].some(v => voices.has(v));
    assert.ok(melodic, t.id + ': нет мелодии');
    for (const ev of events) {
      assert.ok(ev.s >= 0 && ev.s < steps, t.id + ': шаг вне цикла');
      assert.ok(ev.vel > 0 && ev.vel <= 1.01, t.id + ': громкость ' + ev.vel);
      if (ev.midi != null) assert.ok(ev.midi >= 24 && ev.midi <= 108, t.id + ': midi ' + ev.midi);
      if (ev.midis) for (const m of ev.midis) assert.ok(m >= 24 && m <= 108, t.id + ': midi ' + m);
      if (ev.dur != null) assert.ok(ev.dur > 0, t.id + ': длина ноты ' + ev.dur);
    }
  }
});

test('все двадцать акустически различимы: bpm, лад, состав и ритм-сигнатура', () => {
  const seen = new Set();
  for (const t of FC28_MUSIC_TRACKS) {
    const { events } = fc28MusicEvents(t);
    const drums = events.filter(e => ['kick', 'snare', 'clap', 'cow'].includes(e.v))
      .map(e => e.s + ':' + e.v).join('|');
    const sig = [t.bpm, t.root, t.mode, t.style, events.length, drums].join('/');
    assert.ok(!seen.has(sig), 'дубликат сигнатуры у ' + t.id);
    seen.add(sig);
  }
  assert.equal(seen.size, 20);
});

test('длительности в живом диапазоне20–45 секунд', () => {
  for (const t of FC28_MUSIC_TRACKS) {
    const dur = fc28MusicDuration(t);
    assert.ok(dur >= 20 && dur <= 45, t.id + ': ' + dur.toFixed(1) + ' c');
  }
});

test('шкалы ступеней и расширение паттернов', () => {
  // A минор:0 → A3 (57), октава вверх →69; ступень ниже тоники → G (55).
  assert.equal(fc28MusicDegToMidi(57, 'minor', 0), 57);
  assert.equal(fc28MusicDegToMidi(57, 'minor', 7), 69);
  assert.equal(fc28MusicDegToMidi(57, 'minor', -1), 55);
  assert.equal(fc28MusicDegToMidi(55, 'major', 4), 62);
  assert.equal(fc28MusicExpand('x...', 2), 'x...'.repeat(8)); // два бара = 32 шестнадцатых
  assert.equal(fc28MusicExpand('x...x...x...x...', 1).length, 16);
  assert.equal(fc28MusicExpand('12345', 1), '12345'.padEnd(16, '12345').slice(0, 16));
});
