'use strict';

const path = require('path');
const { readJsonSafe, writeJsonAtomic, normalizeText } = require('./xbzSync');

const ANALYTICS_PATH = path.join(__dirname, '..', 'data', 'analytics.json');
const MAX_MAP_KEYS = 250;

function createEmptyAnalytics() {
  return {
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    totals: {
      pageViews: 0,
      searches: 0,
      productViews: 0,
      whatsappDirect: 0,
      whatsappBag: 0,
      whatsappGeneral: 0,
      bagPdfDownloads: 0
    },
    searches: {},
    productViews: {}
  };
}

let store = Object.assign(createEmptyAnalytics(), readJsonSafe(ANALYTICS_PATH, {}));
store.totals = Object.assign(createEmptyAnalytics().totals, store.totals || {});
store.searches = store.searches && typeof store.searches === 'object' ? store.searches : {};
store.productViews = store.productViews && typeof store.productViews === 'object' ? store.productViews : {};

let dirty = false;
let flushTimer = null;

function scheduleFlush() {
  dirty = true;
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushNow();
  }, 12000);
}

function pruneMap(mapObj) {
  const entries = Object.entries(mapObj);
  if (entries.length <= MAX_MAP_KEYS) return mapObj;
  entries.sort((a, b) => (b[1].count || 0) - (a[1].count || 0));
  return Object.fromEntries(entries.slice(0, MAX_MAP_KEYS));
}

function flushNow() {
  if (!dirty) return;
  dirty = false;
  store.updatedAt = new Date().toISOString();
  store.searches = pruneMap(store.searches);
  store.productViews = pruneMap(store.productViews);
  try {
    writeJsonAtomic(ANALYTICS_PATH, store);
  } catch (err) {
    console.error('[Analytics] Falha ao gravar:', err.message);
  }
}

function recordSearch(term, resultCount = 0) {
  const clean = String(term || '').trim().slice(0, 60);
  const key = normalizeText(clean);
  if (!key || key.length < 2) return;

  store.totals.searches += 1;
  const cur = store.searches[key] || { term: clean, count: 0, zeroResults: 0 };
  cur.term = clean;
  cur.count += 1;
  if (resultCount === 0) cur.zeroResults += 1;
  cur.lastAt = new Date().toISOString();
  store.searches[key] = cur;
  scheduleFlush();
}

function recordProductView(codigo, nome, categoria) {
  const key = String(codigo || '').trim().toUpperCase();
  if (!key) return;
  store.totals.productViews += 1;
  const cur = store.productViews[key] || { codigo: String(codigo), nome: String(nome || key), categoria: String(categoria || ''), count: 0 };
  cur.nome = String(nome || cur.nome);
  cur.categoria = String(categoria || cur.categoria);
  cur.count += 1;
  cur.lastAt = new Date().toISOString();
  store.productViews[key] = cur;
  scheduleFlush();
}

function recordEvent(type, meta = {}) {
  switch (type) {
    case 'page_view':
      store.totals.pageViews += 1;
      scheduleFlush();
      break;
    case 'whatsapp_direct':
      store.totals.whatsappDirect += 1;
      scheduleFlush();
      break;
    case 'whatsapp_bag':
      store.totals.whatsappBag += 1;
      scheduleFlush();
      break;
    case 'whatsapp_general':
      store.totals.whatsappGeneral += 1;
      scheduleFlush();
      break;
    case 'bag_pdf':
      store.totals.bagPdfDownloads += 1;
      scheduleFlush();
      break;
    case 'product_view':
      recordProductView(meta.codigo, meta.nome, meta.categoria);
      break;
    case 'search':
      recordSearch(meta.term, meta.resultCount);
      break;
    default:
      break;
  }
}

function getSummary() {
  const topSearches = Object.values(store.searches)
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const zeroResultSearches = Object.values(store.searches)
    .filter((s) => (s.zeroResults || 0) > 0)
    .sort((a, b) => b.zeroResults - a.zeroResults)
    .slice(0, 8);

  const topProducts = Object.values(store.productViews)
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const totalWhatsapp =
    (store.totals.whatsappDirect || 0) +
    (store.totals.whatsappBag || 0) +
    (store.totals.whatsappGeneral || 0);

  return {
    startedAt: store.startedAt,
    updatedAt: store.updatedAt,
    totals: {
      ...store.totals,
      whatsappTotal: totalWhatsapp
    },
    topSearches,
    zeroResultSearches,
    topProducts
  };
}

function resetAnalytics() {
  store = createEmptyAnalytics();
  dirty = true;
  flushNow();
  return getSummary();
}

module.exports = {
  recordEvent,
  recordSearch,
  recordProductView,
  getSummary,
  resetAnalytics,
  flushNow
};
