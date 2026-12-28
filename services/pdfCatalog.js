'use strict';

const dns = require('dns').promises;
const fs = require('fs');
const net = require('net');
const path = require('path');
const PDFDocument = require('pdfkit');
const SVGtoPDF = require('svg-to-pdfkit');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const LOGO_PATH = path.join(PUBLIC_DIR, 'img', 'logo.png');

const IMAGE_CACHE = new Map();
const MAX_IMAGE_CACHE = 80;
const MAX_IMAGE_CACHE_BYTES = 15 * 1024 * 1024; // 15 MB teto global na RAM
const MAX_SINGLE_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB por imagem externa
const FETCH_TIMEOUT_MS = 6000;
const FETCH_CONCURRENCY = 6;
let imageCacheBytes = 0;

function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  const clean = String(ip).trim().toLowerCase();
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 169 && b === 254) return true; // Link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && parts[2] === 2) return true;
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }
  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) return true; // Link-local
    if (clean.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(clean.slice('::ffff:'.length));
    }
    return false;
  }
  return true;
}

async function isSafeExternalImageUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      return false;
    }
    if (net.isIP(host)) {
      return !isPrivateOrReservedIp(host);
    }
    const records = await dns.lookup(host, { all: true });
    if (!Array.isArray(records) || records.length === 0) return false;
    return records.every((rec) => !isPrivateOrReservedIp(rec.address));
  } catch (_) {
    return false;
  }
}

async function readResponseWithByteLimit(res, maxBytes) {
  const declaredLen = parseInt(res.headers.get('content-length') || '0', 10);
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    return null;
  }
  if (!res.body || typeof res.body.getReader !== 'function') {
    const arrBuf = await res.arrayBuffer();
    if (arrBuf.byteLength > maxBytes) return null;
    return Buffer.from(arrBuf);
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch (_) {}
        return null;
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, total);
  } catch (_) {
    try { await reader.cancel(); } catch (_) {}
    return null;
  }
}

const COLORS = {
  primary: '#1D5CFF',
  secondary: '#8B2CF5',
  cyan: '#00A8E8',
  lime: '#B8E61E',
  dark: '#0F172A',
  darkCard: '#162035',
  text: '#1E293B',
  muted: '#64748B',
  border: '#E2E8F0',
  bgSoft: '#F8FAFC',
  whatsapp: '#16A34A',
  white: '#FFFFFF'
};

function formatProductName(name) {
  const str = String(name || '').trim();
  if (!str) return '';
  const letters = str.replace(/[^A-Za-zÀ-ÿ]/g, '');
  const isAllUpper = letters.length > 3 && letters === letters.toUpperCase();
  if (!isAllUpper) return str;

  const lowerWords = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'para', 'em', 'e', 'ou', 'a', 'o', 'as', 'os', 'na', 'no', 'nas', 'nos', 'por', 'c/', 'p/', 's/']);
  const upperWords = new Set(['USB', 'LED', 'UV', 'VIP', 'PVC', 'ABS', 'RGB', 'A4', 'A5', 'A6', '3D', '2D', 'HD', 'WIFI', 'NFC', 'OZ', 'DPI', 'PP', 'PE', 'PET', 'TPU', 'EVA', 'MDF', 'TNT', 'ACM', 'DTF', 'CNC']);
  const unitWords = new Map([['ML', 'ml'], ['CM', 'cm'], ['MM', 'mm'], ['KG', 'kg'], ['GB', 'GB'], ['MAH', 'mAh'], ['W', 'W']]);

  return str
    .toLowerCase()
    .split(/\s+/)
    .map((word, idx) => {
      const cleanUpper = word.toUpperCase().replace(/[^A-Z0-9/]/g, '');
      if (upperWords.has(cleanUpper)) return word.toUpperCase();
      if (unitWords.has(cleanUpper)) return unitWords.get(cleanUpper);
      if (idx > 0 && lowerWords.has(word)) return word;
      return word.replace(/^([a-zà-ÿ])/i, (m) => m.toUpperCase());
    })
    .join(' ');
}

function formatColorName(cor) {
  const str = String(cor || 'Padrão').trim();
  if (!str) return 'Padrão';
  const letters = str.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (letters.length > 2 && letters === letters.toUpperCase()) {
    return str
      .toLowerCase()
      .split(/\s+/)
      .map((w, i) => (i > 0 && ['de', 'e', 'com', 'c/'].includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(' ');
  }
  return str;
}

function getSwatchHex(cor) {
  const norm = String(cor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (norm.includes('azul marinho') || norm.includes('marinho')) return '#1E3A8A';
  if (norm.includes('azul royal') || norm.includes('royal')) return '#1D5CFF';
  if (norm.includes('azul claro') || norm.includes('celeste') || norm.includes('ciano')) return '#00A8E8';
  if (norm.includes('azul') || norm.includes('turquesa')) return '#2563EB';
  if (norm.includes('preto') || norm.includes('black')) return '#0F172A';
  if (norm.includes('branco') || norm.includes('white') || norm.includes('off')) return '#FFFFFF';
  if (norm.includes('grafite') || norm.includes('chumbo')) return '#334155';
  if (norm.includes('prata') || norm.includes('inox') || norm.includes('cinza')) return '#94A3B8';
  if (norm.includes('vermelho') || norm.includes('red')) return '#DC2626';
  if (norm.includes('vinho') || norm.includes('bordo')) return '#7F1D1D';
  if (norm.includes('verde limao') || norm.includes('limao') || norm.includes('neon')) return '#B8E61E';
  if (norm.includes('verde escuro')) return '#166534';
  if (norm.includes('verde')) return '#16A34A';
  if (norm.includes('amarelo')) return '#FACC15';
  if (norm.includes('dourado') || norm.includes('ouro') || norm.includes('champanhe')) return '#D97706';
  if (norm.includes('cobre') || norm.includes('bronze')) return '#B45309';
  if (norm.includes('laranja') || norm.includes('coral')) return '#F97316';
  if (norm.includes('roxo') || norm.includes('violeta')) return '#8B2CF5';
  if (norm.includes('lilas')) return '#C084FC';
  if (norm.includes('rosa') || norm.includes('pink')) return '#EC4899';
  if (norm.includes('marrom') || norm.includes('madeira') || norm.includes('cafe')) return '#78350F';
  if (norm.includes('bambu') || norm.includes('kraft') || norm.includes('bege') || norm.includes('creme')) return '#D6B98C';
  return '#1D5CFF';
}

function isSupportedRasterBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  return false;
}

function getAssetByteSize(asset) {
  if (!asset || !asset.data) return 0;
  if (Buffer.isBuffer(asset.data)) return asset.data.length;
  return Buffer.byteLength(String(asset.data), 'utf8');
}

function cacheImage(key, value) {
  const size = getAssetByteSize(value);
  if (size > MAX_SINGLE_IMAGE_BYTES) return;
  if (IMAGE_CACHE.has(key)) {
    imageCacheBytes = Math.max(0, imageCacheBytes - getAssetByteSize(IMAGE_CACHE.get(key)));
    IMAGE_CACHE.delete(key);
  }
  while (
    IMAGE_CACHE.size > 0 &&
    (IMAGE_CACHE.size >= MAX_IMAGE_CACHE || imageCacheBytes + size > MAX_IMAGE_CACHE_BYTES)
  ) {
    const firstKey = IMAGE_CACHE.keys().next().value;
    const oldVal = IMAGE_CACHE.get(firstKey);
    imageCacheBytes = Math.max(0, imageCacheBytes - getAssetByteSize(oldVal));
    IMAGE_CACHE.delete(firstKey);
  }
  IMAGE_CACHE.set(key, value);
  imageCacheBytes += size;
}

async function loadImageAsset(imgUrl) {
  const cleanUrl = String(imgUrl || '').trim();
  if (!cleanUrl) return null;

  if (IMAGE_CACHE.has(cleanUrl)) {
    return IMAGE_CACHE.get(cleanUrl);
  }

  // Caminho local dentro de public/
  if (cleanUrl.startsWith('/') && !cleanUrl.startsWith('//')) {
    const rel = cleanUrl.split('?')[0].replace(/^\/+/, '');
    const resolved = path.resolve(PUBLIC_DIR, rel);
    if (!resolved.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(resolved)) {
      return null;
    }
    try {
      const stat = fs.statSync(resolved);
      if (!stat.isFile() || stat.size > MAX_SINGLE_IMAGE_BYTES) return null;
      const ext = path.extname(resolved).toLowerCase();
      if (ext === '.svg') {
        const svgStr = fs.readFileSync(resolved, 'utf8');
        const asset = { type: 'svg', data: svgStr };
        cacheImage(cleanUrl, asset);
        return asset;
      }
      const buf = fs.readFileSync(resolved);
      if (isSupportedRasterBuffer(buf)) {
        const asset = { type: 'raster', data: buf };
        cacheImage(cleanUrl, asset);
        return asset;
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  // URL externa (apenas HTTPS com proteção SSRF e limite de bytes)
  if (/^https:\/\//i.test(cleanUrl)) {
    try {
      const safe = await isSafeExternalImageUrl(cleanUrl);
      if (!safe) return null;
      const res = await fetch(cleanUrl, {
        method: 'GET',
        redirect: 'error',
        headers: { 'User-Agent': 'CatalogoBrindesPDF/1.0' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
      if (!res.ok) return null;
      const buf = await readResponseWithByteLimit(res, MAX_SINGLE_IMAGE_BYTES);
      if (buf && isSupportedRasterBuffer(buf)) {
        const asset = { type: 'raster', data: buf };
        cacheImage(cleanUrl, asset);
        return asset;
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  return null;
}

async function prefetchImages(urls) {
  const unique = [...new Set(urls.filter(Boolean))];
  const map = new Map();
  let cursor = 0;

  async function worker() {
    while (cursor < unique.length) {
      const idx = cursor++;
      const url = unique[idx];
      const asset = await loadImageAsset(url);
      map.set(url, asset);
    }
  }

  const workers = Array.from({ length: Math.min(FETCH_CONCURRENCY, unique.length) }, () => worker());
  await Promise.all(workers);
  return map;
}

function drawBrandGradientBar(doc, x, y, width, height) {
  const grad = doc.linearGradient(x, y, x + width, y);
  grad.stop(0, COLORS.secondary);
  grad.stop(0.35, COLORS.primary);
  grad.stop(0.7, COLORS.cyan);
  grad.stop(1, COLORS.lime);
  doc.save();
  doc.rect(x, y, width, height).fill(grad);
  doc.restore();
}

function drawAssetInBox(doc, asset, fallbackLogoBuf, x, y, w, h) {
  doc.save();
  try {
    if (asset && asset.type === 'raster') {
      doc.image(asset.data, x, y, { fit: [w, h], align: 'center', valign: 'center' });
    } else if (asset && asset.type === 'svg') {
      const side = Math.min(w, h);
      const ox = x + (w - side) / 2;
      const oy = y + (h - side) / 2;
      SVGtoPDF(doc, asset.data, ox, oy, { width: side, height: side, preserveAspectRatio: 'xMidYMid meet' });
    } else if (fallbackLogoBuf) {
      const logoSide = Math.min(w, h) * 0.48;
      const ox = x + (w - logoSide) / 2;
      const oy = y + (h - logoSide) / 2;
      doc.opacity(0.45);
      doc.image(fallbackLogoBuf, ox, oy, { fit: [logoSide, logoSide], align: 'center', valign: 'center' });
    }
  } catch (_) {
    if (fallbackLogoBuf) {
      try {
        const logoSide = Math.min(w, h) * 0.45;
        doc.opacity(0.4);
        doc.image(fallbackLogoBuf, x + (w - logoSide) / 2, y + (h - logoSide) / 2, { fit: [logoSide, logoSide] });
      } catch (__) {}
    }
  }
  doc.restore();
}

function truncateText(text, maxChars) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1).trimEnd()}…`;
}

function buildProductSiteLink(siteBaseUrl, item) {
  const base = String(siteBaseUrl || '').trim().replace(/\/+$/, '');
  if (!base) return '';
  const targetId = item.sku || item.codigo;
  return `${base}/produto?id=${encodeURIComponent(targetId)}`;
}

function buildWhatsAppItemLink(whatsappDigits, item, productSiteUrl = '') {
  const cleanNum = String(whatsappDigits || '5519999743599').replace(/\D/g, '');
  const lines = [
    'Olá! Vi este produto no catálogo em PDF e gostaria de solicitar um orçamento:',
    '',
    `*Produto:* ${item.nomeExibicao}`,
    `*Código/SKU:* ${item.sku}`,
    `*Cor:* ${item.corLabel}`
  ];
  if (productSiteUrl) {
    lines.push(`*Link:* ${productSiteUrl}`);
  }
  return `https://wa.me/${cleanNum}?text=${encodeURIComponent(lines.join('\n'))}`;
}

function buildWhatsAppGeneralLink(whatsappDigits, catalogTitle) {
  const cleanNum = String(whatsappDigits || '5519999743599').replace(/\D/g, '');
  const msg = `Olá! Recebi o catálogo "${catalogTitle}" em PDF e gostaria de solicitar um orçamento.`;
  return `https://wa.me/${cleanNum}?text=${encodeURIComponent(msg)}`;
}

function buildSpecsSummary(product) {
  const parts = [];
  const sp = product.especificacoes || {};
  const dim = product.dimensoes || {};

  if (sp.material) parts.push(sp.material);
  if (sp.medidas) parts.push(`Medidas: ${sp.medidas}`);
  else if (dim.altura || dim.largura || dim.profundidade) {
    const dims = [];
    if (dim.altura) dims.push(`A:${dim.altura}cm`);
    if (dim.largura) dims.push(`L:${dim.largura}cm`);
    if (dim.profundidade) dims.push(`P:${dim.profundidade}cm`);
    parts.push(dims.join(' × '));
  }
  if (dim.peso) parts.push(`Peso: ${dim.peso}g`);
  if (sp.prazo) parts.push(`Prazo: ${sp.prazo}`);

  return parts.join(' • ');
}

function formatBRL(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val)) || Number(val) <= 0) return '';
  return `R$ ${Number(val).toFixed(2).replace('.', ',')}`;
}

function drawCoverPage(doc, opts) {
  const {
    title,
    subtitle,
    clientName,
    filterSummary,
    items,
    imageMap,
    logoBuf,
    settings,
    whatsapp,
    siteBaseUrl,
    coverStyle,
    mostrarPreco
  } = opts;

  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const isDarkCover = coverStyle !== 'light';

  if (isDarkCover) {
    doc.rect(0, 0, pageW, pageH).fill('#090F1E');

    // Acentos gráficos circulares sutis remetendo à logo oficial
    doc.save();
    doc.circle(pageW - 40, 120, 190).fillOpacity(0.14).fill(COLORS.secondary);
    doc.circle(pageW - 140, 210, 150).fillOpacity(0.12).fill(COLORS.primary);
    doc.circle(70, pageH - 130, 180).fillOpacity(0.1).fill(COLORS.cyan);
    doc.circle(pageW - 80, pageH - 90, 120).fillOpacity(0.1).fill(COLORS.lime);
    doc.restore();
  } else {
    doc.rect(0, 0, pageW, pageH).fill('#FFFFFF');
    doc.save();
    doc.circle(pageW - 30, 110, 180).fillOpacity(0.08).fill(COLORS.secondary);
    doc.circle(pageW - 130, 190, 140).fillOpacity(0.07).fill(COLORS.primary);
    doc.circle(60, pageH - 120, 170).fillOpacity(0.07).fill(COLORS.cyan);
    doc.circle(pageW - 70, pageH - 80, 120).fillOpacity(0.09).fill(COLORS.lime);
    doc.restore();
  }

  // Barra superior nas 4 cores da marca
  drawBrandGradientBar(doc, 0, 0, pageW, 8);

  const margin = 48;
  const primaryText = isDarkCover ? '#FFFFFF' : COLORS.dark;
  const secondaryText = isDarkCover ? '#CBD5E1' : '#475569';
  const mutedText = isDarkCover ? '#94A3B8' : COLORS.muted;
  const cardBg = isDarkCover ? '#111C33' : '#F8FAFC';
  const cardBorder = isDarkCover ? '#24324D' : COLORS.border;

  // Logo + Nome da Marca no topo
  let y = 52;
  if (logoBuf) {
    doc.image(logoBuf, margin, y, { fit: [58, 58] });
  }

  doc
    .font('Helvetica-Bold')
    .fontSize(17)
    .fillColor(primaryText)
    .text(settings.storeName || 'Catálogo de Brindes', margin + 72, y + 10, { width: 380 });

  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor(mutedText)
    .text(settings.storeTagline || 'Brindes Corporativos & Comunicação Visual', margin + 72, y + 32, { width: 380 });

  // Kicker Pill
  y = 165;
  const kickerText = mostrarPreco
    ? 'PROPOSTA COMERCIAL  •  VALORES ESTIMADOS'
    : 'CATÁLOGO PERSONALIZADO  •  ORÇAMENTO SOB CONSULTA';
  doc.save();
  doc.roundedRect(margin, y, 290, 24, 12).fillOpacity(isDarkCover ? 0.2 : 0.1).fill(COLORS.cyan);
  doc.restore();
  doc.circle(margin + 14, y + 12, 3.5).fill(COLORS.lime);
  doc
    .font('Helvetica-Bold')
    .fontSize(8.2)
    .fillColor(isDarkCover ? '#7DD3FC' : '#0284C7')
    .text(kickerText, margin + 25, y + 7.5, { width: 260 });

  // Título Principal do Catálogo
  y = 208;
  doc
    .font('Helvetica-Bold')
    .fontSize(33)
    .fillColor(primaryText)
    .text(title, margin, y, { width: pageW - margin * 2, lineGap: 4 });

  y = doc.y + 14;

  // Subtítulo / Cliente
  if (subtitle) {
    doc
      .font('Helvetica')
      .fontSize(13)
      .fillColor(secondaryText)
      .text(subtitle, margin, y, { width: pageW - margin * 2, lineGap: 3 });
    y = doc.y + 12;
  }

  if (clientName) {
    doc.save();
    doc.lineWidth(1).roundedRect(margin, y, pageW - margin * 2, 46, 10).fillAndStroke(cardBg, cardBorder);
    doc.restore();
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor(COLORS.cyan)
      .text('PREPARADO ESPECIALMENTE PARA', margin + 16, y + 10);
    doc
      .font('Helvetica-Bold')
      .fontSize(13.5)
      .fillColor(primaryText)
      .text(clientName, margin + 16, y + 23, { width: pageW - margin * 2 - 32 });
    y += 62;
  } else {
    y += 8;
  }

  // Faixa de Métricas (3 blocos)
  const metricGap = 12;
  const metricW = (pageW - margin * 2 - metricGap * 2) / 3;
  const metricH = 58;
  const dateStr = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

  const metrics = [
    { label: 'ITENS SELECIONADOS', value: `${items.length} ${items.length === 1 ? 'produto' : 'produtos'}`, accent: COLORS.primary },
    { label: 'SELEÇÃO / FILTRO', value: truncateText(filterSummary || 'Curadoria Personalizada', 28), accent: COLORS.secondary },
    { label: 'EMITIDO EM', value: dateStr, accent: COLORS.lime }
  ];

  metrics.forEach((m, idx) => {
    const mx = margin + idx * (metricW + metricGap);
    doc.save();
    doc.lineWidth(1).roundedRect(mx, y, metricW, metricH, 10).fillAndStroke(cardBg, cardBorder);
    doc.roundedRect(mx, y, 4, metricH, 2).fill(m.accent);
    doc.restore();

    doc
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .fillColor(mutedText)
      .text(m.label, mx + 14, y + 13, { width: metricW - 22 });

    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor(primaryText)
      .text(m.value, mx + 14, y + 30, { width: metricW - 20, ellipsis: true, lineBreak: false });
  });

  y += metricH + 28;

  // Mosaico Prévia Visual (até 4 fotos dos produtos selecionados)
  const previewItems = items.slice(0, 4);
  if (previewItems.length > 0 && y + 140 < pageH - 115) {
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor(mutedText)
      .text('PRÉVIA DOS PRODUTOS DESTA SELEÇÃO', margin, y);
    y += 16;

    const thumbGap = 12;
    const count = Math.min(4, previewItems.length);
    const boxW = (pageW - margin * 2 - thumbGap * 3) / 4;
    const boxH = 122;

    for (let i = 0; i < count; i++) {
      const pItem = previewItems[i];
      const bx = margin + i * (boxW + thumbGap);
      doc.save();
      doc.lineWidth(1).roundedRect(bx, y, boxW, boxH, 10).fillAndStroke('#FFFFFF', cardBorder);
      doc.restore();

      const asset = imageMap.get(pItem.imagem);
      drawAssetInBox(doc, asset, logoBuf, bx + 10, y + 10, boxW - 20, boxH - 36);

      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor(COLORS.dark)
        .text(truncateText(pItem.nomeExibicao, 22), bx + 8, y + boxH - 22, {
          width: boxW - 16,
          align: 'center',
          lineBreak: false
        });
    }
  }

  // Rodapé da Capa com botões clicáveis para o Site e WhatsApp
  const footerY = pageH - 96;
  doc.save();
  doc.moveTo(margin, footerY).lineTo(pageW - margin, footerY).strokeColor(cardBorder).lineWidth(1).stroke();
  doc.restore();

  const cleanSiteUrl = String(siteBaseUrl || '').trim().replace(/\/+$/, '');
  const waBtnW = 148;
  const siteBtnW = cleanSiteUrl ? 112 : 0;
  const btnGap = cleanSiteUrl ? 8 : 0;
  const totalBtnsW = waBtnW + siteBtnW + btnGap;
  const leftTextW = pageW - margin * 2 - totalBtnsW - 14;

  doc
    .font('Helvetica-Bold')
    .fontSize(10.2)
    .fillColor(primaryText)
    .text('Gostou de algum item? Solicite seu orçamento agora mesmo.', margin, footerY + 15, { width: leftTextW });

  doc
    .font('Helvetica')
    .fontSize(8.4)
    .fillColor(mutedText)
    .text('Valores, personalização e prazos sob consulta comercial.', margin, footerY + 44, { width: leftTextW });

  const btnH = 34;
  const btnY = footerY + 18;
  const waBtnX = pageW - margin - waBtnW;

  if (cleanSiteUrl) {
    const siteBtnX = waBtnX - btnGap - siteBtnW;
    doc.save();
    doc
      .lineWidth(1)
      .roundedRect(siteBtnX, btnY, siteBtnW, btnH, 8)
      .fillAndStroke(isDarkCover ? '#172554' : '#EFF6FF', isDarkCover ? '#3B82F6' : '#93C5FD');
    doc.restore();

    doc
      .font('Helvetica-Bold')
      .fontSize(9.2)
      .fillColor(isDarkCover ? '#93C5FD' : COLORS.primary)
      .text('Ver Site  »', siteBtnX, btnY + 11.5, { width: siteBtnW, align: 'center', lineBreak: false });
    doc.link(siteBtnX, btnY, siteBtnW, btnH, `${cleanSiteUrl}/`);
  }

  // Botão Verde WhatsApp clicável na Capa
  const waCoverUrl = buildWhatsAppGeneralLink(whatsapp, title);

  doc.save();
  doc.roundedRect(waBtnX, btnY, waBtnW, btnH, 8).fill(COLORS.whatsapp);
  doc.restore();

  doc
    .font('Helvetica-Bold')
    .fontSize(9.2)
    .fillColor('#FFFFFF')
    .text('Falar no WhatsApp  »', waBtnX, btnY + 11.5, { width: waBtnW, align: 'center', lineBreak: false });
  doc.link(waBtnX, btnY, waBtnW, btnH, waCoverUrl);

  drawBrandGradientBar(doc, 0, pageH - 6, pageW, 6);
}

function drawPageChrome(doc, { pageNum, totalPages, title, logoBuf, settings, mostrarPreco }) {
  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const margin = 32;

  // Barra gradiente superior fina
  drawBrandGradientBar(doc, 0, 0, pageW, 4);

  // Cabeçalho
  if (logoBuf) {
    doc.image(logoBuf, margin, 14, { fit: [24, 24] });
  }

  doc
    .font('Helvetica-Bold')
    .fontSize(10.5)
    .fillColor(COLORS.dark)
    .text(truncateText(title, 52), margin + 32, 16, { width: 330, lineBreak: false });

  doc
    .font('Helvetica')
    .fontSize(7.8)
    .fillColor(COLORS.muted)
    .text(settings.storeName || 'Catálogo de Brindes', margin + 32, 29, { width: 300, lineBreak: false });

  // Selo à direita
  const pillW = 124;
  const pillX = pageW - margin - pillW;
  doc.save();
  doc.roundedRect(pillX, 17, pillW, 19, 9.5).fill('#EFF6FF');
  doc.restore();
  doc
    .font('Helvetica-Bold')
    .fontSize(7.3)
    .fillColor(COLORS.primary)
    .text(mostrarPreco ? 'VALORES ESTIMADOS' : 'ORÇAMENTO SOB CONSULTA', pillX, 23, { width: pillW, align: 'center' });

  doc.save();
  doc.moveTo(margin, 46).lineTo(pageW - margin, 46).strokeColor(COLORS.border).lineWidth(0.8).stroke();
  doc.restore();

  // Rodapé da página
  const footY = pageH - 34;
  doc.save();
  doc.moveTo(margin, footY).lineTo(pageW - margin, footY).strokeColor(COLORS.border).lineWidth(0.8).stroke();
  doc.restore();

  const leftFoot = [settings.storeName || 'Catálogo de Brindes', settings.businessHours, settings.cityRegion]
    .filter(Boolean)
    .join('  •  ');

  doc
    .font('Helvetica')
    .fontSize(7.5)
    .fillColor(COLORS.muted)
    .text(truncateText(leftFoot, 86), margin, footY + 9, { width: 410, lineBreak: false });

  doc
    .font('Helvetica-Bold')
    .fontSize(7.8)
    .fillColor(COLORS.dark)
    .text(`Página ${pageNum} de ${totalPages}`, pageW - margin - 90, footY + 9, {
      width: 90,
      align: 'right'
    });
}

function drawProductCard(doc, { item, x, y, w, h, compact, asset, logoBuf, options, whatsapp, siteBaseUrl }) {
  const pad = compact ? 8 : 11;
  const productSiteUrl = buildProductSiteLink(siteBaseUrl, item);

  // Card base com borda nítida (fillAndStroke)
  doc.save();
  doc.lineWidth(0.9).roundedRect(x, y, w, h, 10).fillAndStroke('#FFFFFF', COLORS.border);
  doc.restore();

  // Área da foto proporcional (deixa espaço confortável para specs + descrição)
  const imgBoxH = compact ? Math.round(h * 0.37) : Math.round(h * 0.4);
  const imgBoxY = y + pad;
  const imgBoxW = w - pad * 2;

  doc.save();
  doc.roundedRect(x + pad, imgBoxY, imgBoxW, imgBoxH, 7).fill('#F8FAFC');
  doc.restore();

  drawAssetInBox(doc, asset, logoBuf, x + pad + 6, imgBoxY + 5, imgBoxW - 12, imgBoxH - 10);
  if (productSiteUrl) {
    doc.link(x + pad, imgBoxY, imgBoxW, imgBoxH, productSiteUrl);
  }

  // Badges flutuantes no canto superior esquerdo da imagem
  let badgeX = x + pad + 4;
  const badgeY = y + pad + 4;
  if (item.origem === 'proprio') {
    const isVisual = item.categoria === 'Comunicação Visual' || item.area === 'Comunicação Visual';
    const label = isVisual ? 'COM. VISUAL' : 'EXCLUSIVO';
    const bw = isVisual ? 62 : 54;
    doc.save();
    doc.roundedRect(badgeX, badgeY, bw, 14, 7).fill(isVisual ? COLORS.cyan : COLORS.secondary);
    doc.restore();
    doc
      .font('Helvetica-Bold')
      .fontSize(6.3)
      .fillColor(isVisual ? COLORS.dark : '#FFFFFF')
      .text(label, badgeX, badgeY + 4, { width: bw, align: 'center' });
    badgeX += bw + 4;
  }
  if (item.pontaDeEstoque) {
    const bw = 64;
    doc.save();
    doc.roundedRect(badgeX, badgeY, bw, 14, 7).fill(COLORS.lime);
    doc.restore();
    doc
      .font('Helvetica-Bold')
      .fontSize(6.2)
      .fillColor(COLORS.dark)
      .text('PONTA ESTOQUE', badgeX, badgeY + 4, { width: bw, align: 'center' });
  }

  // Conteúdo textual
  let cy = imgBoxY + imgBoxH + (compact ? 6 : 8);

  // Categoria
  doc
    .font('Helvetica-Bold')
    .fontSize(compact ? 6.4 : 7)
    .fillColor(item.origem === 'proprio' ? COLORS.secondary : COLORS.cyan)
    .text(truncateText((item.subcategoria || item.categoria || '').toUpperCase(), compact ? 28 : 42), x + pad, cy, {
      width: imgBoxW,
      lineBreak: false
    });
  cy += compact ? 9 : 10;

  // Nome do produto (até 2 linhas com altura adaptativa)
  const titleFontSize = compact ? 8.3 : 9.6;
  const titleText = truncateText(item.nomeExibicao, compact ? 44 : 64);
  doc.font('Helvetica-Bold').fontSize(titleFontSize);
  const measuredTitleH = Math.min(compact ? 21 : 24, doc.heightOfString(titleText, { width: imgBoxW, lineGap: 1.2 }));
  doc
    .fillColor(COLORS.dark)
    .text(titleText, x + pad, cy, {
      width: imgBoxW,
      height: measuredTitleH + 2,
      ellipsis: true,
      lineGap: 1.2
    });
  cy += measuredTitleH + 4;

  // Linha de Cor Selecionada + SKU (destaque principal do catálogo customizado!)
  const swatchHex = getSwatchHex(item.cor);
  doc.save();
  doc.lineWidth(0.7).circle(x + pad + 4.5, cy + 4.5, 4).fillAndStroke(swatchHex, '#CBD5E1');
  doc.restore();

  const metaLine = `${truncateText(item.corLabel, compact ? 15 : 22)}  •  SKU: ${truncateText(item.sku, 16)}`;
  doc
    .font('Helvetica-Bold')
    .fontSize(compact ? 7 : 7.6)
    .fillColor(COLORS.text)
    .text(metaLine, x + pad + 12, cy + 0.5, {
      width: imgBoxW - 12,
      lineBreak: false
    });
  cy += compact ? 12 : 13;

  // Status de Estoque (opcional)
  if (options.mostrarEstoque) {
    const stockColor = item.emEstoque ? COLORS.whatsapp : '#D97706';
    const stockText = item.emEstoque ? 'Disponível em estoque' : 'Sob consulta / encomenda';
    doc.circle(x + pad + 3.5, cy + 3.8, 2.4).fill(stockColor);
    doc
      .font('Helvetica-Bold')
      .fontSize(compact ? 6.5 : 7.1)
      .fillColor(stockColor)
      .text(stockText, x + pad + 9, cy, { width: imgBoxW - 9, lineBreak: false });
    cy += compact ? 10 : 12;
  }

  // Espaço restante antes do rodapé do card
  const priceFormatted = options.mostrarPreco && item.precoVendaCalculado ? formatBRL(item.precoVendaCalculado) : '';
  const priceRowH = priceFormatted ? (compact ? 12 : 14) : 0;
  const cardFooterH = compact ? 25 : 28;
  const maxBodyY = y + h - cardFooterH - priceRowH - 5;

  // Nota personalizada do admin (se preenchida)
  if (item.nota && cy + 10 <= maxBodyY) {
    doc
      .font('Helvetica-Bold')
      .fontSize(compact ? 6.6 : 7.3)
      .fillColor(COLORS.primary)
      .text(truncateText(`Obs: ${item.nota}`, compact ? 40 : 66), x + pad, cy, {
        width: imgBoxW,
        lineBreak: false
      });
    cy += 11;
  }

  // Especificações / Dimensões
  if (options.mostrarSpecs && item.specsSummary && cy + 10 <= maxBodyY) {
    const specFont = compact ? 6.3 : 7;
    const specTxt = truncateText(item.specsSummary, compact ? 58 : 105);
    doc.font('Helvetica').fontSize(specFont);
    const specH = Math.min(compact ? 17 : 20, maxBodyY - cy, doc.heightOfString(specTxt, { width: imgBoxW }) + 1);
    doc
      .fillColor(COLORS.muted)
      .text(specTxt, x + pad, cy, {
        width: imgBoxW,
        height: specH,
        ellipsis: true
      });
    cy += specH + 3;
  }

  // Descrição curta
  if (options.mostrarDescricao && item.descricao && cy + 10 <= maxBodyY) {
    const availH = maxBodyY - cy;
    if (availH >= 10) {
      doc
        .font('Helvetica')
        .fontSize(compact ? 6.4 : 7.2)
        .fillColor('#475569')
        .text(truncateText(item.descricao, compact ? 75 : 145), x + pad, cy, {
          width: imgBoxW,
          height: availH,
          ellipsis: true,
          lineGap: 1
        });
    }
  }

  // Preço sugerido opcional (SOMENTE quando explicitamente ativado no Admin)
  const footBarY = y + h - cardFooterH;
  if (priceFormatted) {
    doc
      .font('Helvetica-Bold')
      .fontSize(compact ? 7.5 : 8.6)
      .fillColor(COLORS.primary)
      .text(`${priceFormatted} / ${item.unidade || 'un.'}`, x + pad, footBarY - priceRowH, {
        width: imgBoxW,
        lineBreak: false
      });
  }

  // Rodapé do Card: Botão "Ver no Site" ao lado do botão "Orçar WhatsApp"
  doc.save();
  doc.moveTo(x + pad, footBarY).lineTo(x + w - pad, footBarY).strokeColor(COLORS.border).lineWidth(0.7).stroke();
  doc.restore();

  const btnH = compact ? 17 : 19;
  const btnY = footBarY + (compact ? 4 : 4.5);
  const waUrl = buildWhatsAppItemLink(whatsapp, item, productSiteUrl);

  if (productSiteUrl) {
    const btnGap = compact ? 5 : 7;
    const siteBtnW = Math.floor((imgBoxW - btnGap) * (compact ? 0.48 : 0.46));
    const waBtnW = imgBoxW - btnGap - siteBtnW;
    const siteBtnX = x + pad;
    const waBtnX = siteBtnX + siteBtnW + btnGap;

    // Botão 1: Ver Produto no Site
    doc.save();
    doc.lineWidth(0.7).roundedRect(siteBtnX, btnY, siteBtnW, btnH, 4.5).fillAndStroke('#EFF6FF', '#BFDBFE');
    doc.restore();

    doc
      .font('Helvetica-Bold')
      .fontSize(compact ? 6.5 : 7.4)
      .fillColor(COLORS.primary)
      .text(compact ? 'Ver no Site' : 'Ver no Site »', siteBtnX, btnY + (compact ? 5.1 : 5.7), {
        width: siteBtnW,
        align: 'center',
        lineBreak: false
      });
    doc.link(siteBtnX, btnY, siteBtnW, btnH, productSiteUrl);

    // Botão 2: Orçar no WhatsApp
    doc.save();
    doc.lineWidth(0.7).roundedRect(waBtnX, btnY, waBtnW, btnH, 4.5).fillAndStroke('#DCFCE7', '#86EFAC');
    doc.restore();

    doc
      .font('Helvetica-Bold')
      .fontSize(compact ? 6.5 : 7.4)
      .fillColor('#15803D')
      .text(compact ? 'WhatsApp »' : 'Orçar WhatsApp »', waBtnX, btnY + (compact ? 5.1 : 5.7), {
        width: waBtnW,
        align: 'center',
        lineBreak: false
      });
    doc.link(waBtnX, btnY, waBtnW, btnH, waUrl);
  } else {
    const waBtnW = compact ? 84 : 112;
    const waBtnX = x + w - pad - waBtnW;

    doc
      .font('Helvetica-Bold')
      .fontSize(compact ? 7.2 : 8)
      .fillColor(COLORS.dark)
      .text('Sob consulta', x + pad, footBarY + (compact ? 8 : 8.5), { width: imgBoxW - waBtnW - 6, lineBreak: false });

    doc.save();
    doc.lineWidth(0.7).roundedRect(waBtnX, btnY, waBtnW, btnH, 4.5).fillAndStroke('#DCFCE7', '#86EFAC');
    doc.restore();

    doc
      .font('Helvetica-Bold')
      .fontSize(compact ? 6.5 : 7.4)
      .fillColor('#15803D')
      .text(compact ? 'WhatsApp »' : 'Orçar WhatsApp »', waBtnX, btnY + (compact ? 5.1 : 5.7), {
        width: waBtnW,
        align: 'center',
        lineBreak: false
      });
    doc.link(waBtnX, btnY, waBtnW, btnH, waUrl);
  }
}

/**
 * Gera o buffer do PDF de catálogo personalizado pronto para download/visualização.
 */
async function generateCatalogPdf({
  title,
  subtitle,
  clientName,
  filterSummary,
  items,
  options = {},
  settings = {},
  whatsapp = '5519999743599',
  siteBaseUrl = ''
}) {
  const safeTitle = String(title || 'Catálogo Personalizado de Brindes').trim();
  const safeSubtitle = String(subtitle || '').trim();
  const safeClient = String(clientName || '').trim();
  const perPage = [4, 6, 9].includes(Number(options.itensPorPagina)) ? Number(options.itensPorPagina) : 6;
  const incluirCapa = options.incluirCapa !== false;
  const coverStyle = options.estiloCapa === 'light' ? 'light' : 'dark';
  const pdfOpts = {
    mostrarEstoque: options.mostrarEstoque !== false,
    mostrarSpecs: options.mostrarSpecs !== false,
    mostrarDescricao: options.mostrarDescricao !== false,
    mostrarPreco: Boolean(options.mostrarPreco)
  };

  // Normaliza itens para renderização
  const normalizedItems = items.map((it) => {
    const corMain = formatColorName(it.cor || 'Padrão');
    const corSec = it.corSecundaria ? formatColorName(it.corSecundaria) : '';
    const corLabel = corSec && corSec.toLowerCase() !== corMain.toLowerCase() ? `${corMain} (${corSec})` : corMain;

    return {
      codigo: it.codigo,
      sku: it.sku || it.codigo,
      nomeExibicao: formatProductName(it.nome),
      categoria: it.categoria || '',
      subcategoria: it.subcategoria || '',
      area: it.area || '',
      origem: it.origem || 'xbz',
      pontaDeEstoque: Boolean(it.pontaDeEstoque),
      cor: corMain,
      corLabel,
      emEstoque: Boolean(it.emEstoque),
      imagem: it.imagem || '',
      descricao: it.descricao || '',
      nota: String(it.nota || '').trim(),
      unidade: it.especificacoes?.unidade || it.unidade || 'un.',
      precoVendaCalculado: it.precoVendaCalculado || null,
      specsSummary: buildSpecsSummary(it)
    };
  });

  // Carrega logo da empresa (imagens dos produtos são baixadas por página para manter baixa RAM)
  let logoBuf = null;
  if (fs.existsSync(LOGO_PATH)) {
    try {
      logoBuf = fs.readFileSync(LOGO_PATH);
    } catch (_) {}
  }

  // Cria documento A4 (bufferPages: false economiza RAM em catálogos grandes)
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    bufferPages: false,
    info: {
      Title: safeTitle,
      Author: settings.storeName || 'Catálogo de Brindes',
      Subject: safeSubtitle || 'Catálogo Corporativo Personalizado',
      Creator: 'Catálogo de Brindes — Gerador PDF'
    }
  });

  const chunks = [];
  const outputStream = params.outputStream || null;
  const donePromise = outputStream
    ? new Promise((resolve, reject) => {
        outputStream.once('finish', resolve);
        outputStream.once('error', reject);
        doc.once('error', reject);
      })
    : new Promise((resolve, reject) => {
        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
      });

  if (outputStream) {
    doc.pipe(outputStream);
  }

  const gridPages = Math.max(1, Math.ceil(normalizedItems.length / perPage));
  const totalPages = gridPages + (incluirCapa ? 1 : 0);

  if (incluirCapa) {
    const coverImageMap = await prefetchImages(normalizedItems.slice(0, 4).map((i) => i.imagem));
    drawCoverPage(doc, {
      title: safeTitle,
      subtitle: safeSubtitle,
      clientName: safeClient,
      filterSummary,
      items: normalizedItems,
      imageMap: coverImageMap,
      logoBuf,
      settings,
      whatsapp,
      siteBaseUrl,
      coverStyle,
      mostrarPreco: pdfOpts.mostrarPreco
    });
  }

  // Configuração de grade A4 (595.28 x 841.89)
  const cols = perPage === 9 ? 3 : 2;
  const rows = perPage === 4 ? 2 : 3;
  const compact = perPage === 9;
  const marginX = 32;
  const topY = 58;
  const bottomY = doc.page.height - 46;
  const gapX = compact ? 10 : 14;
  const gapY = compact ? 10 : 14;
  const cardW = (doc.page.width - marginX * 2 - gapX * (cols - 1)) / cols;
  const cardH = (bottomY - topY - gapY * (rows - 1)) / rows;

  for (let p = 0; p < gridPages; p++) {
    if (incluirCapa || p > 0) {
      doc.addPage({ size: 'A4', margin: 0 });
    }

    const pageItems = normalizedItems.slice(p * perPage, (p + 1) * perPage);
    const pageImageMap = await prefetchImages(pageItems.map((i) => i.imagem));
    const currentPageNum = p + 1 + (incluirCapa ? 1 : 0);

    drawPageChrome(doc, {
      pageNum: currentPageNum,
      totalPages,
      title: safeTitle,
      logoBuf,
      settings,
      mostrarPreco: pdfOpts.mostrarPreco
    });

    pageItems.forEach((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = marginX + col * (cardW + gapX);
      const cy = topY + row * (cardH + gapY);

      drawProductCard(doc, {
        item,
        x: cx,
        y: cy,
        w: cardW,
        h: cardH,
        compact,
        asset: pageImageMap.get(item.imagem),
        logoBuf,
        options: pdfOpts,
        whatsapp,
        siteBaseUrl
      });
    });
  }

  doc.end();
  return donePromise;
}

module.exports = {
  generateCatalogPdf
};
