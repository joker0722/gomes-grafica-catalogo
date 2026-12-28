# Política de Segurança (`SECURITY.md`)

## Camadas de Segurança Implementadas

Este projeto adota controles de segurança defensiva em múltiplas camadas:

- **Licenciamento Criptográfico Obrigatório (`Ed25519`):** o servidor bloqueia o boot sem uma `LICENSE_KEY` assinada com a chave privada do detentor dos direitos e valida restrição de domínio por requisição (`services/license.js`).
- **Painel Administrativo Oculto + Cookie `HttpOnly` + 2FA (TOTP):**
  - Rotas padrão (`/admin`, `/admin.html`) e rota secreta configurável (`ADMIN_PATH`) retornam `404 Not Found` para requisições não autenticadas.
  - Sessões assinadas com `HMAC-SHA256` em cookie `HttpOnly; SameSite=Strict` (+ `Secure` em HTTPS) com expiração de 8h e bloqueio progressivo contra força bruta (10 tentativas / 15 min).
  - Suporte nativo a **2FA TOTP (RFC 6238)** compatível com Google Authenticator e Authy (`ADMIN_TOTP_SECRET`).
- **Content-Security-Policy Estrito (`script-src 'self'`):** sem scripts inline e sem handlers HTML inline (`onerror`/`onclick`), acompanhado de `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy` e `HSTS`.
- **Upload e Simulador de Estampa Blindados:**
  - Simulador do cliente roda 100% localmente no navegador com limite de **2 MB**, **máx. 5 testes/sessão**, cooldown de **3s**, bloqueio de SVG, validação de **MIME + magic bytes** e re-renderização sanitizada em `<canvas>`.
  - Upload administrativo (`/api/admin/upload`) limitado a **5 MB / 1 arquivo**, bloqueando `.svg` e validando magic bytes reais pós-upload.
- **Proteção SSRF e Anti-OOM no Gerador de PDF:** `pdfCatalog.js` bloqueia IPs privados/loopback/metadata via resolução DNS, exige `https:`, desabilita redirects abertos, limita imagens a 3 MB (cache máximo 15 MB) e usa streaming direto `doc.pipe(res)` com semáforo de concorrência.
- **Conformidade LGPD & CDC:** banner de consentimento de cookies sem *dark patterns*, bloqueio real de analytics sem consentimento e páginas dedicadas (`/privacidade`, `/cookies`, `/termos`).

---

## Reportando Vulnerabilidades

Caso identifique alguma falha de segurança no código demonstrado neste portfólio:

1. **Não** abra uma issue pública expondo detalhes exploráveis.
2. Entre em contato diretamente com **Pedro Henrique Gomes (`@joker0722`)** via [LinkedIn](https://www.linkedin.com/in/pedro-henrique-gomes-da-silva-193b493b7) descrevendo o cenário e o impacto estimado.
