'use strict';

(function () {
  const App = window.CatalogoApp;

  let currentProduct = null;
  let selectedVarIndex = 0;

  const els = {
    categoryNavList: document.getElementById('categoryNavList'),
    breadcrumbNav: document.getElementById('breadcrumbNav'),
    productDetailRoot: document.getElementById('productDetailRoot'),
    specsSection: document.getElementById('specsSection'),
    specsTableBody: document.getElementById('specsTableBody'),
    relatedSection: document.getElementById('relatedSection'),
    relatedCategoryLink: document.getElementById('relatedCategoryLink'),
    relatedGrid: document.getElementById('relatedGrid'),
    detailSearchForm: document.getElementById('detailSearchForm'),
    detailSearchInput: document.getElementById('detailSearchInput'),
    detailSearchClearBtn: document.getElementById('detailSearchClearBtn'),
    lightboxModal: document.getElementById('lightboxModal'),
    lightboxImg: document.getElementById('lightboxImg'),
    lightboxCloseBtn: document.getElementById('lightboxCloseBtn'),
    mobileStickyCta: document.getElementById('mobileStickyCta'),
    mobileStickyBagBtn: document.getElementById('mobileStickyBagBtn'),
    mobileStickyWaBtn: document.getElementById('mobileStickyWaBtn'),
    footerYear: document.getElementById('footerYear')
  };
  let lastLightboxFocusEl = null;

  function getActiveVariation() {
    if (!currentProduct) return null;
    const vars = Array.isArray(currentProduct.variacoes) ? currentProduct.variacoes : [];
    return vars[selectedVarIndex] || vars[0] || {
      sku: currentProduct.codigo,
      cor: 'Padrão',
      corSecundaria: '',
      imagem: currentProduct.imagemPrincipal,
      emEstoque: currentProduct.emEstoque,
      reposicao: null
    };
  }

  function getQtyConfig(produto) {
    const specs = produto.especificacoes || {};
    const unit = specs.unidade || 'un.';
    const min = specs.qtdMinima || 50;

    if (min <= 5) {
      return { defaultQty: min, unit, presets: [1, 2, 5, 10] };
    }
    if (min <= 25) {
      return { defaultQty: min, unit, presets: [min, 25, 50, 100] };
    }
    if (min >= 250) {
      return { defaultQty: min, unit, presets: [min, min * 2, min * 4, min * 10] };
    }
    return { defaultQty: min, unit, presets: [50, 100, 250, 500] };
  }

  function setBreadcrumb(parts) {
    if (!els.breadcrumbNav) return;
    const frag = document.createDocumentFragment();
    parts.forEach((part, idx) => {
      if (idx > 0) {
        const sep = document.createElement('span');
        sep.textContent = '\u203A';
        frag.appendChild(sep);
      }
      if (part.href) {
        const a = document.createElement('a');
        a.href = part.href;
        a.textContent = String(part.label || '');
        frag.appendChild(a);
      } else {
        const span = document.createElement('span');
        if (part.current) span.className = 'current';
        span.textContent = String(part.label || '');
        frag.appendChild(span);
      }
    });
    els.breadcrumbNav.replaceChildren(frag);
  }

  function renderNotFound(message) {
    setBreadcrumb([
      { label: 'Início', href: '/' },
      { label: 'Produto não encontrado', current: true }
    ]);
    els.productDetailRoot.innerHTML = `
      <div class="empty-state">
        <h3>${App.escapeHtml(message || 'Produto não encontrado')}</h3>
        <p>O item procurado pode ter sido removido ou o código informado está incorreto.</p>
        <a href="/" class="btn btn-primary">Voltar para o Catálogo</a>
      </div>
    `;
    els.specsSection.style.display = 'none';
    els.relatedSection.style.display = 'none';
  }

  function renderProductPage(produto, relacionados) {
    currentProduct = produto;
    const displayName = App.formatProductName(produto.nome);
    const qtyCfg = getQtyConfig(produto);
    const vars = Array.isArray(produto.variacoes) && produto.variacoes.length > 0
      ? produto.variacoes
      : [{
          sku: produto.codigo,
          cor: 'Padrão',
          corSecundaria: '',
          imagem: produto.imagemPrincipal,
          emEstoque: produto.emEstoque,
          reposicao: null
        }];

    document.title = `${displayName} | ${App.config.storeName}`;

    const catUrl = `/?categoria=${encodeURIComponent(produto.categoria)}`;
    setBreadcrumb([
      { label: 'Início', href: '/' },
      { label: produto.categoria, href: catUrl },
      { label: displayName, current: true }
    ]);

    const badges = [];
    if (produto.origem === 'proprio') {
      if (produto.categoria === 'Comunicação Visual' || produto.area === 'Comunicação Visual') {
        badges.push('<span class="badge badge-visual">Comunicação Visual</span>');
      } else {
        badges.push('<span class="badge badge-exclusivo">Exclusivo • Linha Própria</span>');
      }
    } else {
      badges.push('<span class="badge badge-corporativo">Catálogo Corporativo</span>');
    }
    if (produto.pontaDeEstoque) {
      badges.push('<span class="badge badge-ponta">Ponta de Estoque</span>');
    }

    const thumbsHtml = vars.length > 1
      ? `<div class="gallery-thumbs" id="galleryThumbs">
          ${vars
            .map(
              (v, idx) => `
            <button
              type="button"
              class="thumb-btn ${idx === selectedVarIndex ? 'active' : ''}"
              data-var-idx="${idx}"
              title="${App.escapeHtml(App.formatColorLabel(v.cor, v.corSecundaria))}"
            >
              <img src="${App.escapeHtml(App.resolveImageUrl(v.imagem || produto.imagemPrincipal))}" alt="${App.escapeHtml(App.formatColorName(v.cor))}" decoding="async">
            </button>
          `
            )
            .join('')}
        </div>`
      : '';

    const colorOptionsHtml = vars
      .map((v, idx) => {
        const label = App.formatColorLabel(v.cor, v.corSecundaria);
        return `
          <button
            type="button"
            class="color-option-btn ${idx === selectedVarIndex ? 'active' : ''} ${v.emEstoque ? '' : 'out-of-stock'}"
            data-var-idx="${idx}"
          >
            <span class="color-swatch" style="background:${App.getColorSwatchCss(v.cor)}"></span>
            <span>${App.escapeHtml(label)}</span>
          </button>
        `;
      })
      .join('');

    const presetsHtml = [...new Set(qtyCfg.presets)]
      .map(
        (val) =>
          `<button type="button" class="qty-preset-btn ${val === qtyCfg.defaultQty ? 'active' : ''}" data-qty-preset="${val}">${val} ${App.escapeHtml(qtyCfg.unit)}</button>`
      )
      .join('');

    els.productDetailRoot.innerHTML = `
      <div class="product-detail-layout">
        <div class="gallery-card">
          <div class="gallery-main" id="galleryMainStage" role="button" tabindex="0" aria-label="Ampliar imagem do produto" title="Clique para ampliar">
            <img id="mainProductImg" src="/img/logo.png?v=2" alt="${App.escapeHtml(displayName)}" decoding="async">
            <div class="logo-sim-stage-overlay" id="logoSimOverlay">
              <div class="logo-sim-draggable" id="logoSimDraggable" style="display:none; width:28%;">
                <img id="logoSimImg" src="" alt="Prévia da sua logo">
              </div>
            </div>
            <span class="gallery-zoom-hint" id="galleryZoomHint">Clique para ampliar</span>
          </div>
          ${thumbsHtml}

          <div style="margin-top:14px; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
            <button type="button" id="toggleLogoSimBtn" class="btn btn-outline btn-sm btn-full">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
              Simular sua Logo neste Brinde
            </button>
          </div>

          <div class="logo-sim-panel" id="logoSimPanel" style="display:none;">
            <div class="logo-sim-header">
              <strong style="font-size:0.86rem; color:var(--text-strong);">Simulador Virtual de Aplicação</strong>
              <button type="button" id="closeLogoSimBtn" class="btn btn-ghost btn-sm" style="padding:4px 8px;">Fechar</button>
            </div>
            <div class="field-group">
              <label for="logoSimFileInput" style="font-size:0.78rem;">Carregue sua logo ou estampa (PNG, JPG ou WEBP &bull; máx. 2 MB)</label>
              <input type="file" id="logoSimFileInput" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" class="text-input" style="padding:7px; font-size:0.8rem;">
              <div id="logoSimLimitInfo" style="font-size:0.72rem; color:var(--text-muted); margin-top:4px;"></div>
              <div style="font-size:0.7rem; color:var(--text-muted); margin-top:2px;">
                Processamento 100% local no navegador (nenhuma imagem é enviada ao servidor). Prévia ilustrativa &mdash; utilize apenas marcas/artes autorizadas (<a href="/termos" style="text-decoration:underline;">Termos de Uso</a>).
              </div>
              <div id="logoSimErrorMsg" role="alert" style="display:none; font-size:0.74rem; color:var(--danger, #DC2626); font-weight:600; margin-top:4px;"></div>
            </div>
            <div id="logoSimControlsWrap" style="display:none; flex-direction:column; gap:10px;">
              <div style="font-size:0.75rem; color:var(--primary); font-weight:700;">
                Arraste a logo diretamente sobre a foto do produto acima para posicionar!
              </div>
              <div class="logo-sim-sliders">
                <label class="logo-sim-slider-group">
                  <span>Tamanho (<span id="logoSimSizeVal">28</span>%)</span>
                  <input type="range" id="logoSimSizeRange" min="10" max="65" value="28">
                </label>
                <label class="logo-sim-slider-group">
                  <span>Opacidade (<span id="logoSimOpacityVal">92</span>%)</span>
                  <input type="range" id="logoSimOpacityRange" min="25" max="100" value="92">
                </label>
                <label class="logo-sim-slider-group">
                  <span>Rotação (<span id="logoSimRotateVal">0</span>°)</span>
                  <input type="range" id="logoSimRotateRange" min="0" max="360" step="1" value="0">
                </label>
              </div>
              <div class="logo-sim-rotate-presets">
                <span class="logo-sim-presets-label">Giro rápido:</span>
                <button type="button" class="pers-chip active" data-sim-rot="0">0°</button>
                <button type="button" class="pers-chip" data-sim-rot="90">90°</button>
                <button type="button" class="pers-chip" data-sim-rot="180">180°</button>
                <button type="button" class="pers-chip" data-sim-rot="270">270°</button>
                <button type="button" class="pers-chip" data-sim-rot-step="-15" title="Girar 15° anti-horário">−15°</button>
                <button type="button" class="pers-chip" data-sim-rot-step="15" title="Girar 15° horário">+15°</button>
              </div>
              <div class="logo-sim-blend-row">
                <div style="display:flex; flex-wrap:wrap; gap:6px;">
                  <button type="button" class="pers-chip active" data-sim-blend="normal">Colorido</button>
                  <button type="button" class="pers-chip" data-sim-blend="laser">Laser / Escuro</button>
                  <button type="button" class="pers-chip" data-sim-blend="light">Branco / Claro</button>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                  <button type="button" id="logoSimDownloadBtn" class="btn btn-primary btn-sm" style="padding:5px 9px; font-size:0.75rem;">Baixar Prévia (PNG)</button>
                  <button type="button" id="logoSimCenterBtn" class="btn btn-outline btn-sm" style="padding:5px 9px; font-size:0.75rem;">Centralizar</button>
                  <button type="button" id="logoSimRemoveBtn" class="btn btn-danger-outline btn-sm" style="padding:5px 9px; font-size:0.75rem;">Remover</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="quote-panel">
          <div class="detail-top-meta">
            <div class="detail-badges">${badges.join('')}</div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="detail-sku-pill">SKU: <strong id="activeSkuText"></strong></span>
              <button type="button" id="shareProductBtn" class="share-link-btn" title="Copiar link do produto para compartilhar">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
                <span>Compartilhar</span>
              </button>
            </div>
          </div>

          <h1 class="detail-title">${App.escapeHtml(displayName)}</h1>

          <div class="detail-availability" id="availabilityBanner"></div>

          ${produto.descricao ? `<p class="detail-description">${App.escapeHtml(produto.descricao)}</p>` : ''}

          <div>
            <div class="form-block-label">
              <span>Cor / Modelo: <strong id="activeColorText"></strong></span>
              <span class="hint">${vars.length} ${vars.length === 1 ? 'opção' : 'opções'}</span>
            </div>
            <div class="color-selector-grid" id="colorSelectorGrid">
              ${colorOptionsHtml}
            </div>
          </div>

          <div>
            <div class="form-block-label">
              <label for="qtyInput">Quantidade estimada (${App.escapeHtml(qtyCfg.unit)})</label>
              <span class="hint">Valores sob consulta conforme tiragem</span>
            </div>
            <div class="qty-row">
              <div class="qty-stepper">
                <button type="button" id="qtyMinusBtn" aria-label="Diminuir quantidade">−</button>
                <input type="number" id="qtyInput" min="1" value="${qtyCfg.defaultQty}" inputmode="numeric">
                <button type="button" id="qtyPlusBtn" aria-label="Aumentar quantidade">+</button>
              </div>
              <div class="qty-presets" id="qtyPresets">
                ${presetsHtml}
              </div>
            </div>
          </div>

          <div>
            <div class="form-block-label">
              <label for="obsInput">Personalização / Medidas / Observação (opcional)</label>
              <span class="hint">Clique para preencher rápido</span>
            </div>
            <div class="pers-chips" id="persChipsRow">
              <button type="button" class="pers-chip" data-pers-text="Gravação a Laser">Gravação a Laser</button>
              <button type="button" class="pers-chip" data-pers-text="Silk Screen">Silk Screen</button>
              <button type="button" class="pers-chip" data-pers-text="Impressão UV Colorida">Impressão UV</button>
              <button type="button" class="pers-chip" data-pers-text="Sublimação">Sublimação</button>
              <button type="button" class="pers-chip" data-pers-text="Bordado">Bordado</button>
              <button type="button" class="pers-chip" data-pers-text="Sem personalização">Sem personalização</button>
            </div>
            <textarea
              id="obsInput"
              class="obs-textarea"
              placeholder="Ex.: Gravação a laser 1 lado, medida personalizada, acabamento ou prazo para evento..."
            ></textarea>
          </div>

          <div class="detail-cta-stack">
            <a id="directWhatsappBtn" href="#" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp btn-lg btn-full">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5l-1.406 5.156 5.281-1.391c1.469.797 3.109 1.219 4.75 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.828 14.125c-.25.703-1.438 1.344-1.984 1.422-.5.078-1.156.109-1.859-.109-.438-.141-.984-.328-1.703-.641-2.984-1.297-4.938-4.313-5.094-4.516-.141-.203-1.219-1.625-1.219-3.094 0-1.469.766-2.188 1.047-2.484.266-.297.594-.375.797-.375h.578c.188 0 .438-.078.688.516.25.609.859 2.094.938 2.25.078.156.125.344.016.547-.094.203-.156.328-.297.5-.156.172-.313.391-.453.516-.141.141-.297.297-.125.594.172.297.766 1.266 1.656 2.047 1.141 1.016 2.094 1.328 2.391 1.484.297.141.469.125.641-.078.172-.203.75-.875.953-1.172.203-.297.391-.25.656-.156.266.094 1.719.813 2.016.953.297.156.5.219.563.344.078.125.078.734-.172 1.438z"/></svg>
              Solicitar Orçamento Direto no WhatsApp
            </a>
            <button type="button" id="addToBagDetailBtn" class="btn btn-primary btn-lg btn-full">
              + Adicionar à Sacola de Orçamento
            </button>
          </div>

          <div class="detail-notice">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
            <span>Atendimento comercial rápido e personalizado direto pelo nosso WhatsApp.</span>
          </div>
        </div>
      </div>
    `;

    // Ficha Técnica (Especificações de Comunicação Visual/Áreas + Dimensões)
    const dim = produto.dimensoes || {};
    const specs = produto.especificacoes || {};
    const specRows = [];

    if (specs.material) specRows.push(['Material / Substrato', specs.material]);
    if (specs.acabamento) specRows.push(['Acabamento', specs.acabamento]);
    if (specs.impressao) specRows.push(['Impressão / Gravação', specs.impressao]);
    if (specs.medidas) specRows.push(['Medidas / Formatos', specs.medidas]);
    if (specs.prazo) specRows.push(['Prazo médio de produção', specs.prazo]);
    if (specs.qtdMinima) specRows.push(['Pedido mínimo sugerido', `${specs.qtdMinima} ${specs.unidade || 'un.'}`]);

    if (dim.altura) specRows.push(['Altura', `${App.formatNumberBR(dim.altura)} cm`]);
    if (dim.largura) specRows.push(['Largura', `${App.formatNumberBR(dim.largura)} cm`]);
    if (dim.profundidade) specRows.push(['Profundidade', `${App.formatNumberBR(dim.profundidade)} cm`]);
    if (dim.peso) specRows.push(['Peso aproximado', `${App.formatNumberBR(dim.peso)} g`]);

    if (specRows.length > 0) {
      els.specsTableBody.innerHTML = specRows
        .map(([label, val]) => `<tr><th>${App.escapeHtml(label)}</th><td>${App.escapeHtml(val)}</td></tr>`)
        .join('');
      els.specsSection.style.display = 'block';
    } else {
      els.specsSection.style.display = 'none';
    }

    if (Array.isArray(relacionados) && relacionados.length > 0) {
      els.relatedCategoryLink.setAttribute('href', catUrl);
      els.relatedGrid.innerHTML = relacionados.map((item) => App.renderProductCard(item)).join('');
      els.relatedSection.style.display = 'block';
    } else {
      els.relatedSection.style.display = 'none';
    }

    bindDetailInteractions(qtyCfg);
    applySelectedVariation();
  }

  function applySelectedVariation() {
    const active = getActiveVariation();
    if (!active || !currentProduct) return;

    const imgUrl = App.resolveImageUrl(active.imagem || currentProduct.imagemPrincipal);
    const mainImg = document.getElementById('mainProductImg');
    if (mainImg) {
      mainImg.dataset.fallbackApplied = '0';
      mainImg.src = imgUrl;
    }

    const skuEl = document.getElementById('activeSkuText');
    if (skuEl) skuEl.textContent = active.sku || currentProduct.codigo;

    const colorEl = document.getElementById('activeColorText');
    if (colorEl) colorEl.textContent = App.formatColorLabel(active.cor, active.corSecundaria);

    const banner = document.getElementById('availabilityBanner');
    if (banner) {
      if (active.emEstoque) {
        banner.className = 'detail-availability';
        banner.innerHTML = '<span class="stock-dot"></span><span>Disponível para orçamento imediato</span>';
      } else {
        banner.className = 'detail-availability out';
        const reposicaoStr = active.reposicao ? ` • Previsão de reposição: ${App.formatDateBR(active.reposicao)}` : '';
        banner.innerHTML = `<span>Sob consulta / encomenda${App.escapeHtml(reposicaoStr)}</span>`;
      }
    }

    document.querySelectorAll('#colorSelectorGrid [data-var-idx]').forEach((btn) => {
      const isSelected = parseInt(btn.getAttribute('data-var-idx'), 10) === selectedVarIndex;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });

    document.querySelectorAll('#galleryThumbs [data-var-idx]').forEach((btn) => {
      const isSelected = parseInt(btn.getAttribute('data-var-idx'), 10) === selectedVarIndex;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });

    updateDirectWhatsAppHref();
  }

  function updateDirectWhatsAppHref() {
    const btn = document.getElementById('directWhatsappBtn');
    const qtyInput = document.getElementById('qtyInput');
    const obsInput = document.getElementById('obsInput');
    const active = getActiveVariation();
    if (!btn || !active || !currentProduct) return;

    const unit = currentProduct.especificacoes?.unidade || 'un.';
    const qty = Math.max(1, parseInt(qtyInput?.value || '1', 10) || 1);
    const obs = obsInput ? obsInput.value.trim() : '';
    const productUrl = `${window.location.origin}/produto?id=${encodeURIComponent(currentProduct.codigo)}`;

    const href = App.buildDirectWhatsAppUrl({
      nome: App.formatProductName(currentProduct.nome),
      sku: active.sku || currentProduct.codigo,
      cor: App.formatColorLabel(active.cor, active.corSecundaria),
      quantidade: qty,
      unidade: unit,
      obs,
      productUrl
    });
    btn.setAttribute('href', href);
    if (els.mobileStickyWaBtn) {
      els.mobileStickyWaBtn.setAttribute('href', href);
    }
  }

  function bindDetailInteractions(qtyCfg) {
    document.querySelectorAll('[data-var-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedVarIndex = parseInt(btn.getAttribute('data-var-idx'), 10) || 0;
        applySelectedVariation();
      });
    });

    const qtyInput = document.getElementById('qtyInput');
    const obsInput = document.getElementById('obsInput');
    const minusBtn = document.getElementById('qtyMinusBtn');
    const plusBtn = document.getElementById('qtyPlusBtn');

    function syncPresetHighlight() {
      const val = parseInt(qtyInput.value, 10);
      document.querySelectorAll('[data-qty-preset]').forEach((btn) => {
        btn.classList.toggle('active', parseInt(btn.getAttribute('data-qty-preset'), 10) === val);
      });
    }

    minusBtn?.addEventListener('click', () => {
      const current = parseInt(qtyInput.value, 10) || qtyCfg.defaultQty;
      const step = current > 50 ? 10 : current > 10 ? 5 : 1;
      qtyInput.value = String(Math.max(1, current - step));
      syncPresetHighlight();
      updateDirectWhatsAppHref();
    });

    plusBtn?.addEventListener('click', () => {
      const current = parseInt(qtyInput.value, 10) || 0;
      const step = current >= 50 ? 10 : current >= 10 ? 5 : 1;
      qtyInput.value = String(current + step);
      syncPresetHighlight();
      updateDirectWhatsAppHref();
    });

    qtyInput?.addEventListener('input', () => {
      syncPresetHighlight();
      updateDirectWhatsAppHref();
    });

    document.querySelectorAll('[data-qty-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        qtyInput.value = btn.getAttribute('data-qty-preset');
        syncPresetHighlight();
        updateDirectWhatsAppHref();
      });
    });

    obsInput?.addEventListener('input', updateDirectWhatsAppHref);

    // Chips rápidos de personalização
    document.querySelectorAll('#persChipsRow [data-pers-text]').forEach((chip) => {
      chip.addEventListener('click', () => {
        if (!obsInput) return;
        const text = chip.getAttribute('data-pers-text') || '';
        const isActive = chip.classList.toggle('active');
        const current = obsInput.value.trim();

        if (isActive) {
          if (!current.toLowerCase().includes(text.toLowerCase())) {
            obsInput.value = current ? `${current} • ${text}` : text;
          }
        } else {
          obsInput.value = current
            .split(/\s*•\s*/)
            .filter((part) => part.trim().toLowerCase() !== text.toLowerCase())
            .join(' • ');
        }
        updateDirectWhatsAppHref();
      });
    });

    // Botão Compartilhar / Copiar Link do Produto
    document.getElementById('shareProductBtn')?.addEventListener('click', async () => {
      const active = getActiveVariation();
      const shareUrl = `${window.location.origin}/produto?id=${encodeURIComponent(active?.sku || currentProduct.codigo)}`;
      const title = App.formatProductName(currentProduct.nome);
      try {
        if (navigator.share) {
          await navigator.share({ title, url: shareUrl });
          return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(shareUrl);
          App.showToast('Link do produto copiado! Cole no WhatsApp ou e-mail.');
          return;
        }
      } catch (_) {}
      window.prompt('Copie o link deste produto:', shareUrl);
    });

    document.getElementById('directWhatsappBtn')?.addEventListener('click', () => {
      App.trackEvent('whatsapp_direct');
    });

    const addCurrentToBag = () => {
      const active = getActiveVariation();
      if (!active || !currentProduct) return;
      const qty = Math.max(1, parseInt(qtyInput.value, 10) || qtyCfg.defaultQty);
      const obs = obsInput ? obsInput.value.trim() : '';

      App.addToBag({
        codigo: currentProduct.codigo,
        sku: active.sku || currentProduct.codigo,
        nome: App.formatProductName(currentProduct.nome),
        cor: App.formatColorLabel(active.cor, active.corSecundaria),
        imagem: active.imagem || currentProduct.imagemPrincipal,
        origem: currentProduct.origem,
        quantidade: qty,
        unidade: qtyCfg.unit,
        obs
      });
    };

    document.getElementById('addToBagDetailBtn')?.addEventListener('click', addCurrentToBag);
    if (els.mobileStickyBagBtn) {
      els.mobileStickyBagBtn.onclick = addCurrentToBag;
    }
    if (els.mobileStickyWaBtn) {
      els.mobileStickyWaBtn.onclick = () => App.trackEvent('whatsapp_direct');
    }

    const SIM_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
    const SIM_MAX_DIMENSION = 2500;
    const SIM_MAX_PIXELS = 6250000;
    const SIM_RENDER_MAX_PX = 900;
    const SIM_MAX_UPLOADS_SESSION = 5;
    const SIM_COOLDOWN_MS = 3000;
    const SIM_SESSION_KEY = 'catalogo_logo_sim_uploads_v1';
    const SIM_ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
    const SIM_ALLOWED_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);

    let simActiveLogo = false;
    let simX = 50;
    let simY = 50;
    let simRot = 0;
    let simCurrentObjectUrl = '';
    let simLastUploadAt = 0;
    let simUploadSeq = 0;

    const simToggleBtn = document.getElementById('toggleLogoSimBtn');
    const simCloseBtn = document.getElementById('closeLogoSimBtn');
    const simPanel = document.getElementById('logoSimPanel');
    const simFileInput = document.getElementById('logoSimFileInput');
    const simLimitInfo = document.getElementById('logoSimLimitInfo');
    const simErrorMsg = document.getElementById('logoSimErrorMsg');
    const simControlsWrap = document.getElementById('logoSimControlsWrap');
    const simOverlay = document.getElementById('logoSimOverlay');
    const simDraggable = document.getElementById('logoSimDraggable');
    const simImg = document.getElementById('logoSimImg');
    const zoomHint = document.getElementById('galleryZoomHint');
    const sizeRange = document.getElementById('logoSimSizeRange');
    const opRange = document.getElementById('logoSimOpacityRange');
    const rotRange = document.getElementById('logoSimRotateRange');

    function getSimUploadCount() {
      try {
        const val = parseInt(sessionStorage.getItem(SIM_SESSION_KEY) || '0', 10);
        return Number.isFinite(val) && val >= 0 ? val : 0;
      } catch (_) {
        return 0;
      }
    }

    function incrementSimUploadCount() {
      const next = getSimUploadCount() + 1;
      try {
        sessionStorage.setItem(SIM_SESSION_KEY, String(next));
      } catch (_) {}
      updateSimLimitUi();
      return next;
    }

    function setSimError(msg) {
      if (simErrorMsg) {
        if (msg) {
          simErrorMsg.textContent = msg;
          simErrorMsg.style.display = 'block';
        } else {
          simErrorMsg.textContent = '';
          simErrorMsg.style.display = 'none';
        }
      }
      if (msg) App.showToast(msg);
    }

    function updateSimLimitUi() {
      const used = getSimUploadCount();
      const remaining = Math.max(0, SIM_MAX_UPLOADS_SESSION - used);
      if (simLimitInfo) {
        simLimitInfo.textContent = remaining > 0
          ? `Simulação local segura • ${remaining} de ${SIM_MAX_UPLOADS_SESSION} envios disponíveis nesta sessão.`
          : `Limite de ${SIM_MAX_UPLOADS_SESSION} simulações nesta sessão atingido.`;
      }
      if (simFileInput) {
        simFileInput.disabled = remaining === 0;
      }
    }

    function revokeCurrentSimUrl() {
      if (simCurrentObjectUrl) {
        try { URL.revokeObjectURL(simCurrentObjectUrl); } catch (_) {}
        simCurrentObjectUrl = '';
      }
    }

    async function hasValidImageMagicBytes(file) {
      const slice = await file.slice(0, 12).arrayBuffer();
      const b = new Uint8Array(slice);
      if (b.length < 12) return false;
      const isPng =
        b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47 &&
        b[4] === 0x0D && b[5] === 0x0A && b[6] === 0x1A && b[7] === 0x0A;
      if (isPng) return true;
      const isJpeg = b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
      if (isJpeg) return true;
      const isWebp =
        b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
        b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
      return isWebp;
    }

    function sanitizeLogoViaCanvas(file) {
      return new Promise((resolve, reject) => {
        const rawUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          const w = img.naturalWidth || 0;
          const h = img.naturalHeight || 0;
          URL.revokeObjectURL(rawUrl);

          if (w <= 0 || h <= 0) {
            reject(new Error('Arquivo de imagem corrompido ou inválido.'));
            return;
          }
          if (w > SIM_MAX_DIMENSION || h > SIM_MAX_DIMENSION || w * h > SIM_MAX_PIXELS) {
            reject(new Error(`Imagem muito grande (${w}x${h}px). Máximo permitido: ${SIM_MAX_DIMENSION}x${SIM_MAX_DIMENSION}px.`));
            return;
          }

          const scale = Math.min(1, SIM_RENDER_MAX_PX / Math.max(w, h));
          const targetW = Math.max(1, Math.round(w * scale));
          const targetH = Math.max(1, Math.round(h * scale));

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Não foi possível processar a imagem neste navegador.'));
            return;
          }
          ctx.clearRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);

          canvas.toBlob((blob) => {
            if (!blob) {
              reject(new Error('Falha ao sanitizar a imagem para simulação.'));
              return;
            }
            resolve(URL.createObjectURL(blob));
          }, 'image/png');
        };
        img.onerror = () => {
          URL.revokeObjectURL(rawUrl);
          reject(new Error('Não foi possível decodificar a imagem enviada.'));
        };
        img.src = rawUrl;
      });
    }

    updateSimLimitUi();
    window.addEventListener('beforeunload', revokeCurrentSimUrl);

    function updateSimTransform() {
      if (!simDraggable) return;
      simDraggable.style.left = `${simX}%`;
      simDraggable.style.top = `${simY}%`;
      simDraggable.style.transform = `translate(-50%, -50%) rotate(${simRot}deg)`;
    }

    function setSimRotation(deg) {
      const normalized = Math.round(((Number(deg) || 0) % 360 + 360) % 360);
      simRot = Number(deg) === 360 ? 360 : normalized;
      if (rotRange) rotRange.value = String(simRot);
      const lbl = document.getElementById('logoSimRotateVal');
      if (lbl) lbl.textContent = String(simRot);
      const effectiveAngle = simRot % 360;
      document.querySelectorAll('[data-sim-rot]').forEach((btn) => {
        btn.classList.toggle('active', parseInt(btn.getAttribute('data-sim-rot'), 10) === effectiveAngle);
      });
      updateSimTransform();
    }

    simToggleBtn?.addEventListener('click', () => {
      const opening = simPanel.style.display === 'none';
      simPanel.style.display = opening ? 'flex' : 'none';
      if (opening) updateSimLimitUi();
    });

    simCloseBtn?.addEventListener('click', () => {
      simPanel.style.display = 'none';
    });

    simFileInput?.addEventListener('change', async () => {
      setSimError('');
      const files = simFileInput.files;
      if (!files || files.length === 0) return;

      if (files.length > 1) {
        simFileInput.value = '';
        setSimError('Envie apenas 1 arquivo de estampa por vez.');
        return;
      }

      if (getSimUploadCount() >= SIM_MAX_UPLOADS_SESSION) {
        simFileInput.value = '';
        updateSimLimitUi();
        setSimError(`Limite de ${SIM_MAX_UPLOADS_SESSION} envios por sessão atingido.`);
        return;
      }

      const now = Date.now();
      if (now - simLastUploadAt < SIM_COOLDOWN_MS) {
        simFileInput.value = '';
        setSimError('Aguarde alguns segundos antes de enviar outra estampa.');
        return;
      }

      const file = files[0];
      const nameLower = String(file.name || '').toLowerCase();
      const dotIdx = nameLower.lastIndexOf('.');
      const ext = dotIdx >= 0 ? nameLower.slice(dotIdx) : '';

      if (!SIM_ALLOWED_EXT.has(ext) || !SIM_ALLOWED_MIME.has(String(file.type || '').toLowerCase())) {
        simFileInput.value = '';
        setSimError('Formato não permitido. Envie apenas PNG, JPG ou WEBP (arquivos SVG e outros tipos são bloqueados).');
        return;
      }

      if (file.size <= 0 || file.size > SIM_MAX_BYTES) {
        simFileInput.value = '';
        setSimError('Arquivo acima do limite de 2 MB. Reduza o tamanho da imagem e tente novamente.');
        return;
      }

      const seq = ++simUploadSeq;
      try {
        const validSignature = await hasValidImageMagicBytes(file);
        if (seq !== simUploadSeq) return;
        if (!validSignature) {
          simFileInput.value = '';
          setSimError('Conteúdo do arquivo inválido ou incompatível com PNG/JPG/WEBP.');
          return;
        }

        const cleanUrl = await sanitizeLogoViaCanvas(file);
        if (seq !== simUploadSeq) {
          URL.revokeObjectURL(cleanUrl);
          return;
        }

        simLastUploadAt = Date.now();
        incrementSimUploadCount();
        revokeCurrentSimUrl();
        simCurrentObjectUrl = cleanUrl;

        simImg.src = cleanUrl;
        simDraggable.style.display = 'block';
        simOverlay.classList.add('active');
        simControlsWrap.style.display = 'flex';
        simActiveLogo = true;
        simX = 50;
        simY = 50;
        setSimRotation(0);
        if (zoomHint) zoomHint.textContent = 'Arraste a logo para posicionar';
      } catch (err) {
        simFileInput.value = '';
        setSimError(err?.message || 'Não foi possível validar a imagem enviada.');
      }
    });

    sizeRange?.addEventListener('input', () => {
      simDraggable.style.width = `${sizeRange.value}%`;
      const lbl = document.getElementById('logoSimSizeVal');
      if (lbl) lbl.textContent = sizeRange.value;
    });

    opRange?.addEventListener('input', () => {
      simDraggable.style.opacity = String(Number(opRange.value) / 100);
      const lbl = document.getElementById('logoSimOpacityVal');
      if (lbl) lbl.textContent = opRange.value;
    });

    rotRange?.addEventListener('input', () => {
      setSimRotation(Number(rotRange.value) || 0);
    });

    document.querySelectorAll('[data-sim-rot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setSimRotation(parseInt(btn.getAttribute('data-sim-rot'), 10) || 0);
      });
    });

    document.querySelectorAll('[data-sim-rot-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const delta = parseInt(btn.getAttribute('data-sim-rot-step'), 10) || 0;
        setSimRotation(((simRot + delta) % 360 + 360) % 360);
      });
    });

    document.querySelectorAll('[data-sim-blend]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-sim-blend');
        document.querySelectorAll('[data-sim-blend]').forEach((b) => b.classList.toggle('active', b === btn));
        simDraggable.classList.remove('mode-laser', 'mode-light');
        if (mode === 'laser') simDraggable.classList.add('mode-laser');
        if (mode === 'light') simDraggable.classList.add('mode-light');
      });
    });

    document.getElementById('logoSimDownloadBtn')?.addEventListener('click', () => {
      if (!simActiveLogo || !simImg?.src) return;
      const mainImg = document.getElementById('mainProductImg');
      if (!mainImg || !mainImg.naturalWidth || !mainImg.naturalHeight) {
        App.showToast('Aguarde a foto do produto carregar para baixar a prévia.');
        return;
      }
      try {
        const outCanvas = document.createElement('canvas');
        const size = 900;
        outCanvas.width = size;
        outCanvas.height = size;
        const ctx = outCanvas.getContext('2d');
        if (!ctx) throw new Error('Canvas indisponível');

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, size, size);

        // Desenha produto centralizado (contain)
        const pRatio = Math.min(size / mainImg.naturalWidth, size / mainImg.naturalHeight);
        const pw = mainImg.naturalWidth * pRatio;
        const ph = mainImg.naturalHeight * pRatio;
        ctx.drawImage(mainImg, (size - pw) / 2, (size - ph) / 2, pw, ph);

        // Desenha logo posicionada com rotação, tamanho, opacidade e modo
        const logoW = (Number(sizeRange?.value || 28) / 100) * size;
        const logoAspect = (simImg.naturalHeight || 1) / (simImg.naturalWidth || 1);
        const logoH = logoW * logoAspect;
        const cx = (simX / 100) * size;
        const cy = (simY / 100) * size;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((simRot * Math.PI) / 180);
        ctx.globalAlpha = Math.max(0.25, Math.min(1, Number(opRange?.value || 92) / 100));
        if (simDraggable.classList.contains('mode-laser')) {
          ctx.filter = 'grayscale(100%) contrast(160%) brightness(35%)';
        } else if (simDraggable.classList.contains('mode-light')) {
          ctx.filter = 'grayscale(100%) brightness(260%) contrast(130%)';
        }
        ctx.drawImage(simImg, -logoW / 2, -logoH / 2, logoW, logoH);
        ctx.restore();

        const active = getActiveVariation();
        const safeSku = String(active?.sku || currentProduct?.codigo || 'produto').replace(/[^a-zA-Z0-9-_]/g, '');
        outCanvas.toBlob((blob) => {
          if (!blob) {
            App.showToast('Não foi possível exportar a prévia para este produto (restrição de imagem externa).');
            return;
          }
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `previa-estampa-${safeSku}.png`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          App.showToast('Prévia da estampa baixada em PNG!');
        }, 'image/png');
      } catch (_) {
        App.showToast('A foto deste fornecedor impede exportação automática. Você pode tirar um print da simulação.');
      }
    });

    document.getElementById('logoSimCenterBtn')?.addEventListener('click', () => {
      simX = 50;
      simY = 50;
      setSimRotation(0);
    });

    document.getElementById('logoSimRemoveBtn')?.addEventListener('click', () => {
      simActiveLogo = false;
      revokeCurrentSimUrl();
      simImg.removeAttribute('src');
      simFileInput.value = '';
      setSimError('');
      simDraggable.style.display = 'none';
      simOverlay.classList.remove('active');
      simControlsWrap.style.display = 'none';
      if (zoomHint) zoomHint.textContent = 'Clique para ampliar';
    });

    // Arrastar com mouse ou toque (Pointer Events sem layout thrashing)
    let isDraggingLogo = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let origSimX = 50;
    let origSimY = 50;
    let dragStageRect = null;

    simDraggable?.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      isDraggingLogo = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      origSimX = simX;
      origSimY = simY;
      dragStageRect = document.getElementById('galleryMainStage')?.getBoundingClientRect() || null;
      simDraggable.setPointerCapture?.(e.pointerId);
    });

    simDraggable?.addEventListener('pointermove', (e) => {
      if (!isDraggingLogo || !dragStageRect || !dragStageRect.width || !dragStageRect.height) return;
      const dxPct = ((e.clientX - dragStartX) / dragStageRect.width) * 100;
      const dyPct = ((e.clientY - dragStartY) / dragStageRect.height) * 100;
      simX = Math.max(8, Math.min(92, origSimX + dxPct));
      simY = Math.max(8, Math.min(92, origSimY + dyPct));
      updateSimTransform();
    });

    simDraggable?.addEventListener('pointerup', (e) => {
      isDraggingLogo = false;
      dragStageRect = null;
      simDraggable.releasePointerCapture?.(e.pointerId);
    });

    const openProductLightbox = (e) => {
      if (simActiveLogo || e?.target?.closest?.('#logoSimDraggable')) return;
      const mainImg = document.getElementById('mainProductImg');
      if (!mainImg) return;
      lastLightboxFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      els.lightboxImg.dataset.fallbackApplied = '0';
      els.lightboxImg.src = mainImg.src;
      els.lightboxModal.removeAttribute('inert');
      els.lightboxModal.setAttribute('aria-hidden', 'false');
      els.lightboxModal.classList.add('open');
      document.body.style.overflow = 'hidden';
      setTimeout(() => els.lightboxCloseBtn?.focus(), 40);
    };

    const galleryStage = document.getElementById('galleryMainStage');
    galleryStage?.addEventListener('click', openProductLightbox);
    galleryStage?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openProductLightbox(e);
      }
    });
  }

  function closeLightbox() {
    if (!els.lightboxModal?.classList.contains('open')) return;
    els.lightboxModal.classList.remove('open');
    els.lightboxModal.setAttribute('aria-hidden', 'true');
    els.lightboxModal.setAttribute('inert', '');
    document.body.style.overflow = '';
    if (lastLightboxFocusEl) {
      try { lastLightboxFocusEl.focus(); } catch (_) {}
      lastLightboxFocusEl = null;
    }
  }

  async function init() {
    if (els.footerYear) els.footerYear.textContent = String(new Date().getFullYear());
    App.initBagDrawer();
    App.initWhatsAppFab();

    App.attachSearchAutocomplete(els.detailSearchInput, els.detailSearchForm);

    els.detailSearchInput?.addEventListener('input', () => {
      els.detailSearchClearBtn?.classList.toggle('visible', Boolean(els.detailSearchInput.value.trim()));
    });
    els.detailSearchClearBtn?.addEventListener('click', () => {
      if (!els.detailSearchInput) return;
      els.detailSearchInput.value = '';
      els.detailSearchClearBtn.classList.remove('visible');
      els.detailSearchInput.focus();
    });

    els.detailSearchForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const term = els.detailSearchInput.value.trim();
      window.location.href = term ? `/?busca=${encodeURIComponent(term)}` : '/';
    });

    els.lightboxCloseBtn?.addEventListener('click', closeLightbox);
    els.lightboxModal?.addEventListener('click', (e) => {
      if (e.target === els.lightboxModal) closeLightbox();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeLightbox();
    });

    const params = new URLSearchParams(window.location.search);
    const id = (params.get('id') || params.get('codigo') || '').trim();
    if (!id) {
      await App.loadConfig();
      renderNotFound('Nenhum código de produto informado.');
      return;
    }

    try {
      const [, prodRes, catsRes] = await Promise.all([
        App.loadConfig(),
        fetch(`/api/produtos/${encodeURIComponent(id)}`),
        fetch('/api/catalogo?limite=1').catch(() => null)
      ]);

      if (!prodRes.ok) {
        renderNotFound('Produto não encontrado no catálogo.');
        return;
      }
      const data = await prodRes.json();

      if (catsRes && catsRes.ok) {
        const catData = await catsRes.json().catch(() => null);
        if (catData && Array.isArray(catData.categorias)) {
          App.renderCategoryNav(els.categoryNavList, catData.categorias, {
            categoria: data.produto?.categoria || '',
            origem: data.produto?.origem === 'proprio' ? 'proprio' : 'todos'
          });
        }
      }

      const vars = Array.isArray(data.produto?.variacoes) ? data.produto.variacoes : [];

      if (data.skuEncontrado) {
        const idx = vars.findIndex((v) => v.sku.toLowerCase() === data.skuEncontrado.toLowerCase());
        selectedVarIndex = idx >= 0 ? idx : 0;
      } else {
        const firstInStock = vars.findIndex((v) => v.emEstoque);
        selectedVarIndex = firstInStock >= 0 ? firstInStock : 0;
      }

      renderProductPage(data.produto, data.relacionados || []);
    } catch (_) {
      renderNotFound('Erro ao carregar os detalhes do produto. Tente novamente.');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
