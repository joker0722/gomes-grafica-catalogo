'use strict';

(function (global) {
  const App = global.CatalogoApp;
  const MAX_PDF_ITEMS = 1000;
  const PAGE_LIMIT = 18;
  const QUEUE_PAGE_SIZE = 60;

  const QUICK_PRICE_RANGES = [
    { label: 'Todos valores', min: '', max: '' },
    { label: 'Até R$ 5', min: '', max: '5' },
    { label: 'R$ 5 – R$ 15', min: '5', max: '15' },
    { label: 'R$ 15 – R$ 35', min: '15', max: '35' },
    { label: 'R$ 35 – R$ 80', min: '35', max: '80' },
    { label: 'Acima de R$ 80', min: '80', max: '' }
  ];

  const QUICK_COLORS = [
    { label: 'Todas', value: '' },
    { label: 'Preto', value: 'Preto' },
    { label: 'Azul', value: 'Azul' },
    { label: 'Branco', value: 'Branco' },
    { label: 'Vermelho', value: 'Vermelho' },
    { label: 'Verde', value: 'Verde' },
    { label: 'Prata', value: 'Prata' },
    { label: 'Cinza', value: 'Cinza' },
    { label: 'Rosa', value: 'Rosa' },
    { label: 'Laranja', value: 'Laranja' },
    { label: 'Amarelo', value: 'Amarelo' },
    { label: 'Roxo', value: 'Roxo' }
  ];

  const PDF_RECIPES = [
    {
      label: 'Canetas Pretas em Estoque',
      dot: '#0F172A',
      busca: 'caneta',
      categoria: 'Canetas e Escrita',
      cor: 'Preto',
      origem: 'todos',
      somenteEstoque: true,
      titulo: 'Catálogo de Canetas Pretas',
      subtitulo: 'Seleção corporativa pronta entrega disponível em estoque'
    },
    {
      label: 'Garrafas Pretas em Estoque',
      dot: '#0F172A',
      busca: 'garrafa',
      categoria: 'Garrafas e Squeezes',
      cor: 'Preto',
      origem: 'todos',
      somenteEstoque: true,
      titulo: 'Catálogo de Garrafas e Squeezes Pretos',
      subtitulo: 'Opções disponíveis em estoque para personalização'
    },
    {
      label: 'Mochilas Pretas em Estoque',
      dot: '#0F172A',
      busca: 'mochila',
      categoria: 'Mochilas e Bolsas',
      cor: 'Preto',
      origem: 'todos',
      somenteEstoque: true,
      titulo: 'Catálogo de Mochilas e Bolsas Pretas',
      subtitulo: 'Linha executiva e promocional pronta entrega'
    },
    {
      label: 'Comunicação Visual',
      dot: '#00A8E8',
      busca: '',
      categoria: 'Comunicação Visual',
      cor: '',
      origem: 'proprio',
      somenteEstoque: true,
      titulo: 'Catálogo de Comunicação Visual',
      subtitulo: 'Wind banners, banners em lona, adesivos e placas sob medida'
    },
    {
      label: 'Kits Corporativos',
      dot: '#8B2CF5',
      busca: '',
      categoria: 'Kits Corporativos',
      cor: '',
      origem: 'todos',
      somenteEstoque: true,
      titulo: 'Catálogo de Kits Corporativos',
      subtitulo: 'Kits de boas-vindas, onboarding e presentes executivos'
    }
  ];

  const state = {
    initialized: false,
    getSecret: () => '',
    notify: () => {},
    filters: {
      busca: '',
      categoria: '',
      cor: '',
      origem: 'todos',
      precoMin: '',
      precoMax: '',
      ordenar: 'relevancia',
      somenteEstoque: true,
      pontaDeEstoque: false,
      pagina: 1
    },
    lastTotal: 0,
    lastTotalPages: 1,
    currentPageItems: [],
    cardChosenVarIndex: new Map(),
    selectedItems: [], // { key, codigo, sku, cor, corSecundaria, imagem, emEstoque, valorBase, nome, nota, variacoes[] }
    queueDisplayLimit: QUEUE_PAGE_SIZE,
    savedModels: [],
    metaPopulated: false,
    debounceTimer: null,
    priceDebounceTimer: null,
    previewBlobUrl: null,
    previewFilename: 'catalogo-brindes.pdf'
  };

  let els = {};

  function formatBRL(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val)) || Number(val) <= 0) return '';
    return `R$ ${Number(val).toFixed(2).replace('.', ',')}`;
  }

  function getEls() {
    els = {
      presetsStrip: document.getElementById('pdfPresetsStrip'),
      buscaInput: document.getElementById('pdfBuscaInput'),
      categoriaSelect: document.getElementById('pdfCategoriaSelect'),
      corSelect: document.getElementById('pdfCorSelect'),
      origemSelect: document.getElementById('pdfOrigemSelect'),
      precoMinInput: document.getElementById('pdfPrecoMinInput'),
      precoMaxInput: document.getElementById('pdfPrecoMaxInput'),
      clearPriceBtn: document.getElementById('pdfClearPriceBtn'),
      ordenarSelect: document.getElementById('pdfOrdenarSelect'),
      pricePills: document.getElementById('pdfPricePills'),
      colorPills: document.getElementById('pdfColorPills'),
      chkEstoque: document.getElementById('pdfChkEstoque'),
      chkPonta: document.getElementById('pdfChkPonta'),
      resultsSummary: document.getElementById('pdfResultsSummary'),
      btnAddPage: document.getElementById('pdfBtnAddPage'),
      btnAddAll: document.getElementById('pdfBtnAddAll'),
      pickerGrid: document.getElementById('pdfPickerGrid'),
      pickerPagination: document.getElementById('pdfPickerPagination'),
      selectedCounterBadge: document.getElementById('pdfSelectedCounterBadge'),
      pagesEstimate: document.getElementById('pdfPagesEstimate'),
      tituloInput: document.getElementById('pdfTituloInput'),
      subtituloInput: document.getElementById('pdfSubtituloInput'),
      clienteInput: document.getElementById('pdfClienteInput'),
      perPageSelect: document.getElementById('pdfPerPageSelect'),
      coverStyleSelect: document.getElementById('pdfCoverStyleSelect'),
      optEstoque: document.getElementById('pdfOptEstoque'),
      optSpecs: document.getElementById('pdfOptSpecs'),
      optDesc: document.getElementById('pdfOptDesc'),
      optShowPrice: document.getElementById('pdfOptShowPrice'),
      pricingControls: document.getElementById('pdfPricingControls'),
      markupInput: document.getElementById('pdfMarkupInput'),
      btnDownload: document.getElementById('pdfBtnDownload'),
      btnPreview: document.getElementById('pdfBtnPreview'),
      btnSaveModel: document.getElementById('pdfBtnSaveModel'),
      btnClearQueue: document.getElementById('pdfBtnClearQueue'),
      queueList: document.getElementById('pdfQueueList'),
      savedModelsList: document.getElementById('pdfSavedModelsList'),
      previewModal: document.getElementById('pdfPreviewModal'),
      previewFrame: document.getElementById('pdfPreviewFrame'),
      previewTitle: document.getElementById('pdfPreviewTitle'),
      previewDownloadBtn: document.getElementById('pdfPreviewDownloadBtn'),
      previewNewTabBtn: document.getElementById('pdfPreviewNewTabBtn'),
      previewCloseBtn: document.getElementById('pdfPreviewCloseBtn')
    };
  }

  async function adminFetchJson(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      credentials: 'same-origin',
      headers: Object.assign({}, options.headers || {})
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || data.message || `HTTP ${res.status}`);
    }
    return data;
  }

  function renderPresets() {
    if (!els.presetsStrip) return;
    els.presetsStrip.innerHTML = PDF_RECIPES.map(
      (r, idx) => `
      <button type="button" class="pdf-preset-chip" data-recipe-idx="${idx}">
        <span class="pdf-preset-dot" style="background:${r.dot}"></span>
        <span>${App.escapeHtml(r.label)}</span>
      </button>
    `
    ).join('');

    els.presetsStrip.querySelectorAll('[data-recipe-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const recipe = PDF_RECIPES[parseInt(btn.getAttribute('data-recipe-idx'), 10)];
        if (!recipe) return;
        state.filters.busca = recipe.busca || '';
        state.filters.categoria = recipe.categoria;
        state.filters.cor = recipe.cor;
        state.filters.origem = recipe.origem;
        state.filters.precoMin = '';
        state.filters.precoMax = '';
        state.filters.ordenar = 'relevancia';
        state.filters.somenteEstoque = recipe.somenteEstoque;
        state.filters.pontaDeEstoque = false;
        state.filters.pagina = 1;

        els.tituloInput.value = recipe.titulo;
        els.subtituloInput.value = recipe.subtitulo;
        syncFilterControls();
        searchCatalog();
      });
    });
  }

  function renderQuickPricePills() {
    if (!els.pricePills) return;
    const curMin = String(state.filters.precoMin || '').trim();
    const curMax = String(state.filters.precoMax || '').trim();

    els.pricePills.innerHTML = QUICK_PRICE_RANGES.map((r, idx) => {
      const isActive = curMin === r.min && curMax === r.max;
      return `
        <button type="button" class="pdf-color-pill pdf-price-pill ${isActive ? 'active' : ''}" data-quick-price-idx="${idx}">
          <span>${App.escapeHtml(r.label)}</span>
        </button>
      `;
    }).join('');

    els.pricePills.querySelectorAll('[data-quick-price-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const range = QUICK_PRICE_RANGES[parseInt(btn.getAttribute('data-quick-price-idx'), 10)];
        if (!range) return;
        state.filters.precoMin = range.min;
        state.filters.precoMax = range.max;
        state.filters.pagina = 1;
        syncFilterControls();
        searchCatalog();
      });
    });
  }

  function renderQuickColorPills() {
    if (!els.colorPills) return;
    els.colorPills.innerHTML = QUICK_COLORS.map((c) => {
      const isActive = state.filters.cor.toLowerCase() === c.value.toLowerCase();
      const dot = c.value
        ? `<span class="pdf-preset-dot" style="background:${App.getColorSwatchCss(c.value)}"></span>`
        : '';
      return `
        <button type="button" class="pdf-color-pill ${isActive ? 'active' : ''}" data-quick-color="${App.escapeHtml(c.value)}">
          ${dot}
          <span>${App.escapeHtml(c.label)}</span>
        </button>
      `;
    }).join('');

    els.colorPills.querySelectorAll('[data-quick-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filters.cor = btn.getAttribute('data-quick-color') || '';
        state.filters.pagina = 1;
        syncFilterControls();
        searchCatalog();
      });
    });
  }

  function syncFilterControls() {
    if (els.buscaInput) els.buscaInput.value = state.filters.busca;
    if (els.categoriaSelect) els.categoriaSelect.value = state.filters.categoria;
    if (els.corSelect) els.corSelect.value = state.filters.cor;
    if (els.origemSelect) els.origemSelect.value = state.filters.origem;
    if (els.precoMinInput) els.precoMinInput.value = state.filters.precoMin;
    if (els.precoMaxInput) els.precoMaxInput.value = state.filters.precoMax;
    if (els.clearPriceBtn) {
      els.clearPriceBtn.style.display = (state.filters.precoMin || state.filters.precoMax) ? 'inline-flex' : 'none';
    }
    if (els.ordenarSelect) els.ordenarSelect.value = state.filters.ordenar;
    if (els.chkEstoque) els.chkEstoque.checked = state.filters.somenteEstoque;
    if (els.chkPonta) els.chkPonta.checked = state.filters.pontaDeEstoque;
    renderQuickPricePills();
    renderQuickColorPills();
  }

  function populateSelectOptions(categorias, cores) {
    if (state.metaPopulated) return;
    state.metaPopulated = true;

    if (els.categoriaSelect && Array.isArray(categorias)) {
      const opts = ['<option value="">Todas as categorias</option>'];
      for (const c of categorias) {
        opts.push(`<option value="${App.escapeHtml(c.nome)}">${App.escapeHtml(c.nome)} (${c.total})</option>`);
      }
      els.categoriaSelect.innerHTML = opts.join('');
      els.categoriaSelect.value = state.filters.categoria;
    }

    if (els.corSelect && Array.isArray(cores)) {
      const opts = ['<option value="">Todas as cores</option>'];
      for (const c of cores) {
        opts.push(`<option value="${App.escapeHtml(c.nome)}">${App.escapeHtml(c.nome)} (${c.emEstoque} em estoque)</option>`);
      }
      els.corSelect.innerHTML = opts.join('');
      els.corSelect.value = state.filters.cor;
    }
  }

  function buildSearchParams(limitOverride = PAGE_LIMIT, pageOverride = state.filters.pagina) {
    const params = new URLSearchParams({
      pagina: String(pageOverride),
      limite: String(limitOverride),
      origem: state.filters.origem,
      ordenar: state.filters.ordenar || 'relevancia'
    });
    if (state.filters.busca) params.set('busca', state.filters.busca);
    if (state.filters.categoria) params.set('categoria', state.filters.categoria);
    if (state.filters.cor) params.set('cor', state.filters.cor);
    if (state.filters.precoMin) params.set('precoMin', state.filters.precoMin);
    if (state.filters.precoMax) params.set('precoMax', state.filters.precoMax);
    if (state.filters.somenteEstoque) params.set('somenteEstoque', 'true');
    if (state.filters.pontaDeEstoque) params.set('pontaDeEstoque', 'true');
    return params;
  }

  function getAddAllButtonLabel() {
    const bulkCount = Math.min(state.lastTotal, MAX_PDF_ITEMS);
    if (state.lastTotal === 0) return '+ Adicionar Todos (0)';
    if (state.lastTotal > MAX_PDF_ITEMS) {
      return `+ Adicionar Primeiros ${MAX_PDF_ITEMS.toLocaleString('pt-BR')}`;
    }
    const busca = (state.filters.busca || '').trim();
    if (busca) {
      const shortBusca = busca.length > 18 ? `${busca.slice(0, 17)}…` : busca;
      return `+ Adicionar todos de "${shortBusca}" (${bulkCount.toLocaleString('pt-BR')})`;
    }
    if (state.filters.categoria) {
      const shortCat = state.filters.categoria.length > 20 ? `${state.filters.categoria.slice(0, 19)}…` : state.filters.categoria;
      return `+ Adicionar todos de ${shortCat} (${bulkCount.toLocaleString('pt-BR')})`;
    }
    return `+ Adicionar Todos (${bulkCount.toLocaleString('pt-BR')})`;
  }

  async function searchCatalog() {
    if (!els.pickerGrid) return;
    els.pickerGrid.innerHTML = '<div style="grid-column:1/-1; text-align:center; padding:32px; color:var(--text-muted);">Buscando produtos...</div>';

    try {
      const params = buildSearchParams(PAGE_LIMIT, state.filters.pagina);
      const data = await adminFetchJson(`/api/admin/catalog-search?${params.toString()}`);

      populateSelectOptions(data.categorias, data.coresDisponiveis);

      state.lastTotal = data.total || 0;
      state.lastTotalPages = data.totalPaginas || 1;
      state.currentPageItems = Array.isArray(data.itens) ? data.itens : [];
      state.cardChosenVarIndex.clear();

      const startIdx = state.lastTotal === 0 ? 0 : (data.pagina - 1) * data.limite + 1;
      const endIdx = Math.min(state.lastTotal, data.pagina * data.limite);

      const minVal = state.filters.precoMin ? formatBRL(state.filters.precoMin) : '';
      const maxVal = state.filters.precoMax ? formatBRL(state.filters.precoMax) : '';
      let priceLabel = null;
      if (minVal && maxVal) priceLabel = `${minVal} a ${maxVal}`;
      else if (minVal) priceLabel = `A partir de ${minVal}`;
      else if (maxVal) priceLabel = `Até ${maxVal}`;

      const filterBadgeText = [
        state.filters.categoria || null,
        state.filters.cor ? `Cor: ${state.filters.cor}` : null,
        priceLabel,
        state.filters.somenteEstoque ? 'Em estoque' : null
      ]
        .filter(Boolean)
        .join(' • ');

      els.resultsSummary.innerHTML =
        state.lastTotal === 0
          ? 'Nenhum produto encontrado com esses filtros.'
          : `Exibindo <strong>${startIdx}–${endIdx}</strong> de <strong>${state.lastTotal.toLocaleString('pt-BR')}</strong> produtos${filterBadgeText ? ` (${App.escapeHtml(filterBadgeText)})` : ''}`;

      els.btnAddPage.disabled = state.currentPageItems.length === 0;
      els.btnAddAll.disabled = state.lastTotal === 0;
      els.btnAddAll.textContent = getAddAllButtonLabel();

      renderPickerGrid();
      renderPickerPagination(data.pagina, state.lastTotalPages);
    } catch (err) {
      els.pickerGrid.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:24px; color:var(--danger);">Erro ao buscar produtos: ${App.escapeHtml(err.message)}</div>`;
    }
  }

  function getCardVariation(product) {
    const vars = Array.isArray(product.variacoes) && product.variacoes.length > 0 ? product.variacoes : [];
    if (state.cardChosenVarIndex.has(product.codigo)) {
      const idx = state.cardChosenVarIndex.get(product.codigo);
      if (vars[idx]) return vars[idx];
    }
    if (product.variacaoSugerida) {
      const idx = vars.findIndex((v) => v.sku === product.variacaoSugerida.sku);
      if (idx >= 0) {
        state.cardChosenVarIndex.set(product.codigo, idx);
        return vars[idx];
      }
      return product.variacaoSugerida;
    }
    state.cardChosenVarIndex.set(product.codigo, 0);
    return vars[0] || { sku: product.codigo, cor: 'Padrão', corSecundaria: '', imagem: product.imagemPrincipal, emEstoque: product.emEstoque };
  }

  function isVariationSelected(codigo, sku) {
    const key = `${codigo}::${sku}`;
    return state.selectedItems.some((item) => item.key === key);
  }

  function renderPickerGrid() {
    if (state.currentPageItems.length === 0) {
      els.pickerGrid.innerHTML = `
        <div style="grid-column:1/-1; text-align:center; padding:34px 16px; color:var(--text-muted); border:1px dashed var(--border); border-radius:12px;">
          <strong>Nenhum item encontrado</strong><br>
          Tente alterar a cor, a categoria ou desmarcar "Somente com estoque".
        </div>
      `;
      return;
    }

    els.pickerGrid.innerHTML = state.currentPageItems
      .map((product) => {
        const chosen = getCardVariation(product);
        const chosenIdx = state.cardChosenVarIndex.get(product.codigo) || 0;
        const selected = isVariationSelected(product.codigo, chosen.sku);
        const imgUrl = App.resolveImageUrl(chosen.imagem || product.imagemPrincipal);
        const displayName = App.formatProductName(product.nome);
        const vars = Array.isArray(product.variacoes) ? product.variacoes : [];
        const chosenPrice = chosen.valorBase ?? product.valorBase ?? null;
        const priceFmt = formatBRL(chosenPrice);
        const distinctPrices = new Set(vars.map((v) => v.valorBase).filter((n) => n !== null && n !== undefined));
        const showPerVarPrice = distinctPrices.size > 1;

        const varOptionsHtml = vars
          .map((v, idx) => {
            const label = App.formatColorLabel(v.cor, v.corSecundaria);
            const stockTag = v.emEstoque ? '✓ Estoque' : 'Sob consulta';
            const vPriceTag = showPerVarPrice && formatBRL(v.valorBase) ? ` • ${formatBRL(v.valorBase)}` : '';
            return `<option value="${idx}" ${idx === chosenIdx ? 'selected' : ''}>${App.escapeHtml(label)} (${stockTag}${App.escapeHtml(vPriceTag)})</option>`;
          })
          .join('');

        return `
        <div class="pdf-pick-card ${selected ? 'is-selected' : ''}" data-pick-card="${App.escapeHtml(product.codigo)}">
          <div class="pdf-pick-media">
            ${priceFmt ? `<span class="pdf-pick-price-tag" title="Valor interno (não aparece no PDF)">${App.escapeHtml(priceFmt)}</span>` : ''}
            <span class="pdf-pick-stock-tag ${chosen.emEstoque ? '' : 'out'}">${chosen.emEstoque ? 'Em estoque' : 'Sob consulta'}</span>
            <img src="${App.escapeHtml(imgUrl)}" alt="${App.escapeHtml(displayName)}" loading="lazy" decoding="async">
          </div>
          <div class="pdf-pick-body">
            <h4 class="pdf-pick-title" title="${App.escapeHtml(displayName)}">${App.escapeHtml(displayName)}</h4>
            <div class="pdf-pick-meta-line">
              <span class="pdf-pick-sku">SKU: <strong>${App.escapeHtml(chosen.sku || product.codigo)}</strong></span>
              <span class="pdf-pick-inline-price ${priceFmt ? '' : 'empty'}" title="Valor interno (visível apenas no Admin)">
                ${priceFmt ? App.escapeHtml(priceFmt) : 'Sem valor'}
              </span>
            </div>
            <select class="pdf-pick-select" data-pick-var-select="${App.escapeHtml(product.codigo)}" aria-label="Escolher cor para o PDF">
              ${varOptionsHtml}
            </select>
            <button
              type="button"
              class="btn ${selected ? 'btn-whatsapp' : 'btn-primary'} pdf-pick-btn"
              data-pick-toggle="${App.escapeHtml(product.codigo)}"
            >
              ${selected ? '&#10003; No Catálogo' : '+ Adicionar ao PDF'}
            </button>
          </div>
        </div>
      `;
      })
      .join('');

    els.pickerGrid.querySelectorAll('[data-pick-var-select]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const codigo = sel.getAttribute('data-pick-var-select');
        state.cardChosenVarIndex.set(codigo, parseInt(sel.value, 10) || 0);
        renderPickerGrid();
      });
    });

    els.pickerGrid.querySelectorAll('[data-pick-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const codigo = btn.getAttribute('data-pick-toggle');
        const product = state.currentPageItems.find((p) => p.codigo === codigo);
        if (!product) return;
        const chosen = getCardVariation(product);
        toggleItemInQueue(product, chosen);
      });
    });
  }

  function renderPickerPagination(currentPage, totalPages) {
    if (!els.pickerPagination) return;
    if (totalPages <= 1) {
      els.pickerPagination.innerHTML = '';
      return;
    }

    els.pickerPagination.innerHTML = `
      <button type="button" class="page-btn" data-pdf-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>&larr; Anterior</button>
      <span style="font-size:0.84rem; font-weight:700; color:var(--text-muted); padding:0 10px;">Página ${currentPage} de ${totalPages}</span>
      <button type="button" class="page-btn" data-pdf-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>Próxima &rarr;</button>
    `;

    els.pickerPagination.querySelectorAll('[data-pdf-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = parseInt(btn.getAttribute('data-pdf-page'), 10);
        if (next >= 1 && next <= totalPages && next !== state.filters.pagina) {
          state.filters.pagina = next;
          searchCatalog();
        }
      });
    });
  }

  function addItemToQueue(product, variation, silent = false, existingKeySet = null) {
    const sku = variation?.sku || product.codigo;
    const key = `${product.codigo}::${sku}`;
    if (existingKeySet) {
      if (existingKeySet.has(key)) return false;
    } else if (state.selectedItems.some((i) => i.key === key)) {
      return false;
    }
    if (state.selectedItems.length >= MAX_PDF_ITEMS) {
      if (!silent) state.notify(`Limite máximo de ${MAX_PDF_ITEMS} produtos por catálogo PDF atingido.`, 'error');
      return false;
    }

    const valorBase = variation?.valorBase ?? product.valorBase ?? null;

    state.selectedItems.push({
      key,
      codigo: product.codigo,
      sku,
      cor: variation?.cor || 'Padrão',
      corSecundaria: variation?.corSecundaria || '',
      imagem: variation?.imagem || product.imagemPrincipal || '',
      emEstoque: variation ? Boolean(variation.emEstoque) : Boolean(product.emEstoque),
      valorBase,
      nome: App.formatProductName(product.nome),
      nota: '',
      variacoes: Array.isArray(product.variacoes) ? product.variacoes : []
    });
    if (existingKeySet) existingKeySet.add(key);
    return true;
  }

  function toggleItemInQueue(product, variation) {
    const sku = variation?.sku || product.codigo;
    const key = `${product.codigo}::${sku}`;
    const idx = state.selectedItems.findIndex((i) => i.key === key);

    if (idx >= 0) {
      state.selectedItems.splice(idx, 1);
    } else {
      addItemToQueue(product, variation, false);
    }

    renderPickerGrid();
    renderQueue();
  }

  function updatePdfEstimates() {
    const count = state.selectedItems.length;
    if (els.selectedCounterBadge) {
      els.selectedCounterBadge.textContent = `${count} / ${MAX_PDF_ITEMS}`;
    }

    const perPage = parseInt(els.perPageSelect?.value || '6', 10) || 6;
    const hasCover = els.coverStyleSelect?.value !== 'none';
    const gridPages = count === 0 ? 0 : Math.ceil(count / perPage);
    const totalPages = count === 0 ? 0 : gridPages + (hasCover ? 1 : 0);

    if (els.pagesEstimate) {
      els.pagesEstimate.textContent =
        count === 0 ? 'Nenhum item selecionado' : `${totalPages} ${totalPages === 1 ? 'página' : 'páginas'} estimadas`;
    }

    const disabled = count === 0;
    if (els.btnDownload) els.btnDownload.disabled = disabled;
    if (els.btnPreview) els.btnPreview.disabled = disabled;
    if (els.btnSaveModel) els.btnSaveModel.disabled = disabled;
  }

  function renderQueue() {
    updatePdfEstimates();
    if (!els.queueList) return;

    if (state.selectedItems.length === 0) {
      els.queueList.innerHTML = `
        <div style="text-align:center; padding:28px 14px; color:var(--text-muted); border:1px dashed var(--border); border-radius:10px; font-size:0.84rem;">
          <strong>Seu catálogo PDF está vazio</strong><br>
          Filtre por categoria, cor e estoque ao lado e clique em <em>+ Adicionar ao PDF</em> (ou use os botões em lote).
        </div>
      `;
      return;
    }

    const visibleItems = state.selectedItems.slice(0, state.queueDisplayLimit);
    const remainingHidden = Math.max(0, state.selectedItems.length - visibleItems.length);

    els.queueList.innerHTML =
      visibleItems
        .map((item, idx) => {
          const varOpts =
            item.variacoes && item.variacoes.length > 0
              ? item.variacoes
                  .map((v, vIdx) => {
                    const lbl = App.formatColorLabel(v.cor, v.corSecundaria);
                    const isCur = v.sku === item.sku;
                    return `<option value="${vIdx}" ${isCur ? 'selected' : ''}>${App.escapeHtml(lbl)}${v.emEstoque ? '' : ' (Sob cons.)'}</option>`;
                  })
                  .join('')
              : `<option value="0" selected>${App.escapeHtml(App.formatColorLabel(item.cor, item.corSecundaria))}</option>`;
          const priceStr = formatBRL(item.valorBase);

          return `
        <div class="pdf-queue-item" data-q-idx="${idx}">
          <img class="pdf-queue-thumb" src="${App.escapeHtml(App.resolveImageUrl(item.imagem))}" alt="" loading="lazy" decoding="async">
          <div class="pdf-queue-info">
            <div class="pdf-queue-title" title="${App.escapeHtml(item.nome)}">${idx + 1}. ${App.escapeHtml(item.nome)}</div>
            <div class="pdf-queue-controls">
              <select class="pdf-queue-color-sel" data-q-color="${idx}" title="Trocar cor no PDF">
                ${varOpts}
              </select>
              <span style="font-size:0.7rem; color:var(--text-muted);">${App.escapeHtml(item.sku)}</span>
              ${priceStr ? `<span class="pdf-queue-price-pill" title="Valor interno (não aparece no PDF)">${App.escapeHtml(priceStr)}</span>` : ''}
            </div>
            <div style="display:flex; gap:6px;">
              <input type="text" class="pdf-queue-note" data-q-note="${idx}" placeholder="Nota opcional (ex.: Gravação a laser)" value="${App.escapeHtml(item.nota || '')}">
              ${els.optShowPrice?.checked ? `<input type="text" class="pdf-queue-note" style="max-width:92px;" data-q-price="${idx}" placeholder="R$ manual" value="${App.escapeHtml(item.precoManual || '')}" title="Preço unitário manual (opcional — vazio usa margem XBZ)">` : ''}
            </div>
          </div>
          <div class="pdf-queue-actions">
            <button type="button" class="pdf-mini-icon-btn" data-q-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="Mover para cima">&uarr;</button>
            <button type="button" class="pdf-mini-icon-btn" data-q-down="${idx}" ${idx === state.selectedItems.length - 1 ? 'disabled' : ''} title="Mover para baixo">&darr;</button>
            <button type="button" class="pdf-mini-icon-btn danger" data-q-remove="${idx}" title="Remover">&times;</button>
          </div>
        </div>
      `;
        })
        .join('') +
      (remainingHidden > 0
        ? `<div class="pdf-queue-more-box">
             <span>Mostrando ${visibleItems.length} de ${state.selectedItems.length} itens selecionados (todos irão para o PDF).</span>
             <div style="display:flex; gap:6px; justify-content:center; margin-top:6px;">
               <button type="button" class="btn btn-outline btn-sm" id="pdfQueueShowMoreBtn">Ver +${Math.min(QUEUE_PAGE_SIZE, remainingHidden)}</button>
               <button type="button" class="btn btn-ghost btn-sm" id="pdfQueueShowAllBtn">Mostrar todos (${state.selectedItems.length})</button>
             </div>
           </div>`
        : '');

    document.getElementById('pdfQueueShowMoreBtn')?.addEventListener('click', () => {
      state.queueDisplayLimit += QUEUE_PAGE_SIZE;
      renderQueue();
    });
    document.getElementById('pdfQueueShowAllBtn')?.addEventListener('click', () => {
      state.queueDisplayLimit = state.selectedItems.length;
      renderQueue();
    });

    els.queueList.querySelectorAll('[data-q-color]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const idx = parseInt(sel.getAttribute('data-q-color'), 10);
        const item = state.selectedItems[idx];
        if (!item || !item.variacoes) return;
        const nextVar = item.variacoes[parseInt(sel.value, 10)];
        if (!nextVar) return;
        item.sku = nextVar.sku;
        item.key = `${item.codigo}::${nextVar.sku}`;
        item.cor = nextVar.cor;
        item.corSecundaria = nextVar.corSecundaria || '';
        item.imagem = nextVar.imagem || item.imagem;
        item.emEstoque = Boolean(nextVar.emEstoque);
        if (nextVar.valorBase !== undefined) item.valorBase = nextVar.valorBase;
        renderQueue();
        renderPickerGrid();
      });
    });

    els.queueList.querySelectorAll('[data-q-note]').forEach((input) => {
      input.addEventListener('input', () => {
        const idx = parseInt(input.getAttribute('data-q-note'), 10);
        if (state.selectedItems[idx]) state.selectedItems[idx].nota = input.value;
      });
    });

    els.queueList.querySelectorAll('[data-q-price]').forEach((input) => {
      input.addEventListener('input', () => {
        const idx = parseInt(input.getAttribute('data-q-price'), 10);
        if (state.selectedItems[idx]) state.selectedItems[idx].precoManual = input.value;
      });
    });

    els.queueList.querySelectorAll('[data-q-up]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-q-up'), 10);
        if (idx <= 0) return;
        const tmp = state.selectedItems[idx - 1];
        state.selectedItems[idx - 1] = state.selectedItems[idx];
        state.selectedItems[idx] = tmp;
        renderQueue();
      });
    });

    els.queueList.querySelectorAll('[data-q-down]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-q-down'), 10);
        if (idx >= state.selectedItems.length - 1) return;
        const tmp = state.selectedItems[idx + 1];
        state.selectedItems[idx + 1] = state.selectedItems[idx];
        state.selectedItems[idx] = tmp;
        renderQueue();
      });
    });

    els.queueList.querySelectorAll('[data-q-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-q-remove'), 10);
        state.selectedItems.splice(idx, 1);
        renderQueue();
        renderPickerGrid();
      });
    });
  }

  function buildPdfPayload() {
    const coverVal = els.coverStyleSelect?.value || 'dark';
    const colorsUsed = [...new Set(state.selectedItems.map((i) => App.formatColorName(i.cor)))];
    const allInStock = state.selectedItems.every((i) => i.emEstoque);
    const resumoParts = [];
    if (colorsUsed.length === 1) resumoParts.push(`Cor: ${colorsUsed[0]}`);
    else if (colorsUsed.length > 1) resumoParts.push(`${colorsUsed.length} cores`);
    if (allInStock) resumoParts.push('Em estoque');

    return {
      titulo: (els.tituloInput?.value || '').trim() || 'Catálogo Personalizado de Brindes',
      subtitulo: (els.subtituloInput?.value || '').trim(),
      cliente: (els.clienteInput?.value || '').trim(),
      resumoFiltro: resumoParts.join(' • '),
      opcoes: {
        itensPorPagina: parseInt(els.perPageSelect?.value || '6', 10) || 6,
        incluirCapa: coverVal !== 'none',
        estiloCapa: coverVal === 'light' ? 'light' : 'dark',
        mostrarEstoque: Boolean(els.optEstoque?.checked),
        mostrarSpecs: Boolean(els.optSpecs?.checked),
        mostrarDescricao: Boolean(els.optDesc?.checked),
        mostrarPreco: Boolean(els.optShowPrice?.checked),
        markupPercent: parseFloat(els.markupInput?.value || '0') || 0
      },
      itens: state.selectedItems.map((i) => ({
        codigo: i.codigo,
        sku: i.sku,
        cor: i.cor,
        nota: i.nota || '',
        precoManual: i.precoManual || ''
      }))
    };
  }

  async function requestPdfBlob(payload) {
    const res = await fetch('/api/admin/pdf-catalogo', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }

    const disp = res.headers.get('content-disposition') || '';
    const match = disp.match(/filename="([^"]+)"/i);
    const filename = match ? match[1] : 'catalogo-brindes.pdf';
    const blob = await res.blob();
    return { blob, filename };
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function closePreviewModal() {
    if (els.previewModal) els.previewModal.classList.remove('open');
    if (els.previewFrame) els.previewFrame.src = 'about:blank';
    if (state.previewBlobUrl) {
      URL.revokeObjectURL(state.previewBlobUrl);
      state.previewBlobUrl = null;
    }
    document.body.style.overflow = '';
  }

  async function handleGeneratePdf(mode = 'download') {
    if (state.selectedItems.length === 0) return;

    const targetBtn = mode === 'preview' ? els.btnPreview : els.btnDownload;
    const origText = targetBtn.textContent;
    els.btnDownload.disabled = true;
    els.btnPreview.disabled = true;
    targetBtn.textContent = 'Gerando PDF...';
    state.notify(
      state.selectedItems.length > 60
        ? `Montando catálogo em PDF com ${state.selectedItems.length} produtos — aguarde alguns instantes...`
        : 'Montando catálogo em PDF com as fotos e cores escolhidas...',
      'info'
    );

    try {
      const payload = buildPdfPayload();
      const { blob, filename } = await requestPdfBlob(payload);

      if (mode === 'download') {
        triggerBlobDownload(blob, filename);
        state.notify(`Catálogo "${filename}" baixado com sucesso!`, 'success');
      } else {
        if (state.previewBlobUrl) URL.revokeObjectURL(state.previewBlobUrl);
        state.previewBlobUrl = URL.createObjectURL(blob);
        state.previewFilename = filename;
        els.previewTitle.textContent = `Pré-visualização — ${payload.titulo}`;
        els.previewFrame.src = state.previewBlobUrl;
        els.previewDownloadBtn.href = state.previewBlobUrl;
        els.previewDownloadBtn.download = filename;
        els.previewNewTabBtn.href = state.previewBlobUrl;
        els.previewModal.classList.add('open');
        document.body.style.overflow = 'hidden';
        state.notify('Pré-visualização do PDF pronta!', 'success');
      }
    } catch (err) {
      state.notify(`Erro ao gerar PDF: ${err.message}`, 'error');
    } finally {
      targetBtn.textContent = origText;
      updatePdfEstimates();
    }
  }

  async function loadSavedModels() {
    try {
      const data = await adminFetchJson('/api/admin/pdf-modelos');
      state.savedModels = Array.isArray(data.itens) ? data.itens : [];
      renderSavedModels();
    } catch (_) {}
  }

  function renderSavedModels() {
    if (!els.savedModelsList) return;
    if (state.savedModels.length === 0) {
      els.savedModelsList.innerHTML = '<div style="font-size:0.82rem; color:var(--text-muted);">Nenhum modelo salvo ainda. Monte uma seleção e clique em "Salvar Modelo" para reutilizar depois.</div>';
      return;
    }

    els.savedModelsList.innerHTML = state.savedModels
      .map(
        (m) => `
      <div class="pdf-saved-item">
        <div style="min-width:0;">
          <div style="font-size:0.84rem; font-weight:700; color:var(--text-strong); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${App.escapeHtml(m.titulo)}</div>
          <div style="font-size:0.74rem; color:var(--text-muted);">${(m.itens || []).length} itens${m.cliente ? ` • ${App.escapeHtml(m.cliente)}` : ''}</div>
        </div>
        <div style="display:flex; gap:6px; flex-shrink:0;">
          <button type="button" class="btn btn-outline btn-sm" data-load-model="${App.escapeHtml(m.id)}">Carregar</button>
          <button type="button" class="btn btn-danger-outline btn-sm" data-del-model="${App.escapeHtml(m.id)}">&times;</button>
        </div>
      </div>
    `
      )
      .join('');

    els.savedModelsList.querySelectorAll('[data-load-model]').forEach((btn) => {
      btn.addEventListener('click', () => loadModelIntoBuilder(btn.getAttribute('data-load-model')));
    });

    els.savedModelsList.querySelectorAll('[data-del-model]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-del-model');
        if (!window.confirm('Deseja excluir este modelo de catálogo salvo?')) return;
        try {
          await adminFetchJson(`/api/admin/pdf-modelos/${encodeURIComponent(id)}`, { method: 'DELETE' });
          state.notify('Modelo removido.', 'success');
          await loadSavedModels();
        } catch (err) {
          state.notify(`Erro ao remover modelo: ${err.message}`, 'error');
        }
      });
    });
  }

  async function loadModelIntoBuilder(modelId) {
    const model = state.savedModels.find((m) => m.id === modelId);
    if (!model) return;

    els.tituloInput.value = model.titulo || '';
    els.subtituloInput.value = model.subtitulo || '';
    els.clienteInput.value = model.cliente || '';

    const op = model.opcoes || {};
    if (op.itensPorPagina) els.perPageSelect.value = String(op.itensPorPagina);
    els.coverStyleSelect.value = op.incluirCapa === false ? 'none' : op.estiloCapa === 'light' ? 'light' : 'dark';
    els.optEstoque.checked = op.mostrarEstoque !== false;
    els.optSpecs.checked = op.mostrarSpecs !== false;
    els.optDesc.checked = op.mostrarDescricao !== false;

    state.notify('Carregando produtos e estoque atualizado do modelo...', 'info');
    state.selectedItems = [];

    for (const savedItem of model.itens || []) {
      try {
        const res = await fetch(`/api/produtos/${encodeURIComponent(savedItem.codigo)}`);
        if (!res.ok) continue;
        const data = await res.json();
        const product = data.produto;
        if (!product) continue;

        const chosen =
          (product.variacoes || []).find((v) => v.sku.toLowerCase() === String(savedItem.sku || '').toLowerCase()) ||
          (product.variacoes || []).find((v) => v.cor.toLowerCase() === String(savedItem.cor || '').toLowerCase()) ||
          product.variacoes?.[0];

        if (addItemToQueue(product, chosen, true)) {
          state.selectedItems[state.selectedItems.length - 1].nota = savedItem.nota || '';
        }
      } catch (_) {}
    }

    renderQueue();
    renderPickerGrid();
    state.notify(`Modelo "${model.titulo}" carregado com ${state.selectedItems.length} itens!`, 'success');
  }

  function bindEvents() {
    els.buscaInput?.addEventListener('input', () => {
      clearTimeout(state.debounceTimer);
      state.debounceTimer = setTimeout(() => {
        state.filters.busca = els.buscaInput.value.trim();
        state.filters.pagina = 1;
        searchCatalog();
      }, 280);
    });

    els.categoriaSelect?.addEventListener('change', () => {
      state.filters.categoria = els.categoriaSelect.value;
      state.filters.pagina = 1;
      searchCatalog();
    });

    els.corSelect?.addEventListener('change', () => {
      state.filters.cor = els.corSelect.value;
      state.filters.pagina = 1;
      renderQuickColorPills();
      searchCatalog();
    });

    els.origemSelect?.addEventListener('change', () => {
      state.filters.origem = els.origemSelect.value;
      state.filters.pagina = 1;
      searchCatalog();
    });

    const handlePriceInput = () => {
      clearTimeout(state.priceDebounceTimer);
      state.priceDebounceTimer = setTimeout(() => {
        state.filters.precoMin = (els.precoMinInput?.value || '').trim();
        state.filters.precoMax = (els.precoMaxInput?.value || '').trim();
        state.filters.pagina = 1;
        if (els.clearPriceBtn) {
          els.clearPriceBtn.style.display = (state.filters.precoMin || state.filters.precoMax) ? 'inline-flex' : 'none';
        }
        renderQuickPricePills();
        searchCatalog();
      }, 300);
    };

    els.precoMinInput?.addEventListener('input', handlePriceInput);
    els.precoMaxInput?.addEventListener('input', handlePriceInput);

    els.clearPriceBtn?.addEventListener('click', () => {
      state.filters.precoMin = '';
      state.filters.precoMax = '';
      state.filters.pagina = 1;
      syncFilterControls();
      searchCatalog();
    });

    els.ordenarSelect?.addEventListener('change', () => {
      state.filters.ordenar = els.ordenarSelect.value || 'relevancia';
      state.filters.pagina = 1;
      searchCatalog();
    });

    els.chkEstoque?.addEventListener('change', () => {
      state.filters.somenteEstoque = els.chkEstoque.checked;
      state.filters.pagina = 1;
      searchCatalog();
    });

    els.chkPonta?.addEventListener('change', () => {
      state.filters.pontaDeEstoque = els.chkPonta.checked;
      state.filters.pagina = 1;
      searchCatalog();
    });

    els.btnAddPage?.addEventListener('click', () => {
      const existingKeys = new Set(state.selectedItems.map((i) => i.key));
      let added = 0;
      for (const product of state.currentPageItems) {
        const chosen = getCardVariation(product);
        if (addItemToQueue(product, chosen, true, existingKeys)) added++;
      }
      renderPickerGrid();
      renderQueue();
      state.notify(
        added > 0
          ? `${added} ${added === 1 ? 'produto adicionado' : 'produtos adicionados'} ao catálogo PDF!`
          : 'Todos os produtos desta página já estão no catálogo (ou limite atingido).',
        added > 0 ? 'success' : 'info'
      );
    });

    els.btnAddAll?.addEventListener('click', async () => {
      const remaining = MAX_PDF_ITEMS - state.selectedItems.length;
      if (remaining <= 0) {
        state.notify(`Limite máximo de ${MAX_PDF_ITEMS} produtos já atingido.`, 'error');
        return;
      }

      const toFetch = Math.min(state.lastTotal, MAX_PDF_ITEMS);
      els.btnAddAll.disabled = true;
      els.btnAddAll.textContent = `Adicionando ${toFetch.toLocaleString('pt-BR')}...`;

      try {
        const params = buildSearchParams(toFetch, 1);
        const data = await adminFetchJson(`/api/admin/catalog-search?${params.toString()}`);
        const existingKeys = new Set(state.selectedItems.map((i) => i.key));
        let added = 0;
        for (const product of data.itens || []) {
          if (state.selectedItems.length >= MAX_PDF_ITEMS) break;
          const chosen = product.variacaoSugerida || product.variacoes?.[0];
          if (addItemToQueue(product, chosen, true, existingKeys)) added++;
        }
        state.queueDisplayLimit = QUEUE_PAGE_SIZE;
        renderPickerGrid();
        renderQueue();
        state.notify(
          added > 0
            ? `${added.toLocaleString('pt-BR')} ${added === 1 ? 'produto adicionado' : 'produtos adicionados'} ao catálogo PDF em 1 clique!`
            : 'Todos os produtos deste filtro já estão no catálogo PDF.',
          added > 0 ? 'success' : 'info'
        );
      } catch (err) {
        state.notify(`Erro ao adicionar em lote: ${err.message}`, 'error');
      } finally {
        els.btnAddAll.disabled = state.lastTotal === 0;
        els.btnAddAll.textContent = getAddAllButtonLabel();
      }
    });

    els.perPageSelect?.addEventListener('change', updatePdfEstimates);
    els.coverStyleSelect?.addEventListener('change', updatePdfEstimates);
    els.optShowPrice?.addEventListener('change', () => {
      if (els.pricingControls) {
        els.pricingControls.style.display = els.optShowPrice.checked ? 'flex' : 'none';
      }
      renderQueue();
    });

    els.btnClearQueue?.addEventListener('click', () => {
      if (state.selectedItems.length === 0) return;
      if (!window.confirm('Remover todos os produtos selecionados do catálogo PDF?')) return;
      state.selectedItems = [];
      state.queueDisplayLimit = QUEUE_PAGE_SIZE;
      renderQueue();
      renderPickerGrid();
    });

    els.btnDownload?.addEventListener('click', () => handleGeneratePdf('download'));
    els.btnPreview?.addEventListener('click', () => handleGeneratePdf('preview'));

    els.btnSaveModel?.addEventListener('click', async () => {
      const payload = buildPdfPayload();
      if (!payload.titulo) {
        state.notify('Informe um título para salvar o modelo.', 'error');
        return;
      }
      try {
        await adminFetchJson('/api/admin/pdf-modelos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        state.notify(`Modelo "${payload.titulo}" salvo com sucesso!`, 'success');
        await loadSavedModels();
      } catch (err) {
        state.notify(`Erro ao salvar modelo: ${err.message}`, 'error');
      }
    });

    els.previewCloseBtn?.addEventListener('click', closePreviewModal);
    els.previewModal?.addEventListener('click', (e) => {
      if (e.target === els.previewModal) closePreviewModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && els.previewModal?.classList.contains('open')) {
        closePreviewModal();
      }
    });
  }

  function init({ getSecret, notify }) {
    state.getSecret = getSecret;
    state.notify = notify;

    if (!state.initialized) {
      state.initialized = true;
      getEls();
      renderPresets();
      syncFilterControls();
      renderQueue();
      bindEvents();
    }

    searchCatalog();
    loadSavedModels();
  }

  global.AdminPdfBuilder = {
    init,
    refresh: () => {
      if (state.initialized) {
        state.metaPopulated = false;
        searchCatalog();
        loadSavedModels();
      }
    }
  };
})(window);
