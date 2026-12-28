'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const CATALOG_XBZ_PATH = path.join(DATA_DIR, 'catalogo-xbz.json');
const PRIVATE_COSTS_PATH = path.join(DATA_DIR, 'xbz-costs-private.json');
const SYNC_META_PATH = path.join(DATA_DIR, 'sync-meta.json');

const XBZ_BASE_URL = 'https://api.minhaxbz.com.br:5001/api/clientes';
const API_DAILY_LIMIT = 12;
const STARTUP_FRESH_MS = 2 * 60 * 60 * 1000; // 2 horas (proteção contra restart)
const STARTUP_FAILURE_COOLDOWN_MS = 20 * 60 * 1000; // 20 min após falha para evitar drenar cota em crash-loop
const REQUEST_TIMEOUT_MS = 90000;

const CATEGORY_ORDER = [
  'Produtos Próprios',
  'Comunicação Visual',
  'Impressos Gráficos',
  'Vestuário e Uniformes',
  'Canetas e Escrita',
  'Garrafas e Squeezes',
  'Copos e Canecas',
  'Mochilas e Bolsas',
  'Tecnologia',
  'Cadernos e Blocos',
  'Cozinha e Churrasco',
  'Kits Corporativos',
  'Chaveiros',
  'Guarda-Chuvas e Bonés',
  'Ferramentas e Automotivo',
  'Outros Brindes'
];

let syncInProgress = false;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getTodayDateBRT() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function writeJsonAtomic(filePath, data, options = {}) {
  ensureDataDir();
  const tmpPath = `${filePath}.tmp`;
  const serialized = options.compact ? JSON.stringify(data) : JSON.stringify(data, null, 2);
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch (err) {
    console.error(`[XBZ] Erro ao ler ${path.basename(filePath)}:`, err.message);
    return fallback;
  }
}

function getMaxDailyCalls() {
  const configured = parseInt(process.env.XBZ_MAX_DAILY_CALLS || '10', 10);
  if (Number.isNaN(configured) || configured < 1) return 10;
  return Math.min(configured, API_DAILY_LIMIT);
}

function getDefaultMeta() {
  return {
    date: getTodayDateBRT(),
    dailyCalls: 0,
    maxDailyCalls: getMaxDailyCalls(),
    apiDailyLimit: API_DAILY_LIMIT,
    blockedToday: false,
    lastAttemptAt: null,
    lastSuccessAt: null,
    lastStatus: null,
    lastError: null,
    lastMode: (process.env.XBZ_API_MODE || 'legacy').toLowerCase(),
    totalRawItems: 0,
    totalGroupedProducts: 0
  };
}

function loadSyncMeta() {
  const today = getTodayDateBRT();
  const meta = Object.assign(getDefaultMeta(), readJsonSafe(SYNC_META_PATH, {}));
  meta.maxDailyCalls = getMaxDailyCalls();
  meta.apiDailyLimit = API_DAILY_LIMIT;

  if (meta.date !== today) {
    meta.date = today;
    meta.dailyCalls = 0;
    meta.blockedToday = false;
  }

  return meta;
}

function saveSyncMeta(meta) {
  writeJsonAtomic(SYNC_META_PATH, meta);
}

function normalizeText(value) {
  if (!value) return '';
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getField(obj, ...candidates) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const key of candidates) {
    if (obj[key] !== undefined && obj[key] !== null) {
      return obj[key];
    }
  }
  const lowerMap = Object.keys(obj).reduce((acc, k) => {
    acc[k.toLowerCase()] = obj[k];
    return acc;
  }, {});
  for (const key of candidates) {
    const val = lowerMap[key.toLowerCase()];
    if (val !== undefined && val !== null) {
      return val;
    }
  }
  return undefined;
}

function cleanString(value) {
  if (value === undefined || value === null) return '';
  return String(value).replace(/\s+/g, ' ').trim();
}

function cleanMultilineString(value) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseNumber(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? Number(value.toFixed(2)) : null;
  }
  const normalized = String(value).trim().replace(',', '.');
  const parsed = parseFloat(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? Number(parsed.toFixed(2)) : null;
}

function parseBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    return v === 'true' || v === '1' || v === 'sim' || v === 's';
  }
  return false;
}

function parseReposicaoDate(value) {
  if (!value) return null;
  const str = String(value).trim();
  if (!str || str.startsWith('0001-01-01') || str.startsWith('1900-01-01')) {
    return null;
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime()) || parsed.getFullYear() < 2000) {
    return null;
  }
  return parsed.toISOString();
}

function cleanImageUrl(value) {
  const url = cleanString(value);
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('/')) {
    return url;
  }
  return '';
}

function classifyCategory(nome, webSubTipo, webTipo) {
  const nameNorm = normalizeText(nome);
  const fullNorm = normalizeText(`${nome || ''} ${webSubTipo || ''} ${webTipo || ''}`);

  // 1. Cozinha e Churrasco (inclui Kit Churrasco e Kit Vinho)
  if (/\b(churrasco|tabua|faca|facas|vinho|abridor|avental|marmita|saca[\s-]?rolha|queijo|cozinha|talher|talheres|pegador|petisqueira|gourmet|cooler|taca de vinho|saca rolhas)\b/.test(fullNorm)) {
    return 'Cozinha e Churrasco';
  }

  // 2. Ferramentas e Automotivo (inclui Kit Ferramentas)
  if (/\b(ferramenta|ferramentas|canivete|lanterna|trena|carro|automotivo|alicate|chave de fenda|multifuncao|martelo|para[\s-]?sol|calibrador)\b/.test(fullNorm)) {
    return 'Ferramentas e Automotivo';
  }

  // 3. Kits Corporativos quando o nome começa explicitamente com Kit / Conjunto
  if (/^(kit|conjunto)\b/.test(nameNorm)) {
    return 'Kits Corporativos';
  }

  // 4. Mochilas e Bolsas (antes de Garrafas para capturar Bolsa Térmica)
  if (/\b(mochila|mochilas|bolsa|bolsas|sacola|sacolas|ecobag|ecobags|necessaire|necessaires|pasta|pastas|mala|malas|frasqueira|pochete|lancheira|sacochila)\b/.test(fullNorm)) {
    return 'Mochilas e Bolsas';
  }

  // 5. Copos e Canecas (antes de Garrafas para capturar Copo/Caneca Térmica)
  if (/\b(copo|copos|caneca|canecas|xicara|xicaras|taca|tacas|cuia|cuias|caneco|canecos)\b/.test(fullNorm)) {
    return 'Copos e Canecas';
  }

  // 6. Garrafas e Squeezes
  if (/\b(garrafa|garrafas|squeeze|squeezes|cantil|termica|termico)\b/.test(fullNorm)) {
    return 'Garrafas e Squeezes';
  }

  // 7. Canetas e Escrita
  if (/\b(caneta|canetas|lapis|lapiseira|estojo|estojos|marca[\s-]?texto|marcador|esferografica|roller|apontador|escrita)\b/.test(fullNorm)) {
    return 'Canetas e Escrita';
  }

  // 8. Tecnologia
  if (/\b(power[\s-]?bank|carregador|carregadores|cabo|cabos|fone|fones|headphone|earbud|caixa de som|usb|pen[\s-]?drive|pendrive|suporte|mouse|teclado|adaptador|hub|webcam|bluetooth|inducao|tecnologia|ring light)\b/.test(fullNorm)) {
    return 'Tecnologia';
  }

  // 9. Cadernos e Blocos
  if (/\b(caderno|cadernos|caderneta|cadernetas|agenda|agendas|bloco|blocos|moleskine|planner|post[\s-]?it|fichario)\b/.test(fullNorm)) {
    return 'Cadernos e Blocos';
  }

  // 10. Guarda-Chuvas e Bonés
  if (/\b(guarda[\s-]?chuva|guarda[\s-]?chuvas|sombrinha|sombrinhas|bone|bones|chapeu|viseira)\b/.test(fullNorm)) {
    return 'Guarda-Chuvas e Bonés';
  }

  // 11. Chaveiros
  if (/\b(chaveiro|chaveiros)\b/.test(fullNorm)) {
    return 'Chaveiros';
  }

  // 12. Kits Corporativos (fallback para kit/conjunto no texto)
  if (/\b(kit|kits|conjunto|conjuntos)\b/.test(fullNorm)) {
    return 'Kits Corporativos';
  }

  return 'Outros Brindes';
}

/**
 * Converte lista bruta da API XBZ para o schema unificado do catálogo,
 * agrupando por CodigoAmigavel e REMOVENDO completamente campos de preço/custo.
 */
function groupXbzProducts(rawItems) {
  const groups = new Map();

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;

    // Extração estrita por allowlist (NUNCA inclui PrecoVenda, PrecoVendaFormatado, Ncm, IdPessoa, SiteLink)
    const codigoAmigavel = cleanString(getField(raw, 'CodigoAmigavel', 'codigoAmigavel'));
    const codigoXbz = cleanString(getField(raw, 'CodigoXbz', 'codigoXbz', 'Codigo'));
    const codigoComposto = cleanString(getField(raw, 'CodigoComposto', 'codigoComposto'));
    const idProduto = cleanString(getField(raw, 'IdProduto', 'idProduto', 'Id'));

    const groupKey = codigoAmigavel || codigoXbz || codigoComposto || idProduto;
    if (!groupKey) continue;

    const nome = cleanString(getField(raw, 'Nome', 'nome', 'DescricaoCurta')) || `Brinde ${groupKey}`;
    const descricao = cleanMultilineString(getField(raw, 'Descricao', 'descricao', 'DescricaoCompleta'));
    const imagem = cleanImageUrl(getField(raw, 'ImageLink', 'imageLink', 'Imagem', 'UrlImagem'));
    const webTipo = cleanString(getField(raw, 'WebTipo', 'webTipo', 'Tipo'));
    const webSubTipo = cleanString(getField(raw, 'WebSubTipo', 'webSubTipo', 'SubTipo'));
    const pontaDeEstoque = parseBoolean(getField(raw, 'PontaDeEstoque', 'pontaDeEstoque'));
    const cor = cleanString(getField(raw, 'CorWebPrincipal', 'corWebPrincipal', 'CorPrincipal', 'Cor')) || 'Padrão';
    const corSecundaria = cleanString(getField(raw, 'CorWebSecundaria', 'corWebSecundaria', 'CorSecundaria'));

    const qtdRaw = getField(raw, 'QuantidadeDisponivel', 'quantidadeDisponivel', 'Estoque', 'Saldo');
    const qtdNum = Number(qtdRaw);
    const emEstoque = Number.isFinite(qtdNum) ? qtdNum > 0 : false;
    const reposicao = parseReposicaoDate(getField(raw, 'ReposicaoDataPrevista', 'reposicaoDataPrevista'));

    const dimensoes = {
      peso: parseNumber(getField(raw, 'Peso', 'peso')),
      altura: parseNumber(getField(raw, 'Altura', 'altura')),
      largura: parseNumber(getField(raw, 'Largura', 'largura')),
      profundidade: parseNumber(getField(raw, 'Profundidade', 'profundidade'))
    };

    const sku = codigoComposto || codigoXbz || groupKey;

    const variacao = {
      sku,
      codigoXbz: codigoXbz || groupKey,
      cor,
      corSecundaria,
      imagem,
      emEstoque,
      reposicao
    };

    if (!groups.has(groupKey)) {
      const categoria = classifyCategory(nome, webSubTipo, webTipo);
      groups.set(groupKey, {
        codigo: groupKey,
        origem: 'xbz',
        nome,
        descricao,
        categoria,
        subcategoria: webSubTipo || webTipo || '',
        pontaDeEstoque,
        destaque: false,
        emEstoque,
        imagemPrincipal: imagem,
        dimensoes,
        variacoes: [variacao]
      });
    } else {
      const existing = groups.get(groupKey);
      if (pontaDeEstoque) existing.pontaDeEstoque = true;
      if (emEstoque) existing.emEstoque = true;
      if (!existing.descricao && descricao) existing.descricao = descricao;
      if (!existing.subcategoria && (webSubTipo || webTipo)) {
        existing.subcategoria = webSubTipo || webTipo;
      }

      // Completa dimensões ausentes a partir de variações irmãs
      if (existing.dimensoes.peso === null && dimensoes.peso !== null) existing.dimensoes.peso = dimensoes.peso;
      if (existing.dimensoes.altura === null && dimensoes.altura !== null) existing.dimensoes.altura = dimensoes.altura;
      if (existing.dimensoes.largura === null && dimensoes.largura !== null) existing.dimensoes.largura = dimensoes.largura;
      if (existing.dimensoes.profundidade === null && dimensoes.profundidade !== null) existing.dimensoes.profundidade = dimensoes.profundidade;

      // Evita duplicidade exata de SKU + cor na mesma família
      const dupIdx = existing.variacoes.findIndex(
        (v) => v.sku.toLowerCase() === variacao.sku.toLowerCase() && v.cor.toLowerCase() === variacao.cor.toLowerCase()
      );
      if (dupIdx === -1) {
        existing.variacoes.push(variacao);
      } else {
        if (variacao.emEstoque) existing.variacoes[dupIdx].emEstoque = true;
        if (!existing.variacoes[dupIdx].imagem && variacao.imagem) {
          existing.variacoes[dupIdx].imagem = variacao.imagem;
        }
        if (!existing.variacoes[dupIdx].reposicao && variacao.reposicao) {
          existing.variacoes[dupIdx].reposicao = variacao.reposicao;
        }
      }

      // Prefere imagem principal de variação com estoque quando a atual estiver vazia
      if (!existing.imagemPrincipal && imagem) {
        existing.imagemPrincipal = imagem;
      }
    }
  }

  // Pós-processamento: ordena variações (em estoque primeiro, depois alfabético por cor)
  const products = [];
  for (const product of groups.values()) {
    product.variacoes.sort((a, b) => {
      if (a.emEstoque !== b.emEstoque) return a.emEstoque ? -1 : 1;
      return a.cor.localeCompare(b.cor, 'pt-BR');
    });

    const preferredVar =
      product.variacoes.find((v) => v.emEstoque && v.imagem) ||
      product.variacoes.find((v) => v.imagem);
    if (preferredVar) {
      product.imagemPrincipal = preferredVar.imagem;
    }

    products.push(product);
  }

  return products;
}

function extractRawArray(payload, depth = 0) {
  if (depth > 3 || payload === null || payload === undefined) return null;

  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        return extractRawArray(JSON.parse(trimmed), depth + 1);
      } catch (_) {
        return null;
      }
    }
    return null;
  }

  if (Array.isArray(payload)) return payload;

  if (typeof payload === 'object') {
    let bestArray = null;
    for (const val of Object.values(payload)) {
      if (Array.isArray(val)) {
        if (!bestArray || val.length > bestArray.length) {
          bestArray = val;
        }
      } else if (val && (typeof val === 'object' || typeof val === 'string')) {
        const nested = extractRawArray(val, depth + 1);
        if (nested && (!bestArray || nested.length > bestArray.length)) {
          bestArray = nested;
        }
      }
    }
    return bestArray;
  }

  return null;
}

function describePayloadShape(payload) {
  if (payload === null) return 'null';
  if (Array.isArray(payload)) return `Array(length=${payload.length})`;
  if (typeof payload === 'string') return `String(length=${payload.length}, preview=${JSON.stringify(payload.slice(0, 200))})`;
  if (typeof payload === 'object') {
    const keys = Object.keys(payload);
    const preview = {};
    for (const k of keys.slice(0, 10)) {
      const v = payload[k];
      if (Array.isArray(v)) preview[k] = `Array(${v.length})`;
      else if (typeof v === 'string') preview[k] = v.slice(0, 120);
      else preview[k] = typeof v === 'object' && v !== null ? `Object(${Object.keys(v).slice(0, 5).join(',')})` : v;
    }
    return `Object(keys=[${keys.join(', ')}], sample=${JSON.stringify(preview)})`;
  }
  return typeof payload;
}

function isCacheFresh(meta) {
  if (!fs.existsSync(CATALOG_XBZ_PATH)) return false;
  if (!meta.lastSuccessAt) return false;
  const ageMs = Date.now() - new Date(meta.lastSuccessAt).getTime();
  return Number.isFinite(ageMs) && ageMs >= 0 && ageMs < STARTUP_FRESH_MS;
}

/**
 * Executa a sincronização segura com a API XBZ respeitando:
 * - Trava de cota diária (padrão 10 de 12 acessos)
 * - Trava de bloqueio 403 até virada do dia
 * - Proteção contra restart (ignora se cache < 2h quando isStartup=true)
 * - Preservação total do cache anterior em caso de 401/403/500/erro de rede
 */
async function syncXbzCatalog(options = {}) {
  const { isStartup = false, source = 'manual' } = options;

  if (syncInProgress) {
    return {
      ok: false,
      skipped: true,
      reason: 'sync_in_progress',
      message: 'Já existe uma sincronização em andamento.'
    };
  }

  const meta = loadSyncMeta();

  if (isStartup && isCacheFresh(meta)) {
    const minutesAgo = Math.round((Date.now() - new Date(meta.lastSuccessAt).getTime()) / 60000);
    console.log(`[XBZ] Cache válido (${minutesAgo} min atrás). Sincronização inicial ignorada.`);
    return {
      ok: true,
      skipped: true,
      reason: 'cache_fresh',
      message: `Cache atualizado há ${minutesAgo} minutos. Sincronização inicial ignorada.`,
      meta
    };
  }

  if (isStartup && meta.lastAttemptAt && meta.lastError) {
    const attemptAgeMs = Date.now() - new Date(meta.lastAttemptAt).getTime();
    if (Number.isFinite(attemptAgeMs) && attemptAgeMs >= 0 && attemptAgeMs < STARTUP_FAILURE_COOLDOWN_MS) {
      const minsLeft = Math.max(1, Math.ceil((STARTUP_FAILURE_COOLDOWN_MS - attemptAgeMs) / 60000));
      console.warn(`[XBZ] Última tentativa falhou recentemente. Cooldown de startup ativo (${minsLeft} min restantes) para proteger cota.`);
      return {
        ok: false,
        skipped: true,
        reason: 'startup_cooldown',
        message: `Cooldown após erro recente ativo (${minsLeft} min restantes).`,
        meta
      };
    }
  }

  if (meta.blockedToday) {
    console.warn('[XBZ] Sincronização bloqueada hoje devido a resposta HTTP 403 anterior. Cache mantido.');
    return {
      ok: false,
      skipped: true,
      reason: 'blocked_403_today',
      message: 'Sincronização suspensa até a virada do dia (HTTP 403 registrado hoje).',
      meta
    };
  }

  if (meta.dailyCalls >= meta.maxDailyCalls) {
    console.warn(`[XBZ] Trava diária atingida (${meta.dailyCalls}/${meta.maxDailyCalls}). Nova chamada bloqueada para evitar HTTP 403.`);
    return {
      ok: false,
      skipped: true,
      reason: 'daily_quota_reached',
      message: `Limite diário de segurança atingido (${meta.dailyCalls}/${meta.maxDailyCalls}).`,
      meta
    };
  }

  const cnpj = cleanString(process.env.XBZ_CNPJ).replace(/\D/g, '');
  const token = cleanString(process.env.XBZ_TOKEN);
  const mode = (process.env.XBZ_API_MODE || 'legacy').trim().toLowerCase();

  if (!cnpj || !token) {
    const msg = 'XBZ_CNPJ ou XBZ_TOKEN não configurados no .env do servidor.';
    console.error(`[XBZ] ${msg}`);
    return { ok: false, skipped: true, reason: 'missing_credentials', message: msg, meta };
  }

  syncInProgress = true;
  meta.dailyCalls += 1;
  meta.lastAttemptAt = new Date().toISOString();
  meta.lastMode = mode;
  saveSyncMeta(meta);

  let url;
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'CatalogoBrindes/1.0'
  };

  if (mode === 'v2') {
    url = `${XBZ_BASE_URL}/ProdutosListar`;
    headers.cnpj = cnpj;
    headers.token = token;
  } else {
    url = `${XBZ_BASE_URL}/GetListaDeProdutos?cnpj=${encodeURIComponent(cnpj)}&token=${encodeURIComponent(token)}`;
  }

  console.log(`[XBZ] Iniciando sincronização (${source}, modo=${mode}, chamada ${meta.dailyCalls}/${meta.maxDailyCalls})...`);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });

    meta.lastStatus = response.status;

    if (response.status === 401) {
      meta.lastError = 'HTTP 401: CNPJ ou Token incorretos/não autorizados. Renove o token com a XBZ.';
      saveSyncMeta(meta);
      console.error(`[XBZ] CRÍTICO — ${meta.lastError} Cache anterior preservado.`);
      return { ok: false, status: 401, message: meta.lastError, meta };
    }

    if (response.status === 403) {
      meta.blockedToday = true;
      meta.lastError = 'HTTP 403: Limite diário de 12 acessos atingido ou IP/cadastro bloqueado. Tentativas suspensas até amanhã.';
      saveSyncMeta(meta);
      console.error(`[XBZ] BLOQUEIO — ${meta.lastError} Cache anterior preservado.`);
      return { ok: false, status: 403, message: meta.lastError, meta };
    }

    if (response.status >= 500) {
      meta.lastError = `HTTP ${response.status}: Erro interno no servidor da XBZ. Cache anterior preservado.`;
      saveSyncMeta(meta);
      console.error(`[XBZ] ERRO SERVIDOR — ${meta.lastError}`);
      return { ok: false, status: response.status, message: meta.lastError, meta };
    }

    if (!response.ok) {
      meta.lastError = `HTTP ${response.status}: Resposta inesperada da API XBZ. Cache anterior preservado.`;
      saveSyncMeta(meta);
      console.error(`[XBZ] ${meta.lastError}`);
      return { ok: false, status: response.status, message: meta.lastError, meta };
    }

    const rawText = (await response.text()).replace(/^\uFEFF/, '').trim();
    let payload;
    try {
      payload = JSON.parse(rawText);
    } catch (parseErr) {
      meta.lastError = `Resposta não-JSON da API XBZ (${parseErr.message}). Início: ${rawText.slice(0, 160)}`;
      saveSyncMeta(meta);
      console.error(`[XBZ] ${meta.lastError}`);
      return { ok: false, status: 200, message: meta.lastError, meta };
    }

    const rawList = extractRawArray(payload);

    if (!rawList || rawList.length === 0) {
      const shape = describePayloadShape(payload);
      meta.lastError = `API XBZ retornou lista vazia ou formato inválido (${shape}). Cache anterior preservado.`;
      saveSyncMeta(meta);
      console.warn(`[XBZ] ${meta.lastError}`);
      return { ok: false, status: 200, message: meta.lastError, meta };
    }

    const groupedProducts = groupXbzProducts(rawList);

    if (groupedProducts.length === 0) {
      meta.lastError = 'Nenhum produto válido encontrado após agrupamento. Cache anterior preservado.';
      saveSyncMeta(meta);
      console.warn(`[XBZ] ${meta.lastError}`);
      return { ok: false, status: 200, message: meta.lastError, meta };
    }

    const updatedAt = new Date().toISOString();
    const cacheObject = {
      atualizadoEm: updatedAt,
      origem: 'xbz',
      totalBruto: rawList.length,
      totalProdutos: groupedProducts.length,
      itens: groupedProducts
    };

    writeJsonAtomic(CATALOG_XBZ_PATH, cacheObject, { compact: true });

    // Salva custos em arquivo ESTRITAMENTE PRIVADO no servidor (usado apenas no gerador de PDF autenticado do Admin)
    const privateCosts = extractPrivateCostsMap(rawList, updatedAt);
    writeJsonAtomic(PRIVATE_COSTS_PATH, privateCosts, { compact: true });

    meta.lastSuccessAt = updatedAt;
    meta.lastError = null;
    meta.totalRawItems = rawList.length;
    meta.totalGroupedProducts = groupedProducts.length;
    saveSyncMeta(meta);

    console.log(
      `[XBZ] Sincronização concluída com sucesso! ${rawList.length} variações -> ${groupedProducts.length} produtos agrupados.`
    );

    return {
      ok: true,
      status: 200,
      atualizadoEm: updatedAt,
      totalRawItems: rawList.length,
      totalGroupedProducts: groupedProducts.length,
      meta
    };
  } catch (err) {
    meta.lastStatus = 'NETWORK_ERROR';
    meta.lastError = `Falha de rede/timeout ao consultar API XBZ: ${err.message}`;
    saveSyncMeta(meta);
    console.error(`[XBZ] ${meta.lastError} Cache anterior preservado.`);
    return { ok: false, status: 'NETWORK_ERROR', message: meta.lastError, meta };
  } finally {
    syncInProgress = false;
  }
}

function extractPrivateCostsMap(rawList, updatedAt) {
  const porSku = {};
  const porCodigo = {};

  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const priceRaw = getField(raw, 'PrecoVenda', 'precoVenda', 'PrecoVendaFormatado', 'precoVendaFormatado');
    let price = null;
    if (typeof priceRaw === 'number' && Number.isFinite(priceRaw) && priceRaw > 0) {
      price = Number(priceRaw.toFixed(2));
    } else if (typeof priceRaw === 'string') {
      const cleaned = priceRaw.replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
      const parsed = parseFloat(cleaned);
      if (Number.isFinite(parsed) && parsed > 0) price = Number(parsed.toFixed(2));
    }
    if (price === null) continue;

    const codigoAmigavel = cleanString(getField(raw, 'CodigoAmigavel', 'codigoAmigavel'));
    const codigoXbz = cleanString(getField(raw, 'CodigoXbz', 'codigoXbz', 'Codigo'));
    const codigoComposto = cleanString(getField(raw, 'CodigoComposto', 'codigoComposto'));

    const sku = (codigoComposto || codigoXbz || codigoAmigavel).toLowerCase();
    const code = (codigoAmigavel || codigoXbz || codigoComposto).toLowerCase();
    if (sku) porSku[sku] = price;
    if (code && !porCodigo[code]) porCodigo[code] = price;
  }

  return {
    atualizadoEm: updatedAt,
    porSku,
    porCodigo
  };
}

function loadPrivateCostsMap() {
  const data = readJsonSafe(PRIVATE_COSTS_PATH, null);
  if (!data || typeof data !== 'object') {
    return { atualizadoEm: null, porSku: {}, porCodigo: {} };
  }
  return {
    atualizadoEm: data.atualizadoEm || null,
    porSku: data.porSku || {},
    porCodigo: data.porCodigo || {}
  };
}

function loadXbzCatalogCache() {
  const data = readJsonSafe(CATALOG_XBZ_PATH, null);
  if (!data || !Array.isArray(data.itens)) {
    return { atualizadoEm: null, itens: [] };
  }
  return {
    atualizadoEm: data.atualizadoEm || null,
    itens: data.itens
  };
}

module.exports = {
  CATEGORY_ORDER,
  CATALOG_XBZ_PATH,
  PRIVATE_COSTS_PATH,
  SYNC_META_PATH,
  normalizeText,
  classifyCategory,
  groupXbzProducts,
  loadSyncMeta,
  loadXbzCatalogCache,
  loadPrivateCostsMap,
  syncXbzCatalog,
  writeJsonAtomic,
  readJsonSafe
};
