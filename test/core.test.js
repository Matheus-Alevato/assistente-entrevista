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

// ---- Task 2: prompt e leitura ----

test('buildPrompt inclui documento, instruções e trecho', () => {
  const p = core.buildPrompt({ doc: 'Analista de dados, 5 anos na Ambev', instructions: 'falar simples', transcript: 'So tell me about yourself', recent: [] });
  assert.match(p, /<documento>/);
  assert.match(p, /Analista de dados, 5 anos na Ambev/);
  assert.match(p, /falar simples/);
  assert.match(p, /So tell me about yourself/);
  assert.match(p, /TIPO:/);
});

test('buildPrompt limita recent a 2', () => {
  const p = core.buildPrompt({ doc: 'x', instructions: '', transcript: 'now', recent: ['primeiro-velho', 'segundo', 'terceiro'] });
  assert.doesNotMatch(p, /primeiro-velho/);
  assert.match(p, /segundo/);
  assert.match(p, /terceiro/);
});

test('buildPrompt sem documento avisa', () => {
  const p = core.buildPrompt({ doc: '', instructions: '', transcript: 'What is SQL?', recent: [] });
  assert.match(p, /sem documento/);
});

const FULL = `TIPO: pergunta
ORIGEM: documento
PERGUNTA: Tell me about a time you handled conflict.
TRADUCAO: Fale de uma vez em que você lidou com um conflito.
RESPOSTA: In my last job, two colleagues disagreed about a deadline. I talked to both and we found a plan.
PRONUNCIA: colleague = cálig; deadline = dédlain`;

test('parseAnswer completo', () => {
  const r = core.parseAnswer(FULL);
  assert.equal(r.isQuestion, true);
  assert.equal(r.source, 'documento');
  assert.equal(r.question, 'Tell me about a time you handled conflict.');
  assert.equal(r.translation, 'Fale de uma vez em que você lidou com um conflito.');
  assert.match(r.answer, /^In my last job/);
  assert.deepEqual(r.pronunciation, [{ word: 'colleague', sayAs: 'cálig' }, { word: 'deadline', sayAs: 'dédlain' }]);
});

test('parseAnswer ignorar', () => {
  assert.equal(core.parseAnswer('TIPO: ignorar').isQuestion, false);
});

test('parseAnswer parcial', () => {
  const partial = FULL.slice(0, FULL.indexOf('I talked'));
  const r = core.parseAnswer(partial);
  assert.equal(r.isQuestion, true);
  assert.equal(r.answer, 'In my last job, two colleagues disagreed about a deadline.');
  assert.deepEqual(r.pronunciation, []);
});

test('parseAnswer lixo', () => {
  for (const s of ['blá', '', undefined]) {
    const r = core.parseAnswer(s);
    assert.equal(r.isQuestion, false);
  }
});

test('parseAnswer tolera variações', () => {
  const s = "```\ntipo: Pergunta\norigem: Geral\npergunta: What is an index?\ntradução: O que é um índice?\nresposta: An index makes queries faster.\nIt works like a book index.\npronúncia: queries = quíris\n```";
  const r = core.parseAnswer(s);
  assert.equal(r.isQuestion, true);
  assert.equal(r.source, 'geral');
  assert.equal(r.translation, 'O que é um índice?');
  assert.equal(r.answer, 'An index makes queries faster. It works like a book index.');
  assert.deepEqual(r.pronunciation, [{ word: 'queries', sayAs: 'quíris' }]);
});

// ---- Correções da revisão final ----

test('parseAnswer não mostra rótulo pela metade durante o streaming', () => {
  const r1 = core.parseAnswer('TIPO: pergunta\nORIGEM: geral\nPERGUNTA: What is SQL?\nTRADU');
  assert.equal(r1.question, 'What is SQL?');
  const r2 = core.parseAnswer('TIPO: pergunta\nORIGEM: geral\nPERGUNTA: Q\nTRADUCAO: T\nRESPOSTA: I like data.\nPRON');
  assert.equal(r2.answer, 'I like data.');
});

test('parseAnswer aceita rótulos com markdown', () => {
  for (const s of ['**TIPO:** pergunta\n**RESPOSTA:** Hi there.', '- TIPO: pergunta\n- RESPOSTA: Hi there.', '## TIPO: pergunta\nRESPOSTA: Hi there.']) {
    const r = core.parseAnswer(s);
    assert.equal(r.isQuestion, true, s);
    assert.equal(r.answer, 'Hi there.', s);
  }
});

test('parseAnswer ignora rótulos herdados de Object', () => {
  const r = core.parseAnswer('TIPO: pergunta\nRESPOSTA: Hi.\ntoString: x');
  assert.equal(r.answer, 'Hi. toString: x');
});

test('buildPrompt inclui respostas já mostradas para ignorar a leitura do candidato', () => {
  const p = core.buildPrompt({ doc: 'x', instructions: '', transcript: 'I love data', recent: [], shown: ['velha', 'I love turning data into decisions.', 'nova'] });
  assert.doesNotMatch(p, /velha/);
  assert.match(p, /I love turning data into decisions\./);
  assert.match(p, /lendo em voz alta/);
});
