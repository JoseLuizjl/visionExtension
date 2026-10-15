# Screen → Ollama Vision

Use a Página A para compartilhar a tela e a Página B no celular para escrever o pedido e receber a resposta.

## Páginas longas

1. Escreva o pedido na Página B.
2. Clique em **Adicionar página** para guardar a tela atual sem enviar à IA.
3. Role o site e adicione até 6 páginas.
4. Clique em **Analisar sequência** no celular, ou use o atalho de enviar.

A sequência inteira é enviada como uma análise única. O histórico salva o prompt, a resposta e todas as fotos para consultar ou baixar depois.

## ChatGPT pela assinatura

Na Página B, toque em **Entrar ChatGPT**. O Codex CLI oficial abre o navegador para o login da sua conta ChatGPT; nenhuma chave de API e nenhum token são inseridos ou salvos por este projeto. Quando o botão mostrar **ChatGPT conectado**, atualize os modelos e escolha **GPT-5.5**, **GPT-5.6** ou **GPT-6 Astra**.

O acesso real a cada modelo depende do plano e das permissões da conta conectada. As capturas são enviadas ao Codex em uma sessão efêmera, isolada e somente-leitura.

## Atalhos globais do overlay

- `Ctrl + Shift + O`: rolar a resposta do overlay para baixo.
- `Ctrl + Shift + Y`: rolar a resposta do overlay para cima.
- `Ctrl + Shift + M`: mover o overlay para o cursor.
- `Ctrl + Shift + H`: guardar a tela atual na sequência, sem enviar à IA.
- `Ctrl + Shift + G`: enviar e analisar as páginas guardadas. Sem páginas guardadas, captura e analisa a tela atual.
