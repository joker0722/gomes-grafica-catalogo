'use strict';

(function () {
  const App = window.CatalogoApp;
  const PAGE_LIMIT = 24;
  const DEFAULT_BANNER_INTERVAL_MS = 5000;

  const filters = {
    busca: '',
    categoria: '',
    cor: '',
    origem: 'todos',
    ordenar: 'relevancia',
    somenteEstoque: false,
    pontaDeEstoque: false,
    pagina: 1
  };

  let debounceTimer = null;
  let allCategories = [];
  let colorsRendered = false;
  let latestRequestId = 0;

  let bannerIndex = 0;
  let bannerTimer = null;
  let bannerCount = 0;
  let bannerIntervalMs = DEFAULT_BANNER_INTERVAL_MS;
  let bannerEventsBound = false;
  let bannerSuppressClick = false;
  let bannerUserPaused = false;
  let bannerCollapsed = true;

  const els = {
    searchForm: document.getElementById('searchForm'),
    searchInput: document.getElementById('searchInput'),
    searchClearBtn: document.getElementById('searchClearBtn'),
    categoryNavList: document.getElementById('categoryNavList'),
    storeCategorySelect: document.getElementById('storeCategorySelect'),
    homeBannerSection: document.getElementById('homeBannerSection'),
    homeBannerShell: document.getElementById('homeBannerShell'),
    homeBannerTrack: document.getElementById('homeBannerTrack'),
    homeBannerDots: document.getElementById('homeBannerDots'),
    homeBannerPrevBtn: document.getElementById('homeBannerPrevBtn'),
    homeBannerNextBtn: document.getElementById('homeBannerNextBtn'),
    homeBannerPauseBtn: document.getElementById('homeBannerPauseBtn'),
    heroSection: document.getElementById('heroSection'),
    heroStatTotal: document.getElementById('heroStatTotal'),
    heroBtnExplore: document.getElementById('heroBtnExplore'),
    trustStripSection: document.getElementById('trustStripSection'),
    faqSection: document.getElementById('faqSection'),
    faqList: document.getElementById('faqList'),
    brandResetLink: document.getElementById('brandResetLink'),
    originTabs: document.querySelectorAll('.origin-tab'),
    countTodos: document.getElementById('countTodos'),
    countBrindes: document.getElementById('countBrindes'),
    countProprio: document.getElementById('countProprio'),
    chkSomenteEstoque: document.getElementById('chkSomenteEstoque'),
    chkPontaEstoque: document.getElementById('chkPontaEstoque'),
    storeColorSelect: document.getElementById('storeColorSelect'),
    sortSelect: document.getElementById('sortSelect'),
    resultsCount: document.getElementById('resultsCount'),
    activeFiltersRow: document.getElementById('activeFiltersRow'),
    productsGrid: document.getElementById('productsGrid'),
    paginationBar: document.getElementById('paginationBar'),
    catalogoAnchor: document.getElementById('catalogoAnchor'),
    footerYear: document.getElementById('footerYear'),
    footerLinkAll: document.getElementById('footerLinkAll'),
    footerLinkProprios: document.getElementById('footerLinkProprios'),
    footerLinkVisual: document.getElementById('footerLinkVisual'),
    footerLinkPonta: document.getElementById('footerLinkPonta')
  };

  function getActiveHomeBanners() {
    const settings = App.config.settings || {};
    if (settings.showHomeBanner === false) return [];
    const list = Array.isArray(settings.homeBannerImages) ? settings.homeBannerImages : [];
    return list.filter((b) => b && b.ativo !== false && String(b.imagem || '').trim()).slice(0, 10);
  }

  function isPropriosAlias(catName) {
    const clean = String(catName || '').trim().toLowerCase();
    return clean === 'produtos próprios' || clean === 'produtos proprios';
  }

  function readFiltersFromUrl() {
    const params = new URLSearchParams(window.location.search);
    filters.busca = params.get('busca') || '';
    filters.categoria = params.get('categoria') || '';
    filters.cor = params.get('cor') || '';
    const origemParam = (params.get('origem') || 'todos').toLowerCase();
    filters.origem = origemParam === 'proprio'
      ? 'proprio'
      : origemParam === 'brindes' || origemParam === 'xbz'
      ? 'brindes'
      : 'todos';
    if (isPropriosAlias(filters.categoria)) {
      filters.origem = 'proprio';
      filters.categoria = '';
    }
    const ordParam = (params.get('ordenar') || 'relevancia').toLowerCase();
    filters.ordenar = ['relevancia', 'nome-asc', 'nome-desc', 'cores-desc'].includes(ordParam) ? ordParam : 'relevancia';
    filters.somenteEstoque = params.get('somenteEstoque') === '1' || params.get('somenteEstoque') === 'true';
    filters.pontaDeEstoque = params.get('pontaDeEstoque') === '1' || params.get('pontaDeEstoque') === 'true';
    filters.pagina = Math.max(1, parseInt(params.get('pagina') || '1', 10) || 1);
  }

  function syncUrlWithFilters(replace = false) {
    const params = new URLSearchParams();
    if (filters.busca) params.set('busca', filters.busca);
    if (filters.categoria) params.set('categoria', filters.categoria);
    if (filters.cor) params.set('cor', filters.cor);
    if (filters.origem && filters.origem !== 'todos') params.set('origem', filters.origem);
    if (filters.ordenar && filters.ordenar !== 'relevancia') params.set('ordenar', filters.ordenar);
    if (filters.somenteEstoque) params.set('somenteEstoque', '1');
    if (filters.pontaDeEstoque) params.set('pontaDeEstoque', '1');
    if (filters.pagina > 1) params.set('pagina', String(filters.pagina));

    const query = params.toString();
    const newUrl = query ? `/?${query}` : '/';
    if (replace) {
      window.history.replaceState(null, '', newUrl);
    } else {
      window.history.pushState(null, '', newUrl);
    }
  }

  function syncControlsFromFilters() {
    els.searchInput.value = filters.busca;
    els.searchClearBtn.classList.toggle('visible', Boolean(filters.busca));
    els.chkSomenteEstoque.checked = filters.somenteEstoque;
    els.chkPontaEstoque.checked = filters.pontaDeEstoque;
    if (els.sortSelect) {
      els.sortSelect.value = filters.ordenar;
      els.sortSelect.classList.toggle('is-filtered', filters.ordenar !== 'relevancia');
    }
    if (els.storeColorSelect) {
      els.storeColorSelect.value = filters.cor;
      els.storeColorSelect.classList.toggle('is-filtered', Boolean(filters.cor));
    }

    els.originTabs.forEach((tab) => {
      const isActive = tab.getAttribute('data-origin') === filters.origem;
      tab.classList.toggle('active', isActive);
      tab.setAttribute('aria-selected', String(isActive));
    });

    const activeBanners = getActiveHomeBanners();
    const hasBannerImages = activeBanners.length > 0;
    const heroEnabled = App.config.settings?.showHero !== false;
    const hasActiveFilter =
      Boolean(filters.busca) ||
      Boolean(filters.categoria) ||
      Boolean(filters.cor) ||
      filters.origem !== 'todos' ||
      filters.pontaDeEstoque ||
      filters.pagina > 1;

    bannerCollapsed = !hasBannerImages || hasActiveFilter;
    els.homeBannerSection?.classList.toggle('is-collapsed', bannerCollapsed);
    els.heroSection?.classList.toggle('is-collapsed', hasBannerImages || !heroEnabled || hasActiveFilter);
    els.trustStripSection?.classList.toggle('is-collapsed', hasActiveFilter);
    if (bannerCollapsed) clearInterval(bannerTimer);
    else startBannerAutoplay();

    updateCategoryActiveState();
    renderTopCategoryNav();
  }

  function renderTopCategoryNav() {
    if (!els.categoryNavList || allCategories.length === 0) return;
    App.renderCategoryNav(
      els.categoryNavList,
      allCategories,
      { categoria: filters.categoria, origem: filters.origem },
      ({ origem, categoria }) => {
        filters.busca = '';
        filters.cor = '';
        filters.pontaDeEstoque = false;
        filters.origem = origem || 'todos';
        filters.categoria = categoria || '';
        filters.pagina = 1;
        applyAndLoad(true);
      }
    );
  }

  function getCategoriesForOrigin(origin) {
    return allCategories
      .filter((cat) => cat && !cat.destaque && !isPropriosAlias(cat.nome))
      .map((cat) => {
        const count =
          origin === 'brindes'
            ? Number(cat.totalBrindes ?? cat.total ?? 0)
            : origin === 'proprio'
            ? Number(cat.totalProprio ?? 0)
            : Number(cat.total ?? 0);
        return { ...cat, visibleCount: count };
      })
      .filter((cat) => cat.visibleCount > 0);
  }

  function updateCategoryActiveState() {
    if (!els.storeCategorySelect) return;
    if (allCategories.length > 0) {
      renderStoreCategorySelect();
      return;
    }
    els.storeCategorySelect.value = filters.categoria || '';
    els.storeCategorySelect.classList.toggle('is-filtered', Boolean(filters.categoria));
  }

  function createSelectOption(value, label) {
    const opt = document.createElement('option');
    opt.value = String(value || '');
    opt.textContent = String(label || '');
    return opt;
  }

  function renderStoreColorSelect(colors) {
    if (!els.storeColorSelect || !Array.isArray(colors)) return;
    colorsRendered = true;

    const frag = document.createDocumentFragment();
    frag.appendChild(createSelectOption('', 'Cor: Todas'));
    for (const c of colors.slice(0, 14)) {
      frag.appendChild(createSelectOption(c.nome, `Cor: ${c.nome}`));
    }
    els.storeColorSelect.replaceChildren(frag);
    if (filters.cor) {
      const match = Array.from(els.storeColorSelect.options).find(
        (o) => o.value.toLowerCase() === filters.cor.toLowerCase()
      );
      if (match) els.storeColorSelect.value = match.value;
    }
    els.storeColorSelect.classList.toggle('is-filtered', Boolean(els.storeColorSelect.value));
  }

  function renderStoreCategorySelect(categories) {
    if (Array.isArray(categories)) {
      allCategories = categories;
    }
    if (!els.storeCategorySelect) return;

    const list = getCategoriesForOrigin(filters.origem);
    const frag = document.createDocumentFragment();
    frag.appendChild(createSelectOption('', 'Categoria: Todas'));
    for (const cat of list) {
      frag.appendChild(
        createSelectOption(cat.nome, `${cat.nome} (${cat.visibleCount.toLocaleString('pt-BR')})`)
      );
    }

    if (
      filters.categoria &&
      !list.some((c) => c.nome.toLowerCase() === filters.categoria.toLowerCase())
    ) {
      frag.appendChild(createSelectOption(filters.categoria, filters.categoria));
    }

    els.storeCategorySelect.replaceChildren(frag);
    if (filters.categoria) {
      const match = Array.from(els.storeCategorySelect.options).find(
        (o) => o.value.toLowerCase() === filters.categoria.toLowerCase()
      );
      els.storeCategorySelect.value = match ? match.value : '';
    } else {
      els.storeCategorySelect.value = '';
    }
    els.storeCategorySelect.classList.toggle('is-filtered', Boolean(els.storeCategorySelect.value));
  }

  function renderSkeletons() {
    const cards = Array.from({ length: 8 })
      .map(
        () => `
      <div class="skeleton-card" aria-hidden="true">
        <div class="skeleton-box skeleton-img"></div>
        <div class="skeleton-box skeleton-line short"></div>
        <div class="skeleton-box skeleton-line med"></div>
        <div class="skeleton-box skeleton-line short"></div>
        <div class="skeleton-box skeleton-line btn-sk"></div>
      </div>
    `
      )
      .join('');
    els.productsGrid.innerHTML = cards;
  }

  function renderActiveChips() {
    const chips = [];

    if (filters.busca) {
      chips.push(`
        <span class="filter-chip">
          Busca: "${App.escapeHtml(filters.busca)}"
          <button type="button" data-clear-filter="busca" aria-label="Remover busca">&times;</button>
        </span>
      `);
    }
    if (filters.categoria) {
      chips.push(`
        <span class="filter-chip">
          ${App.escapeHtml(filters.categoria)}
          <button type="button" data-clear-filter="categoria" aria-label="Remover categoria">&times;</button>
        </span>
      `);
    }
    if (filters.cor) {
      chips.push(`
        <span class="filter-chip">
          Cor: ${App.escapeHtml(filters.cor)}
          <button type="button" data-clear-filter="cor" aria-label="Remover cor">&times;</button>
        </span>
      `);
    }
    if (filters.origem !== 'todos') {
      const label = filters.origem === 'proprio' ? 'Linha Própria' : 'Brindes';
      chips.push(`
        <span class="filter-chip">
          ${label}
          <button type="button" data-clear-filter="origem" aria-label="Remover origem">&times;</button>
        </span>
      `);
    }
    if (filters.somenteEstoque) {
      chips.push(`
        <span class="filter-chip">
          Em estoque
          <button type="button" data-clear-filter="somenteEstoque" aria-label="Remover estoque">&times;</button>
        </span>
      `);
    }
    if (filters.pontaDeEstoque) {
      chips.push(`
        <span class="filter-chip">
          Ponta de estoque
          <button type="button" data-clear-filter="pontaDeEstoque" aria-label="Remover ponta">&times;</button>
        </span>
      `);
    }

    if (chips.length > 0) {
      chips.push('<button type="button" class="clear-all-link" id="clearAllFiltersBtn">Limpar filtros</button>');
    }

    els.activeFiltersRow.innerHTML = chips.join('');

    els.activeFiltersRow.querySelectorAll('[data-clear-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-clear-filter');
        if (key === 'busca') filters.busca = '';
        if (key === 'categoria') filters.categoria = '';
        if (key === 'cor') filters.cor = '';
        if (key === 'origem') filters.origem = 'todos';
        if (key === 'somenteEstoque') filters.somenteEstoque = false;
        if (key === 'pontaDeEstoque') filters.pontaDeEstoque = false;
        filters.pagina = 1;
        applyAndLoad(false);
      });
    });

    document.getElementById('clearAllFiltersBtn')?.addEventListener('click', resetAllFilters);
  }

  function renderPagination(currentPage, totalPages) {
    if (totalPages <= 1) {
      els.paginationBar.innerHTML = '';
      return;
    }

    const pages = [];
    const pushPage = (p) => {
      if (!pages.includes(p)) pages.push(p);
    };

    pushPage(1);
    for (let p = Math.max(2, currentPage - 2); p <= Math.min(totalPages - 1, currentPage + 2); p++) {
      pushPage(p);
    }
    pushPage(totalPages);

    const html = [];
    html.push(
      `<button type="button" class="page-btn" data-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>&larr; Anterior</button>`
    );

    let prev = 0;
    for (const p of pages) {
      if (prev && p - prev > 1) {
        html.push('<span class="page-ellipsis">...</span>');
      }
      html.push(
        `<button type="button" class="page-btn ${p === currentPage ? 'active' : ''}" data-page="${p}" ${p === currentPage ? 'aria-current="page"' : ''}>${p}</button>`
      );
      prev = p;
    }

    html.push(
      `<button type="button" class="page-btn" data-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>Próxima &rarr;</button>`
    );

    els.paginationBar.innerHTML = html.join('');
    els.paginationBar.querySelectorAll('[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextPage = parseInt(btn.getAttribute('data-page'), 10);
        if (!Number.isNaN(nextPage) && nextPage >= 1 && nextPage <= totalPages && nextPage !== filters.pagina) {
          filters.pagina = nextPage;
          applyAndLoad(true);
        }
      });
    });
  }

  function scrollToCatalog() {
    if (!els.catalogoAnchor) return;
    const top = els.catalogoAnchor.getBoundingClientRect().top + window.scrollY - 96;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }

  function resetAllFilters() {
    filters.busca = '';
    filters.categoria = '';
    filters.cor = '';
    filters.origem = 'todos';
    filters.ordenar = 'relevancia';
    filters.somenteEstoque = false;
    filters.pontaDeEstoque = false;
    filters.pagina = 1;
    applyAndLoad(false);
  }

  async function fetchCatalog() {
    const reqId = ++latestRequestId;
    renderSkeletons();
    renderActiveChips();

    const params = new URLSearchParams({
      pagina: String(filters.pagina),
      limite: String(PAGE_LIMIT),
      origem: filters.origem,
      ordenar: filters.ordenar
    });
    if (filters.busca) params.set('busca', filters.busca);
    if (filters.categoria) params.set('categoria', filters.categoria);
    if (filters.cor) params.set('cor', filters.cor);
    if (filters.somenteEstoque) params.set('somenteEstoque', 'true');
    if (filters.pontaDeEstoque) params.set('pontaDeEstoque', 'true');

    try {
      const res = await fetch(`/api/catalogo?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      if (reqId !== latestRequestId) return;

      if (allCategories.length === 0 && Array.isArray(data.categorias)) {
        renderStoreCategorySelect(data.categorias);
        renderTopCategoryNav();
      } else {
        updateCategoryActiveState();
        renderTopCategoryNav();
      }

      if (!colorsRendered && Array.isArray(data.coresDisponiveis)) {
        renderStoreColorSelect(data.coresDisponiveis);
      }

      if (data.totaisOrigem) {
        els.countTodos.textContent = data.totaisOrigem.todos.toLocaleString('pt-BR');
        if (els.countBrindes) {
          const totalBrindes = data.totaisOrigem.brindes ?? data.totaisOrigem.xbz ?? 0;
          els.countBrindes.textContent = totalBrindes.toLocaleString('pt-BR');
        }
        els.countProprio.textContent = data.totaisOrigem.proprio.toLocaleString('pt-BR');
        if (els.heroStatTotal && data.totaisOrigem.todos > 0) {
          els.heroStatTotal.textContent = `+${data.totaisOrigem.todos.toLocaleString('pt-BR')}`;
        }
      }

      const startIdx = data.total === 0 ? 0 : (data.pagina - 1) * data.limite + 1;
      const endIdx = Math.min(data.total, data.pagina * data.limite);

      if (data.total === 0) {
        els.resultsCount.innerHTML = 'Nenhum produto encontrado com os filtros selecionados.';
        els.productsGrid.innerHTML = `
          <div class="empty-state">
            <div class="empty-state-icon">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            </div>
            <h3>Nenhum produto encontrado</h3>
            <p>Tente buscar por outro termo (ex.: "garrafa", "banner", "caneta", "placa", "kit") ou remova os filtros ativos.</p>
            <button type="button" class="btn btn-primary" id="emptyResetBtn">Ver Catálogo Completo</button>
          </div>
        `;
        document.getElementById('emptyResetBtn')?.addEventListener('click', resetAllFilters);
        els.paginationBar.innerHTML = '';
        return;
      }

      els.resultsCount.innerHTML = `Exibindo <strong>${startIdx}–${endIdx}</strong> de <strong>${data.total.toLocaleString('pt-BR')}</strong> produtos`;
      els.productsGrid.innerHTML = data.itens.map((p) => App.renderProductCard(p)).join('');
      renderPagination(data.pagina, data.totalPaginas);
    } catch (_) {
      if (reqId !== latestRequestId) return;
      els.resultsCount.textContent = 'Não foi possível carregar o catálogo.';
      els.productsGrid.innerHTML = `
        <div class="empty-state">
          <h3>Erro temporário ao carregar produtos</h3>
          <p>Verifique sua conexão e tente atualizar a página.</p>
          <button type="button" class="btn btn-primary" data-reload-page>Tentar Novamente</button>
        </div>
      `;
      els.paginationBar.innerHTML = '';
    }
  }

  function applyAndLoad(shouldScroll = false) {
    syncControlsFromFilters();
    syncUrlWithFilters(false);
    fetchCatalog();
    if (shouldScroll) {
      scrollToCatalog();
    }
  }

  // ==========================================================================
  // Carrossel / Banner Principal de Imagens (1 estática ou 2 a 10 no carrossel)
  // ==========================================================================

  function goToBannerSlide(nextIdx) {
    if (bannerCount <= 1 || !els.homeBannerTrack) return;
    bannerIndex = ((nextIdx % bannerCount) + bannerCount) % bannerCount;
    els.homeBannerTrack.style.transform = `translateX(-${bannerIndex * 100}%)`;
    els.homeBannerDots?.querySelectorAll('.home-banner-dot').forEach((dot, i) => {
      dot.classList.toggle('active', i === bannerIndex);
      dot.setAttribute('aria-current', i === bannerIndex ? 'true' : 'false');
    });
  }

  function startBannerAutoplay() {
    clearInterval(bannerTimer);
    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (bannerCount <= 1 || bannerUserPaused || bannerCollapsed || document.hidden || reducedMotion) return;
    bannerTimer = setInterval(() => {
      goToBannerSlide(bannerIndex + 1);
    }, bannerIntervalMs);
  }

  function scrollToElementById(id) {
    const el = document.getElementById(id);
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - 96;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }

  function describeBannerAction(rawAction) {
    const raw = String(rawAction || '').trim();
    if (!raw) return '';
    if (raw.startsWith('categoria:')) {
      return `Abrir categoria: ${raw.slice('categoria:'.length).trim()}`;
    }
    if (raw.startsWith('busca:')) {
      return `Pesquisar no catálogo: ${raw.slice('busca:'.length).trim()}`;
    }
    if (raw.startsWith('origem:')) {
      const o = raw.slice('origem:'.length).trim().toLowerCase();
      if (o === 'proprio') return 'Abrir Linha Própria';
      if (o === 'brindes' || o === 'xbz') return 'Abrir Brindes Corporativos';
      return 'Ver todos os produtos';
    }
    if (raw === 'ponta:1' || raw === 'ponta') return 'Abrir Ponta de Estoque';
    if (raw.startsWith('secao:')) {
      const s = raw.slice('secao:'.length).trim();
      if (s === 'como-funciona') return 'Ir para Como funciona o orçamento';
      if (s === 'faq') return 'Ir para Perguntas Frequentes';
      return 'Explorar catálogo';
    }
    if (raw === 'whatsapp') return 'Solicitar orçamento no WhatsApp';
    return 'Abrir link do destaque';
  }

  function executeBannerAction(rawAction) {
    if (bannerSuppressClick) {
      bannerSuppressClick = false;
      return;
    }
    const raw = String(rawAction || '').trim();
    if (!raw) return;

    if (raw.startsWith('categoria:')) {
      const targetCat = raw.slice('categoria:'.length).trim();
      filters.busca = '';
      filters.cor = '';
      filters.pontaDeEstoque = false;
      if (isPropriosAlias(targetCat)) {
        filters.origem = 'proprio';
        filters.categoria = '';
      } else {
        filters.origem = 'todos';
        filters.categoria = targetCat;
      }
      filters.pagina = 1;
      applyAndLoad(true);
    } else if (raw.startsWith('busca:')) {
      filters.categoria = '';
      filters.cor = '';
      filters.origem = 'todos';
      filters.pontaDeEstoque = false;
      filters.busca = raw.slice('busca:'.length).trim();
      filters.pagina = 1;
      applyAndLoad(true);
    } else if (raw.startsWith('origem:')) {
      filters.categoria = '';
      filters.busca = '';
      filters.cor = '';
      filters.pontaDeEstoque = false;
      const targetOrigin = raw.slice('origem:'.length).trim().toLowerCase();
      filters.origem = targetOrigin === 'proprio'
        ? 'proprio'
        : targetOrigin === 'brindes' || targetOrigin === 'xbz'
        ? 'brindes'
        : 'todos';
      filters.pagina = 1;
      applyAndLoad(true);
    } else if (raw === 'ponta:1' || raw === 'ponta') {
      filters.categoria = '';
      filters.busca = '';
      filters.cor = '';
      filters.origem = 'todos';
      filters.pontaDeEstoque = true;
      filters.pagina = 1;
      applyAndLoad(true);
    } else if (raw.startsWith('secao:')) {
      const sec = raw.slice('secao:'.length).trim().toLowerCase();
      if (sec === 'como-funciona') {
        scrollToElementById('comoFunciona');
      } else if (sec === 'faq') {
        scrollToElementById('faqSection');
      } else {
        scrollToCatalog();
      }
    } else if (raw === 'whatsapp') {
      App.trackEvent('whatsapp_general');
      window.open(App.buildGeneralWhatsAppUrl(), '_blank', 'noopener,noreferrer');
    } else if (/^https?:\/\//i.test(raw)) {
      window.open(raw, '_blank', 'noopener,noreferrer');
    } else if (raw.startsWith('/') && !raw.startsWith('//')) {
      window.location.href = raw;
    } else {
      scrollToCatalog();
    }
  }

  function renderHomeBannerCarousel() {
    const settings = App.config.settings || {};
    const banners = getActiveHomeBanners();
    bannerCount = banners.length;
    bannerIndex = 0;

    const rawInterval = parseInt(settings.homeBannerIntervalMs, 10);
    bannerIntervalMs = Number.isFinite(rawInterval)
      ? Math.min(15000, Math.max(2000, rawInterval))
      : DEFAULT_BANNER_INTERVAL_MS;

    clearInterval(bannerTimer);

    if (!els.homeBannerTrack || bannerCount === 0) {
      els.homeBannerSection?.classList.add('is-collapsed');
      return;
    }

    els.homeBannerTrack.style.transform = 'translateX(0%)';
    els.homeBannerTrack.innerHTML = banners
      .map((b, idx) => {
        const actionStr = String(b.linkAcao || '').trim();
        const hasAction = Boolean(actionStr);
        const alt = b.alt || `Banner ${idx + 1} — ${App.config.storeName}`;
        const actionTitle = hasAction ? describeBannerAction(actionStr) : '';
        return `
          <div
            class="home-banner-slide ${hasAction ? 'is-clickable' : ''}"
            data-banner-action="${App.escapeHtml(actionStr)}"
            ${hasAction ? `role="button" tabindex="0" title="${App.escapeHtml(actionTitle)}" aria-label="${App.escapeHtml(alt)} — ${App.escapeHtml(actionTitle)}"` : ''}
          >
            <img
              src="${App.escapeHtml(b.imagem)}"
              alt="${App.escapeHtml(alt)}"
              loading="${idx === 0 ? 'eager' : 'lazy'}"
              decoding="async"
              ${idx === 0 ? 'fetchpriority="high"' : ''}
            >
          </div>
        `;
      })
      .join('');

    // Se houver apenas 1 imagem: fica 100% estática (sem setas, sem dots, sem rotação)
    if (bannerCount <= 1) {
      if (els.homeBannerPrevBtn) els.homeBannerPrevBtn.style.display = 'none';
      if (els.homeBannerNextBtn) els.homeBannerNextBtn.style.display = 'none';
      if (els.homeBannerPauseBtn) els.homeBannerPauseBtn.style.display = 'none';
      if (els.homeBannerDots) els.homeBannerDots.innerHTML = '';
    } else {
      if (els.homeBannerPrevBtn) els.homeBannerPrevBtn.style.display = '';
      if (els.homeBannerNextBtn) els.homeBannerNextBtn.style.display = '';
      if (els.homeBannerPauseBtn) els.homeBannerPauseBtn.style.display = '';
      if (els.homeBannerDots) {
        els.homeBannerDots.innerHTML = banners
          .map(
            (_, idx) =>
              `<button type="button" class="home-banner-dot ${idx === 0 ? 'active' : ''}" data-banner-dot="${idx}" aria-label="Ir para imagem ${idx + 1}" aria-current="${idx === 0 ? 'true' : 'false'}"></button>`
          )
          .join('');
      }
    }

    els.homeBannerTrack.querySelectorAll('.home-banner-slide.is-clickable').forEach((slide) => {
      const action = slide.getAttribute('data-banner-action') || '';
      slide.addEventListener('click', () => executeBannerAction(action));
      slide.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          executeBannerAction(action);
        }
      });
    });

    els.homeBannerDots?.querySelectorAll('[data-banner-dot]').forEach((dot) => {
      dot.addEventListener('click', () => {
        goToBannerSlide(parseInt(dot.getAttribute('data-banner-dot'), 10) || 0);
        startBannerAutoplay();
      });
    });

    if (!bannerEventsBound) {
      bannerEventsBound = true;

      els.homeBannerPrevBtn?.addEventListener('click', () => {
        goToBannerSlide(bannerIndex - 1);
        startBannerAutoplay();
      });

      els.homeBannerNextBtn?.addEventListener('click', () => {
        goToBannerSlide(bannerIndex + 1);
        startBannerAutoplay();
      });

      els.homeBannerShell?.addEventListener('mouseenter', () => clearInterval(bannerTimer));
      els.homeBannerShell?.addEventListener('mouseleave', startBannerAutoplay);
      els.homeBannerShell?.addEventListener('focusin', () => clearInterval(bannerTimer));
      els.homeBannerShell?.addEventListener('focusout', startBannerAutoplay);

      els.homeBannerPauseBtn?.addEventListener('click', () => {
        bannerUserPaused = !bannerUserPaused;
        els.homeBannerPauseBtn.setAttribute('aria-pressed', String(bannerUserPaused));
        els.homeBannerPauseBtn.setAttribute(
          'aria-label',
          bannerUserPaused ? 'Retomar rotação de banners' : 'Pausar rotação de banners'
        );
        els.homeBannerPauseBtn.textContent = bannerUserPaused ? 'Retomar' : 'Pausar';
        if (bannerUserPaused) clearInterval(bannerTimer);
        else startBannerAutoplay();
      });

      document.addEventListener('visibilitychange', () => {
        if (document.hidden) clearInterval(bannerTimer);
        else startBannerAutoplay();
      });

      // Suporte a swipe horizontal no celular/tablet
      let touchStartX = 0;
      els.homeBannerShell?.addEventListener(
        'touchstart',
        (e) => {
          touchStartX = e.touches?.[0]?.clientX || 0;
          clearInterval(bannerTimer);
        },
        { passive: true }
      );
      els.homeBannerShell?.addEventListener(
        'touchend',
        (e) => {
          const endX = e.changedTouches?.[0]?.clientX || 0;
          const diff = endX - touchStartX;
          if (bannerCount > 1 && Math.abs(diff) > 40) {
            bannerSuppressClick = true;
            setTimeout(() => { bannerSuppressClick = false; }, 250);
            goToBannerSlide(diff < 0 ? bannerIndex + 1 : bannerIndex - 1);
          }
          startBannerAutoplay();
        },
        { passive: true }
      );
    }

    startBannerAutoplay();
  }

  function renderFaqSection() {
    const settings = App.config.settings || {};
    const items = Array.isArray(settings.faqItems) ? settings.faqItems : [];
    if (!els.faqSection || !els.faqList || settings.showFaq === false || items.length === 0) {
      if (els.faqSection) els.faqSection.style.display = 'none';
      return;
    }

    els.faqSection.style.display = 'block';
    els.faqList.innerHTML = items
      .map(
        (item, idx) => `
      <details class="faq-item" ${idx === 0 ? 'open' : ''}>
        <summary>
          <span>${App.escapeHtml(item.pergunta)}</span>
          <span class="faq-chevron" aria-hidden="true">+</span>
        </summary>
        <div class="faq-answer">${App.escapeHtml(item.resposta)}</div>
      </details>
    `
      )
      .join('');
  }

  function bindEvents() {
    App.attachSearchAutocomplete(els.searchInput, els.searchForm, (chosenCat) => {
      filters.busca = '';
      if (isPropriosAlias(chosenCat)) {
        filters.origem = 'proprio';
        filters.categoria = '';
      } else {
        filters.origem = 'todos';
        filters.categoria = chosenCat;
      }
      filters.pagina = 1;
      applyAndLoad(true);
    });

    els.searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      clearTimeout(debounceTimer);
      filters.busca = els.searchInput.value.trim();
      filters.pagina = 1;
      applyAndLoad(true);
    });

    els.searchInput.addEventListener('input', () => {
      const val = els.searchInput.value.trim();
      els.searchClearBtn.classList.toggle('visible', Boolean(val));
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (val !== filters.busca) {
          filters.busca = val;
          filters.pagina = 1;
          syncControlsFromFilters();
          syncUrlWithFilters(true);
          fetchCatalog();
        }
      }, 360);
    });

    els.searchClearBtn.addEventListener('click', () => {
      els.searchInput.value = '';
      filters.busca = '';
      filters.pagina = 1;
      applyAndLoad(false);
      els.searchInput.focus();
    });

    els.originTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const origem = tab.getAttribute('data-origin') || 'todos';
        filters.origem = origem;
        if (filters.categoria && allCategories.length > 0) {
          const validCats = getCategoriesForOrigin(origem);
          const stillValid = validCats.some(
            (c) => c.nome.toLowerCase() === filters.categoria.toLowerCase()
          );
          if (!stillValid) {
            filters.categoria = '';
          }
        }
        filters.pagina = 1;
        applyAndLoad(false);
      });
    });

    els.storeCategorySelect?.addEventListener('change', () => {
      filters.categoria = els.storeCategorySelect.value || '';
      filters.pagina = 1;
      applyAndLoad(false);
    });

    els.storeColorSelect?.addEventListener('change', () => {
      filters.cor = els.storeColorSelect.value || '';
      filters.pagina = 1;
      applyAndLoad(false);
    });

    els.chkSomenteEstoque.addEventListener('change', () => {
      filters.somenteEstoque = els.chkSomenteEstoque.checked;
      filters.pagina = 1;
      applyAndLoad(false);
    });

    els.chkPontaEstoque.addEventListener('change', () => {
      filters.pontaDeEstoque = els.chkPontaEstoque.checked;
      filters.pagina = 1;
      applyAndLoad(false);
    });

    els.sortSelect?.addEventListener('change', () => {
      filters.ordenar = els.sortSelect.value;
      filters.pagina = 1;
      applyAndLoad(false);
    });

    els.heroBtnExplore?.addEventListener('click', () => {
      scrollToCatalog();
    });

    els.brandResetLink.addEventListener('click', (e) => {
      e.preventDefault();
      resetAllFilters();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    els.footerLinkAll?.addEventListener('click', (e) => {
      e.preventDefault();
      resetAllFilters();
      scrollToCatalog();
    });

    els.footerLinkProprios?.addEventListener('click', (e) => {
      e.preventDefault();
      filters.busca = '';
      filters.categoria = '';
      filters.cor = '';
      filters.origem = 'proprio';
      filters.pontaDeEstoque = false;
      filters.pagina = 1;
      applyAndLoad(true);
    });

    els.footerLinkVisual?.addEventListener('click', (e) => {
      e.preventDefault();
      filters.busca = '';
      filters.categoria = 'Comunicação Visual';
      filters.cor = '';
      filters.origem = 'todos';
      filters.pontaDeEstoque = false;
      filters.pagina = 1;
      applyAndLoad(true);
    });

    els.footerLinkPonta?.addEventListener('click', (e) => {
      e.preventDefault();
      filters.busca = '';
      filters.categoria = '';
      filters.cor = '';
      filters.origem = 'todos';
      filters.pontaDeEstoque = true;
      filters.pagina = 1;
      applyAndLoad(true);
    });

    document.querySelectorAll('[data-footer-cat]').forEach((link) => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        filters.busca = '';
        filters.origem = 'todos';
        filters.cor = '';
        filters.pontaDeEstoque = false;
        filters.categoria = link.getAttribute('data-footer-cat') || '';
        filters.pagina = 1;
        applyAndLoad(true);
      });
    });

    window.addEventListener('popstate', () => {
      readFiltersFromUrl();
      syncControlsFromFilters();
      fetchCatalog();
    });
  }

  async function init() {
    if (els.footerYear) els.footerYear.textContent = String(new Date().getFullYear());
    App.initBagDrawer();
    App.initWhatsAppFab();
    readFiltersFromUrl();
    bindEvents();

    // Executa configuração e catálogo em paralelo para melhorar LCP
    const configPromise = App.loadConfig().then(() => {
      if (App.config.storeName) {
        document.title = `${App.config.storeName} | Brindes Corporativos & Comunicação Visual`;
      }
      renderHomeBannerCarousel();
      renderFaqSection();
      syncControlsFromFilters();
    });

    const catalogPromise = fetchCatalog();
    App.trackEvent('page_view');
    await Promise.all([configPromise, catalogPromise]);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
