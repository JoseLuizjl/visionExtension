# Conversa contínua e sequências de páginas

## Objetivo

Manter uma única conversa local entre capturas, sem exigir que a pessoa repita instruções, e analisar páginas longas como uma sequência de evidências visuais. A resposta deve separar o que está confirmado nas capturas do que é contexto anterior ou informação ausente.

## Decisão

O produto terá dois fluxos complementares:

1. Captura normal: mantém o comportamento atual de fotografar a tela e responder uma vez, mas registra a análise como um turno de conversa persistente.
2. Sequência de páginas: permite adicionar capturas enquanto a pessoa rola uma página e analisar todas juntas ao final. O conjunto é tratado como um único turno, com as imagens em ordem e rótulos `Página 1`, `Página 2`, etc.

O segundo fluxo é manual porque a extensão captura a tela inteira, e não controla com segurança a rolagem da janela que está sendo observada. Ele evita respostas parciais e elimina a necessidade de repetir o mesmo pedido a cada foto.

## Modelo de dados

Cada turno persistido terá `id`, data, modelo, prompt, resposta e uma lista ordenada de imagens. O arquivo de índice e as imagens permanecem em `server/.vision-history/`.

Entradas já salvas no formato de uma imagem serão carregadas como uma lista de uma imagem, sem perder o histórico existente. A API de histórico listará a quantidade de páginas e continuará oferecendo cada imagem individual para visualização e download.

## Contexto enviado ao modelo

O servidor manterá o histórico completo em disco, mas enviará uma seleção limitada ao modelo para caber na janela de contexto:

- os turnos mais recentes da conversa;
- turnos anteriores relacionados às palavras do pedido atual;
- o conjunto de páginas atual, na ordem em que foi capturado.

O limite textual será maior do que o atual e configurável. As imagens anteriores não serão reutilizadas automaticamente em todos os pedidos: somente as páginas da sequência atual são evidência visual direta. Isso evita que uma tela antiga seja tomada como parte da página atual.

## Regras contra alucinação

O prompt de sistema exigirá que o modelo:

- identifique a página de origem ao afirmar algo extraído de uma sequência;
- priorize imagens atuais sobre respostas anteriores;
- trate respostas antigas como contexto não verificável;
- diga que não é possível confirmar quando uma informação não aparece nas páginas fornecidas;
- não una trechos de páginas diferentes sem indicar a relação observada.

## Interface

A Página B mostrará um painel de sequência com três ações: adicionar página, analisar sequência e descartar sequência. Cada página adicionada terá miniatura e posição. Enquanto há uma sequência aberta, a área de prompt é preservada e só a ação de analisar inicia o modelo.

O histórico exibirá um turno por resposta, com todas as miniaturas da sequência, o prompt, a resposta e download de cada foto. A conversa continua automaticamente usando os turnos persistidos; não haverá uma pergunta de reinício no fluxo normal.

## Erros e limites

Uma sequência terá um limite configurável de páginas para evitar exceder a capacidade do modelo. Ao atingir o limite, a interface avisa e permite analisar o conjunto atual antes de iniciar outro. Capturas desconectadas, canceladas ou com erro não entram no turno persistido.

## Testes

Testes cobrirão migração do histórico de uma imagem, persistência e ordem de várias imagens, montagem do contexto por turnos, fila de sequência e os endpoints de download. A página será verificada para restaurar uma sequência persistida no histórico e acionar a análise apenas após a ação explícita.
