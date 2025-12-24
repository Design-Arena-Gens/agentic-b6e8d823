# Facebook Archive Agent

Aplicação Next.js pronta para ser implantada na Vercel que gera um arquivo ZIP contendo todas as publicações e fotos da sua conta pessoal do Facebook. O ZIP inclui metadados, comentários e cópias locais das mídias, permitindo armazenar o histórico completo fora da plataforma.

## Requisitos

- Node.js 18+
- Conta no [Facebook for Developers](https://developers.facebook.com/) para gerar tokens com as permissões `user_posts`, `user_photos` e `user_videos`
- (Opcional) Token de leitura/escrita do [Vercel Blob Storage](https://vercel.com/docs/storage/vercel-blob) para arquivamento automático

## Instalação

```bash
npm install
npm run dev
```

A interface fica disponível em `http://localhost:3000`. Forneça o token de acesso e clique em **Gerar Arquivo Completo** para baixar o ZIP.

## Execução automática (cron)

1. No dashboard da Vercel defina as variáveis:
   - `FACEBOOK_USER_ACCESS_TOKEN`
   - `FACEBOOK_USER_ID` *(opcional, somente para referência)*
   - `BLOB_READ_WRITE_TOKEN` (se quiser salvar os arquivos no Blob Storage)
2. Crie uma Cron Job no painel da Vercel apontando para `/api/archive`. Recomenda-se executar diariamente (por exemplo, `0 3 * * *`). Cada execução gera um ZIP e salva em `archives/<nome>.zip` no Blob Storage quando o token está presente.

## Estrutura de saída

- `metadata.json`: resumo da conta, totais e metadados das publicações/fotos
- `posts/*`: anexos de cada publicação
- `photos/*`: fotos em resolução padrão

Em caso de falha no download de uma mídia, a ocorrência é registrada em `metadata.assets`.

## Deploy manual

```bash
npm run build
vercel deploy --prod --yes --token $VERCEL_TOKEN --name agentic-b6e8d823
```

Após o deploy, teste com:

```bash
curl https://agentic-b6e8d823.vercel.app
```

Se utilizar o cron, confirme que as variáveis de ambiente e o token do Blob Storage estão configurados.
