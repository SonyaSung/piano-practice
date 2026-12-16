import assert from 'node:assert/strict';
import test from 'node:test';
import { displayHandView, handCommand, makeHandView, readHandViews } from '../src/handViews.ts';
import { estimatePitch, pitchMatchRejection, semitoneDifference, stablePitch } from '../src/pitchMatch.ts';
import { voicePlayback } from '../src/voicePlayback.ts';

for (const phrase of ['看左手', '請切左手', '看左邊', '左手視角', '看左边']) {
  test(phrase, () => assert.deepEqual(handCommand(phrase), { hand: 'left', delta: 0 }));
}
for (const phrase of ['看右手', '切到右手', '看右邊', '右手视角']) {
  test(phrase, () => assert.deepEqual(handCommand(phrase), { hand: 'right', delta: 0 }));
}
test('zoom directions and exact match', () => {
  assert.deepEqual(handCommand('放大左手畫面'), { hand: 'left', delta: 0.5 });
  assert.deepEqual(handCommand('缩小右手'), { hand: 'right', delta: -0.5 });
  assert.equal(handCommand('不要放大左手'), null);
});
test('same view across player sizes, zoom about saved center', () => {
  const v = makeHandView(2, 20, -10, 320, 180);
  assert.deepEqual(displayHandView(v, 2, 640, 360), { x: 40, y: -20 });
  assert.deepEqual(displayHandView(v, 3, 640, 360), { x: 60, y: -30 });
  assert.deepEqual(displayHandView(v, 1, 640, 360), { x: 0, y: 0 });
});
test('bad saved data cannot move the player', () => {
  globalThis.localStorage = { getItem: () => '{"left":{"zoom":2,"x":0.05,"y":0},"right":{"zoom":100,"x":0,"y":0}}' };
  assert.deepEqual(readHandViews('example'), { left: { zoom: 2, x: 0.05, y: 0 } });
  delete globalThis.localStorage;
});
test('exact rewind command', () => {
  assert.deepEqual(voicePlayback('請往回播放前面五秒', 21, 90), { start: 16, end: null });
  assert.deepEqual(voicePlayback('请往回播放前面5秒。', 3, 90), { start: 0, end: null });
});
for (const rate of [44100, 48000]) for (const hz of [65.4, 82.4, 98, 130.8, 175, 440]) {
  test('fundamental under harmonics: ' + rate + '/' + hz, () => {
    const signal = Float32Array.from({ length: 4096 }, (_, i) => {
      const phase = i * 2 * Math.PI * hz / rate;
      return (0.12 * Math.sin(phase) + 0.25 * Math.sin(2 * phase) + 0.18 * Math.sin(3 * phase)) * Math.exp(-i / 3300);
    });
    const detected = estimatePitch(signal, rate);
    assert.ok(detected && Math.abs(semitoneDifference(hz, detected)) < 0.06, String(detected));
  });
}
test('silence, and inconsistent notes', () => {
  assert.equal(estimatePitch(new Float32Array(4096), 44100), null);
  assert.equal(stablePitch([60, 72, 84, 96, 108, 120]), null);
  assert.equal(stablePitch([110, 109.9, 110.2, 110, 220]), 110);
  assert.equal(semitoneDifference(110, 220), 12);
});

for (const rate of [44100, 48000]) for (const hz of [65.4, 98]) {
  test('same note under weak fundamental and dominant even harmonic: ' + rate + '/' + hz, () => {
    const tone = (amplitudes) => Float32Array.from({ length: 4096 }, (_, i) =>
      amplitudes.reduce((sum, a, k) => sum + a * Math.sin(2 * Math.PI * hz * (k + 1) * i / rate), 0)
      * Math.exp(-i / 3300));
    const teacher = estimatePitch(tone([0.12, 0.25, 0.18]), rate);
    const self = estimatePitch(tone([0.04, 0.25, 0.02]), rate);
    assert.ok(teacher && self && Math.abs(semitoneDifference(teacher, self)) < 0.08, String(self));
    const genuinelyHigher = estimatePitch(tone([0, 0.25, 0]), rate);
    assert.ok(genuinelyHigher && Math.abs(semitoneDifference(2 * hz, genuinelyHigher)) < 0.08);
  });
}
test('an octave mismatch is not automatically applied or folded', () => {
  assert.match(pitchMatchRejection(semitoneDifference(65.4, 130.8)), /八度.*泛音.*不套用/);
  assert.match(pitchMatchRejection(-11.7), /泛音/);
  assert.match(pitchMatchRejection(8), /六個半音/);
  assert.equal(pitchMatchRejection(-1.25), null);
});
