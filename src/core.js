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
