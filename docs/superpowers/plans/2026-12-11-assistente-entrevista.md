# Assistente de Entrevista em Inglês — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Uma página (artifact do Claude) que ouve a entrevista pelo microfone, detecta perguntas em inglês e mostra resposta em inglês + tradução da pergunta + dicas de pronúncia.

**Architecture:** Lógica pura em `src/core.js` (segmentação por pausa, montagem do prompt, leitura da resposta), testada com `node --test`. Interface em `index.html` + `src/app.js`, usando as capacidades `dictation` (ouvir), `sample` (perguntar ao Claude) e `db` (guardar o documento). Publicada com `publish_files`.

**Tech Stack:** HTML/CSS/JS puro (ES modules), Node 20+ `node:test` para testes, capacidades do runtime de artifacts.

**Spec:** `design.md`

## Global Constraints

- Toda a interface em português; respostas sugeridas em inglês.
- Resposta: 2 a 4 frases, primeira pessoa, vocabulário simples.
- Perguntas sobre o candidato: só o documento; se não houver base, avisar e dar saída honesta, nunca inventar experiência.
- Perguntas técnicas/teóricas: conhecimento do Claude; cartão marca origem "do seu documento" ou "conhecimento geral".
- Pausa padrão 1500 ms, ajustável na tela (800–4000 ms).
- `sample` com `modelTier: "quick"`, `cache: false`.
- Texto vindo do Claude ou do ditado: só via `textContent`.
- Ditado indisponível (`null` ou `not_granted`): esconder o microfone, campo de texto continua funcionando.
- Antes de escrever código que usa uma capacidade, ler `describe_capabilities` dela (`dictation`, `sample`, `db`).

## Review Focus

1. Pergunta cortada por pausa no meio da frase → o prompt leva os 2 trechos anteriores como contexto, e o Claude junta. Teste em Task 2.
2. Português do candidato transcrito como inglês embaralhado → prompt manda ignorar; `parseAnswer` devolve `isQuestion:false`. Teste em Task 2.
3. Claude devolve formato quebrado ou parcial (streaming) → `parseAnswer` nunca lança, preenche o que der. Teste em Task 2.
4. Novo trecho chega enquanto uma resposta ainda está sendo gerada → não abortar; guardar no máximo 1 pendente (concatenando textos) e processar ao terminar. Teste em Task 1.
5. Documento vazio → funciona só com conhecimento geral e mostra aviso. Verificado em Task 3.

---

### Task 1: Segmentador por pausa e fila

**Files:**
- Create: `src/core.js`, `test/core.test.js`, `package.json` (`{"type":"module","scripts":{"test":"node --test test/"}}`)

**Interfaces:**
- Produces:
  - `createSegmenter({ pauseMs: number, onSegment: (text: string) => void, setTimer = setTimeout, clearTimer = clearTimeout }) → { addFinal(text: string): void, addPartial(text: string): void, flush(): void, setPause(ms: number): void, reset(): void }`
    - `addFinal` acumula texto (separado por espaço) e reinicia o timer; `addPartial` só reinicia o timer se já houver texto acumulado; ao estourar a pausa, chama `onSegment(textoAcumulado.trim())` e zera. `flush` dispara na hora se houver texto. Texto vazio/só espaços nunca dispara.
  - `createQueue(worker: (text: string) => Promise<void>) → { push(text: string): void, busy(): boolean }`
    - Se livre, roda `worker(text)`. Se ocupado, guarda em `pending` (concatena com espaço se já houver). Ao terminar (sucesso ou erro), roda o pendente, se houver.

- [ ] **Step 1: Testes que falham** em `test/core.test.js`, com timer falso (array de callbacks):
  - `segmenter dispara após pausa`: `addFinal("Tell me")`, `addFinal("about yourself")`, roda timer → `onSegment` recebe `"Tell me about yourself"` uma vez.
  - `partial adia o disparo`: `addFinal("Hi")`, `addPartial("how")` → o timer anterior foi limpo e um novo agendado.
  - `partial sem texto não agenda`: `addPartial("x")` → nenhum timer.
  - `flush dispara na hora` e `flush vazio não dispara`.
  - `fila guarda um pendente e concatena`: worker que resolve manualmente; `push("a")`, `push("b")`, `push("c")` → worker chamado com `"a"`, depois de resolver com `"b c"`.
  - `fila continua após erro do worker`.
- [ ] **Step 2:** `npm test` → FAIL (`createSegmenter` não existe).
- [ ] **Step 3:** Implementar `createSegmenter` e `createQueue` em `src/core.js`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** `git add -A && git commit -m "feat: segmentador por pausa e fila"`

### Task 2: Prompt e leitura da resposta

**Files:**
- Modify: `src/core.js`, `test/core.test.js`

**Interfaces:**
- Consumes: nada da Task 1.
- Produces:
  - `buildPrompt({ doc: string, instructions: string, transcript: string, recent: string[] }) → string`
  - `parseAnswer(text: string) → { isQuestion: boolean, source: "documento"|"geral"|null, question: string, translation: string, answer: string, pronunciation: {word: string, sayAs: string}[] }`

Formato de saída exigido do Claude (linhas, para permitir leitura parcial durante o streaming), nesta ordem:
```
TIPO: pergunta | ignorar
ORIGEM: documento | geral
PERGUNTA: <pergunta do entrevistador, limpa, em inglês>
TRADUCAO: <tradução para português>
RESPOSTA: <2 a 4 frases em inglês, primeira pessoa>
PRONUNCIA: palavra = como falar; palavra = como falar
```
O prompt deve conter: papel (assistente de um candidato brasileiro numa entrevista em inglês); o documento entre `<documento>` e as instruções entre `<instrucoes>`; os trechos recentes (`recent`, no máximo 2) como contexto, para juntar pergunta cortada; regras: fala em português ou sem pergunta/pedido → só `TIPO: ignorar`; sobre o candidato → só o documento, sem inventar, e se faltar base dizer isso numa frase honesta em inglês e `ORIGEM: documento`; técnica/teórica → conhecimento próprio, `ORIGEM: geral`; resposta 2–4 frases simples; PRONUNCIA com 2 a 4 palavras difíceis da resposta, escritas como um brasileiro leria (ex.: `colleague = cálig`); nada fora do formato. Se `doc` vazio, dizer ao modelo que não há documento.

- [ ] **Step 1: Testes que falham:**
  - `buildPrompt inclui documento, instruções e trecho`: o resultado contém `<documento>`, o texto do doc, o transcript e `TIPO:`.
  - `buildPrompt limita recent a 2`: com 3 itens, o primeiro não aparece.
  - `buildPrompt sem documento avisa`: `doc: ""` → contém `sem documento`.
  - `parseAnswer completo`: texto com as 6 linhas → campos certos; `pronunciation` = `[{word:"colleague", sayAs:"cálig"}, ...]`; `isQuestion:true`.
  - `parseAnswer ignorar`: `"TIPO: ignorar"` → `isQuestion:false`.
  - `parseAnswer parcial`: só até metade de `RESPOSTA:` → `answer` com o pedaço já recebido, `pronunciation: []`, não lança.
  - `parseAnswer lixo`: `"blá"` e `""` → `isQuestion:false`, não lança.
  - `parseAnswer tolera variações`: `tradução:` com acento/minúscula, cercas ``` em volta, resposta em várias linhas (linhas sem rótulo continuam o campo anterior).
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementar as duas funções em `src/core.js`. Rótulos comparados sem acento e sem caixa.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** `git commit -am "feat: prompt e leitura da resposta"`

### Task 3: Página e publicação

**Files:**
- Create: `index.html` (layout + CSS), `src/app.js` (liga tudo)

**Interfaces:**
- Consumes: `createSegmenter`, `createQueue`, `buildPrompt`, `parseAnswer` de `src/core.js`.

Telas (uma página só):
- **Preparação** (recolhível depois de salvo): textarea do documento, botão para carregar `.txt`/`.md` (FileReader), textarea de instruções, botão "Salvar". Aviso se o documento estiver vazio. Persistência: capacidade `db`, um registro por pessoa com `{doc, instructions, pauseMs}`; se `db` for `null`, `localStorage` em try/catch.
- **Entrevista:** botão grande "Começar a ouvir / Parar" (chama `d.start()` direto no clique, sem `await` antes); cartão atual grande no topo (pergunta EN, tradução PT em cinza, resposta EN em fonte grande, linha de pronúncia, etiqueta de origem); histórico abaixo (cartões menores, mais recente primeiro); rodapé com o texto ao vivo do ditado (partial em cinza); botão "Responder agora" (`segmenter.flush()`); campo "digitar pergunta" + Enter (envia direto para a fila); controle de pausa (800–4000 ms).
- Fluxo: `onFinal → segmenter.addFinal`, `onPartial → segmenter.addPartial`, `onSegment → queue.push`. Worker: `sample(buildPrompt(...), {modelTier:"quick", cache:false, onText:({text}) => ...})`. Durante o streaming, só cria/atualiza o cartão quando `parseAnswer(text).isQuestion` for true; ao criar um novo cartão atual, o anterior desce para o histórico. Trechos ignorados não mudam a tela. `recent` = últimos 2 trechos enviados.
- Erros: `rate_limited` → aviso "muitas perguntas seguidas, espere alguns segundos" e não repetir sozinho; `not_granted` no sample → aviso fixo; no ditado → esconder botão do microfone.

- [ ] **Step 1:** Ler `describe_capabilities` de `dictation`, `sample` e `db`.
- [ ] **Step 2:** Escrever `index.html` e `src/app.js`.
- [ ] **Step 3:** `npm test` → PASS (core intacto). Abrir `index.html` localmente com Playwright usando um `window.claude` falso (ditado simulado + sample que devolve um texto fixo no formato) e conferir: cartão aparece com os 4 campos; "TIPO: ignorar" não muda a tela; segundo cartão empurra o primeiro para o histórico.
- [ ] **Step 4:** Publicar com `publish_files` (`index.html`, `src/core.js`, `src/app.js`), título "Assistente de Entrevista", depois `declare_capabilities` com `{dictation:{}, sample:{}, db:{}}`.
- [ ] **Step 5:** `git add -A && git commit -m "feat: página do assistente de entrevista"`

### Task 4: Teste real (com o usuário)

- [ ] Usuário cola o documento, toca perguntas de entrevista em inglês no viva-voz do celular e fala português por cima.
- [ ] Anotar: pegou a pergunta? ignorou o português? tempo até a resposta aparecer?
- [ ] Ajustar pausa/prompt conforme o resultado; se o ditado não servir, reabrir a conversa sobre o caminho B.
