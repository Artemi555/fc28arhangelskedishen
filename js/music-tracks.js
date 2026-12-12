// Музыкальная библиотека FC-28: 20 оригинальных драйвовых треков.
// Каждый трек — компактная спецификация: темп, лад, гармония, барабанные
// паттерны и голоса (бас, лид, пэд, арпеджио, медные, струнные). Ни одного
// аудиофайла: ноты считаются здесь, а осцилляторы запускает движок в index.html.
//
// Данные чистые (без Web Audio) — их тестят tests/music-tracks.test.js
// и проверяльщик tools/verify-music.js, а в браузере их же читает плеер.

const FC28_MUSIC_SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10]
};

// Ступень (0 = унисон с тоникой, может уходить в октавы) → MIDI.
function fc28MusicDegToMidi(root, mode, deg) {
  const scale = FC28_MUSIC_SCALES[mode] || FC28_MUSIC_SCALES.minor;
  const len = scale.length;
  const oct = Math.floor(deg / len);
  const idx = ((deg % len) + len) % len;
  return root + oct * 12 + scale[idx];
}

// Паттерн длины16 повторяется на весь трек; готовый длинный — обрезается.
function fc28MusicExpand(pattern, bars) {
  const total = bars * 16;
  let out = pattern;
  while (out.length < total) out += pattern;
  return out.slice(0, total);
}

// Гармония: ступень баса/пэда/арпа — ОТНОСИТЕЛЬНО корняя аккорда бара,
// лид и медные задаются абсолютными ступенями.
const FC28_MUSIC_VOICING = {
  triad: [0, 2, 4],
  power: [0, 4],
  seventh: [0, 2, 4, 6],
  sus4: [0, 3, 4]
};

function fc28MusicChord(track, bar) {
  const rootDeg = track.prog[bar % track.prog.length];
  const shape = FC28_MUSIC_VOICING[track.voicing || 'triad'] || FC28_MUSIC_VOICING.triad;
  return shape.map(d => rootDeg + d);
}

// Полный список событий трека: [{ s: шаг, v: голос, midi?, midis?, dur, vel }].
// Шаг = шестнадцатая; трек живёт bars*16 шагов и зациклен.
function fc28MusicEvents(track) {
  const total = track.bars * 16;
  const out = [];
  const push = ev => { if (ev.s < total) out.push(ev); };

  // ——— Барабаны: строки из 'x' (слабо), 'X' (акцент), '.' (пауза) ———
  const drums = track.drums || {};
  for (const key of ['kick', 'snare', 'hat', 'ohat', 'clap', 'cow', 'tom', 'ride']) {
    if (!drums[key]) continue;
    const pat = fc28MusicExpand(drums[key], track.bars);
    for (let s = 0; s < total; s++) {
      const c = pat[s];
      if (c === 'x' || c === 'X') push({ s, v: key, vel: c === 'X' ? 1 : .78 });
    }
  }

  // ——— Бас: гейт по барам + смещения ступеней от корня аккорда ———
  const bass = track.bass;
  if (bass && bass.gate) {
    const gate = fc28MusicExpand(bass.gate, track.bars);
    let hit = 0;
    for (let s = 0; s < total; s++) {
      if (gate[s] !== 'x' && gate[s] !== 'X') continue;
      const bar = Math.floor(s / 16);
      const off = bass.notes && bass.notes.length ? bass.notes[hit % bass.notes.length] : 0;
      const deg = track.prog[bar % track.prog.length] + off;
      push({
        s, v: 'bass',
        midi: fc28MusicDegToMidi(track.root, track.mode, deg) + (bass.oct || 0) * 12,
        dur: bass.len || 2,
        vel: (gate[s] === 'X' ? 1 : .85) * (bass.vol != null ? bass.vol : .8)
      });
      hit++;
    }
  }

  // ——— Пэд/аккорды: гейт, ноты — ступени аккорда бара ———
  const pad = track.pad;
  if (pad && pad.gate) {
    const gate = fc28MusicExpand(pad.gate, track.bars);
    let hit = 0;
    for (let s = 0; s < total; s++) {
      if (gate[s] !== 'x' && gate[s] !== 'X') continue;
      const bar = Math.floor(s / 16);
      const chord = fc28MusicChord(track, bar);
      const shift = pad.roll ? chord[hit % chord.length] - chord[0] : 0;
      push({
        s, v: 'pad',
        midis: chord.map(d => fc28MusicDegToMidi(track.root, track.mode, d + shift) + (pad.oct || 0) * 12),
        dur: pad.len || 16,
        vel: (gate[s] === 'X' ? 1 : .9) * (pad.vol != null ? pad.vol : .5)
      });
      hit++;
    }
  }

  // ——— Арпеджио: гейт, тоны аккорда бара, направление up/down/updown ———
  const arp = track.arp;
  if (arp && arp.gate) {
    const gate = fc28MusicExpand(arp.gate, track.bars);
    const dir = arp.dir || 'up';
    let hit = 0;
    for (let s = 0; s < total; s++) {
      if (gate[s] !== 'x' && gate[s] !== 'X') continue;
      const bar = Math.floor(s / 16);
      const chord = fc28MusicChord(track, bar);
      const n = chord.length;
      let idx = hit % (n * 2 - 1 || 1);
      if (dir === 'down') idx = n * 2 - 2 - idx;
      if (dir === 'updown') {
        // up:0..n-1, down: n-2..0 → уже покрыто чередованием
      } else if (dir === 'up') idx = hit % n;
      const octAdd = idx >= n ? idx - n : idx;
      const chordIdx = idx >= n ? n - 1 - (idx - n) : idx;
      const stepDeg = chord[Math.min(chordIdx, n - 1)];
      push({
        s, v: 'arp',
        midi: fc28MusicDegToMidi(track.root, track.mode, stepDeg) + (arp.oct != null ? arp.oct : 1) * 12 + (octAdd >= n ? 12 : 0),
        dur: arp.len || 1,
        vel: (gate[s] === 'X' ? 1 : .85) * (arp.vol != null ? arp.vol : .4)
      });
      hit++;
    }
  }

  // ——— Лид / медные / струнные: мотив повторяется каждые motifBars баров ———
  const melodic = [
    ['lead', track.lead],
    ['brass', track.brass],
    ['strings', track.strings]
  ];
  for (const [voice, spec] of melodic) {
    if (!spec || !spec.notes || !spec.notes.length) continue;
    const motifBars = spec.motifBars || 4;
    const motifLen = motifBars * 16;
    for (let base = 0; base < total; base += motifLen) {
      for (const note of spec.notes) {
        const s = base + note[0];
        if (s >= total) continue;
        const deg = note[1];
        const dur = note[2] != null ? note[2] : 4;
        const vel = (note[3] != null ? note[3] : 1) * (spec.vol != null ? spec.vol : .6);
        if (voice === 'strings' && Array.isArray(deg)) {
          push({
            s, v: 'strings',
            midis: deg.map(d => fc28MusicDegToMidi(track.root, track.mode, d) + (spec.oct || 0) * 12),
            dur, vel
          });
        } else {
          push({
            s, v: voice,
            midi: fc28MusicDegToMidi(track.root, track.mode, deg) + (spec.oct || 0) * 12,
            dur, vel
          });
        }
      }
    }
  }

  out.sort((a, b) => a.s - b.s);
  return { steps: total, events: out };
}

// Длительность трека в секундах (один цикл).
function fc28MusicDuration(track) {
  return track.bars * 16 * (60 / track.bpm / 4);
}

// ————————————————————————————————————————————————————————————
// Двадцать треков. Стили: Epic Sports, Stadium Rock, EDM, Phonk, Trap,
// Bigroom, Drum & Bass, Cinematic, Football Anthems, Hybrid Orchestral,
// Techno, Synthwave, Drill-Trap, Hands-up, Future Bass, Sports Rock,
// Drumstep, Deep House, Cinematic Hybrid, Terrace Anthem.
// moods: 'menu' — меню/город, 'match' — матч, 'club' — клуб/зал.
// ————————————————————————————————————————————————————————————
const FC28_MUSIC_TRACKS = [
  //1. Эпичная спортивная: медные фанфары, струнные, армейский бой.
  {
    id: 'tribuny-severa', name: 'Трибуны Севера', style: 'Epic Sports',
    bpm: 130, root: 57, mode: 'minor', bars: 16, moods: ['menu'],
    prog: [0, 5, 2, 6, 0, 5, 2, 6, 3, 4, 0, 5, 2, 6, 4, 4],
    voicing: 'triad',
    drums: {
      kick: 'x...x...x...x...',
      snare: '....x.......x...',
      hat: 'x.x.x.x.x.x.x.x.',
      clap: '....x.......x...',
      tom: '................',
      ride: '................'
    },
    bass: { wave: 'sawtooth', oct: -1, vol: .7, cut: 520, len: 2, gate: 'x.x.x.x.x.x.x.x.', notes: [0, 0, 4, 0, 0, 2, 4, 0] },
    pad: { wave: 'sawtooth', vol: .34, cut: 1400, gate: 'x...............', len: 16 },
    brass: {
      oct: 0, vol: .5, motifBars: 4,
      notes: [
        [0, 4, 4, 1], [4, 4, 2, .8], [6, 7, 2, .9], [8, 7, 6, 1],
        [16, 6, 4, .9], [20, 4, 4, .85], [24, 5, 8, 1],
        [32, 4, 4, 1], [36, 2, 4, .9], [40, 0, 8, 1],
        [48, 2, 4, .85], [52, 4, 4, .9], [56, 4, 10, 1]
      ]
    },
    strings: { oct: 0, vol: .3, motifBars: 8, notes: [[0, [0, 2, 4], 64, .5]] },
    lead: null, arp: null, pump: false
  },

  //2. Стадионный рок: павер-аккорды, тяжёлый бит, крик гитары.
  {
    id: 'krasno-cherny', name: 'Красно-чёрный рывок', style: 'Stadium Rock',
    bpm: 145, root: 52, mode: 'minor', bars: 16, moods: ['match'],
    prog: [0, 0, 5, 6, 0, 0, 3, 4, 0, 0, 5, 6, 2, 3, 4, 4],
    voicing: 'power',
    drums: {
      kick: 'x..x.x...x.x...',
      snare: '....x.......x...',
      hat: 'xxxxxxxxxxxxxxxx',
      ohat: '..............x.',
      clap: '................'
    },
    bass: { wave: 'sawtooth', oct: -1, vol: .8, cut: 640, res: 6, len: 2, gate: 'x.x.x.x.x.x.x.x.', notes: [0, 0, 0, 0, 0, 0, 4, 2] },
    pad: null,
    lead: {
      wave: 'square', oct: 0, vol: .4, cut: 2600, det: 12, motifBars: 4,
      notes: [
        [0, 7, 2, .9], [2, 6, 2, .85], [4, 4, 4, 1], [8, 4, 2, .9], [10, 5, 2, .9], [12, 6, 4, 1],
        [16, 7, 4, .95], [20, 9, 2, .9], [22, 7, 2, .9], [24, 6, 8, 1],
        [32, 4, 2, .9], [34, 5, 2, .9], [36, 6, 4, .95], [40, 7, 4, 1], [44, 6, 4, .9],
        [48, 4, 4, .95], [52, 2, 4, .9], [56, 0, 8, 1]
      ]
    },
    arp: null, brass: null, strings: null, pump: false
  },

  //3. Энергичный EDM: четыре на четыре, плак-арп, боковая цепь.
  {
    id: 'neonovyy-rivok', name: 'Неоновый рывок', style: 'EDM',
    bpm: 128, root: 53, mode: 'minor', bars: 16, moods: ['match'],
    prog: [0, 0, 3, 4, 0, 0, 5, 6, 0, 0, 3, 4, 2, 3, 4, 4],
    voicing: 'triad',
    drums: {
      kick: 'x...x...x...x...',
      snare: '....x.......x...',
      hat: '..x...x...x...x.',
      ohat: '..............x.',
      clap: '....x.......x...'
    },
    bass: { wave: 'sawtooth', oct: -1, vol: .75, cut: 480, res: 8, len: 2, gate: 'x...x...x...x...', notes: [0] },
    pad: { wave: 'sawtooth', vol: .4, cut: 1800, gate: 'x...x...x...x...', len: 4 },
    arp: { wave: 'square', oct: 1, vol: .33, len: 1, dir: 'up', gate: 'x.x.x.x.x.x.x.x.' },
    lead: {
      wave: 'sawtooth', oct: 0, vol: .34, cut: 3000, det: 10, motifBars: 4,
      notes: [
        [0, 7, 4, .9], [4, 6, 2, .8], [6, 4, 2, .8], [8, 6, 8, 1],
        [16, 7, 4, .9], [20, 9, 4, .95], [24, 7, 8, .9],
        [32, 4, 2, .85], [34, 6, 2, .85], [36, 7, 4, .95], [40, 9, 8, 1],
        [48, 11, 4, .9], [52, 9, 4, .9], [56, 7, 8, .95]
      ]
    },
    brass: null, strings: null, pump: true
  },

  //4. Агрессивный фонк: коровий колокол, восьмиструнный саб, фригиец.
  {
    id: 'fonk-za-vorotami', name: 'Фонк за воротами', style: 'Phonk',
    bpm: 132, root: 50, mode: 'phrygian', bars: 16, moods: ['match'],
    prog: [0, 0, 1, 0, 0, 0, 6, 5, 0, 0, 1, 0, 3, 2, 1, 0],
    voicing: 'power',
    drums: {
      kick: 'x.....x...x.....',
      snare: '....x.......x...',
      hat: 'x.xxx.x.x.xxx.x.',
      cow: 'x..x..x...x.x...',
      ohat: '..............x.'
    },
    bass: { wave: 'sine808', oct: -1, vol: .9, cut: 300, len: 4, glide: 6, gate: 'x.......x...x...', notes: [0, 0, 6] },
    pad: { wave: 'sawtooth', vol: .22, cut: 900, gate: 'x...............', len: 16 },
    lead: {
      wave: 'square', oct: 0, vol: .3, cut: 2200, det: 6, motifBars: 4,
      notes: [
        [0, 0, 2, .9], [2, 1, 2, .95], [4, 0, 4, .9], [8, 4, 2, .85], [10, 3, 2, .85], [12, 1, 4, .95],
        [16, 0, 4, .9], [20, 1, 2, .9], [22, 2, 2, .9], [24, 1, 8, .95],
        [32, 0, 2, .9], [34, 1, 2, .95], [36, 0, 4, .9], [40, 6, 4, .9], [44, 4, 4, .9],
        [48, 3, 4, .9], [52, 1, 4, .9], [56, 0, 8, 1]
      ]
    },
    arp: null, brass: null, strings: null, pump: false
  },

  //5. Трэп: редкая бочка, тройные хэты, тёмный лид.
  {
    id: 'kapyushon', name: 'Капюшон', style: 'Trap',
    bpm: 140, root: 55, mode: 'minor', bars: 16, moods: ['menu'],
    prog: [0, 0, 5, 4, 0, 0, 3, 4],
    voicing: 'triad',
    drums: {
      kick: 'x.......x..x....',
      snare: '........x.......',
      hat: 'x..x.x.x.x..xxx.',
      ohat: '..........x.....',
      clap: '........x.......'
    },
    bass: { wave: 'sine808', oct: -1, vol: .9, cut: 260, len: 8, glide: 10, gate: 'x.......x.......', notes: [0, 4] },
    pad: { wave: 'sawtooth', vol: .26, cut: 1100, gate: 'x...............', len: 16 },
    lead: {
      wave: 'triangle', oct: 0, vol: .4, cut: 2000, det: 4, motifBars: 4,
      notes: [
        [0, 7, 3, .8], [4, 5, 2, .75], [6, 4, 2, .8], [8, 5, 6, .9],
        [16, 4, 3, .8], [20, 2, 3, .8], [24, 0, 8, .95],
        [32, 7, 2, .85], [34, 9, 2, .85], [36, 7, 4, .9], [40, 5, 8, .95],
        [48, 4, 4, .85], [52, 5, 4, .9], [56, 4, 8, .95]
      ]
    },
    arp: null, brass: null, strings: null, pump: false
  },

  //6. Биг-рум: супер-соу-аккорды, эйфорический лид, разгон.
  {
    id: 'festival', name: 'Фестиваль', style: 'EDM Bigroom',
    bpm: 130, root: 48, mode: 'minor', bars: 16, moods: ['menu'],
    prog: [0, 6, 3, 4, 0, 6, 5, 4, 0, 6, 3, 4, 2, 3, 4, 4],
    voicing: 'triad',
    drums: {
      kick: 'x...x...x...x...',
      snare: '....x.......x...',
      hat: '..x...x...x...x.',
      clap: '....x.......x...',
      ohat: '..............x.',
      tom: '................'
    },
    bass: { wave: 'sawtooth', oct: -1, vol: .8, cut: 420, res: 10, len: 2, gate: 'x...x...x...x...', notes: [0] },
    pad: { wave: 'sawtooth', vol: .45, cut: 2200, gate: 'x...x...x...x...', len: 4 },
    lead: {
      wave: 'sawtooth', oct: 0, vol: .36, cut: 3400, det: 14, motifBars: 4,
      notes: [
        [0, 7, 4, 1], [4, 7, 2, .9], [6, 9, 2, .95], [8, 11, 8, 1],
        [16, 9, 4, .95], [20, 7, 4, .9], [24, 6, 8, .95],
        [32, 4, 4, .9], [36, 6, 4, .95], [40, 7, 8, 1],
        [48, 11, 4, .95], [52, 9, 4, .9], [56, 7, 8, .95]
      ]
    },
    arp: { wave: 'square', oct: 1, vol: .3, len: 1, dir: 'updown', gate: 'x.x.x.x.x.x.x.x.' },
    brass: null, strings: null, pump: true
  },

  //7. Драм-н-бейс: брейкбит, быстрый рул, тянущийся бас.
  {
    id: 'sprint-174', name: 'Спринт 174', style: 'Drum & Bass',
    bpm: 174, root: 53, mode: 'minor', bars: 16, moods: ['match'],
    prog: [0, 0, 4, 3, 0, 0, 5, 6, 0, 0, 4, 3, 2, 1, 5, 6],
    voicing: 'power',
    drums: {
      kick: 'x.......x.......',
      snare: '....x.......x.x.',
      hat: 'x.xxx.x.x.xxx.xx',
      ohat: '..........x.....',
      clap: '................'
    },
    bass: { wave: 'sawtooth', oct: -1, vol: .7, cut: 380, res: 12, len: 3, gate: 'x..x..x.x..x..x.', notes: [0, 0, 4, 0, 6, 4] },
    pad: { wave: 'sawtooth', vol: .24, cut: 1500, gate: 'x...............', len: 16 },
    lead: {
      wave: 'sawtooth', oct: 0, vol: .3, cut: 2800, det: 9, motifBars: 4,
      notes: [
        [0, 9, 2, .85], [2, 7, 2, .8], [4, 6, 4, .9], [8, 4, 4, .85], [12, 6, 4, .9],
        [16, 7, 4, .95], [20, 9, 4, .9], [24, 11, 8, 1],
        [32, 9, 2, .85], [34, 11, 2, .9], [36, 9, 4, .9], [40, 7, 8, .95],
        [48, 6, 4, .9], [52, 4, 4, .85], [56, 6, 8, .95]
      ]
    },
    arp: null, brass: null, strings: null, pump: false
  },

  //8. Кинематографический выход на поле: литавры, струнные, медные.
  {
    id: 'vyhod-na-pole', name: 'Выход на поле', style: 'Cinematic',
    bpm: 95, root: 50, mode: 'minor', bars: 16, moods: ['menu'],
    prog: [0, 0, 5, 6, 0, 0, 3, 4, 0, 5, 2, 6, 0, 0, 4, 4],
    voicing: 'triad',
    drums: {
      kick: 'x.......x.......',
      snare: '............x...',
      hat: '................',
      tom: 'x.......x...x...',
      ride: '................'
    },
    bass: { wave: 'triangle', oct: -1, vol: .7, cut: 400, len: 8, gate: 'x.......x.......', notes: [0, 4] },
    pad: { wave: 'sawtooth', vol: .36, cut: 1300, gate: 'x...............', len: 16 },
    strings: {
      oct: 0, vol: .42, motifBars: 8,
      notes: [[0, [0, 2, 4], 64, .55], [64, [5, 0, 2], 64, .5], [128, [3, 5, 0], 64, .55]]
    },
    brass: {
      oct: 0, vol: .4, motifBars: 8,
      notes: [[0, 4, 8, .9], [16, 7, 8, .95], [32, 6, 8, .9], [48, 4, 16, 1], [80, 5, 8, .9], [96, 7, 24, 1]]
    },
    lead: null, arp: null, pump: false
  },

  //9. Футбольный гимн: маршевая мажорная мелодия, хлопки, «оле».
  {
    id: 'ole-ole', name: 'Оле, оле!', style: 'Football Anthem',
    bpm: 124, root: 55, mode: 'major', bars: 16, moods: ['menu', 'club'],
    prog: [0, 4, 3, 4, 0, 4, 3, 4, 0, 5, 3, 4, 0, 4, 3, 0],
    voicing: 'triad',
    drums: {
      kick: 'x...x...x...x...',
      snare: '....x.......x...',
      hat: 'x.x.x.x.x.x.x.x.',
      clap: '..x...x...x...x.',
      ohat: '..............x.'
    },
    bass: { wave: 'triangle', oct: -1, vol: .7, cut: 560, len: 2, gate: 'x.x.x.x.x.x.x.x.', notes: [0, 0, 4, 0] },
    pad: { wave: 'square', vol: .26, cut: 1600, gate: 'x.......x.......', len: 8 },
    lead: {
      wave: 'square', oct: 0, vol: .4, cut: 2600, det: 6, motifBars: 4,
      notes: [
        [0, 4, 4, 1], [4, 4, 2, .9], [6, 5, 2, .9], [8, 7, 8, 1],
        [16, 5, 4, .95], [20, 4, 4, .9], [24, 2, 8, .95],
        [32, 4, 2, .9], [34, 5, 2, .9], [36, 7, 4, 1], [40, 9, 8, 1],
        [48, 7, 4, .95], [52, 5, 4, .9], [56, 4, 8, 1]
      ]
    },
    arp: null, brass: null, strings: null, pump: false
  },

  //10. Гибрид: оркестровые удары поверх нейро-баса.
  {
    id: 'stal-i-kabel', name: 'Сталь и кабель', style: 'Hybrid Orchestral',
    bpm: 132, root: 48, mode: 'minor', bars: 16, moods: ['match'],
    prog: [0, 0, 5, 6, 0, 0, 3, 4, 0, 0, 5, 6, 2, 2, 4, 4],
    voicing: 'triad',
    drums: {
      kick: 'x...x...x.x.x...',
      snare: '....x.......x...',
      hat: 'x.x.x.x.x.x.x.x.',
      tom: '..............x.',
      clap: '....x.......x...'
    },
    bass: { wave: 'sawtooth', oct: -1, vol: .8, cut: 340, res: 14, len: 2, gate: 'x.x.xx..x.x.xx..', notes: [0, 0, 6, 0, 4, 0, 2, 0] },
    pad: { wave: 'sawtooth', vol: .3, cut: 1200, gate: 'x...............', len: 16 },
    brass: {
      oct: 0, vol: .5, motifBars: 4,
      notes: [
        [0, 0, 6, 1], [8, 0, 2, .9], [10, 4, 6, .95],
        [16, 6, 6, .95], [24, 4, 8, .9],
        [32, 0, 6, 1], [40, 2, 4, .9], [44, 4, 4, .95], [48, 6, 16, 1]
      ]
    },
    lead: null, arp: { wave: 'square', oct: 1, vol: .26, len: 1, dir: 'down', gate: '..x...x...x...x.' },
    strings: null, pump: false
  },

  //11. Техно: катящиеся хэты, стаб-аккорды, ровный драйв.
  {
    id: 'metronom-severa', name: 'Метроном Севера', style: 'Techno',
    bpm: 126, root: 57, mode: 'minor', bars: 16, moods: ['club'],
    prog: [0, 0, 0, 5, 0, 0, 3, 6, 0, 0, 0, 5, 2, 3, 4, 6],
    voicing: 'power',
    drums: {
      kick: 'x...x...x...x...',
      hat: 'x.x.x.x.x.x.x.x.',
      ohat: '..x...x...x...x.',
      clap: '....x.......x...',
      snare: '................'
    },
    bass: { wave: 'sawtooth', oct: -1, vol: .7, cut: 420, res: 9, len: 1, gate: 'x.x.x.x.x.x.x.x.', notes: [0] },
    pad: { wave: 'sawtooth', vol: .34, cut: 1700, gate: 'x...x...x...x...', len: 4 },
    lead: null,
    arp: { wave: 'sawtooth', oct: 1, vol: .3, len: 1, dir: 'up', gate: '....x.......x...' },
    brass: null, strings: null, pump: true
  },

  //12. Синтвейв: арпеджио, ворота-снейр, ночной неон.
  {
    id: 'nochnaya-tribuna', name: 'Ночная трибуна', style: 'Synthwave',
    bpm: 112, root: 59, mode: 'minor', bars: 16, moods: ['club', 'menu'],
    prog: [0, 5, 3, 6, 0, 5, 3, 4, 0, 5, 2, 6, 3, 4, 5, 6],
    voicing: 'triad',
    drums: {
      kick: 'x...x...x...x...',
      snare: '....x.......x...',
      hat: 'x.x.x.x.x.x.x.x.',
      ohat: '..............x.'
    },
    bass: { wave: 'sawtooth', oct: -1, vol: .7, cut: 500, res: 6, len: 2, gate: 'x.x.x.x.x.x.x.x.', notes: [0, 0, 4, 0] },
    pad: { wave: 'sawtooth', vol: .34, cut: 1500, gate: 'x...............', len: 16 },
    arp: { wave: 'square', oct: 1, vol: .34, len: 1, dir: 'updown', gate: 'x.x.x.x.x.x.x.x.' },
    lead: {
      wave: 'sawtooth', oct: 0, vol: .3, cut: 2400, det: 8, motifBars: 4,
      notes: [
        [0, 4, 6, .85], [8, 5, 4, .85], [12, 7, 4, .9],
        [16, 9, 8, .95], [24, 7, 8, .9],
        [32, 5, 6, .85], [40, 4, 4, .85], [44, 2, 4, .85], [48, 4, 16, .95]
      ]
    },
    brass: null, strings: null, pump: false
  },

  //13. Дрилл-контратака: тёмный лид, редкая бочка, фригийские ходы.
  {
    id: 'kontrataka', name: 'Контратака', style: 'Trap Drill',
    bpm: 142, root: 51, mode: 'phrygian', bars: 16, moods: ['match'],
    prog: [0, 0, 1, 0, 0, 6, 5, 1, 0, 0, 1, 0, 3, 2, 1, 0],
    voicing: 'power',
    drums: {
      kick: 'x.....x...x..x..',
      snare: '........x.......',
      hat: 'x..xx..x.x..xxxx',
      ohat: '..........x.....',
      clap: '........x.......'
    },
    bass: { wave: 'sine808', oct: -1, vol: .9, cut: 240, len: 6, glide: 12, gate: 'x.......x...x...', notes: [0, 1, 0] },
    pad: { wave: 'sawtooth', vol: .2, cut: 800, gate: 'x...............', len: 16 },
    lead: {
      wave: 'square', oct: 0, vol: .3, cut: 1900, det: 5, motifBars: 4,
      notes: [
        [0, 0, 3, .9], [4, 1, 3, .95], [8, 0, 4, .9], [12, 6, 4, .85],
        [16, 5, 4, .9], [20, 4, 4, .85], [24, 1, 8, .95],
        [32, 0, 3, .9], [36, 1, 3, .95], [40, 0, 4, .9], [44, 3, 4, .85],
        [48, 2, 4, .9], [52, 1, 4, .9], [56, 0, 8, 1]
      ]
    },
    arp: null, brass: null, strings: null, pump: false
  },

  //14. Хэндс-ап: искажённая бочка, эйфорический лид, размах.
  {
    id: 'severny-reyv', name: 'Северный рейв', style: 'Hands-up',
    bpm: 150, root: 57, mode: 'minor', bars: 16, moods: ['match', 'club'],
    prog: [0, 5, 3, 6, 0, 5, 3, 4, 0, 5, 3, 6, 2, 3, 4, 4],
    voicing: 'triad',
    drums: {
      kick: 'x...x...x...x...',
      snare: '....x.......x...',
      hat: '..x...x...x...x.',
      clap: '....x.......x...',
      ohat: '..............x.'
    },
    bass: { wave: 'sawtooth', oct: -1, vol: .8, cut: 460, res: 10, len: 2, gate: 'x.x.x.x.x.x.x.x.', notes: [0, 0, 4, 0] },
    pad: { wave: 'sawtooth', vol: .38, cut: 2000, gate: 'x...x...x...x...', len: 4 },
    lead: {
      wave: 'sawtooth', oct: 0, vol: .36, cut: 3200, det: 12, motifBars: 4,
      notes: [
        [0, 7, 2, .95], [2, 7, 2, .9], [4, 9, 4, 1], [8, 7, 4, .95], [12, 6, 4, .9],
        [16, 4, 4, .95], [20, 6, 4, .95], [24, 7, 8, 1],
        [32, 9, 4, .95], [36, 7, 4, .9], [40, 6, 4, .9], [44, 4, 4, .9],
        [48, 2, 4, .9], [52, 4, 4, .95], [56, 7, 8, 1]
      ]
    },
    arp: { wave: 'square', oct: 1, vol: .28, len: 1, dir: 'up', gate: 'x.x.x.x.x.x.x.x.' },
    brass: null, strings: null, pump: true
  },

  //15. Фьючер-бас: широкий пэд, чистые плаки, воздушный лид.
  {
    id: 'volna-pobedy', name: 'Волна победы', style: 'Future Bass',
    bpm: 145, root: 48, mode: 'major', bars: 16, moods: ['menu'],
    prog: [0, 5, 3, 4, 0, 5, 3, 4, 0, 5, 2, 6, 3, 4, 5, 4],
    voicing: 'seventh',
    drums: {
      kick: 'x.......x...x...',
      snare: '....x.......x...',
      hat: 'x.x.x.x.x.x.x.x.',
      clap: '....x.......x...',
      ohat: '..............x.'
    },
    bass: { wave: 'sine', oct: -1, vol: .8, cut: 340, len: 4, gate: 'x.......x...x...', notes: [0, 4, 0] },
    pad: { wave: 'sawtooth', vol: .42, cut: 1900, gate: 'x.......x.......', len: 8 },
    arp: { wave: 'triangle', oct: 1, vol: .34, len: 2, dir: 'updown', gate: 'x.x.x.x.x.x.x.x.' },
    lead: {
      wave: 'sine', oct: 0, vol: .4, cut: 3000, det: 6, motifBars: 4,
      notes: [
        [0, 7, 4, .9], [4, 9, 4, .95], [8, 11, 8, 1],
        [16, 9, 4, .95], [20, 7, 4, .9], [24, 6, 8, .95],
        [32, 4, 4, .9], [36, 6, 4, .9], [40, 7, 8, .95],
        [48, 9, 4, .95], [52, 11, 4, .95], [56, 12, 8, 1]
      ]
    },
    brass: null, strings: null, pump: true
  },

  //16. Спортивный рок-дерби: риффа, стадионные хлопки.
  {
    id: 'derbi', name: 'Дерби', style: 'Sports Rock',
    bpm: 138, root: 50, mode: 'major', bars: 16, moods: ['match'],
    prog: [0, 0, 4, 5, 0, 0, 3, 4, 0, 0, 4, 5, 3, 4, 0, 0],
    voicing: 'power',
    drums: {
      kick: 'x..x.x...x..x.x.',
      snare: '....x.......x...',
      hat: 'xxxxxxxxxxxxxxxx',
      clap: '..x...x...x...x.',
      ohat: '..............x.'
    },
    bass: { wave: 'sawtooth', oct: -1, vol: .75, cut: 600, res: 6, len: 2, gate: 'x.x.x.x.x.x.x.x.', notes: [0, 0, 4, 0] },
    lead: {
      wave: 'square', oct: 0, vol: .38, cut: 2500, det: 10, motifBars: 4,
      notes: [
        [0, 0, 2, .9], [2, 2, 2, .9], [4, 4, 4, 1], [8, 4, 2, .9], [10, 5, 2, .9], [12, 7, 4, .95],
        [16, 9, 4, 1], [20, 7, 4, .95], [24, 4, 8, .95],
        [32, 5, 2, .9], [34, 7, 2, .9], [36, 9, 4, .95], [40, 11, 8, 1],
        [48, 9, 4, .95], [52, 7, 4, .9], [56, 5, 8, .95]
      ]
    },
    pad: { wave: 'square', vol: .24, cut: 1500, gate: 'x.......x.......', len: 8 },
    arp: null, brass: null, strings: null, pump: false
  },

  //17. Драмстеп: халф-тайм бой, растущий бас, тяжёлый лид.
  {
    id: 'led-i-iskry', name: 'Лёд и искры', style: 'Drumstep',
    bpm: 170, root: 52, mode: 'minor', bars: 16, moods: ['match'],
    prog: [0, 0, 5, 6, 0, 0, 3, 4, 0, 0, 5, 6, 2, 3, 4, 4],
    voicing: 'power',
    drums: {
      kick: 'x.......x...x...',
      snare: '........x.......',
      hat: 'x.x.x.x.x.x.x.x.',
      ohat: '..........x.....',
      tom: '..............x.'
    },
    bass: { wave: 'sawtooth', oct: -1, vol: .8, cut: 300, res: 16, len: 6, gate: 'x.......x..x....', notes: [0, 6, 0] },
    pad: { wave: 'sawtooth', vol: .26, cut: 1100, gate: 'x...............', len: 16 },
    lead: {
      wave: 'sawtooth', oct: 0, vol: .34, cut: 2400, det: 14, motifBars: 4,
      notes: [
        [0, 0, 4, .95], [4, 1, 2, .9], [6, 0, 2, .9], [8, 6, 8, 1],
        [16, 5, 4, .9], [20, 4, 4, .9], [24, 0, 8, .95],
        [32, 0, 4, .95], [36, 2, 4, .9], [40, 4, 4, .95], [44, 6, 4, .95],
        [48, 7, 4, .95], [52, 6, 4, .9], [56, 4, 8, .95]
      ]
    },
    arp: null, brass: null, strings: null, pump: false
  },

  //18. Дип-хаус: свингующий бас, тёплые стабы, разминка.
  {
    id: 'razminka', name: 'Разминка', style: 'Deep House',
    bpm: 122, root: 53, mode: 'minor', bars: 16, moods: ['club'],
    prog: [0, 3, 4, 3, 0, 3, 5, 4, 0, 3, 4, 3, 2, 5, 4, 3],
    voicing: 'seventh',
    drums: {
      kick: 'x...x...x...x...',
      hat: '..x...x...x...x.',
      clap: '....x.......x...',
      ohat: '..............x.',
      snare: '................'
    },
    bass: { wave: 'sine', oct: -1, vol: .75, cut: 420, len: 3, gate: '..x...x...x...x.', notes: [0, 4, 0, 6] },
    pad: { wave: 'sawtooth', vol: .3, cut: 1500, gate: 'x.......x.......', len: 8 },
    arp: { wave: 'triangle', oct: 1, vol: .3, len: 2, dir: 'up', gate: '....x.......x...' },
    lead: {
      wave: 'sine', oct: 0, vol: .34, cut: 2600, det: 4, motifBars: 4,
      notes: [
        [0, 4, 6, .8], [8, 6, 4, .85], [12, 7, 4, .85],
        [16, 9, 8, .9], [24, 7, 8, .85],
        [32, 6, 6, .85], [40, 4, 4, .8], [44, 3, 4, .85], [48, 4, 16, .9]
      ]
    },
    brass: null, strings: null, pump: true
  },

  //19. Кинематогический гибрид: хоровой пэд, нарастающий билд.
  {
    id: 'finalnyy-svistok', name: 'Финальный свисток', style: 'Cinematic Hybrid',
    bpm: 100, root: 57, mode: 'minor', bars: 16, moods: ['menu'],
    prog: [0, 5, 3, 6, 0, 5, 3, 4, 0, 5, 2, 6, 3, 4, 5, 4],
    voicing: 'triad',
    drums: {
      kick: 'x.......x.......',
      snare: '........x.......',
      hat: '................',
      tom: 'x.......x...x...',
      clap: '............x...'
    },
    bass: { wave: 'triangle', oct: -1, vol: .7, cut: 380, len: 8, gate: 'x.......x.......', notes: [0, 4] },
    pad: { wave: 'sawtooth', vol: .4, cut: 1600, gate: 'x...............', len: 16 },
    strings: {
      oct: 0, vol: .38, motifBars: 8,
      notes: [[0, [0, 2, 4], 64, .5], [64, [3, 5, 0], 64, .5], [128, [6, 1, 3], 64, .55]]
    },
    brass: {
      oct: 0, vol: .42, motifBars: 8,
      notes: [[0, 7, 16, .85], [32, 6, 16, .9], [64, 4, 8, .95], [72, 7, 8, .95], [80, 9, 32, 1], [128, 7, 32, 1]]
    },
    lead: null, arp: null, pump: false
  },

  //20. Гимн болельщиков: террасная мелодия, хлопки, крик трибун.
  {
    id: 'himn-bolelschikov', name: 'Гимн болельщиков', style: 'Terrace Anthem',
    bpm: 126, root: 53, mode: 'major', bars: 16, moods: ['club', 'menu'],
    prog: [0, 3, 4, 0, 0, 3, 4, 5, 0, 3, 4, 0, 5, 4, 3, 0],
    voicing: 'triad',
    drums: {
      kick: 'x...x...x...x...',
      snare: '....x.......x...',
      hat: 'x.x.x.x.x.x.x.x.',
      clap: '..x...x...x...x.',
      ohat: '..............x.'
    },
    bass: { wave: 'triangle', oct: -1, vol: .7, cut: 540, len: 2, gate: 'x.x.x.x.x.x.x.x.', notes: [0, 0, 4, 0] },
    pad: { wave: 'square', vol: .28, cut: 1700, gate: 'x.......x.......', len: 8 },
    lead: {
      wave: 'square', oct: 0, vol: .42, cut: 2700, det: 7, motifBars: 4,
      notes: [
        [0, 0, 4, 1], [4, 2, 2, .9], [6, 4, 2, .9], [8, 4, 8, 1],
        [16, 5, 4, .95], [20, 4, 4, .9], [24, 2, 8, .95],
        [32, 4, 2, .9], [34, 5, 2, .9], [36, 7, 4, 1], [40, 9, 8, 1],
        [48, 7, 4, .95], [52, 4, 4, .9], [56, 0, 8, 1]
      ]
    },
    arp: null, brass: null, strings: null, pump: false
  }
];

// В браузере эти объявления видны инлайн-скрипту как глобальные; в Node — через require.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    FC28_MUSIC_TRACKS,
    FC28_MUSIC_SCALES,
    fc28MusicEvents,
    fc28MusicDuration,
    fc28MusicDegToMidi,
    fc28MusicExpand
  };
}
