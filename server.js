'use strict';

require('dotenv').config();

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const compression = require('compression');
const cron = require('node-cron');
const multer = require('multer');

const {
  CATEGORY_ORDER,
  normalizeText,
  loadSyncMeta,
  loadXbzCatalogCache,
  loadPrivateCostsMap,
  syncXbzCatalog,
  writeJsonAtomic,
  readJsonSafe
} = require('./services/xbzSync');

const { generateCatalogPdf } = require('./services/pdfCatalog');
const analytics = require('./services/analytics');
const { enforceLicenseOrExit, createDomainLicenseMiddleware } = require('./services/license');

// Validação obrigatória de licença assinada (bloqueia inicialização sem LICENSE_KEY válida)
const ACTIVE_LICENSE = enforceLicenseOrExit();

const app = express();
const PORT = parseInt(process.env.PORT || '8080', 10);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');
const PROPRIOS_PATH = path.join(DATA_DIR, 'produtos-proprios.json');
const SETTINGS_PATH = path.join(DATA_DIR, 'site-settings.json');
const CURATION_PATH = path.join(DATA_DIR, 'catalog-curation.json');
const PDF_MODELS_PATH = path.join(DATA_DIR, 'pdf-catalogs.json');
const UPLOAD_DIR = path.join(PUBLIC_DIR, 'img', 'proprios');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' https: data: blob:",
      "frame-src 'self' blob:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'self'"
    ].join('; ')
  );
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});
app.use(createDomainLicenseMiddleware(ACTIVE_LICENSE));
app.use(compression());

const publicJsonParser = express.json({ limit: '100kb' });
const adminJsonParser = express.json({ limit: '2mb' });
app.use((req, res, next) => {
  if (req.path.startsWith('/api/admin')) {
    return adminJsonParser(req, res, next);
  }
  return publicJsonParser(req, res, next);
});

const ptBrCollator = new Intl.Collator('pt-BR');

// ============================================================================
// Proteções Leves de Rate Limiting, Sessão Admin HttpOnly e Semáforo de PDF
// ============================================================================

const ADMIN_COOKIE_NAME = 'gg_admin_session';
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 horas
const MAX_CONCURRENT_PDFS = 2;
let activePdfJobs = 0;

function resolveAdminPath() {
  const raw = String(process.env.ADMIN_PATH || '/painel').trim();
  const clean = '/' + raw.replace(/^\/+/, '').replace(/\/+$/, '');
  if (!/^\/[a-zA-Z0-9_-]{3,48}$/.test(clean) || clean === '/api' || clean === '/produto' || clean === '/health') {
    return '/painel';
  }
  return clean;
}

const ADMIN_PATH = resolveAdminPath();

function base32ToBuffer(base32Str) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = String(base32Str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function generateTotpAtCounter(secretBuf, counter) {
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', secretBuf).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binCode % 1000000).padStart(6, '0');
}

function verifyTotpCode(secretBase32, providedCode) {
  const cleanCode = String(providedCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return false;
  const secretBuf = base32ToBuffer(secretBase32);
  if (secretBuf.length < 10) return false;
  const currentStep = Math.floor(Date.now() / 30000);
  for (let delta = -1; delta <= 1; delta++) {
    const expected = generateTotpAtCounter(secretBuf, currentStep + delta);
    if (isTimingSafeMatch(expected, cleanCode)) return true;
  }
  return false;
}

function hasValidAdminCookie(req) {
  const expected = String(process.env.ADMIN_SECRET || '').trim();
  if (!expected) return false;
  const cookies = parseCookies(req);
  return Boolean(cookies[ADMIN_COOKIE_NAME] && isValidAdminSessionToken(cookies[ADMIN_COOKIE_NAME], expected));
}

const adminFailedAttempts = new Map(); // ip -> { count, blockedUntil, lastAt }
const publicPdfHits = new Map(); // ip -> number[] timestamps
const publicTrackHits = new Map(); // ip -> number[] timestamps

// Limpeza periódica dos Maps em memória (evita vazamento lento em operação 24/7)
setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of adminFailedAttempts.entries()) {
    if ((!rec.blockedUntil || now > rec.blockedUntil) && now - (rec.lastAt || 0) > 30 * 60 * 1000) {
      adminFailedAttempts.delete(ip);
    }
  }
  for (const [ip, hits] of publicPdfHits.entries()) {
    const valid = hits.filter((ts) => now - ts < 60 * 1000);
    if (valid.length === 0) publicPdfHits.delete(ip);
    else publicPdfHits.set(ip, valid);
  }
  for (const [ip, hits] of publicTrackHits.entries()) {
    const valid = hits.filter((ts) => now - ts < 60 * 1000);
    if (valid.length === 0) publicTrackHits.delete(ip);
    else publicTrackHits.set(ip, valid);
  }
}, 10 * 60 * 1000).unref();

function getClientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || 'unknown');
}

function parseCookies(req) {
  const header = String(req.headers.cookie || '');
  const out = {};
  if (!header) return out;
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch (_) {
        out[key] = val;
      }
    }
  }
  return out;
}

function signAdminSessionToken(secret) {
  const exp = Date.now() + ADMIN_SESSION_TTL_MS;
  const nonce = crypto.randomBytes(16).toString('base64url');
  const payload = `${exp}.${nonce}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function isValidAdminSessionToken(token, secret) {
  if (!token || !secret) return false;
  const parts = String(token).split('.');
  if (parts.length !== 3) return false;
  const [expStr, nonce, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now() || !nonce || !sig) return false;
  const payload = `${expStr}.${nonce}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(expectedSig, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function setAdminSessionCookie(req, res, token) {
  const isSecure = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
  const attrs = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.floor(ADMIN_SESSION_TTL_MS / 1000)}`
  ];
  if (isSecure) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearAdminSessionCookie(req, res) {
  const isSecure = Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
  const attrs = [
    `${ADMIN_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0'
  ];
  if (isSecure) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function verifySameOriginIfPresent(req, res, next) {
  const origin = String(req.headers.origin || '').trim();
  if (!origin) return next();
  try {
    const parsedOrigin = new URL(origin);
    const reqHost = String(req.get('host') || '').trim().toLowerCase();
    if (reqHost && parsedOrigin.host.toLowerCase() === reqHost) {
      return next();
    }
  } catch (_) {}
  return res.status(403).json({ error: 'Origem da requisição não permitida.' });
}

function checkPublicPdfLimit(req, res, next) {
  const ip = getClientIp(req);
  const now = Date.now();
  const windowMs = 60 * 1000;
  const recent = (publicPdfHits.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= 6) {
    return res.status(429).json({ error: 'Muitas gerações de PDF em seguida. Aguarde alguns segundos e tente novamente.' });
  }
  recent.push(now);
  publicPdfHits.set(ip, recent);
  return next();
}

function checkPublicTrackLimit(req, res, next) {
  const ip = getClientIp(req);
  const now = Date.now();
  const windowMs = 60 * 1000;
  const recent = (publicTrackHits.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= 60) {
    return res.status(429).json({ ok: false });
  }
  recent.push(now);
  publicTrackHits.set(ip, recent);
  return next();
}

function isTimingSafeMatch(expected, provided) {
  const a = Buffer.from(String(expected || ''), 'utf8');
  const b = Buffer.from(String(provided || ''), 'utf8');
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

function verifyAdminSecret(req, res, next) {
  const expected = String(process.env.ADMIN_SECRET || '').trim();
  if (!expected) {
    return res.status(503).json({
      error: 'ADMIN_SECRET não configurado no servidor.'
    });
  }

  // 1) Verifica cookie assinado HttpOnly
  const cookies = parseCookies(req);
  if (cookies[ADMIN_COOKIE_NAME] && isValidAdminSessionToken(cookies[ADMIN_COOKIE_NAME], expected)) {
    return next();
  }

  // 2) Fallback controlado via header x-admin-secret (compatibilidade/CLI)
  const ip = getClientIp(req);
  const now = Date.now();
  const record = adminFailedAttempts.get(ip);
  if (record && record.blockedUntil && now < record.blockedUntil) {
    const mins = Math.ceil((record.blockedUntil - now) / 60000);
    return res.status(429).json({
      error: `Muitas tentativas inválidas. Tente novamente em ${mins} minuto(s).`
    });
  }

  const provided = String(req.headers['x-admin-secret'] || '').trim();
  if (!isTimingSafeMatch(expected, provided)) {
    if (provided) {
      const nextCount = (record?.count || 0) + 1;
      const blockedUntil = nextCount >= 10 ? now + 15 * 60 * 1000 : 0;
      adminFailedAttempts.set(ip, { count: nextCount, blockedUntil, lastAt: now });
    }
    return res.status(401).json({
      error: 'Acesso não autorizado. Faça login novamente no painel administrativo.'
    });
  }

  adminFailedAttempts.delete(ip);
  return next();
}

// ============================================================================
// Configurações Visuais & Curadoria do Catálogo
// ============================================================================

function getDefaultSettings() {
  return {
    storeName: process.env.STORE_NAME || 'Gomes Gráfica',
    storeTagline: 'Brindes Corporativos, Gráfica & Comunicação Visual',
    defaultTheme: 'auto',
    showAnnouncementBar: true,
    announcementText: 'Gomes Gráfica • Brindes Corporativos, Comunicação Visual e Kits Sob Medida com Orçamento Rápido no WhatsApp',
    showHero: true,
    heroKicker: 'Vitrine Corporativa • Orçamento Sob Consulta',
    heroTitlePrefix: 'Brindes e comunicação visual que',
    heroTitleHighlight: 'fortalecem a sua marca',
    heroSubtitle: 'Escolha entre milhares de opções do catálogo corporativo e nossa linha exclusiva de comunicação visual, gráfica e kits montados. Monte sua sacola e solicite orçamento em 1 clique.',
    footerDescription: 'A Gomes Gráfica entrega soluções completas em brindes corporativos personalizados, comunicação visual, kits sob medida e impressos gráficos para eventos, feiras e campanhas.',
    businessHours: 'Seg a Sex • 08h às 18h',
    cityRegion: 'Envio e atendimento para todo o Brasil',
    instagramUrl: '',
    emailContact: '',
    siteUrl: '',
    companyLegalName: '',
    companyCnpj: '',
    companyAddress: '',
    dpoEmail: '',
    showHomeBanner: true,
    homeBannerIntervalMs: 5000,
    homeBannerImages: [],
    showPromoCarousel: true,
    promoBanners: [],
    showFaq: true,
    faqItems: []
  };
}

function sanitizeHomeBannerImages(list) {
  if (!Array.isArray(list)) return [];
  const clean = (v, max = 300) => String(v || '').trim().slice(0, max);
  return list
    .filter((b) => {
      if (!b || typeof b !== 'object') return false;
      const img = clean(b.imagem, 320);
      return Boolean(img && (img.startsWith('/') || /^https?:\/\//i.test(img)));
    })
    .slice(0, 10)
    .map((b, idx) => ({
      id: clean(b.id, 40) || `banner-${idx + 1}`,
      ativo: b.ativo !== false,
      imagem: clean(b.imagem, 320),
      alt: clean(b.alt, 140),
      linkAcao: clean(b.linkAcao, 240)
    }));
}

function sanitizePromoBanners(list) {
  if (!Array.isArray(list)) return [];
  const clean = (v, max = 200) => String(v || '').trim().slice(0, max);
  const validThemes = new Set(['royal', 'purple', 'cyan', 'dark']);
  return list
    .filter((b) => b && typeof b === 'object' && clean(b.titulo, 120))
    .slice(0, 8)
    .map((b, idx) => ({
      id: clean(b.id, 40) || `promo-${idx + 1}`,
      ativo: b.ativo !== false,
      tema: validThemes.has(b.tema) ? b.tema : 'royal',
      etiqueta: clean(b.etiqueta, 48),
      titulo: clean(b.titulo, 120),
      descricao: clean(b.descricao, 240),
      ctaTexto: clean(b.ctaTexto, 48) || 'Explorar',
      ctaAcao: clean(b.ctaAcao, 120) || 'origem:todos',
      imagem: clean(b.imagem, 240)
    }));
}

function sanitizeFaqItems(list) {
  if (!Array.isArray(list)) return [];
  const clean = (v, max = 500) => String(v || '').trim().slice(0, max);
  return list
    .filter((f) => f && typeof f === 'object' && clean(f.pergunta, 180) && clean(f.resposta, 600))
    .slice(0, 12)
    .map((f) => ({
      pergunta: clean(f.pergunta, 180),
      resposta: clean(f.resposta, 600)
    }));
}

function sanitizeSettings(raw) {
  const defaults = getDefaultSettings();
  const s = raw && typeof raw === 'object' ? raw : {};
  const cleanStr = (val, fallback, maxLen = 400) => {
    if (typeof val !== 'string') return fallback;
    return val.trim().slice(0, maxLen);
  };
  const validTheme = ['light', 'dark', 'auto'].includes(s.defaultTheme) ? s.defaultTheme : defaults.defaultTheme;
  const rawInterval = parseInt(s.homeBannerIntervalMs, 10);
  const homeBannerIntervalMs = Number.isFinite(rawInterval)
    ? Math.min(15000, Math.max(2000, rawInterval))
    : defaults.homeBannerIntervalMs;

  return {
    storeName: cleanStr(s.storeName, defaults.storeName, 80) || defaults.storeName,
    storeTagline: cleanStr(s.storeTagline, defaults.storeTagline, 120),
    defaultTheme: validTheme,
    showAnnouncementBar: s.showAnnouncementBar !== undefined ? Boolean(s.showAnnouncementBar) : defaults.showAnnouncementBar,
    announcementText: cleanStr(s.announcementText, defaults.announcementText, 220),
    showHero: s.showHero !== undefined ? Boolean(s.showHero) : defaults.showHero,
    heroKicker: cleanStr(s.heroKicker, defaults.heroKicker, 100),
    heroTitlePrefix: cleanStr(s.heroTitlePrefix, defaults.heroTitlePrefix, 120),
    heroTitleHighlight: cleanStr(s.heroTitleHighlight, defaults.heroTitleHighlight, 100),
    heroSubtitle: cleanStr(s.heroSubtitle, defaults.heroSubtitle, 380),
    footerDescription: cleanStr(s.footerDescription, defaults.footerDescription, 360),
    businessHours: cleanStr(s.businessHours, defaults.businessHours, 100),
    cityRegion: cleanStr(s.cityRegion, defaults.cityRegion, 120),
    instagramUrl: cleanStr(s.instagramUrl, '', 200),
    emailContact: cleanStr(s.emailContact, '', 140),
    siteUrl: cleanStr(s.siteUrl, '', 200).replace(/\/+$/, ''),
    companyLegalName: cleanStr(s.companyLegalName, '', 160),
    companyCnpj: cleanStr(s.companyCnpj, '', 28),
    companyAddress: cleanStr(s.companyAddress, '', 220),
    dpoEmail: cleanStr(s.dpoEmail, '', 140),
    showHomeBanner: s.showHomeBanner !== undefined ? Boolean(s.showHomeBanner) : defaults.showHomeBanner,
    homeBannerIntervalMs,
    homeBannerImages: sanitizeHomeBannerImages(s.homeBannerImages),
    showPromoCarousel: s.showPromoCarousel !== undefined ? Boolean(s.showPromoCarousel) : defaults.showPromoCarousel,
    promoBanners: sanitizePromoBanners(s.promoBanners),
    showFaq: s.showFaq !== undefined ? Boolean(s.showFaq) : defaults.showFaq,
    faqItems: sanitizeFaqItems(s.faqItems)
  };
}

let siteSettingsCache = null;
let curationCache = null;
let produtoHtmlCache = null;
let adminCostsCache = null;

function invalidateAdminCostsCache() {
  adminCostsCache = null;
}

function loadSiteSettings() {
  if (siteSettingsCache) return siteSettingsCache;
  const stored = readJsonSafe(SETTINGS_PATH, null);
  siteSettingsCache = sanitizeSettings(stored);
  return siteSettingsCache;
}

function loadCuration() {
  if (curationCache) return curationCache;
  const raw = readJsonSafe(CURATION_PATH, {});
  curationCache = {
    hideWithoutImage: raw?.hideWithoutImage !== undefined ? Boolean(raw.hideWithoutImage) : true,
    hiddenCodes: Array.isArray(raw?.hiddenCodes) ? [...new Set(raw.hiddenCodes.map((c) => String(c).trim()).filter(Boolean))] : [],
    featuredCodes: Array.isArray(raw?.featuredCodes) ? [...new Set(raw.featuredCodes.map((c) => String(c).trim()).filter(Boolean))] : []
  };
  return curationCache;
}

function saveCuration(curation) {
  curationCache = curation;
  writeJsonAtomic(CURATION_PATH, curation);
}

function getPublicConfig() {
  const whatsapp = String(process.env.WHATSAPP_NUMBER || '5519999743599').replace(/\D/g, '');
  const settings = loadSiteSettings();
  return {
    storeName: settings.storeName,
    whatsapp,
    settings
  };
}

function isSafeHostHeader(host) {
  return /^[a-z0-9.-]+(:\d{1,5})?$/i.test(String(host || '').trim());
}

function resolveSiteBaseUrl(req, settings) {
  const fromSettings = String(settings?.siteUrl || '').trim().replace(/\/+$/, '');
  if (fromSettings && /^https?:\/\//i.test(fromSettings)) return fromSettings;

  const fromEnv = String(process.env.SITE_URL || process.env.PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  if (fromEnv && /^https?:\/\//i.test(fromEnv)) return fromEnv;

  const host = req && typeof req.get === 'function' ? String(req.get('host') || '').trim() : '';
  if (host && isSafeHostHeader(host)) {
    const proto = req.protocol === 'http' ? 'http' : 'https';
    return `${proto}://${host}`;
  }
  return 'https://gomesgrafica.discloud.app';
}

function parsePositivePrice(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Number(val.toFixed(2)) : null;
  }
  const str = String(val).trim();
  if (!str) return null;
  // Suporta formatos PT-BR ("1.234,56" ou "12,50") e padrão ("12.50")
  const cleaned = str.includes(',')
    ? str.replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.')
    : str.replace(/[^\d.]/g, '');
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? Number(parsed.toFixed(2)) : null;
}

function loadAdminCostsContext() {
  if (adminCostsCache) return adminCostsCache;
  const xbz = loadPrivateCostsMap();
  const propriosByCode = {};
  for (const p of loadPropriosRaw()) {
    const code = String(p?.codigo || '').trim().toLowerCase();
    const val = parsePositivePrice(p?.valorInterno);
    if (code && val !== null) {
      propriosByCode[code] = val;
    }
  }
  adminCostsCache = { xbz, propriosByCode };
  return adminCostsCache;
}

function resolveAdminVariationPrice(product, variation, costsCtx) {
  if (!product || !costsCtx) return null;
  const codeKey = String(product.codigo || '').trim().toLowerCase();
  if (product.origem === 'proprio') {
    return costsCtx.propriosByCode[codeKey] ?? null;
  }
  const skuKey = String(variation?.sku || '').trim().toLowerCase();
  const xbzKey = String(variation?.codigoXbz || '').trim().toLowerCase();
  const val =
    (skuKey ? costsCtx.xbz.porSku[skuKey] : null) ||
    (xbzKey ? costsCtx.xbz.porSku[xbzKey] : null) ||
    (codeKey ? costsCtx.xbz.porCodigo[codeKey] : null) ||
    null;
  return parsePositivePrice(val);
}

function resolveAdminProductBasePrice(product, costsCtx) {
  if (!product || !costsCtx) return null;
  const codeKey = String(product.codigo || '').trim().toLowerCase();
  if (product.origem === 'proprio') {
    return costsCtx.propriosByCode[codeKey] ?? null;
  }
  const byCode = parsePositivePrice(costsCtx.xbz.porCodigo[codeKey]);
  if (byCode !== null) return byCode;
  for (const v of product.variacoes || []) {
    const vp = resolveAdminVariationPrice(product, v, costsCtx);
    if (vp !== null) return vp;
  }
  return null;
}

// ============================================================================
// Sanitização (Garantia Estrita de Zero Exposição de Preço/Custo)
// ============================================================================

function sanitizePublicVariation(v, fallbackCode) {
  return {
    sku: String(v?.sku || fallbackCode || '').trim(),
    codigoXbz: String(v?.codigoXbz || fallbackCode || '').trim(),
    cor: String(v?.cor || 'Padrão').trim(),
    corSecundaria: String(v?.corSecundaria || '').trim(),
    imagem: String(v?.imagem || '').trim(),
    emEstoque: Boolean(v?.emEstoque),
    reposicao: v?.reposicao || null
  };
}

function sanitizeSpecs(rawSpecs) {
  if (!rawSpecs || typeof rawSpecs !== 'object') return null;
  const clean = (v, max = 220) => String(v || '').trim().slice(0, max);
  const qtdMinRaw = parseInt(rawSpecs.qtdMinima, 10);
  const specs = {
    material: clean(rawSpecs.material),
    acabamento: clean(rawSpecs.acabamento),
    impressao: clean(rawSpecs.impressao),
    medidas: clean(rawSpecs.medidas),
    prazo: clean(rawSpecs.prazo, 100),
    unidade: clean(rawSpecs.unidade, 24) || 'un.',
    qtdMinima: Number.isFinite(qtdMinRaw) && qtdMinRaw > 0 ? qtdMinRaw : null
  };
  const hasAny =
    specs.material ||
    specs.acabamento ||
    specs.impressao ||
    specs.medidas ||
    specs.prazo ||
    specs.qtdMinima !== null ||
    (specs.unidade && specs.unidade !== 'un.');
  return hasAny ? specs : null;
}

function sanitizePublicProduct(raw, defaultOrigin = 'xbz') {
  const codigo = String(raw?.codigo || '').trim();
  const origem = raw?.origem === 'proprio' ? 'proprio' : defaultOrigin;
  const variacoesRaw = Array.isArray(raw?.variacoes) && raw.variacoes.length > 0
    ? raw.variacoes
    : [{
        sku: codigo,
        codigoXbz: codigo,
        cor: 'Padrão',
        corSecundaria: '',
        imagem: raw?.imagemPrincipal || '',
        emEstoque: raw?.emEstoque !== false,
        reposicao: null
      }];

  const variacoes = variacoesRaw.map((v) => sanitizePublicVariation(v, codigo));
  const emEstoque = raw?.emEstoque !== undefined
    ? Boolean(raw.emEstoque)
    : variacoes.some((v) => v.emEstoque);

  const dim = raw?.dimensoes || {};
  const parseDim = (val) => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(String(val).replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : null;
  };

  const categoria = String(raw?.categoria || (origem === 'proprio' ? 'Produtos Próprios' : 'Outros Brindes')).trim();
  const area = origem === 'proprio'
    ? String(raw?.area || categoria || 'Produtos Próprios').trim()
    : '';
  const especificacoes = sanitizeSpecs(raw?.especificacoes);

  const result = {
    codigo,
    origem,
    nome: String(raw?.nome || `Produto ${codigo}`).trim(),
    descricao: String(raw?.descricao || '').trim(),
    categoria,
    subcategoria: String(raw?.subcategoria || '').trim(),
    pontaDeEstoque: Boolean(raw?.pontaDeEstoque),
    destaque: Boolean(raw?.destaque),
    emEstoque,
    imagemPrincipal: String(raw?.imagemPrincipal || variacoes.find((v) => v.imagem)?.imagem || '').trim(),
    dimensoes: {
      peso: parseDim(dim.peso),
      altura: parseDim(dim.altura),
      largura: parseDim(dim.largura),
      profundidade: parseDim(dim.profundidade)
    },
    variacoes
  };

  if (area) result.area = area;
  if (especificacoes) result.especificacoes = especificacoes;

  return result;
}

function matchVariationColor(variation, corNorm) {
  if (!corNorm) return true;
  const mainNorm = normalizeText(variation?.cor || '');
  return mainNorm === corNorm || mainNorm.includes(corNorm);
}

// ============================================================================
// Cache em Memória + Índice de Busca Ultra-Rápida + Curadoria
// ============================================================================

const catalogState = {
  atualizadoEm: null,
  xbzCount: 0,
  xbzHiddenCount: 0,
  proprioCount: 0,
  allEntries: [], // todos (incluindo ocultos, para o Admin poder gerenciar)
  entries: [], // somente visíveis na vitrine pública
  byCode: new Map(),
  bySku: new Map(),
  categoriesSummary: [],
  colorsSummary: []
};

function buildIndexedEntry(product, hidden = false) {
  const skus = product.variacoes.flatMap((v) => [v.sku, v.codigoXbz]).filter(Boolean);
  const colors = product.variacoes.flatMap((v) => [v.cor, v.corSecundaria]).filter(Boolean);
  const specTerms = product.especificacoes
    ? [
        product.especificacoes.material,
        product.especificacoes.acabamento,
        product.especificacoes.impressao,
        product.especificacoes.medidas
      ]
    : [];

  const codeNorm = normalizeText(product.codigo);
  const nameNorm = normalizeText(product.nome);
  const categoryNorm = normalizeText(product.categoria);
  const areaNorm = normalizeText(product.area || '');
  const skusNorm = [...new Set(skus.map((s) => normalizeText(s)).filter(Boolean))];

  const searchBlob = normalizeText([
    product.codigo,
    product.nome,
    product.descricao,
    product.categoria,
    product.subcategoria,
    product.area || '',
    ...specTerms,
    ...skus,
    ...colors
  ].join(' '));

  return {
    product,
    hidden,
    codeNorm,
    nameNorm,
    categoryNorm,
    areaNorm,
    skusNorm,
    searchBlob
  };
}

function loadPropriosRaw() {
  const list = readJsonSafe(PROPRIOS_PATH, []);
  return Array.isArray(list) ? list : [];
}

function reloadCatalogMemory() {
  const xbzCache = loadXbzCatalogCache();
  const propriosRaw = loadPropriosRaw();
  const curation = loadCuration();

  const hiddenSet = new Set(curation.hiddenCodes.map((c) => c.toLowerCase()));
  const featuredSet = new Set(curation.featuredCodes.map((c) => c.toLowerCase()));

  const proprios = propriosRaw
    .map((p) => sanitizePublicProduct(p, 'proprio'))
    .filter((p) => p.codigo);

  const xbz = xbzCache.itens
    .map((p) => {
      const sp = sanitizePublicProduct(p, 'xbz');
      if (featuredSet.has(sp.codigo.toLowerCase())) {
        sp.destaque = true;
      }
      return sp;
    })
    .filter((p) => p.codigo);

  const allProducts = [...proprios, ...xbz];

  const allEntries = [];
  const visibleEntries = [];
  const byCode = new Map();
  const bySku = new Map();
  const categoryCounts = new Map();
  const categoryBrindesCounts = new Map();
  const categoryProprioCounts = new Map();
  const colorCounts = new Map();

  let xbzVisible = 0;
  let xbzHidden = 0;

  const formatColorKey = (rawCor) => {
    const clean = String(rawCor || 'Padrão').trim();
    if (!clean) return 'Padrão';
    const lower = clean.toLowerCase();
    return lower
      .split(/\s+/)
      .map((w, i) => (i > 0 && ['de', 'e', 'com'].includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(' ');
  };

  for (const product of allProducts) {
    const codeLower = product.codigo.toLowerCase();
    const isHidden =
      product.origem === 'xbz' &&
      (hiddenSet.has(codeLower) || (curation.hideWithoutImage && !product.imagemPrincipal));

    const entry = buildIndexedEntry(product, isHidden);
    allEntries.push(entry);

    if (!byCode.has(codeLower)) {
      byCode.set(codeLower, product);
    }

    for (const v of product.variacoes) {
      if (v.sku) {
        const skuKey = v.sku.toLowerCase();
        if (!bySku.has(skuKey)) bySku.set(skuKey, { product, sku: v.sku });
      }
      if (v.codigoXbz) {
        const xbzKey = v.codigoXbz.toLowerCase();
        if (!bySku.has(xbzKey)) bySku.set(xbzKey, { product, sku: v.sku });
      }
    }

    if (isHidden) {
      xbzHidden += 1;
      continue;
    }

    visibleEntries.push(entry);
    if (product.origem === 'xbz') xbzVisible += 1;

    const seenProductColors = new Set();
    for (const v of product.variacoes) {
      const niceCor = formatColorKey(v.cor);
      const normCor = normalizeText(niceCor);
      if (normCor && !seenProductColors.has(normCor)) {
        seenProductColors.add(normCor);
        const cur = colorCounts.get(normCor) || { nome: niceCor, total: 0, emEstoque: 0 };
        cur.total += 1;
        if (v.emEstoque) cur.emEstoque += 1;
        colorCounts.set(normCor, cur);
      }
    }

    if (product.origem === 'proprio') {
      categoryCounts.set('Produtos Próprios', (categoryCounts.get('Produtos Próprios') || 0) + 1);
      categoryProprioCounts.set('Produtos Próprios', (categoryProprioCounts.get('Produtos Próprios') || 0) + 1);
      if (product.categoria && product.categoria !== 'Produtos Próprios') {
        categoryCounts.set(product.categoria, (categoryCounts.get(product.categoria) || 0) + 1);
        categoryProprioCounts.set(product.categoria, (categoryProprioCounts.get(product.categoria) || 0) + 1);
      }
    } else {
      categoryCounts.set(product.categoria, (categoryCounts.get(product.categoria) || 0) + 1);
      categoryBrindesCounts.set(product.categoria, (categoryBrindesCounts.get(product.categoria) || 0) + 1);
    }
  }

  const categoriesSummary = [];
  const seen = new Set();

  for (const catName of CATEGORY_ORDER) {
    const count = categoryCounts.get(catName) || 0;
    if (count > 0) {
      categoriesSummary.push({
        nome: catName,
        total: count,
        totalBrindes: categoryBrindesCounts.get(catName) || 0,
        totalProprio: categoryProprioCounts.get(catName) || 0,
        destaque: catName === 'Produtos Próprios',
        visualArea: catName === 'Comunicação Visual'
      });
      seen.add(catName);
    }
  }

  for (const [catName, count] of categoryCounts.entries()) {
    if (!seen.has(catName) && count > 0) {
      categoriesSummary.push({
        nome: catName,
        total: count,
        totalBrindes: categoryBrindesCounts.get(catName) || 0,
        totalProprio: categoryProprioCounts.get(catName) || 0,
        destaque: false,
        visualArea: false
      });
    }
  }

  const colorsSummary = Array.from(colorCounts.values()).sort((a, b) => b.total - a.total);

  const byCategory = new Map();
  for (const entry of visibleEntries) {
    const cat = entry.product.categoria;
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(entry.product);
  }
  for (const list of byCategory.values()) {
    list.sort((a, b) => {
      if (a.emEstoque !== b.emEstoque) return a.emEstoque ? -1 : 1;
      const aImg = Boolean(a.imagemPrincipal);
      const bImg = Boolean(b.imagemPrincipal);
      if (aImg !== bImg) return aImg ? -1 : 1;
      if (a.destaque !== b.destaque) return a.destaque ? -1 : 1;
      return ptBrCollator.compare(a.codigo, b.codigo);
    });
  }

  catalogState.atualizadoEm = xbzCache.atualizadoEm || new Date().toISOString();
  catalogState.xbzCount = xbzVisible;
  catalogState.xbzHiddenCount = xbzHidden;
  catalogState.proprioCount = proprios.length;
  catalogState.allEntries = allEntries;
  catalogState.entries = visibleEntries;
  catalogState.byCode = byCode;
  catalogState.bySku = bySku;
  catalogState.byCategory = byCategory;
  catalogState.categoriesSummary = categoriesSummary;
  catalogState.colorsSummary = colorsSummary;
  invalidateAdminCostsCache();

  console.log(
    `[Catálogo] Memória carregada: ${proprios.length} próprios + ${xbzVisible} XBZ visíveis (${xbzHidden} ocultos) = ${visibleEntries.length} produtos ativos.`
  );
}

// ============================================================================
// Healthcheck & Open Graph Dinâmico para Links Compartilhados no WhatsApp
// ============================================================================

app.get('/health', (req, res) => {
  res.json({
    ok: true,
    status: 'online',
    uptimeSeconds: Math.round(process.uptime()),
    produtosAtivos: catalogState.entries.length,
    atualizadoEm: catalogState.atualizadoEm
  });
});

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Redirecionamento permanente para URLs limpas (remove .html da barra de endereços)
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  // Oculta completamente /admin e /admin.html para visitantes não autenticados (proteção contra bots/scanners)
  const lowerPath = req.path.toLowerCase();
  if (lowerPath === '/admin' || lowerPath === '/admin.html') {
    if (hasValidAdminCookie(req)) {
      return res.redirect(302, ADMIN_PATH);
    }
    return res.status(404).type('text/plain').send('Not Found');
  }
  if (!/\.html$/i.test(req.path)) return next();

  const qsIndex = req.originalUrl.indexOf('?');
  const qs = qsIndex >= 0 ? req.originalUrl.slice(qsIndex) : '';
  const cleanPath = /^\/index\.html$/i.test(req.path)
    ? '/'
    : '/' + req.path.replace(/\.html$/i, '').replace(/^\/+/, '');

  return res.redirect(301, `${cleanPath}${qs}`);
});

// Rota secreta do Painel Administrativo — só entrega o HTML se o cookie HttpOnly autenticado estiver válido
app.get(ADMIN_PATH, (req, res) => {
  if (!hasValidAdminCookie(req)) {
    return res.status(404).type('text/plain').send('Not Found');
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  return res.sendFile(path.join(PUBLIC_DIR, 'admin.html'));
});

app.get('/produto', (req, res, next) => {
  const rawId = String(req.query.id || req.query.codigo || '').trim();
  const filePath = path.join(PUBLIC_DIR, 'produto.html');
  if (!fs.existsSync(filePath)) return next();
  if (!rawId) {
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(filePath);
  }

  const key = rawId.toLowerCase();
  let produto = catalogState.byCode.get(key) || null;
  let activeVar = null;
  if (!produto) {
    const skuMatch = catalogState.bySku.get(key);
    if (skuMatch) {
      produto = skuMatch.product;
      activeVar = produto.variacoes.find((v) => v.sku === skuMatch.sku) || null;
    }
  }
  if (!produto) return next();

  try {
    if (!produtoHtmlCache) {
      produtoHtmlCache = fs.readFileSync(filePath, 'utf8');
    }
    let html = produtoHtmlCache;
    const cfg = getPublicConfig();
    const baseUrl = resolveSiteBaseUrl(req, cfg.settings);
    const ogTitle = `${produto.nome} | ${cfg.storeName}`;
    const ogDesc = (produto.descricao || `Solicite orçamento personalizado de ${produto.nome} sob consulta no WhatsApp.`).replace(/\s+/g, ' ').slice(0, 180);
    let ogImg = activeVar?.imagem || produto.imagemPrincipal || '/img/logo.png';
    if (ogImg.startsWith('/')) ogImg = `${baseUrl}${ogImg}`;

    html = html
      .replace(/<title>[^<]*<\/title>/i, () => `<title>${escapeHtmlAttr(ogTitle)}</title>`)
      .replace(/<meta name="description" content="[^"]*">/i, () => `<meta name="description" content="${escapeHtmlAttr(ogDesc)}">`)
      .replace(/<meta property="og:title" content="[^"]*">/i, () => `<meta property="og:title" content="${escapeHtmlAttr(ogTitle)}">`)
      .replace(/<meta property="og:description" content="[^"]*">/i, () => `<meta property="og:description" content="${escapeHtmlAttr(ogDesc)}">`)
      .replace(/<meta property="og:image" content="[^"]*">/i, () => `<meta property="og:image" content="${escapeHtmlAttr(ogImg)}">`);

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    return res.send(html);
  } catch (_) {
    return next();
  }
});

// ============================================================================
// Rotas Públicas da API Interna
// ============================================================================

function toPublicVariation(v) {
  if (!v || typeof v !== 'object') return v;
  const { codigoXbz, ...rest } = v;
  return rest;
}

function toPublicProduct(p) {
  if (!p || typeof p !== 'object') return p;
  return {
    ...p,
    origem: p.origem === 'proprio' ? 'proprio' : 'brindes',
    variacaoAtiva: p.variacaoAtiva ? toPublicVariation(p.variacaoAtiva) : undefined,
    variacoes: Array.isArray(p.variacoes) ? p.variacoes.map(toPublicVariation) : []
  };
}

app.get('/api/config', (req, res) => {
  res.json(getPublicConfig());
});

app.get('/api/sugestoes', (req, res) => {
  const q = String(req.query.q || '').trim();
  const qNorm = normalizeText(q);
  if (!qNorm || qNorm.length < 2) {
    return res.json({ produtos: [], categorias: [] });
  }

  const tokens = qNorm.split(' ').filter(Boolean);
  const matched = [];

  for (const entry of catalogState.entries) {
    let ok = true;
    for (const t of tokens) {
      if (!entry.searchBlob.includes(t)) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;

    let score = 0;
    if (entry.codeNorm === qNorm || entry.skusNorm.includes(qNorm)) score += 140;
    else if (entry.codeNorm.startsWith(qNorm)) score += 80;
    if (entry.nameNorm.startsWith(qNorm)) score += 60;
    else if (entry.nameNorm.includes(qNorm)) score += 35;
    if (entry.product.destaque) score += 10;
    if (entry.product.emEstoque) score += 8;
    if (entry.product.imagemPrincipal) score += 5;

    matched.push({ score, p: entry.product });
  }

  matched.sort((a, b) => b.score - a.score || ptBrCollator.compare(a.p.nome, b.p.nome));

  const produtos = matched.slice(0, 6).map(({ p }) => ({
    codigo: p.codigo,
    nome: p.nome,
    categoria: p.categoria,
    origem: p.origem === 'proprio' ? 'proprio' : 'brindes',
    imagemPrincipal: p.imagemPrincipal,
    emEstoque: p.emEstoque
  }));

  const categorias = catalogState.categoriesSummary
    .filter((c) => normalizeText(c.nome).includes(qNorm))
    .slice(0, 3);

  return res.json({ produtos, categorias });
});

app.get('/api/catalogo', (req, res) => {
  const buscaRaw = String(req.query.busca || '').trim();
  const categoriaRaw = String(req.query.categoria || '').trim();
  const corRaw = String(req.query.cor || '').trim();
  const origemRaw = String(req.query.origem || 'todos').trim().toLowerCase();
  const ordenarRaw = String(req.query.ordenar || 'relevancia').trim().toLowerCase();
  const pontaDeEstoque = req.query.pontaDeEstoque === 'true' || req.query.pontaDeEstoque === '1';
  const somenteEstoque = req.query.somenteEstoque === 'true' || req.query.somenteEstoque === '1';
  const pagina = Math.max(1, parseInt(req.query.pagina || '1', 10) || 1);
  const limite = Math.min(100, Math.max(1, parseInt(req.query.limite || '24', 10) || 24));

  const categoriaNorm = normalizeText(categoriaRaw);
  const corNorm = normalizeText(corRaw);
  const buscaNorm = normalizeText(buscaRaw);
  const tokens = buscaNorm ? buscaNorm.split(' ').filter(Boolean) : [];
  const isPropriosCategory = categoriaNorm === normalizeText('Produtos Próprios');

  const matched = [];

  for (const entry of catalogState.entries) {
    const p = entry.product;

    if ((origemRaw === 'xbz' || origemRaw === 'brindes') && p.origem !== 'xbz') continue;
    if (origemRaw === 'proprio' && p.origem !== 'proprio') continue;

    if (categoriaNorm) {
      if (isPropriosCategory) {
        if (p.origem !== 'proprio' && entry.categoryNorm !== categoriaNorm) continue;
      } else if (entry.categoryNorm !== categoriaNorm && entry.areaNorm !== categoriaNorm) {
        continue;
      }
    }

    if (pontaDeEstoque && !p.pontaDeEstoque) continue;

    let variacaoAtiva = null;
    if (corNorm) {
      const matchingVars = p.variacoes.filter((v) => {
        if (!matchVariationColor(v, corNorm)) return false;
        if (somenteEstoque && !v.emEstoque) return false;
        return true;
      });
      if (matchingVars.length === 0) continue;
      variacaoAtiva =
        matchingVars.find((v) => v.emEstoque && v.imagem) ||
        matchingVars.find((v) => v.imagem) ||
        matchingVars[0];
    } else if (somenteEstoque && !p.emEstoque) {
      continue;
    }

    let score = 0;

    if (tokens.length > 0) {
      let allMatched = true;
      for (const token of tokens) {
        if (!entry.searchBlob.includes(token)) {
          allMatched = false;
          break;
        }
      }
      if (!allMatched) continue;

      if (entry.codeNorm === buscaNorm || entry.skusNorm.includes(buscaNorm)) {
        score += 120;
      } else if (
        entry.codeNorm.startsWith(buscaNorm) ||
        entry.skusNorm.some((s) => s.startsWith(buscaNorm))
      ) {
        score += 70;
      }
      if (entry.nameNorm.startsWith(buscaNorm)) score += 35;
      if (entry.nameNorm.includes(buscaNorm)) score += 45;
      for (const token of tokens) {
        if (entry.nameNorm.includes(token)) score += 15;
      }
      if (p.destaque) score += 8;
      if (p.emEstoque) score += 5;
      if (p.imagemPrincipal) score += 3;
    } else {
      if (p.destaque) score += 50;
      if (p.origem === 'proprio' && origemRaw === 'todos' && !categoriaNorm) score += 20;
      if (p.emEstoque) score += 10;
      if (p.imagemPrincipal) score += 6;
    }

    const outputProduct = variacaoAtiva
      ? { ...p, imagemPrincipal: variacaoAtiva.imagem || p.imagemPrincipal, variacaoAtiva }
      : p;

    matched.push({ product: outputProduct, score });
  }

  if (ordenarRaw === 'nome-asc') {
    matched.sort((a, b) => ptBrCollator.compare(a.product.nome, b.product.nome));
  } else if (ordenarRaw === 'nome-desc') {
    matched.sort((a, b) => ptBrCollator.compare(b.product.nome, a.product.nome));
  } else if (ordenarRaw === 'cores-desc') {
    matched.sort((a, b) => (b.product.variacoes.length - a.product.variacoes.length) || b.score - a.score);
  } else {
    matched.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return ptBrCollator.compare(a.product.nome, b.product.nome);
    });
  }

  const total = matched.length;
  const totalPaginas = Math.max(1, Math.ceil(total / limite));
  const safePagina = Math.min(pagina, totalPaginas);
  const start = (safePagina - 1) * limite;
  const itens = matched.slice(start, start + limite).map((m) => toPublicProduct(m.product));

  // Registra busca no radar interno na página 1
  if (buscaRaw && pagina === 1) {
    analytics.recordSearch(buscaRaw, total);
  }

  res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  res.json({
    atualizadoEm: catalogState.atualizadoEm,
    total,
    pagina: safePagina,
    limite,
    totalPaginas,
    totaisOrigem: {
      todos: catalogState.xbzCount + catalogState.proprioCount,
      brindes: catalogState.xbzCount,
      proprio: catalogState.proprioCount
    },
    categorias: catalogState.categoriesSummary,
    coresDisponiveis: catalogState.colorsSummary.slice(0, 14),
    itens
  });
});

app.get('/api/produtos/:codigo', (req, res) => {
  const rawCode = String(req.params.codigo || '').trim();
  if (!rawCode) {
    return res.status(400).json({ error: 'Código do produto inválido.' });
  }

  const key = rawCode.toLowerCase();
  let produto = catalogState.byCode.get(key) || null;
  let skuEncontrado = null;

  if (!produto) {
    const skuMatch = catalogState.bySku.get(key);
    if (skuMatch) {
      produto = skuMatch.product;
      skuEncontrado = skuMatch.sku;
    }
  }

  if (!produto) {
    return res.status(404).json({ error: 'Produto não encontrado no catálogo.' });
  }

  analytics.recordProductView(produto.codigo, produto.nome, produto.categoria);

  const catProducts = catalogState.byCategory?.get(produto.categoria) || [];
  const sameCategory = [];
  for (const p of catProducts) {
    if (p.codigo === produto.codigo) continue;
    sameCategory.push(p);
    if (sameCategory.length >= 4) break;
  }

  res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  return res.json({
    produto: toPublicProduct(produto),
    skuEncontrado,
    relacionados: sameCategory.map(toPublicProduct)
  });
});

// Download público de PDF da Sacola do Cliente (streaming direto para evitar pico de RAM)
app.post('/api/sacola/pdf', verifySameOriginIfPresent, checkPublicPdfLimit, async (req, res) => {
  if (activePdfJobs >= MAX_CONCURRENT_PDFS) {
    return res.status(503).json({ error: 'Servidor gerando outros PDFs no momento. Tente novamente em alguns segundos.' });
  }
  activePdfJobs++;
  try {
    const body = req.body || {};
    const bagItems = Array.isArray(body.itens) ? body.itens.slice(0, 50) : [];
    if (bagItems.length === 0) {
      return res.status(400).json({ error: 'Sua sacola está vazia.' });
    }

    const resolvedItems = [];
    for (const item of bagItems) {
      const code = String(item?.codigo || '').trim().toLowerCase();
      const product = catalogState.byCode.get(code);
      if (!product) continue;

      const targetSku = String(item?.sku || '').trim().toLowerCase();
      const chosenVar =
        product.variacoes.find((v) => v.sku.toLowerCase() === targetSku) ||
        product.variacoes.find((v) => v.emEstoque) ||
        product.variacoes[0];

      const qty = Math.max(1, parseInt(item?.quantidade, 10) || 1);
      const unit = String(item?.unidade || product.especificacoes?.unidade || 'un.').trim();
      const extraObs = String(item?.obs || '').trim();
      const nota = extraObs ? `Qtd: ${qty} ${unit} • ${extraObs}` : `Quantidade solicitada: ${qty} ${unit}`;

      resolvedItems.push({
        codigo: product.codigo,
        origem: product.origem,
        area: product.area || '',
        nome: product.nome,
        descricao: product.descricao,
        categoria: product.categoria,
        subcategoria: product.subcategoria,
        pontaDeEstoque: product.pontaDeEstoque,
        dimensoes: product.dimensoes,
        especificacoes: product.especificacoes || null,
        sku: chosenVar?.sku || product.codigo,
        cor: chosenVar?.cor || item?.cor || 'Padrão',
        corSecundaria: chosenVar?.corSecundaria || '',
        imagem: chosenVar?.imagem || product.imagemPrincipal || '',
        emEstoque: chosenVar ? Boolean(chosenVar.emEstoque) : Boolean(product.emEstoque),
        nota
      });
    }

    if (resolvedItems.length === 0) {
      return res.status(400).json({ error: 'Nenhum item válido encontrado na sacola.' });
    }

    const cfg = getPublicConfig();
    const clientName = String(body.cliente || '').trim().slice(0, 100);
    analytics.recordEvent('bag_pdf');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="minha-selecao-orcamento.pdf"');

    await generateCatalogPdf({
      title: 'Seleção de Produtos para Orçamento',
      subtitle: 'Lista montada diretamente no catálogo online — valores e prazos sob consulta',
      clientName,
      filterSummary: `${resolvedItems.length} ${resolvedItems.length === 1 ? 'item selecionado' : 'itens selecionados'}`,
      items: resolvedItems,
      options: {
        itensPorPagina: 6,
        incluirCapa: true,
        estiloCapa: 'dark',
        mostrarEstoque: true,
        mostrarSpecs: true,
        mostrarDescricao: true
      },
      settings: cfg.settings,
      whatsapp: cfg.whatsapp,
      siteBaseUrl: resolveSiteBaseUrl(req, cfg.settings),
      outputStream: res
    });
    return undefined;
  } catch (err) {
    console.error('[Sacola PDF] Erro:', err);
    if (!res.headersSent) {
      return res.status(500).json({ error: 'Não foi possível gerar o PDF da sacola agora.' });
    }
    try { res.end(); } catch (_) {}
    return undefined;
  } finally {
    activePdfJobs = Math.max(0, activePdfJobs - 1);
  }
});

// Registro leve de cliques/eventos comerciais para o Radar no Admin
app.post('/api/track', verifySameOriginIfPresent, checkPublicTrackLimit, (req, res) => {
  const { event, meta } = req.body || {};
  const allowed = new Set(['page_view', 'whatsapp_direct', 'whatsapp_bag', 'whatsapp_general']);
  if (allowed.has(event)) {
    analytics.recordEvent(event, meta || {});
  }
  res.json({ ok: true });
});

// ============================================================================
// Autenticação Administrativa por Sessão Cookie HttpOnly
// ============================================================================

app.get('/api/admin/auth-meta', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    totpEnabled: Boolean(String(process.env.ADMIN_TOTP_SECRET || '').trim())
  });
});

app.post('/api/admin/login', verifySameOriginIfPresent, (req, res) => {
  const expected = String(process.env.ADMIN_SECRET || '').trim();
  if (!expected) {
    return res.status(503).json({ error: 'ADMIN_SECRET não configurado no servidor.' });
  }

  const ip = getClientIp(req);
  const now = Date.now();
  const record = adminFailedAttempts.get(ip);
  if (record && record.blockedUntil && now < record.blockedUntil) {
    const mins = Math.ceil((record.blockedUntil - now) / 60000);
    return res.status(429).json({
      error: `Muitas tentativas inválidas. Tente novamente em ${mins} minuto(s).`
    });
  }

  const provided = String(req.body?.secret || '').trim();
  if (!isTimingSafeMatch(expected, provided)) {
    const nextCount = (record?.count || 0) + 1;
    const blockedUntil = nextCount >= 10 ? now + 15 * 60 * 1000 : 0;
    adminFailedAttempts.set(ip, { count: nextCount, blockedUntil, lastAt: now });
    return res.status(401).json({ error: 'Chave administrativa inválida.' });
  }

  const totpSecret = String(process.env.ADMIN_TOTP_SECRET || '').trim();
  if (totpSecret) {
    const totpCode = String(req.body?.totpCode || '').trim();
    if (!verifyTotpCode(totpSecret, totpCode)) {
      const nextCount = (record?.count || 0) + 1;
      const blockedUntil = nextCount >= 10 ? now + 15 * 60 * 1000 : 0;
      adminFailedAttempts.set(ip, { count: nextCount, blockedUntil, lastAt: now });
      return res.status(401).json({
        error: 'Código 2FA (Authenticator) inválido ou expirado.',
        requiresTotp: true
      });
    }
  }

  adminFailedAttempts.delete(ip);
  const token = signAdminSessionToken(expected);
  setAdminSessionCookie(req, res, token);
  return res.json({ ok: true, redirectTo: ADMIN_PATH });
});

app.post('/api/admin/logout', (req, res) => {
  clearAdminSessionCookie(req, res);
  return res.json({ ok: true });
});

app.get('/api/admin/session', (req, res) => {
  const authenticated = hasValidAdminCookie(req);
  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    authenticated,
    adminPath: authenticated ? ADMIN_PATH : undefined
  });
});

// ============================================================================
// Rotas Administrativas Protegidas
// ============================================================================

const uploadStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const base = path
      .basename(file.originalname || 'produto', ext)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9-_]/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 40)
      .toLowerCase();
    const unique = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    cb(null, `${base || 'produto'}-${unique}${ext}`);
  }
});

function isValidRasterMagicBytes(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    if (bytesRead < 12) return false;
    const isPng =
      buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47 &&
      buf[4] === 0x0D && buf[5] === 0x0A && buf[6] === 0x1A && buf[7] === 0x0A;
    if (isPng) return true;
    const isJpeg = buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
    if (isJpeg) return true;
    const isWebp =
      buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
      buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50;
    return isWebp;
  } catch (_) {
    return false;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch (_) {}
    }
  }
}

const uploadMiddleware = multer({
  storage: uploadStorage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const allowedExt = ['.png', '.jpg', '.jpeg', '.webp'];
    const allowedMime = ['image/png', 'image/jpeg', 'image/webp'];
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    if (!allowedExt.includes(ext) || !allowedMime.includes(mime)) {
      return cb(new Error('Formato de imagem inválido. Utilize apenas PNG, JPG ou WEBP (SVG bloqueado por segurança).'));
    }
    return cb(null, true);
  }
});

app.get('/api/admin/status', verifyAdminSecret, (req, res) => {
  const meta = loadSyncMeta();
  const proprios = loadPropriosRaw();
  const areasCount = {};
  let semFotoProprios = 0;

  for (const p of proprios) {
    const areaName = p.area || p.categoria || 'Produtos Próprios';
    areasCount[areaName] = (areasCount[areaName] || 0) + 1;
    if (!p.imagemPrincipal) semFotoProprios++;
  }

  const privateCosts = loadPrivateCostsMap();
  const mem = process.memoryUsage();

  res.json({
    ok: true,
    license: {
      id: ACTIVE_LICENSE.id,
      holder: ACTIVE_LICENSE.holder,
      expiresAt: ACTIVE_LICENSE.expiresAt
    },
    memoryMb: {
      rss: Math.round(mem.rss / 1024 / 1024),
      heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
      heapTotal: Math.round(mem.heapTotal / 1024 / 1024)
    },
    sync: meta,
    catalogo: {
      xbzProdutos: catalogState.xbzCount,
      xbzOcultos: catalogState.xbzHiddenCount,
      produtosProprios: catalogState.proprioCount,
      totalUnificado: catalogState.xbzCount + catalogState.proprioCount,
      atualizadoEm: catalogState.atualizadoEm,
      areasProprios: areasCount,
      categorias: catalogState.categoriesSummary,
      semFotoProprios,
      temCustosXbz: Boolean(privateCosts.atualizadoEm && Object.keys(privateCosts.porSku).length > 0)
    },
    settings: loadSiteSettings(),
    curation: loadCuration(),
    cronHorarios: ['06:00', '11:00', '15:00', '19:00'],
    timezone: 'America/Sao_Paulo'
  });
});

app.get('/api/admin/settings', verifyAdminSecret, (req, res) => {
  res.json({ ok: true, settings: loadSiteSettings() });
});

app.put('/api/admin/settings', verifyAdminSecret, (req, res) => {
  const updated = sanitizeSettings(req.body || {});
  siteSettingsCache = updated;
  writeJsonAtomic(SETTINGS_PATH, updated);
  return res.json({ ok: true, settings: updated });
});

app.get('/api/admin/backup', verifyAdminSecret, (req, res) => {
  analytics.flushNow();
  const snapshot = {
    exportedAt: new Date().toISOString(),
    produtosProprios: loadPropriosRaw(),
    siteSettings: loadSiteSettings(),
    curation: loadCuration(),
    pdfCatalogs: loadPdfModels(),
    analytics: readJsonSafe(path.join(DATA_DIR, 'analytics.json'), {})
  };
  const dateTag = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="backup-gomes-grafica-${dateTag}.json"`);
  return res.send(JSON.stringify(snapshot, null, 2));
});

app.post('/api/admin/sync', verifyAdminSecret, async (req, res) => {
  const result = await syncXbzCatalog({ isStartup: false, source: 'admin-api' });
  if (result.ok && !result.skipped) {
    reloadCatalogMemory();
  }
  const statusCode = result.ok ? 200 : result.status === 401 || result.status === 403 ? 502 : 200;
  res.status(statusCode).json(result);
});

// Curadoria XBZ (ocultar/destacar produtos e filtrar itens sem foto)
app.get('/api/admin/curadoria', verifyAdminSecret, (req, res) => {
  const curation = loadCuration();
  const busca = String(req.query.busca || '').trim();
  const buscaNorm = normalizeText(busca);
  const costsCtx = loadAdminCostsContext();

  const mapSummary = (code) => {
    const p = catalogState.byCode.get(String(code).toLowerCase());
    if (!p) return { codigo: code, nome: code, imagemPrincipal: '', categoria: '', valorBase: null };
    return {
      codigo: p.codigo,
      nome: p.nome,
      imagemPrincipal: p.imagemPrincipal,
      categoria: p.categoria,
      emEstoque: p.emEstoque,
      valorBase: resolveAdminProductBasePrice(p, costsCtx)
    };
  };

  let searchResults = [];
  if (buscaNorm.length >= 2) {
    const tokens = buscaNorm.split(' ').filter(Boolean);
    const hiddenSet = new Set(curation.hiddenCodes.map((c) => c.toLowerCase()));
    const featuredSet = new Set(curation.featuredCodes.map((c) => c.toLowerCase()));

    searchResults = catalogState.allEntries
      .filter((e) => e.product.origem === 'xbz' && tokens.every((t) => e.searchBlob.includes(t)))
      .slice(0, 20)
      .map((e) => ({
        codigo: e.product.codigo,
        nome: e.product.nome,
        categoria: e.product.categoria,
        imagemPrincipal: e.product.imagemPrincipal,
        emEstoque: e.product.emEstoque,
        valorBase: resolveAdminProductBasePrice(e.product, costsCtx),
        ocultoManual: hiddenSet.has(e.product.codigo.toLowerCase()),
        ocultoEfetivo: e.hidden,
        destaque: featuredSet.has(e.product.codigo.toLowerCase())
      }));
  }

  res.json({
    ok: true,
    curation,
    xbzOcultosTotal: catalogState.xbzHiddenCount,
    hiddenItems: curation.hiddenCodes.map(mapSummary),
    featuredItems: curation.featuredCodes.map(mapSummary),
    searchResults
  });
});

app.put('/api/admin/curadoria', verifyAdminSecret, (req, res) => {
  const body = req.body || {};
  const curation = loadCuration();

  if (body.hideWithoutImage !== undefined) {
    curation.hideWithoutImage = Boolean(body.hideWithoutImage);
  }

  const code = String(body.codigo || '').trim();
  const codeLower = code.toLowerCase();

  if (code && body.action) {
    if (body.action === 'hide') {
      if (!curation.hiddenCodes.some((c) => c.toLowerCase() === codeLower)) {
        curation.hiddenCodes.push(code);
      }
      curation.featuredCodes = curation.featuredCodes.filter((c) => c.toLowerCase() !== codeLower);
    } else if (body.action === 'unhide') {
      curation.hiddenCodes = curation.hiddenCodes.filter((c) => c.toLowerCase() !== codeLower);
    } else if (body.action === 'feature') {
      if (!curation.featuredCodes.some((c) => c.toLowerCase() === codeLower)) {
        curation.featuredCodes.unshift(code);
      }
      curation.hiddenCodes = curation.hiddenCodes.filter((c) => c.toLowerCase() !== codeLower);
    } else if (body.action === 'unfeature') {
      curation.featuredCodes = curation.featuredCodes.filter((c) => c.toLowerCase() !== codeLower);
    }
  }

  saveCuration(curation);
  reloadCatalogMemory();

  return res.json({
    ok: true,
    curation,
    xbzOcultosTotal: catalogState.xbzHiddenCount
  });
});

// Radar de Demanda / Analytics
app.get('/api/admin/analytics', verifyAdminSecret, (req, res) => {
  res.json({ ok: true, analytics: analytics.getSummary() });
});

app.delete('/api/admin/analytics', verifyAdminSecret, (req, res) => {
  res.json({ ok: true, analytics: analytics.resetAnalytics() });
});

// CRUD Produtos Próprios
app.get('/api/admin/proprios', verifyAdminSecret, (req, res) => {
  const list = loadPropriosRaw().map((p) => {
    const pub = sanitizePublicProduct(p, 'proprio');
    const valorInterno = parsePositivePrice(p?.valorInterno);
    return { ...pub, valorInterno };
  });
  res.json({ ok: true, total: list.length, itens: list });
});

app.post('/api/admin/proprios', verifyAdminSecret, (req, res) => {
  const payload = req.body || {};
  const list = loadPropriosRaw();

  const codigo = String(payload.codigo || '').trim() || `PROP-${String(list.length + 1).padStart(3, '0')}`;
  if (!payload.nome || !String(payload.nome).trim()) {
    return res.status(400).json({ error: 'O nome do produto é obrigatório.' });
  }

  if (list.some((item) => String(item.codigo).toLowerCase() === codigo.toLowerCase())) {
    return res.status(409).json({ error: `Já existe um produto próprio com o código "${codigo}".` });
  }

  const sanitized = sanitizePublicProduct({ ...payload, codigo, origem: 'proprio' }, 'proprio');
  const valorInterno = parsePositivePrice(payload.valorInterno);
  const stored = valorInterno !== null ? { ...sanitized, valorInterno } : sanitized;
  list.push(stored);
  writeJsonAtomic(PROPRIOS_PATH, list);
  reloadCatalogMemory();

  return res.status(201).json({ ok: true, produto: { ...sanitized, valorInterno } });
});

app.put('/api/admin/proprios/:codigo', verifyAdminSecret, (req, res) => {
  const targetCode = String(req.params.codigo || '').trim().toLowerCase();
  const payload = req.body || {};
  const list = loadPropriosRaw();

  const idx = list.findIndex((item) => String(item.codigo).toLowerCase() === targetCode);
  if (idx === -1) {
    return res.status(404).json({ error: 'Produto próprio não encontrado.' });
  }

  if (!payload.nome || !String(payload.nome).trim()) {
    return res.status(400).json({ error: 'O nome do produto é obrigatório.' });
  }

  const newCode = String(payload.codigo || list[idx].codigo).trim();
  const duplicate = list.some(
    (item, i) => i !== idx && String(item.codigo).toLowerCase() === newCode.toLowerCase()
  );
  if (duplicate) {
    return res.status(409).json({ error: `Já existe outro produto próprio com o código "${newCode}".` });
  }

  const sanitized = sanitizePublicProduct({ ...payload, codigo: newCode, origem: 'proprio' }, 'proprio');
  const valorInterno = parsePositivePrice(payload.valorInterno);
  const stored = valorInterno !== null ? { ...sanitized, valorInterno } : sanitized;
  list[idx] = stored;
  writeJsonAtomic(PROPRIOS_PATH, list);
  reloadCatalogMemory();

  return res.json({ ok: true, produto: { ...sanitized, valorInterno } });
});

app.delete('/api/admin/proprios/:codigo', verifyAdminSecret, (req, res) => {
  const targetCode = String(req.params.codigo || '').trim().toLowerCase();
  const list = loadPropriosRaw();

  const idx = list.findIndex((item) => String(item.codigo).toLowerCase() === targetCode);
  if (idx === -1) {
    return res.status(404).json({ error: 'Produto próprio não encontrado.' });
  }

  const [removed] = list.splice(idx, 1);
  writeJsonAtomic(PROPRIOS_PATH, list);
  reloadCatalogMemory();

  return res.json({ ok: true, removido: removed.codigo });
});

app.post('/api/admin/upload', verifyAdminSecret, (req, res) => {
  uploadMiddleware.single('imagem')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Falha no upload da imagem.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Nenhum arquivo de imagem enviado.' });
    }
    if (!isValidRasterMagicBytes(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch (_) {}
      return res.status(400).json({ error: 'Conteúdo do arquivo inválido. Envie uma imagem PNG, JPG ou WEBP legítima.' });
    }
    return res.json({
      ok: true,
      url: `/img/proprios/${req.file.filename}`,
      filename: req.file.filename
    });
  });
});

// ============================================================================
// Rotas Administrativas — Construtor de Catálogos em PDF
// ============================================================================

const MAX_ADMIN_PDF_ITEMS = 1000;

app.get('/api/admin/catalog-search', verifyAdminSecret, (req, res) => {
  const buscaRaw = String(req.query.busca || '').trim();
  const categoriaRaw = String(req.query.categoria || '').trim();
  const origemRaw = String(req.query.origem || 'todos').trim().toLowerCase();
  const corRaw = String(req.query.cor || '').trim();
  const ordenarRaw = String(req.query.ordenar || 'relevancia').trim().toLowerCase();
  const precoMin = parsePositivePrice(req.query.precoMin);
  const precoMax = parsePositivePrice(req.query.precoMax);
  const hasPriceFilter = precoMin !== null || precoMax !== null;
  const somenteEstoque = req.query.somenteEstoque === 'true' || req.query.somenteEstoque === '1';
  const pontaDeEstoque = req.query.pontaDeEstoque === 'true' || req.query.pontaDeEstoque === '1';
  const pagina = Math.max(1, parseInt(req.query.pagina || '1', 10) || 1);
  const limite = Math.min(1500, Math.max(1, parseInt(req.query.limite || '24', 10) || 24));

  const categoriaNorm = normalizeText(categoriaRaw);
  const buscaNorm = normalizeText(buscaRaw);
  const corNorm = normalizeText(corRaw);
  const tokens = buscaNorm ? buscaNorm.split(' ').filter(Boolean) : [];
  const isPropriosCategory = categoriaNorm === normalizeText('Produtos Próprios');
  const costsCtx = loadAdminCostsContext();

  const matched = [];

  for (const entry of catalogState.entries) {
    const p = entry.product;

    if ((origemRaw === 'xbz' || origemRaw === 'brindes') && p.origem !== 'xbz') continue;
    if (origemRaw === 'proprio' && p.origem !== 'proprio') continue;

    if (categoriaNorm) {
      if (isPropriosCategory) {
        if (p.origem !== 'proprio' && entry.categoryNorm !== categoriaNorm) continue;
      } else if (entry.categoryNorm !== categoriaNorm && entry.areaNorm !== categoriaNorm) {
        continue;
      }
    }

    if (pontaDeEstoque && !p.pontaDeEstoque) continue;

    const pricedVars = p.variacoes.map((v) => ({
      ...v,
      valorBase: resolveAdminVariationPrice(p, v, costsCtx)
    }));

    const eligibleVars = pricedVars.filter((v) => {
      if (somenteEstoque && !v.emEstoque) return false;
      if (corNorm && !matchVariationColor(v, corNorm)) return false;
      if (hasPriceFilter) {
        if (v.valorBase === null) return false;
        if (precoMin !== null && v.valorBase < precoMin) return false;
        if (precoMax !== null && v.valorBase > precoMax) return false;
      }
      return true;
    });

    if (eligibleVars.length === 0) continue;

    let score = 0;
    if (tokens.length > 0) {
      let allMatched = true;
      for (const token of tokens) {
        if (!entry.searchBlob.includes(token)) {
          allMatched = false;
          break;
        }
      }
      if (!allMatched) continue;

      if (entry.codeNorm === buscaNorm || entry.skusNorm.includes(buscaNorm)) score += 120;
      else if (entry.codeNorm.startsWith(buscaNorm)) score += 70;
      if (entry.nameNorm.startsWith(buscaNorm)) score += 35;
      if (entry.nameNorm.includes(buscaNorm)) score += 45;
      for (const token of tokens) {
        if (entry.nameNorm.includes(token)) score += 15;
      }
    } else {
      if (p.destaque) score += 30;
      if (p.origem === 'proprio') score += 10;
    }

    const suggestedVar =
      eligibleVars.find((v) => v.emEstoque && v.imagem) ||
      eligibleVars.find((v) => v.emEstoque) ||
      eligibleVars.find((v) => v.imagem) ||
      eligibleVars[0];

    if (suggestedVar && suggestedVar.imagem) score += 8;

    const numericPrices = pricedVars.map((v) => v.valorBase).filter((n) => n !== null);
    const valorMin = numericPrices.length > 0 ? Math.min(...numericPrices) : null;
    const valorMax = numericPrices.length > 0 ? Math.max(...numericPrices) : null;
    const valorBase = suggestedVar?.valorBase ?? valorMin;

    matched.push({
      score,
      valorSort: valorBase,
      item: {
        ...p,
        variacoes: pricedVars,
        valorBase,
        valorMin,
        valorMax,
        variacaoSugerida: suggestedVar,
        variacoesCompativeis: eligibleVars
      }
    });
  }

  if (ordenarRaw === 'preco-asc') {
    matched.sort((a, b) => {
      const av = a.valorSort !== null ? a.valorSort : Number.POSITIVE_INFINITY;
      const bv = b.valorSort !== null ? b.valorSort : Number.POSITIVE_INFINITY;
      if (av !== bv) return av - bv;
      return a.item.nome.localeCompare(b.item.nome, 'pt-BR');
    });
  } else if (ordenarRaw === 'preco-desc') {
    matched.sort((a, b) => {
      const av = a.valorSort !== null ? a.valorSort : -1;
      const bv = b.valorSort !== null ? b.valorSort : -1;
      if (av !== bv) return bv - av;
      return a.item.nome.localeCompare(b.item.nome, 'pt-BR');
    });
  } else if (ordenarRaw === 'nome-asc') {
    matched.sort((a, b) => a.item.nome.localeCompare(b.item.nome, 'pt-BR'));
  } else {
    matched.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.item.nome.localeCompare(b.item.nome, 'pt-BR');
    });
  }

  const total = matched.length;
  const totalPaginas = Math.max(1, Math.ceil(total / limite));
  const safePagina = Math.min(pagina, totalPaginas);
  const start = (safePagina - 1) * limite;
  const itens = matched.slice(start, start + limite).map((m) => m.item);

  res.json({
    ok: true,
    total,
    pagina: safePagina,
    limite,
    totalPaginas,
    maxPdfItems: MAX_ADMIN_PDF_ITEMS,
    categorias: catalogState.categoriesSummary,
    coresDisponiveis: catalogState.colorsSummary,
    itens
  });
});

app.post('/api/admin/pdf-catalogo', verifyAdminSecret, async (req, res) => {
  if (activePdfJobs >= MAX_CONCURRENT_PDFS) {
    return res.status(503).json({ error: 'Servidor ocupado gerando outros catálogos PDF. Tente novamente em instantes.' });
  }
  activePdfJobs++;
  try {
    const body = req.body || {};
    const requestedItems = Array.isArray(body.itens) ? body.itens : [];

    if (requestedItems.length === 0) {
      return res.status(400).json({ error: 'Selecione pelo menos 1 produto para gerar o catálogo em PDF.' });
    }
    if (requestedItems.length > MAX_ADMIN_PDF_ITEMS) {
      return res.status(400).json({ error: `O limite por catálogo PDF é de ${MAX_ADMIN_PDF_ITEMS} produtos para manter o arquivo rápido e leve.` });
    }

    const opcoes = body.opcoes || {};
    const mostrarPreco = Boolean(opcoes.mostrarPreco);
    const markupPercent = Number.isFinite(Number(opcoes.markupPercent)) ? Number(opcoes.markupPercent) : 0;
    const costsCtx = mostrarPreco ? loadAdminCostsContext() : null;

    const resolvedItems = [];
    for (const reqItem of requestedItems) {
      const code = String(reqItem?.codigo || '').trim().toLowerCase();
      if (!code) continue;
      const product = catalogState.byCode.get(code);
      if (!product) continue;

      const targetSku = String(reqItem?.sku || '').trim().toLowerCase();
      const targetCorNorm = normalizeText(reqItem?.cor || '');

      let chosenVar = null;
      if (targetSku) {
        chosenVar = product.variacoes.find((v) => v.sku.toLowerCase() === targetSku) || null;
      }
      if (!chosenVar && targetCorNorm) {
        chosenVar =
          product.variacoes.find((v) => matchVariationColor(v, targetCorNorm) && v.emEstoque) ||
          product.variacoes.find((v) => matchVariationColor(v, targetCorNorm)) ||
          null;
      }
      if (!chosenVar) {
        chosenVar = product.variacoes.find((v) => v.emEstoque) || product.variacoes[0];
      }

      const finalSku = chosenVar?.sku || product.codigo;
      let precoVendaCalculado = null;

      if (mostrarPreco) {
        const manualNum = parsePositivePrice(reqItem?.precoManual);
        if (manualNum !== null) {
          precoVendaCalculado = manualNum;
        } else if (costsCtx) {
          const baseCost = resolveAdminVariationPrice(product, chosenVar, costsCtx);
          if (baseCost && baseCost > 0) {
            const mult = product.origem === 'xbz' ? 1 + markupPercent / 100 : 1;
            precoVendaCalculado = Number((baseCost * mult).toFixed(2));
          }
        }
      }

      resolvedItems.push({
        codigo: product.codigo,
        origem: product.origem,
        area: product.area || '',
        nome: product.nome,
        descricao: product.descricao,
        categoria: product.categoria,
        subcategoria: product.subcategoria,
        pontaDeEstoque: product.pontaDeEstoque,
        dimensoes: product.dimensoes,
        especificacoes: product.especificacoes || null,
        sku: finalSku,
        cor: chosenVar?.cor || 'Padrão',
        corSecundaria: chosenVar?.corSecundaria || '',
        imagem: chosenVar?.imagem || product.imagemPrincipal || '',
        emEstoque: chosenVar ? Boolean(chosenVar.emEstoque) : Boolean(product.emEstoque),
        nota: String(reqItem?.nota || '').trim().slice(0, 120),
        precoVendaCalculado
      });
    }

    if (resolvedItems.length === 0) {
      return res.status(400).json({ error: 'Nenhum dos produtos informados foi encontrado no catálogo atual.' });
    }

    const cfg = getPublicConfig();
    const title = String(body.titulo || 'Catálogo Personalizado de Brindes').trim().slice(0, 100);
    const slug = title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 50) || 'catalogo-brindes';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}.pdf"`);

    await generateCatalogPdf({
      title,
      subtitle: String(body.subtitulo || '').trim().slice(0, 180),
      clientName: String(body.cliente || '').trim().slice(0, 100),
      filterSummary: String(body.resumoFiltro || '').trim().slice(0, 80),
      items: resolvedItems,
      options: body.opcoes || {},
      settings: cfg.settings,
      whatsapp: cfg.whatsapp,
      siteBaseUrl: resolveSiteBaseUrl(req, cfg.settings),
      outputStream: res
    });
    return undefined;
  } catch (err) {
    console.error('[PDF] Erro ao gerar catálogo em PDF:', err);
    if (!res.headersSent) {
      return res.status(500).json({ error: 'Falha ao gerar o PDF. Verifique os logs do servidor.' });
    }
    try { res.end(); } catch (_) {}
    return undefined;
  } finally {
    activePdfJobs = Math.max(0, activePdfJobs - 1);
  }
});

function loadPdfModels() {
  const list = readJsonSafe(PDF_MODELS_PATH, []);
  return Array.isArray(list) ? list : [];
}

app.get('/api/admin/pdf-modelos', verifyAdminSecret, (req, res) => {
  res.json({ ok: true, itens: loadPdfModels() });
});

app.post('/api/admin/pdf-modelos', verifyAdminSecret, (req, res) => {
  const body = req.body || {};
  const titulo = String(body.titulo || '').trim();
  const itens = Array.isArray(body.itens) ? body.itens : [];
  if (!titulo) {
    return res.status(400).json({ error: 'Informe um título para salvar o modelo de catálogo.' });
  }
  if (itens.length === 0) {
    return res.status(400).json({ error: 'Adicione pelo menos 1 produto antes de salvar o modelo.' });
  }

  const list = loadPdfModels();
  const id = String(body.id || '').trim() || `pdf-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const modelObj = {
    id,
    titulo: titulo.slice(0, 100),
    subtitulo: String(body.subtitulo || '').trim().slice(0, 180),
    cliente: String(body.cliente || '').trim().slice(0, 100),
    resumoFiltro: String(body.resumoFiltro || '').trim().slice(0, 80),
    opcoes: body.opcoes || {},
    itens: itens.slice(0, MAX_ADMIN_PDF_ITEMS).map((i) => ({
      codigo: String(i.codigo || '').trim(),
      sku: String(i.sku || '').trim(),
      cor: String(i.cor || '').trim(),
      nota: String(i.nota || '').trim().slice(0, 120)
    })),
    atualizadoEm: new Date().toISOString()
  };

  const idx = list.findIndex((m) => m.id === id);
  if (idx >= 0) list[idx] = modelObj;
  else list.unshift(modelObj);

  writeJsonAtomic(PDF_MODELS_PATH, list);
  return res.status(201).json({ ok: true, modelo: modelObj });
});

app.delete('/api/admin/pdf-modelos/:id', verifyAdminSecret, (req, res) => {
  const targetId = String(req.params.id || '').trim();
  const list = loadPdfModels();
  const idx = list.findIndex((m) => m.id === targetId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Modelo de catálogo não encontrado.' });
  }
  list.splice(idx, 1);
  writeJsonAtomic(PDF_MODELS_PATH, list);
  return res.json({ ok: true });
});

// ============================================================================
// Arquivos Estáticos Públicos
// ============================================================================

app.use(
  express.static(PUBLIC_DIR, {
    extensions: ['html'],
    etag: true,
    setHeaders: (res, filePath) => {
      const normalized = String(filePath || '').replace(/\\/g, '/').toLowerCase();
      if (normalized.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (normalized.includes('/img/proprios/') && !normalized.endsWith('.svg')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
      }
      if (normalized.endsWith('.svg')) {
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('X-Content-Type-Options', 'nosniff');
      }
    }
  })
);

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Rota da API não encontrada.' });
});

// ============================================================================
// Inicialização, Agendamento Cron (4x/dia) e Encerramento Gracioso (Discloud)
// ============================================================================

reloadCatalogMemory();

const xbzCronTask = cron.schedule(
  '0 6,11,15,19 * * *',
  async () => {
    console.log('[Cron] Executando sincronização agendada da API XBZ...');
    const result = await syncXbzCatalog({ isStartup: false, source: 'cron' });
    if (result.ok && !result.skipped) {
      reloadCatalogMemory();
    }
  },
  { timezone: 'America/Sao_Paulo' }
);

const server = app.listen(PORT, HOST, () => {
  const cfg = getPublicConfig();
  console.log(`==========================================================`);
  console.log(`  ${cfg.storeName} rodando em http://${HOST}:${PORT}`);
  console.log(`  Licença ativa: ${ACTIVE_LICENSE.holder} (${ACTIVE_LICENSE.id})`);
  console.log(`  Pronto para acesso local (http://localhost:${PORT}) e Discloud`);
  console.log(`  Cron XBZ agendado: 06:00, 11:00, 15:00 e 19:00 (BRT)`);
  console.log(`==========================================================`);

  syncXbzCatalog({ isStartup: true, source: 'startup' })
    .then((result) => {
      if (result.ok && !result.skipped) {
        reloadCatalogMemory();
      }
    })
    .catch((err) => {
      console.error('[Startup] Erro ao verificar sincronização inicial:', err.message);
    });
});

let shuttingDown = false;
function gracefulShutdown(signal, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Server] Sinal ${signal} recebido. Salvando métricas e encerrando...`);
  try { xbzCronTask.stop(); } catch (_) {}
  try { analytics.flushNow(); } catch (_) {}
  server.close(() => process.exit(exitCode));
  setTimeout(() => process.exit(exitCode), 3000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM', 0));
process.on('SIGINT', () => gracefulShutdown('SIGINT', 0));
process.on('unhandledRejection', (reason) => {
  console.error('[Server] Unhandled Rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[Server] Uncaught Exception:', err);
  gracefulShutdown('uncaughtException', 1);
});
