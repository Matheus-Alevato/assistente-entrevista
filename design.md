# Assistente de entrevista em inglês — design

Data: 2026-12-11

## Para que serve
Entrevista de emprego por chamada (no iPad/celular, em viva-voz). O entrevistador fala inglês, o candidato fala português e lê respostas em inglês. Uma página aberta no computador escuta a chamada pelo microfone, entende a pergunta e mostra a melhor resposta em inglês, montada a partir do documento do candidato (currículo, histórias, instruções).

## Objetivos
- Resposta na tela em poucos segundos depois que o entrevistador termina de falar.
- Resposta em primeira pessoa, curta (2 a 4 frases), vocabulário simples, fácil de ler em voz alta.
- Mostrar: pergunta em inglês, tradução da pergunta em português, resposta em inglês, dicas de pronúncia das palavras difíceis.
- Perguntas sobre o candidato (experiência, histórias, motivação): basear só no documento. Se o documento não cobre, avisar e dar uma saída honesta, sem inventar experiência.
- Perguntas técnicas ou teóricas (conceitos, "como funciona X", "qual a diferença entre A e B"): responder com o conhecimento do próprio Claude, usando o documento só para dar o tom e a área. O cartão marca a origem: "do seu documento" ou "conhecimento geral".
- Sem busca na internet ao vivo (o Claude da página não navega); o conhecimento geral é o que o modelo já sabe.

## Fora do escopo (por agora)
- Separar vozes por "quem está falando" (fica para o caminho B, se precisar).
- Gravar ou guardar a entrevista.
- Falar a resposta em voz alta pelo computador.

## O que seria fracasso, mesmo funcionando
- Resposta que inventa experiência que não está no documento.
- Resposta longa demais para ler ao vivo.
- Tela que pisca/muda enquanto o candidato está lendo.

## Abordagens consideradas
- **A — Página no Claude (escolhida):** ditado do Claude para ouvir + Claude para responder. Sem chaves, sem instalação, sem custo extra. Risco: qualidade do ditado em áudio de viva-voz e mistura das duas vozes.
- **B — Deepgram + API do Claude:** mais rápida e precisa, separa falantes, mas exige contas, chaves e custo por uso. Plano B se o A não servir.
- **App desktop (Python):** descartado, mais trabalho de instalação sem ganho real.

## Como funciona
1. **Preparação:** o candidato cola o documento (ou envia .txt/.md) e, opcionalmente, instruções de estilo ("sou de marketing, nível pleno", "falar devagar"). Fica salvo na página.
2. **Ouvir:** botão grande "Começar a ouvir". O texto ditado aparece ao vivo num rodapé discreto.
3. **Detectar a pergunta:** quando há uma pausa (~1,5 s) depois de frases finalizadas, o trecho acumulado vai para o Claude, que decide: é fala do entrevistador em inglês com pergunta/pedido? Se for fala do candidato (português) ou conversa sem pergunta, ignora.
4. **Responder:** o Claude devolve, em JSON: pergunta limpa (EN), tradução (PT), resposta (EN), 2–4 dicas de pronúncia (palavra + como se fala, escrito à moda brasileira). A resposta aparece em streaming.
5. **Tela:** o cartão atual fica grande no topo; os anteriores descem num histórico. Botão "Responder agora" força o envio do que foi ouvido; campo de texto para digitar uma pergunta caso o ditado falhe.

## Decisões minhas (podem ser revistas)
- Pausa de ~1,5 s como gatilho, ajustável na tela.
- Filtro de idioma feito pelo próprio Claude na mesma chamada, para não gastar duas chamadas.
- Modelo "quick" para velocidade; troca para "default" se a qualidade ficar fraca.
- Se o ditado não estiver disponível (navegador sem suporte), a página continua funcionando só com o campo de texto.

## Teste
Simular uma entrevista com o celular no viva-voz tocando perguntas em inglês (pode ser um vídeo de "common interview questions"), com o candidato falando português por cima, e medir: pegou a pergunta? ignorou o português? quanto tempo levou?
