# Assistente de entrevista

Página que fica aberta no computador durante uma entrevista em inglês. Ela escuta a chamada no viva-voz, percebe quando o entrevistador faz uma pergunta e mostra:

- a pergunta em inglês e a tradução em português;
- uma resposta curta em inglês, em primeira pessoa, montada a partir do seu currículo e das suas histórias;
- dicas de pronúncia das palavras mais difíceis.

Perguntas técnicas ou teóricas são respondidas com o conhecimento do Claude e marcadas como "conhecimento geral".

Publicada como artifact do Claude: https://claude.ai/artifact/5b5m9VriHZevg7itH8ncqy

## Arquivos

- `index.html`: a página
- `src/core.js`: lógica sem interface (detecção de pausa, fila, prompt, leitura da resposta)
- `src/app.js`: liga a página ao microfone (`dictation`), ao Claude (`sample`) e ao armazenamento (`db`)
- `test/core.test.js`: testes da lógica
- `design.md` e `docs/`: design e plano

## Testes

```bash
node --test
```

A página depende das capacidades do runtime de artifacts do claude.ai, então só funciona de verdade aberta por lá.
