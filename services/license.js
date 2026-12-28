'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const LICENSE_PREFIX = 'GG-';
const PRODUCT_ID = 'gomes-grafica-catalogo';
const LICENSE_FILE_PATH = path.join(__dirname, '..', 'license.key');

// Chave pública Ed25519 oficial do detentor dos direitos autorais.
// Apenas licenças assinadas com a chave privada correspondente (mantida fora do repositório) são aceitas.
const LICENSE_PUBLIC_KEY_PEM = [
  '-----BEGIN PUBLIC KEY-----',
  'MCowBQYDK2VwAyEA0HE+QsYpmOTpxMiHN9qQaUHbSHje4FmBMI9ogUkpHX4=',
  '-----END PUBLIC KEY-----'
].join('\n');

const publicKeyObject = crypto.createPublicKey(LICENSE_PUBLIC_KEY_PEM);

function readConfiguredLicenseKey() {
  const fromEnv = String(process.env.LICENSE_KEY || '').trim();
  if (fromEnv) return fromEnv;

  try {
    if (fs.existsSync(LICENSE_FILE_PATH)) {
      const fromFile = fs.readFileSync(LICENSE_FILE_PATH, 'utf8').trim();
      if (fromFile) return fromFile;
    }
  } catch (_) {}

  return '';
}

function normalizeDomain(host) {
  return String(host || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
}

function isDomainAllowed(allowedDomains, requestHost) {
  if (!Array.isArray(allowedDomains) || allowedDomains.length === 0) return true;
  const host = normalizeDomain(requestHost);
  if (!host) return false;
  // Permite localhost/127.0.0.1 apenas quando explicitamente incluído ou quando não há restrição
  return allowedDomains.some((raw) => {
    const pattern = normalizeDomain(raw);
    if (!pattern) return false;
    if (pattern.startsWith('*.')) {
      const suffix = pattern.slice(1); // ".exemplo.com"
      return host === pattern.slice(2) || host.endsWith(suffix);
    }
    return host === pattern;
  });
}

/**
 * Valida criptograficamente uma chave de licença (Ed25519).
 * Formato: GG-<payload_base64url>.<assinatura_base64url>
 */
function verifyLicenseKey(rawKey) {
  const key = String(rawKey || '').trim();
  if (!key) {
    return {
      valid: false,
      code: 'MISSING_LICENSE',
      reason: 'Nenhuma chave de licença (LICENSE_KEY) foi configurada.'
    };
  }

  if (!key.startsWith(LICENSE_PREFIX)) {
    return {
      valid: false,
      code: 'INVALID_FORMAT',
      reason: 'Formato de licença inválido.'
    };
  }

  const body = key.slice(LICENSE_PREFIX.length);
  const parts = body.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return {
      valid: false,
      code: 'INVALID_FORMAT',
      reason: 'Estrutura da chave de licença corrompida ou incompleta.'
    };
  }

  const [payloadB64, sigB64] = parts;

  let payloadBuf;
  let sigBuf;
  try {
    payloadBuf = Buffer.from(payloadB64, 'base64url');
    sigBuf = Buffer.from(sigB64, 'base64url');
  } catch (_) {
    return {
      valid: false,
      code: 'INVALID_ENCODING',
      reason: 'Codificação da chave de licença inválida.'
    };
  }

  let signatureOk = false;
  try {
    signatureOk = crypto.verify(null, payloadBuf, publicKeyObject, sigBuf);
  } catch (_) {
    signatureOk = false;
  }

  if (!signatureOk) {
    return {
      valid: false,
      code: 'INVALID_SIGNATURE',
      reason: 'Assinatura digital da licença inválida ou adulterada.'
    };
  }

  let payload;
  try {
    payload = JSON.parse(payloadBuf.toString('utf8'));
  } catch (_) {
    return {
      valid: false,
      code: 'INVALID_PAYLOAD',
      reason: 'Conteúdo da licença ilegível.'
    };
  }

  if (!payload || typeof payload !== 'object' || payload.product !== PRODUCT_ID) {
    return {
      valid: false,
      code: 'WRONG_PRODUCT',
      reason: 'Esta licença não pertence a este sistema.'
    };
  }

  if (!payload.holder || !payload.id) {
    return {
      valid: false,
      code: 'INCOMPLETE_PAYLOAD',
      reason: 'Dados obrigatórios da licença ausentes.'
    };
  }

  if (payload.expiresAt) {
    const expDate = new Date(payload.expiresAt);
    if (Number.isNaN(expDate.getTime()) || Date.now() > expDate.getTime()) {
      return {
        valid: false,
        code: 'EXPIRED_LICENSE',
        reason: `Licença expirada em ${payload.expiresAt}. Solicite renovação ao proprietário.`
      };
    }
  }

  const domains = Array.isArray(payload.domains)
    ? payload.domains.map((d) => normalizeDomain(d)).filter(Boolean)
    : [];

  return {
    valid: true,
    code: 'OK',
    license: {
      id: String(payload.id),
      holder: String(payload.holder),
      issuedAt: payload.issuedAt || null,
      expiresAt: payload.expiresAt || null,
      domains
    }
  };
}

/**
 * Middleware opcional de domínio (ativo somente se a licença restringir domínios).
 */
function createDomainLicenseMiddleware(license) {
  const allowed = Array.isArray(license?.domains) ? license.domains : [];
  return (req, res, next) => {
    if (allowed.length === 0) return next();
    const host = req.get('host');
    if (isDomainAllowed(allowed, host)) return next();
    return res.status(403).json({
      error: 'Acesso bloqueado: este domínio não está autorizado na licença ativa do sistema.'
    });
  };
}

/**
 * Exige uma licença válida na inicialização do servidor; encerra o processo caso contrário.
 */
function enforceLicenseOrExit() {
  const key = readConfiguredLicenseKey();
  const result = verifyLicenseKey(key);

  if (!result.valid) {
    console.error('================================================================');
    console.error('  [LICENÇA] ACESSO BLOQUEADO — SISTEMA NÃO LICENCIADO');
    console.error(`  Motivo: ${result.reason} (${result.code})`);
    console.error('');
    console.error('  Este software é proprietário e exige uma LICENSE_KEY válida');
    console.error('  configurada no arquivo .env (ou em license.key) para iniciar.');
    console.error('  Consulte o arquivo LICENSE ou contate o detentor dos direitos.');
    console.error('================================================================');
    process.exit(1);
  }

  return result.license;
}

module.exports = {
  LICENSE_PREFIX,
  PRODUCT_ID,
  readConfiguredLicenseKey,
  verifyLicenseKey,
  createDomainLicenseMiddleware,
  enforceLicenseOrExit
};
