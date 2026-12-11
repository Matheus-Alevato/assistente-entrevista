// Lógica pura do assistente: sem DOM, sem rede. Testada com node --test.

export function createSegmenter({ pauseMs, onSegment, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let buffer = '';
  let timer = null;
  let pause = pauseMs;

  function cancel() {
    if (timer !== null) { clearTimer(timer); timer = null; }
  }
  function fire() {
    cancel();
    const text = buffer.trim();
    buffer = '';
    if (text) onSegment(text);
  }
  function schedule() {
    cancel();
    timer = setTimer(fire, pause);
  }

  return {
    addFinal(text) {
      if (!text || !text.trim()) return;
      buffer = buffer ? `${buffer} ${text.trim()}` : text.trim();
      schedule();
    },
    addPartial() {
      if (buffer.trim()) schedule();
    },
    flush: fire,
    setPause(ms) { pause = ms; },
    reset() { cancel(); buffer = ''; },
  };
}

export function createQueue(worker) {
  let running = false;
  let pending = null;

  async function run(text) {
    running = true;
    try { await worker(text); } catch { /* o worker mostra o próprio erro */ }
    running = false;
    if (pending !== null) {
      const next = pending;
      pending = null;
      run(next);
    }
  }

  return {
    push(text) {
      if (!running) { run(text); return; }
      pending = pending === null ? text : `${pending} ${text}`;
    },
    busy: () => running,
  };
}

// ---- Prompt e leitura da resposta ----

export function buildPrompt({ doc, instructions, transcript, recent, shown = [] }) {
  const docBlock = doc && doc.trim()
    ? `<documento>\n${doc.trim()}\n</documento>`
    : `<documento>\n(sem documento: o candidato não enviou material. Para perguntas sobre ele, diga com honestidade que vai contar de forma geral, sem inventar fatos.)\n</documento>`;
  const instrBlock = instructions && instructions.trim()
    ? `<instrucoes>\n${instructions.trim()}\n</instrucoes>`
    : '<instrucoes>\n(nenhuma)\n</instrucoes>';
  const ctx = (recent || []).slice(-2);
  const ctxBlock = ctx.length
    ? `Trechos ouvidos logo antes (contexto; a pergunta pode ter começado neles):\n${ctx.map(t => `- ${t}`).join('\n')}`
    : 'Trechos ouvidos logo antes: nenhum.';
  const lastShown = (shown || []).slice(-2);
  const shownBlock = lastShown.length
    ? `Respostas que já mostramos ao candidato (ele pode estar lendo em voz alta; se o trecho repete ou continua uma delas, é o candidato falando: TIPO: ignorar):\n${lastShown.map(t => `- ${t}`).join('\n')}`
    : 'Respostas já mostradas: nenhuma.';

  return `Você ajuda um candidato brasileiro numa entrevista de emprego em inglês, ao vivo. O microfone capta a chamada em viva-voz: o entrevistador fala inglês e o candidato fala português. O reconhecimento de voz pode errar o idioma: a fala em inglês pode chegar escrita como português sem sentido, e a fala em português como inglês sem sentido. Se um trecho parece inglês mal transcrito, reconstrua a pergunta pelo som.

Material do candidato:
${docBlock}

Instruções do candidato:
${instrBlock}

${ctxBlock}

${shownBlock}

Trecho que acabou de ser ouvido:
"""
${transcript}
"""

Decida e responda SOMENTE neste formato de linhas, nesta ordem, sem nada antes ou depois:
TIPO: pergunta | ignorar
ORIGEM: documento | geral
PERGUNTA: <a pergunta do entrevistador, limpa e completa, em inglês>
TRADUCAO: <a pergunta traduzida para português do Brasil>
RESPOSTA: <a resposta que o candidato vai ler em voz alta>
PRONUNCIA: palavra = como falar; palavra = como falar

Regras:
- Se o trecho é fala do candidato em português (mesmo mal transcrita), o candidato lendo em voz alta uma resposta já mostrada, conversa sem pergunta nem pedido, ou ruído, escreva apenas "TIPO: ignorar" e pare.
- Se a pergunta começou num trecho anterior, junte as partes em PERGUNTA.
- Pergunta sobre o candidato (experiência, histórias, motivação, pontos fortes, salário, disponibilidade): use só o documento, ORIGEM: documento. Nunca invente empresa, cargo, número ou fato. Se o documento não cobre, responda com honestidade numa frase em inglês e ofereça um caminho geral.
- Pergunta técnica ou teórica (conceitos, ferramentas, "como funciona", "qual a diferença"): use seu conhecimento, no nível da área do candidato, ORIGEM: geral.
- RESPOSTA: 2 a 4 frases curtas, primeira pessoa, inglês simples e natural de conversa, fácil de ler em voz alta. Siga as instruções do candidato.
- PRONUNCIA: 2 a 4 palavras difíceis da RESPOSTA, escritas como um brasileiro leria para soar certo (ex.: colleague = cálig; deadline = dédlain).`;
}

const LABELS = {
  tipo: 'type', origem: 'source', pergunta: 'question',
  traducao: 'translation', resposta: 'answer', pronuncia: 'pronunciation',
};

function normalizeLabel(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^[\s*#>_-]+|[\s*_]+$/g, '').toLowerCase();
}

const LABEL_PREFIXES = Object.keys(LABELS);

export function parseAnswer(text) {
  const out = { isQuestion: false, source: null, question: '', translation: '', answer: '', pronunciation: [] };
  if (typeof text !== 'string' || !text.trim()) return out;

  const fields = {};
  let current = null;
  const lines = text.split('\n');
  lines.forEach((raw, i) => {
    const line = raw.trim();
    const isLast = i === lines.length - 1;
    // Rótulo chegando pela metade no streaming (ex.: "TRADU"): ainda não é texto.
    if (isLast && !line.includes(':')) {
      const n = normalizeLabel(line);
      if (n && line === line.toUpperCase() && LABEL_PREFIXES.some(l => l.startsWith(n))) return;
    }
    if (!line || line.startsWith('```')) return;
    const m = line.match(/^([^:]{2,20}):\s*(.*)$/);
    const label = m && normalizeLabel(m[1]);
    const key = label && Object.hasOwn(LABELS, label) ? LABELS[label] : null;
    if (key) {
      current = key;
      fields[key] = m[2].replace(/^[\s*_]+/, '').trim();
    } else if (current) {
      fields[current] = `${fields[current]} ${line}`.trim();
    }
  });

  const type = normalizeLabel(fields.type || '');
  if (!type.startsWith('pergunta')) return out;

  const src = normalizeLabel(fields.source || '');
  out.isQuestion = true;
  out.source = src.startsWith('doc') ? 'documento' : src.startsWith('geral') ? 'geral' : null;
  out.question = fields.question || '';
  out.translation = fields.translation || '';
  out.answer = fields.answer || '';
  out.pronunciation = (fields.pronunciation || '')
    .split(';')
    .map(p => p.split('='))
    .filter(p => p.length === 2 && p[0].trim() && p[1].trim())
    .map(([w, s]) => ({ word: w.trim(), sayAs: s.trim() }));
  return out;
}
