import { createSegmenter, createQueue, buildPrompt, parseAnswer } from './core.js';

const $ = id => document.getElementById(id);
const el = {
  mic: $('mic'), status: $('status'), prep: $('prep'), doc: $('doc'), ins: $('ins'),
  file: $('file'), save: $('save'), test: $('test'), saved: $('saved'),
  current: $('current'), hist: $('hist'), histList: $('histList'),
  askForm: $('askForm'), askInput: $('askInput'), now: $('now'),
  live: $('live'), busy: $('busy'), pause: $('pause'), pauseV: $('pauseV'),
};

const LS_KEY = 'assistente-entrevista:v1';
const state = { doc: '', instructions: '', pauseMs: 1500 };
const sentRecently = [];
const shownAnswers = [];
let dictation = null;
let sample = null;
let listening = false;
let finalText = '';
let stoppedSample = false;
let edited = false;

function setStatus(msg) { el.status.textContent = msg || ''; }
function fmtPause(ms) { return `${(ms / 1000).toFixed(1).replace('.', ',')} s`; }

// ---------- guardar / carregar ----------
let store = null; // { load(): Promise<obj|null>, save(obj): Promise<void> }

function localStore() {
  return {
    async load() { try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch { return null; } },
    async save(obj) { try { localStorage.setItem(LS_KEY, JSON.stringify(obj)); } catch { /* sem armazenamento */ } },
  };
}

async function initStore() {
  try {
    const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
    const id = db && user ? await user.id() : null;
    if (db && id) {
      const ref = db.doc(`data/users/${id}/config`);
      return {
        async load() { const s = await ref.get(); return s.exists ? { ...s.data() } : null; },
        async save(obj) { await ref.set(obj); },
      };
    }
  } catch { /* cai para o local */ }
  return localStore();
}

function applyState(obj) {
  if (!obj) { showDocWarning(); return; }
  state.doc = typeof obj.doc === 'string' ? obj.doc : '';
  state.instructions = typeof obj.instructions === 'string' ? obj.instructions : '';
  const p = Number(obj.pauseMs);
  state.pauseMs = p >= 800 && p <= 4000 ? p : 1500;
  el.doc.value = state.doc;
  el.ins.value = state.instructions;
  el.pause.value = String(state.pauseMs);
  el.pauseV.textContent = fmtPause(state.pauseMs);
  segmenter.setPause(state.pauseMs);
  if (state.doc.trim()) el.prep.open = false;
  showDocWarning();
}

function showDocWarning() {
  el.saved.textContent = state.doc.trim()
    ? `Material salvo (${state.doc.trim().split(/\s+/).length} palavras).`
    : 'Sem material: perguntas sobre você vão sair genéricas. Perguntas técnicas funcionam normalmente.';
}

async function persist() {
  state.doc = el.doc.value;
  state.instructions = el.ins.value;
  showDocWarning();
  try { await store.save({ ...state }); } catch { el.saved.textContent = 'Não consegui salvar fora desta aba; o material vale só enquanto ela estiver aberta.'; }
}

// ---------- cartões ----------
function makeCard() {
  const card = document.createElement('article');
  card.className = 'card current';
  card.innerHTML = '<span class="src" hidden></span><p class="q"></p><p class="tr"></p><p class="ans"></p><ul class="pron"></ul>';
  return card;
}

function fillCard(card, r) {
  const src = card.querySelector('.src');
  if (r.source) {
    src.hidden = false;
    src.textContent = r.source === 'documento' ? 'do seu material' : 'conhecimento geral';
    src.className = `src ${r.source}`;
  }
  card.querySelector('.q').textContent = r.question;
  card.querySelector('.tr').textContent = r.translation;
  card.querySelector('.ans').textContent = r.answer;
  const ul = card.querySelector('.pron');
  const key = JSON.stringify(r.pronunciation);
  if (ul.dataset.k !== key) {
    ul.dataset.k = key;
    ul.replaceChildren(...r.pronunciation.map(p => {
      const li = document.createElement('li');
      const b = document.createElement('b');
      b.textContent = p.word;
      li.append(b, ` → ${p.sayAs}`);
      return li;
    }));
  }
}

function promoteCard(card) {
  const old = el.current.querySelector('.card');
  if (old) {
    old.classList.remove('current');
    el.histList.prepend(old);
    el.hist.hidden = false;
  }
  el.current.replaceChildren(card);
}

// ---------- perguntar ao Claude ----------
async function answer(transcript) {
  if (!sample) {
    setStatus(stoppedSample
      ? 'O acesso ao Claude foi negado nesta página. Recarregue e permita para receber respostas.'
      : 'O Claude ainda não está disponível nesta página. Abra pelo claude.ai.');
    return;
  }
  // Usa o que está na tela agora, mesmo sem clicar em Salvar.
  state.doc = el.doc.value;
  state.instructions = el.ins.value;
  const recent = sentRecently.slice(-2);
  const shown = shownAnswers.slice(-2);
  sentRecently.push(transcript);
  if (sentRecently.length > 5) sentRecently.shift();

  el.busy.hidden = false;
  let card = null;
  let lastAnswer = '';
  const render = text => {
    const r = parseAnswer(text);
    if (!r.isQuestion || !(r.question || r.answer)) return;
    if (!card) { card = makeCard(); promoteCard(card); }
    fillCard(card, r);
    lastAnswer = r.answer;
  };
  try {
    const prompt = buildPrompt({ doc: state.doc, instructions: state.instructions, transcript, recent, shown });
    const res = await sample(prompt, { modelTier: 'quick', cache: false, onText: ({ text }) => render(text) });
    render(res.text);
    if (lastAnswer) { shownAnswers.push(lastAnswer); if (shownAnswers.length > 5) shownAnswers.shift(); }
  } catch (e) {
    if (e && e.text) render(e.text);
    if (e?.code === 'rate_limited') setStatus('Muitas perguntas seguidas. Espere alguns segundos.');
    else if (e?.code === 'not_granted') { stoppedSample = true; sample = null; setStatus('O acesso ao Claude foi negado. Recarregue a página e permita para receber respostas.'); }
    else setStatus('Não consegui gerar a resposta. Use “Responder agora” ou digite a pergunta.');
  } finally {
    el.busy.hidden = true;
  }
}

const queue = createQueue(answer);
const segmenter = createSegmenter({ pauseMs: state.pauseMs, onSegment: text => queue.push(text) });

// ---------- ditado ----------
function showLive(partial) {
  const tail = finalText.slice(-220);
  el.live.replaceChildren(document.createTextNode(tail ? `${tail} ` : ''));
  if (partial) { const i = document.createElement('i'); i.textContent = partial; el.live.append(i); }
}

function setupDictation(d) {
  dictation = d;
  el.mic.hidden = false;
  d.onPartial(({ text }) => { showLive(text); segmenter.addPartial(text); });
  d.onFinal(({ text }) => {
    if (!text) return;
    finalText = `${finalText} ${text}`.trim().slice(-600);
    showLive('');
    segmenter.addFinal(text);
  });
  d.onState(({ state: s, reason }) => {
    listening = s === 'listening';
    el.mic.classList.toggle('on', listening);
    el.mic.textContent = listening ? 'Parar' : 'Começar a ouvir';
    if (!listening && reason === 'hidden') setStatus('A escuta parou porque a aba ficou escondida. Deixe esta aba visível e clique em “Começar a ouvir”.');
    else if (listening) setStatus('');
  });
}

el.mic.addEventListener('click', () => {
  if (!dictation) return;
  if (listening) { dictation.stop().catch(() => {}); segmenter.flush(); return; }
  dictation.start().catch(e => {
    const code = e?.code || e?.message;
    if (code === 'not_granted') { el.mic.hidden = true; setStatus('O microfone foi negado. Use o campo de texto para digitar as perguntas.'); }
    else setStatus('Não consegui ligar o microfone. Clique de novo.');
  });
});

// ---------- controles ----------
el.doc.addEventListener('input', () => { edited = true; });
el.ins.addEventListener('input', () => { edited = true; });
el.now.addEventListener('click', () => segmenter.flush());
el.askForm.addEventListener('submit', e => {
  e.preventDefault();
  const q = el.askInput.value.trim();
  if (!q) return;
  el.askInput.value = '';
  queue.push(q);
});
el.pause.addEventListener('input', () => {
  state.pauseMs = Number(el.pause.value);
  el.pauseV.textContent = fmtPause(state.pauseMs);
  segmenter.setPause(state.pauseMs);
});
el.pause.addEventListener('change', () => store && store.save({ ...state }).catch(() => {}));
el.save.addEventListener('click', async () => { await persist(); if (state.doc.trim()) el.prep.open = false; });
el.test.addEventListener('click', async () => { await persist(); queue.push('So, could you tell me a little bit about yourself?'); });
el.file.addEventListener('change', () => {
  const f = el.file.files && el.file.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => { el.doc.value = el.doc.value.trim() ? `${el.doc.value.trim()}\n\n${r.result}` : String(r.result); persist(); };
  r.readAsText(f);
  el.file.value = '';
});

// ---------- início ----------
(async () => {
  store = localStore();
  applyState(await store.load());
  const claude = window.claude;
  if (!claude || !claude.use) {
    setStatus('Abra esta página pelo claude.ai para usar o microfone e o Claude. O campo de texto não funciona sem o Claude.');
    return;
  }
  claude.use('dictation').then(d => {
    if (d) setupDictation(d);
    else setStatus('O microfone só funciona no Chrome ou no app do Claude para computador. Você ainda pode digitar as perguntas.');
  });
  claude.use('sample').then(s => { sample = s; });
  const remote = await initStore();
  if (remote) {
    store = remote;
    try { const obj = await remote.load(); if (obj && !edited) applyState(obj); } catch { /* fica com o local */ }
  }
})();
