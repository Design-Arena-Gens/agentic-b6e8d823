"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

type Status =
  | { state: "idle"; message: string }
  | { state: "loading"; message: string }
  | { state: "success"; message: string }
  | { state: "error"; message: string };

const steps = [
  "Crie um App no Facebook Developers e habilite o permissionamento user_posts, user_photos e pages_read_engagement.",
  "Gere um token de acesso de longa duração para a sua conta usando o Graph API Explorer e substitua-o aqui.",
  "Clique em “Gerar Arquivo” para baixar todas as publicações, fotos e metadados em um único ZIP.",
  "Opcional: defina as variáveis FACEBOOK_USER_ACCESS_TOKEN e FACEBOOK_USER_ID no painel da Vercel e crie um cron job chamando /api/archive diariamente para arquivar tudo automaticamente."
];

function saveToken(token: string) {
  if (typeof window === "undefined") return;
  try {
    if (token) {
      localStorage.setItem("facebookAccessToken", token);
    } else {
      localStorage.removeItem("facebookAccessToken");
    }
  } catch {
    /* ignore */
  }
}

function loadToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return localStorage.getItem("facebookAccessToken") ?? "";
  } catch {
    return "";
  }
}

export default function Home() {
  const [accessToken, setAccessToken] = useState<string>("");
  const [status, setStatus] = useState<Status>({
    state: "idle",
    message: "Pronto para arquivar suas publicações."
  });
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    setAccessToken(loadToken());
  }, []);

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();

      if (!accessToken.trim()) {
        setStatus({
          state: "error",
          message: "Informe um token de acesso válido do Facebook."
        });
        return;
      }

      setIsBusy(true);
      setStatus({
        state: "loading",
        message: "Extraindo publicações, fotos e anexos. Pode levar alguns minutos…"
      });

      saveToken(accessToken.trim());

      try {
        const response = await fetch("/api/archive", {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ accessToken: accessToken.trim() })
        });

        if (!response.ok) {
          const errorPayload = await response.json().catch(() => null);
          const details =
            errorPayload?.error ??
            response.statusText ??
            "Não foi possível gerar o arquivo.";
          throw new Error(details);
        }

        const filename =
          response.headers.get("X-Archive-Filename") ??
          `facebook-archive-${new Date()
            .toISOString()
            .replace(/[:.]/g, "-")}.zip`;

        const blob = await response.blob();
        const url = URL.createObjectURL(blob);

        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);

        setStatus({
          state: "success",
          message: "Arquivo gerado com sucesso. O download deve iniciar automaticamente."
        });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Falha desconhecida ao gerar o arquivo.";
        setStatus({
          state: "error",
          message
        });
      } finally {
        setIsBusy(false);
      }
    },
    [accessToken]
  );

  const statusClass = useMemo(() => {
    switch (status.state) {
      case "success":
        return "status success";
      case "error":
        return "status error";
      case "loading":
        return "status";
      default:
        return "status";
    }
  }, [status.state]);

  return (
    <main>
      <section className="grid">
        <div className="badge">
          <span className="dot" />
          Agente de Arquivamento Autônomo
        </div>
        <h1>Arquive tudo o que você já publicou no Facebook.</h1>
        <p>
          Este agente se conecta à Graph API para copiar publicações, mídias e
          metadados da sua conta pessoal. Nenhum dado é armazenado nos nossos
          servidores sem a sua autorização – o arquivo ZIP é entregue
          diretamente a você ou salvo no armazenamento configurado.
        </p>
      </section>

      <section className="grid">
        <form className="grid" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="accessToken">Token de acesso com permissões</label>
            <textarea
              id="accessToken"
              name="accessToken"
              rows={4}
              placeholder="EAABsbCS1iHgBA..."
              value={accessToken}
              onChange={(event) => setAccessToken(event.target.value)}
              spellCheck={false}
              required
            />
            <p className="muted">
              Use um token de longa duração com os escopos user_posts,
              user_photos e user_videos.
            </p>
          </div>

          <button type="submit" disabled={isBusy}>
            {isBusy ? "Gerando arquivo…" : "Gerar Arquivo Completo"}
          </button>
        </form>

        <div className={statusClass}>
          <span className="dot" />
          <div>
            <strong>
              {status.state === "loading"
                ? "Processando"
                : status.state === "success"
                  ? "Concluído"
                  : status.state === "error"
                    ? "Erro"
                    : "Pronto"}
            </strong>
            <p className="muted">{status.message}</p>
          </div>
        </div>
      </section>

      <section className="grid">
        <h2>Como funciona</h2>
        <ul className="steps">
          {steps.map((step, index) => (
            <li key={index}>
              <strong>Passo {index + 1}</strong>
              <p className="muted">{step}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="cards">
        <div className="card">
          <h3>Agendamentos Automáticos</h3>
          <p className="muted">
            Defina as variáveis de ambiente e habilite o cron job para executar
            o agente diariamente. Cada execução gera um arquivo com timestamp
            armazenado no Vercel Blob Storage ou é enviado diretamente ao seu
            navegador quando invocado manualmente.
          </p>
        </div>
        <div className="card">
          <h3>Exportação Completa</h3>
          <p className="muted">
            O ZIP contém um arquivo metadata.json com todas as postagens,
            comentários e metadados capturados, além de todas as mídias em
            resolução padrão. Você pode importar para qualquer ferramenta de
            backup.
          </p>
        </div>
      </section>
    </main>
  );
}
