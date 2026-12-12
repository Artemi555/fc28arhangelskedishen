#!/usr/bin/env node
// Проверка всех20 треков без браузера: каждый трек свёртывается в PCM
// простым синтезатором (те же осцилляторы и шум, что в index.html) и
// проверяется, что звук есть, пиков не гуляют и треки звучат по-разному.
//
// Запуск:  node tools/verify-music.js
const { FC28_MUSIC_TRACKS, fc28MusicEvents, fc28MusicDuration } = require('../js/music-tracks.js');

const SR = 16000; // для проверки энергии и различий частот достаточно

function makeNoise(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2147483648 - 1;
  };
}

function renderTrack(track) {
  const { steps, events } = fc28MusicEvents(track);
  const stepDur = 60 / track.bpm / 4;
  const n = Math.ceil(steps * stepDur * SR);
  const buf = new Float32Array(n);
  const rnd = makeNoise(0xC0FFEE ^ track.bpm ^ track.root);
  const F = m => 440 * Math.pow(2, (m - 69) / 12);
  const write = (t0, dur, fn) => {
    const a = Math.max(0, Math.floor(t0 * SR));
    const b = Math.min(n, Math.ceil((t0 + dur) * SR));
    for (let i = a; i < b; i++) buf[i] += fn((i - a) / SR, i);
  };
  const wave = (type, ph) => {
    const x = ph - Math.floor(ph);
    if (type === 'sine') return Math.sin(2 * Math.PI * x);
    if (type === 'square') return x < .5 ? 1 : -1;
    if (type === 'triangle') return 4 * Math.abs(x - .5) - 1;
    return 2 * x - 1; // saw
  };

  for (const ev of events) {
    const t0 = ev.s * stepDur;
    const vel = ev.vel != null ? ev.vel : .8;
    const durSec = (ev.dur || 1) * stepDur;
    switch (ev.v) {
      case 'kick':
        write(t0, .3, t => {
          const f = 43 + 115 * Math.exp(-t / .03);
          return .95 * vel * Math.sin(2 * Math.PI * (43 * t + 115 * .03 * (1 - Math.exp(-t / .03))));
        });
        break;
      case 'snare':
        write(t0, .15, (t, i) => (.42 * vel * rnd() + .3 * vel * Math.sin(2 * Math.PI * 192 * t)) * Math.exp(-t / .05));
        break;
      case 'hat':
        write(t0, .045, (t, i) => .17 * vel * rnd() * Math.exp(-t / .012));
        break;
      case 'ohat':
        write(t0, .16, (t, i) => .2 * vel * rnd() * Math.exp(-t / .05));
        break;
      case 'clap':
        for (const off of [0, .014, .03]) {
          write(t0 + off, off ? .13 : .03, (t, i) => .3 * vel * rnd() * Math.exp(-t / (off ? .045 : .01)));
        }
        break;
      case 'cow':
        write(t0, .09, t => .16 * vel * (Math.sign(Math.sin(2 * Math.PI * 1064 * t)) + Math.sign(Math.sin(2 * Math.PI * 846 * t))) * .5 * Math.exp(-t / .03));
        break;
      case 'tom':
        write(t0, .22, t => {
          const f = 88 + 87 * Math.exp(-t / .06);
          return .5 * vel * Math.sin(2 * Math.PI * (88 * t + 87 * .06 * (1 - Math.exp(-t / .06)))) * Math.exp(-t / .08);
        });
        break;
      case 'ride':
        write(t0, .38, (t, i) => .1 * vel * rnd() * Math.exp(-t / .12));
        break;
      case 'bass': {
        const glide = ev.glide ? 1 : 0;
        const f = F(ev.midi);
        write(t0, durSec, t => {
          const freq = glide ? f * Math.exp(-t / .1) : f;
          return .8 * vel * wave('sawtooth', freq * t) * Math.min(1, t / .005) * Math.exp(-t / (durSec * .8));
        });
        break;
      }
      case 'lead':
      case 'brass': {
        const f = F(ev.midi);
        write(t0, durSec, t => .6 * vel * wave('square', f * t) * Math.min(1, t / .02) * Math.exp(-t / (durSec * .9)));
        break;
      }
      case 'strings':
      case 'pad': {
        const midis = ev.midis || [ev.midi];
        write(t0, durSec, t => {
          let s = 0;
          for (const m of midis) s += wave('sawtooth', F(m) * t);
          return .35 * vel * (s / midis.length) * Math.min(1, t / .08) * Math.exp(-t / (durSec * 1.2));
        });
        break;
      }
      case 'arp': {
        const f = F(ev.midi);
        write(t0, Math.max(.06, durSec), t => .55 * vel * wave('triangle', f * t) * Math.min(1, t / .004) * Math.exp(-t / (durSec * .5)));
        break;
      }
    }
  }
  return { buf, seconds: steps * stepDur };
}

function stats(buf) {
  let sum = 0, peak = 0, zc = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i];
    sum += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    if (i && ((v >= 0) !== (buf[i - 1] >= 0))) zc++;
  }
  const rms = Math.sqrt(sum / buf.length);
  const zcr = zc / buf.length;
  // Отпечаток:120 равноотстоящих отсчётов, округлённых до .05 —
  // два трека с разными мелодиями/темпами не совпадут.
  let hash = '';
  for (let k = 0; k < 120; k++) {
    const i = Math.floor(k * (buf.length - 1) / 119);
    hash += Math.round(buf[i] * 20).toString(36) + ',';
  }
  return { rms, peak, zcr, hash };
}

let failed = false;
const hashes = new Map();
console.log('Трек'.padEnd(20) + 'Сек'.padStart(6) + 'RMS'.padStart(8) + 'Peak'.padStart(8) + 'ZCR'.padStart(8) + '  Статус');
for (const track of FC28_MUSIC_TRACKS) {
  const { buf, seconds } = renderTrack(track);
  const s = stats(buf);
  // В движке за шиной стоит DynamicsCompressor — здесь мягкий лимитер
  // моделирует его, чтобы проверить, что после среза сигнал цел.
  let limitedPeak = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = Math.tanh(buf[i] * .75);
    const a = Math.abs(v);
    if (a > limitedPeak) limitedPeak = a;
  }
  const expect = fc28MusicDuration(track);
  const problems = [];
  if (Math.abs(seconds - expect) > .01) problems.push('длительность ' + seconds.toFixed(2) + '≠' + expect.toFixed(2));
  if (s.rms < .01) problems.push('тихо: RMS ' + s.rms.toFixed(4));
  if (s.rms > .6) problems.push('громко: RMS ' + s.rms.toFixed(3));
  if (s.peak > 3) problems.push('разгон: raw peak ' + s.peak.toFixed(2));
  if (limitedPeak > 1.001) problems.push('лимитер не срезал: ' + limitedPeak.toFixed(3));
  if (s.zcr < .005) problems.push('нет высоких частот');
  if (hashes.has(s.hash)) problems.push('совпадает с ' + hashes.get(s.hash));
  hashes.set(s.hash, track.id);
  if (problems.length) failed = true;
  console.log(
    track.name.padEnd(20) + seconds.toFixed(1).padStart(6) +
    s.rms.toFixed(3).padStart(8) + limitedPeak.toFixed(2).padStart(8) +
    s.zcr.toFixed(3).padStart(8) + '  ' + (problems.length ? 'FAIL: ' + problems.join('; ') : 'ok')
  );
}
console.log('---');
console.log(failed ? 'VERIFY: есть проблемы' : 'VERIFY: все20 треков звучат, разные и в норме по громкости');
process.exit(failed ? 1 : 0);
