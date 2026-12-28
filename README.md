<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/assets/banner-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./.github/assets/banner-light.svg" />
  <img alt="Gomes Gráfica — Catálogo Corporativo B2B, Comunicação Visual, Simulador 360° e PDF Sob Medida" src="./.github/assets/banner-dark.svg" width="100%" />
</picture>

<p align="center">
  <a href="https://gomesgrafica.discloud.dev" target="_blank"><img src="https://img.shields.io/badge/Produ%C3%A7%C3%A3o-gomesgrafica.discloud.dev-1D5CFF?style=flat-square&logo=googlechrome&logoColor=white&labelColor=0E1626" alt="Site em Produção" /></a>
  <img src="https://img.shields.io/badge/Node.js-20_LTS-16A34A?style=flat-square&logo=nodedotjs&logoColor=white&labelColor=0E1626" alt="Node.js" />
  <img src="https://img.shields.io/badge/Express-4.21-00A8E8?style=flat-square&logo=express&logoColor=white&labelColor=0E1626" alt="Express" />
  <img src="https://img.shields.io/badge/Seguran%C3%A7a-Ed25519_%C2%B7_2FA_%C2%B7_CSP-1D5CFF?style=flat-square&logo=letsencrypt&logoColor=white&labelColor=0E1626" alt="Segurança" />
  <img src="https://img.shields.io/badge/Licen%C3%A7a-Propriet%C3%A1ria_Anti--Clone-DC2626?style=flat-square&labelColor=0E1626" alt="Licença Proprietária Anti-Clone" />
</p>

<p align="center">
  <a href="#módulos-principais">Módulos</a> &middot;
  <a href="#arquitetura">Arquitetura</a> &middot;
  <a href="#segurança-e-conformidade-lgpd">Segurança &amp; LGPD</a> &middot;
  <a href="#execução-local-e-deploy">Execução Local</a> &middot;
  <a href="#licença-e-direitos-autorais">Licença</a>
</p>

> [!IMPORTANT]
> **Repositório de Portfólio — Software Proprietário (Anti-Clone & Anti-Cloud):** este código é publicado exclusivamente para leitura e demonstração técnica de engenharia por **Pedro Henrique Gomes (`@joker0722`)**. É estritamente proibida a clonagem para operação, hospedagem em nuvem/VPS/containers, revenda, criação de obras derivadas ou remoção da validação criptográfica **Ed25519** (`LICENSE_KEY`) sem autorização escrita dos titulares. Leia [LICENSE](./LICENSE) e [NOTICE](./NOTICE).

---

### Visão Geral

Plataforma web B2B em produção para **Brindes Corporativos, Gráfica e Comunicação Visual** da **Gomes Gráfica** ([`gomesgrafica.discloud.dev ↗`](https://gomesgrafica.discloud.dev)), construída em **Node.js + Express** com foco em conversão consultiva via WhatsApp, zero exposição pública de custos internos, geração de catálogos PDF em streaming para containers de 512 MB, simulador virtual de estampa 360° com processamento local e conformidade integral com **LGPD** e **CDC**.

---

### Módulos Principais

| Módulo | Recursos Implementados |
| :--- | :--- |
| **Vitrine Corporativa B2B** | Barra de categorias navegável com setas laterais e roda do mouse, busca live com autocomplete por teclado, filtros combinados (linha, categoria, cor, estoque, ponta de estoque), carrossel de banners com pausa acessível e **tema automático Claro/Escuro** acompanhando o sistema operacional do cliente. |
| **Simulador de Estampa 360°** | Prévia interativa de aplicação da logo diretamente na foto do brinde (arraste, tamanho, opacidade, giro 0°–360°, modos Colorido/Laser/Branco e exportação PNG), processada **100% no navegador** com limites rígidos (2 MB, 2500×2500 px, 5 testes/sessão, cooldown 3s, bloqueio de SVG, validação de *magic bytes* e sanitização via `<canvas>`). |
| **Sacola & Conversão WhatsApp** | Persistência local de múltiplos itens, edição inline de quantidade e observações de personalização, envio estruturado em 1 clique para o WhatsApp e download público da seleção em PDF sem exibição de preços. |
| **Gerador de Catálogos PDF** | Motor `PDFKit` com **streaming direto (`doc.pipe(res)`)**, semáforo global de concorrência (máx. 2 PDFs simultâneos), capa corporativa, filtros internos de faixa de preço/markup (visíveis apenas no Admin), modelos salvos e botões clicáveis para o site e WhatsApp. |
| **Painel Administrativo Oculto** | Acesso invisível na vitrine (`Ctrl + Shift + A` ou 5 toques no `©` do rodapé), rotas `/admin` e `/admin.html` retornando `404` para não autenticados, CRUD de linha própria, curadoria XBZ, radar de demanda, backup JSON em 1 clique e configurações jurídicas/visuais. |
| **Sincronização API XBZ** | Agendamento automático via Cron (06:00, 11:00, 15:00 e 19:00 BRT) com trava diária de segurança (10/12 chamadas), cooldown anti-crash-loop, cache atômico em JSON compacto e isolamento de custos em arquivo privado fora de `public/`. |

---

### Arquitetura

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/assets/architecture-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./.github/assets/architecture-light.svg" />
  <img alt="Arquitetura da plataforma Gomes Gráfica" src="./.github/assets/architecture-dark.svg" width="100%" />
</picture>

| Camada | Arquivos | Responsabilidade |
| :--- | :--- | :--- |
| **Servidor & API** | `server.js` | Roteamento Express, índices em memória (`byCode`, `bySku`, `byCategory`), cache HTTP, semáforo PDF, sessão `HttpOnly` + 2FA e Cron XBZ. |
| **Licenciamento** | `services/license.js`, `scripts/generate-license.js` | Validação obrigatória por assinatura digital **Ed25519** no boot e validação de domínio por requisição. |
| **Motor PDF** | `services/pdfCatalog.js` | Streaming A4 via `PDFKit`, proteção SSRF (bloqueio de IPs privados via DNS), teto de 3 MB/imagem e cache limitado a 15 MB. |
| **Integração & Radar** | `services/xbzSync.js`, `services/analytics.js` | Sincronização resiliente da API XBZ e contadores agregados anônimos (sem IP ou dados pessoais). |
| **Front-end & Legal** | `public/*.html`, `public/js/*.js`, `public/css/style.css` | Vitrine, produto, simulador, painel admin, banner LGPD e páginas `/privacidade`, `/cookies` e `/termos`. |

---

### Segurança e Conformidade LGPD

Detalhes completos em [SECURITY.md](./SECURITY.md):

- **Proteção Anti-Clone / Anti-Cloud (`Ed25519`):** inicialização bloqueada sem `LICENSE_KEY` assinada pela chave privada (mantida fora do repositório).
- **Autenticação Admin em Camadas:** `/admin` retorna `404` sem autenticação; login por cookie assinado `HMAC-SHA256` (`HttpOnly`, `SameSite=Strict`, `Secure` em HTTPS, 8h), rota secreta configurável (`ADMIN_PATH`), bloqueio progressivo contra força bruta e **2FA TOTP (Google Authenticator / Authy)** nativo (`scripts/setup-admin-2fa.js`).
- **Hardening HTTP & DOM:** `Content-Security-Policy` estrito (`script-src 'self'`), zero scripts ou handlers inline, construção segura via DOM nos menus (`createElement` / `textContent`), bloqueio de Open Redirect (`//`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` e `HSTS`.
- **Upload Blindado (Cliente & Admin):** bloqueio de `.svg`, verificação de extensão + MIME + *magic bytes*, re-renderização sanitizada em `<canvas>` no cliente e `sandbox` CSP para SVGs legados.
- **LGPD (Lei nº 13.709/2018) & CDC:** banner de consentimento de cookies com botões equivalentes (*Aceitar todos*, *Apenas essenciais*, *Preferências*), bloqueio real de `/api/track` sem aceite e páginas dedicadas (`/privacidade`, `/cookies`, `/termos`).

---

### Execução Local e Deploy

> Requer **Node.js 18+** (recomendado 20 LTS) e uma `LICENSE_KEY` válida emitida pelos detentores dos direitos.

```bash
# 1. Instalar dependências
npm install

# 2. Copiar variáveis de ambiente e preencher LICENSE_KEY e ADMIN_SECRET
cp .env.example .env

# 3. Iniciar servidor local (http://localhost:8080)
npm start
```

| Script (`package.json`) | Finalidade |
| :--- | :--- |
| `npm start` | Inicia o servidor em produção com validação obrigatória de licença. |
| `npm run dev` | Executa em modo desenvolvimento (`node --watch server.js`). |
| `npm run sync` | Dispara sincronização manual da API XBZ respeitando a trava diária. |
| `npm run pack:discloud` | Empacota ZIP para Discloud (suporta `-CodeOnly` e `-SkipEnv`). |
| `npm run license:verify` | Valida assinatura, titular, expiração e domínios da `LICENSE_KEY`. |
| `node scripts/setup-admin-2fa.js` | Gera chave Base32 TOTP para ativar 2FA no painel administrativo. |

---

### Licença e Direitos Autorais

Copyright © 2026 **Pedro Henrique Gomes (`@joker0722`) & Gomes Gráfica**. Todos os direitos reservados.

Este software é **proprietário e fechado (`UNLICENSED`)**, protegido pela **Lei de Software (Lei nº 9.609/1998)** e **Lei de Direitos Autorais (Lei nº 9.610/1998)**. Clonagem para execução, hospedagem em nuvem/cloud, redistribuição, desenvolvimento derivado ou burla da validação `Ed25519` são estritamente proibidos. Consulte [LICENSE](./LICENSE) e [NOTICE](./NOTICE).
