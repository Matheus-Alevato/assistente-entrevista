import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/core.js';

function fakeTimers() {
  const timers = new Map(); let id = 0;
  return {
    setTimer: (fn) => { id++; timers.set(id, fn); return id; },
    clearTimer: (i) => { timers.delete(i); },
    runAll: () => { const fns = [...timers.values()]; timers.clear(); fns.forEach(f => f()); },
    count: () => timers.size,
  };
}
const tick = () => new Promise(r => setImmediate(r));

test('segmenter dispara após pausa', () => {
  const t = fakeTimers(); const got = [];
  const s = core.createSegmenter({ pauseMs: 1500, onSegment: x => got.push(x), ...t });
  s.addFinal('Tell me'); s.addFinal('about yourself');
  assert.equal(t.count(), 1);
  t.runAll();
  assert.deepEqual(got, ['Tell me about yourself']);
});

test('partial adia o disparo', () => {
  const t = fakeTimers(); const got = [];
  const s = core.createSegmenter({ pauseMs: 1500, onSegment: x => got.push(x), ...t });
  s.addFinal('Hi'); s.addPartial('how');
  assert.equal(t.count(), 1);
  t.runAll();
  assert.deepEqual(got, ['Hi']);
});

test('partial sem texto não agenda', () => {
  const t = fakeTimers();
  const s = core.createSegmenter({ pauseMs: 1500, onSegment: () => {}, ...t });
  s.addPartial('x');
  assert.equal(t.count(), 0);
});

test('flush dispara na hora e flush vazio não dispara', () => {
  const t = fakeTimers(); const got = [];
  const s = core.createSegmenter({ pauseMs: 1500, onSegment: x => got.push(x), ...t });
  s.flush(); assert.deepEqual(got, []);
  s.addFinal('  '); s.flush(); assert.deepEqual(got, []);
  s.addFinal('Why us?'); s.flush();
  assert.deepEqual(got, ['Why us?']);
  assert.equal(t.count(), 0);
});

test('fila guarda um pendente e concatena', async () => {
  const calls = []; let release;
  const q = core.createQueue(text => { calls.push(text); return new Promise(r => { release = r; }); });
  q.push('a'); q.push('b'); q.push('c');
  assert.deepEqual(calls, ['a']); assert.equal(q.busy(), true);
  release(); await tick();
  assert.deepEqual(calls, ['a', 'b c']);
  release(); await tick();
  assert.equal(q.busy(), false);
});

test('fila continua após erro do worker', async () => {
  const calls = []; let n = 0;
  const q = core.createQueue(async text => { calls.push(text); if (n++ === 0) throw new Error('x'); });
  q.push('a'); q.push('b');
  await tick(); await tick();
  assert.deepEqual(calls, ['a', 'b']);
});
