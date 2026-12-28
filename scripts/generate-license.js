'use strict';

/**
 * Utilitário administrativo do detentor da chave privada (license-private.pem)
 * para emitir e verificar chaves de licença assinadas (Ed25519).
 *
 * Exemplos:
 *   npm run license:create -- --holder "Gomes Gráfica"
 *   npm run license:create -- --holder "Empresa Cliente" --expires "2027-12-31" --domains "cliente.com.br,*.cliente.com.br"
 *   npm run license:verify -- --key "GG-..."
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { LICENSE_PREFIX, PRODUCT_ID, verifyLicenseKey, readConfiguredLicenseKey } = require('../services/license');

const PRIVATE_KEY_PATH = path.join(__dirname, '..', 'license-private.pem');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx > -1) {
        args[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          args[key] = next;
          i++;
        } else {
          args[key] = true;
        }
      }
    }
  }
  return args;
}

function runVerify(keyArg) {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  const key = keyArg || readConfiguredLicenseKey();
  const result = verifyLicenseKey(key);
  if (!result.valid) {
    console.error(`[LICENÇA INVÁLIDA] ${result.reason} (${result.code})`);
    process.exit(1);
  }
  console.log('[LICENÇA VÁLIDA]');
  console.log(JSON.stringify(result.license, null, 2));
}

function runCreate(args) {
  if (!fs.existsSync(PRIVATE_KEY_PATH)) {
    console.error('Erro: arquivo "license-private.pem" não encontrado na raiz do projeto.');
    console.error('Apenas o proprietário que possui a chave privada pode emitir novas licenças.');
    process.exit(1);
  }

  const holder = String(args.holder || '').trim();
  if (!holder) {
    console.error('Informe o titular com --holder "Nome da Empresa".');
    process.exit(1);
  }

  let expiresAt = null;
  if (args.expires) {
    const rawExp = String(args.expires).trim();
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(rawExp) ? `${rawExp}T23:59:59.999Z` : rawExp;
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) {
      console.error(`Data de expiração inválida: "${rawExp}". Use formato YYYY-MM-DD.`);
      process.exit(1);
    }
    expiresAt = parsed.toISOString();
  }

  const domains = args.domains
    ? String(args.domains)
        .split(',')
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean)
    : [];

  const now = new Date();
  const id = String(args.id || `LIC-${now.getUTCFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`);

  const payload = {
    product: PRODUCT_ID,
    id,
    holder,
    issuedAt: now.toISOString(),
    expiresAt,
    domains
  };

  const privateKey = crypto.createPrivateKey(fs.readFileSync(PRIVATE_KEY_PATH, 'utf8'));
  const payloadBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const sigBuf = crypto.sign(null, payloadBuf, privateKey);
  const licenseKey = `${LICENSE_PREFIX}${payloadBuf.toString('base64url')}.${sigBuf.toString('base64url')}`;

  const check = verifyLicenseKey(licenseKey);
  if (!check.valid) {
    console.error('Falha interna: chave gerada não passou na verificação:', check.reason);
    process.exit(1);
  }

  console.log('================================================================');
  console.log('  LICENÇA EMITIDA COM SUCESSO');
  console.log(`  Titular:   ${payload.holder}`);
  console.log(`  ID:        ${payload.id}`);
  console.log(`  Validade:  ${payload.expiresAt || 'Vitalícia'}`);
  console.log(`  Domínios:  ${payload.domains.length ? payload.domains.join(', ') : 'Qualquer domínio'}`);
  console.log('----------------------------------------------------------------');
  console.log(`LICENSE_KEY=${licenseKey}`);
  console.log('================================================================');
}

const args = parseArgs(process.argv.slice(2));
if (args.verify) {
  runVerify(typeof args.key === 'string' ? args.key : typeof args.verify === 'string' ? args.verify : '');
} else {
  runCreate(args);
}
