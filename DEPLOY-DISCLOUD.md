# Guia Rápido de Upload na Discloud (e Migração Futura)

Este projeto já está 100% configurado para rodar como **Site Node.js (`TYPE=site`)** na **Discloud** (porta `8080`, host `0.0.0.0`, proxy HTTPS confiável e memória otimizada para `512MB`).

---

## Passo a Passo para Subir na Discloud

### 1. Subdomínio Configurado no `discloud.config`
O arquivo `discloud.config` na raiz do projeto já está configurado para **`gomesgrafica`** (`https://gomesgrafica.discloud.app`):

```ini
NAME=GomesGrafica
TYPE=site
ID=gomesgrafica
MAIN=server.js
RAM=512
AUTORESTART=true
VERSION=latest
APT=tools
```

> **Requisitos Discloud para `TYPE=site`:** Plano Platinum ou superior, porta `8080` (já configurada no `.env` e `server.js`) e mínimo de `512MB` de RAM.

### 2. Defina uma Senha Forte no `.env`
Antes de empacotar, abra `.env` e altere `ADMIN_SECRET` para uma senha forte sua (mantenha `PORT=8080`):

```env
PORT=8080
ADMIN_SECRET=sua-senha-forte-aqui
```

### 3. Gere o ZIP Pronto para Upload
No terminal (dentro da pasta do projeto), execute:

```bash
npm run pack:discloud
```

Isso gera o arquivo **`discloud-upload.zip`** já sem `node_modules/` (a Discloud instala as dependências automaticamente pelo `package.json`), mantendo `discloud.config`, `server.js`, `services/`, `public/`, `data/` (incluindo seus produtos próprios, configurações visuais e o cache XBZ já sincronizado para não gastar cota à toa no primeiro boot!) e `.env`.

### 4. Suba na Discloud
- **Via Painel Web / Discord / CLI Discloud:** envie o `discloud-upload.zip`.
- Assim que ficar online, teste:
  - Vitrine: `https://gomesgrafica.discloud.app/`
  - Painel Admin: `https://gomesgrafica.discloud.app/admin`
  - Healthcheck: `https://gomesgrafica.discloud.app/health`

---

## Observações Importantes
- **Sincronização XBZ:** o Cron automático continua rodando às **06:00, 11:00, 15:00 e 19:00 (horário de Brasília)** com trava diária de 10/12 acessos.
- **Migração futura (VPS / Railway / Render / Coolify):** como o servidor lê `process.env.PORT` automaticamente e faz bind em `0.0.0.0`, para migrar no futuro basta subir o repositório (sem o `.env` no Git) e configurar as variáveis de ambiente no painel da hospedagem escolhida.
