'use strict';

(function (global) {
  const App = global.CatalogoApp;

  const state = {
    initialized: false,
    getSecret: () => '',
    notify: () => {},
    onCatalogChanged: () => {},
    debounceTimer: null
  };

  let els = {};

  function getEls() {
    els = {
      statViews: document.getElementById('radarStatViews'),
      statSearches: document.getElementById('radarStatSearches'),
      statWa: document.getElementById('radarStatWa'),
      statPdf: document.getElementById('radarStatPdf'),
      topSearchesList: document.getElementById('radarTopSearches'),
      zeroSearchesList: document.getElementById('radarZeroSearches'),
      topProductsList: document.getElementById('radarTopProducts'),
      resetAnalyticsBtn: document.getElementById('radarResetBtn'),
      chkHideNoImg: document.getElementById('curChkHideNoImg'),
      curHiddenCountLabel: document.getElementById('curHiddenCountLabel'),
      curSearchInput: document.getElementById('curSearchXbzInput'),
      curSearchResults: document.getElementById('curSearchResults'),
      curFeaturedList: document.getElementById('curFeaturedList'),
      curHiddenList: document.getElementById('curHiddenList')
    };
  }

  async function apiJson(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      credentials: 'same-origin',
      headers: Object.assign({}, options.headers || {})
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  async function loadAnalytics() {
    try {
      const data = await apiJson('/api/admin/analytics');
      const a = data.analytics || {};
      const t = a.totals || {};

      if (els.statViews) els.statViews.textContent = (t.productViews || 0).toLocaleString('pt-BR');
      if (els.statSearches) els.statSearches.textContent = (t.searches || 0).toLocaleString('pt-BR');
      if (els.statWa) els.statWa.textContent = (t.whatsappTotal || 0).toLocaleString('pt-BR');
      if (els.statPdf) els.statPdf.textContent = (t.bagPdfDownloads || 0).toLocaleString('pt-BR');

      if (els.topSearchesList) {
        const list = a.topSearches || [];
        els.topSearchesList.innerHTML =
          list.length === 0
            ? '<div style="font-size:0.82rem; color:var(--text-muted);">Ainda sem buscas registradas.</div>'
            : list
                .map(
                  (s) => `
              <div class="radar-list-item">
                <span><strong>${App.escapeHtml(s.term)}</strong></span>
                <span class="badge badge-xbz">${s.count}x</span>
              </div>
            `
                )
                .join('');
      }

      if (els.zeroSearchesList) {
        const list = a.zeroResultSearches || [];
        els.zeroSearchesList.innerHTML =
          list.length === 0
            ? '<div style="font-size:0.82rem; color:var(--text-muted);">Nenhuma busca sem resultado até o momento.</div>'
            : list
                .map(
                  (s) => `
              <div class="radar-list-item">
                <span>${App.escapeHtml(s.term)}</span>
                <span class="badge badge-ponta">${s.zeroResults}x sem item</span>
              </div>
            `
                )
                .join('');
      }

      if (els.topProductsList) {
        const list = a.topProducts || [];
        els.topProductsList.innerHTML =
          list.length === 0
            ? '<div style="font-size:0.82rem; color:var(--text-muted);">Ainda sem visualizações de produtos registradas.</div>'
            : list
                .map(
                  (p) => `
              <div class="radar-list-item">
                <a href="/produto?id=${encodeURIComponent(p.codigo)}" target="_blank" style="font-weight:700; color:var(--primary); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                  ${App.escapeHtml(App.formatProductName(p.nome))} <span style="color:var(--text-muted); font-weight:600;">(${App.escapeHtml(p.codigo)})</span>
                </a>
                <span class="badge badge-exclusivo">${p.count} views</span>
              </div>
            `
                )
                .join('');
      }
    } catch (err) {
      state.notify(`Erro ao carregar radar: ${err.message}`, 'error');
    }
  }

  function formatAdminBRL(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val)) || Number(val) <= 0) return '';
    return `R$ ${Number(val).toFixed(2).replace('.', ',')}`;
  }

  async function loadCuration(busca = '') {
    try {
      const q = busca ? `?busca=${encodeURIComponent(busca)}` : '';
      const data = await apiJson(`/api/admin/curadoria${q}`);
      const c = data.curation || {};

      if (els.chkHideNoImg) els.chkHideNoImg.checked = Boolean(c.hideWithoutImage);
      if (els.curHiddenCountLabel) {
        els.curHiddenCountLabel.textContent = `${data.xbzOcultosTotal || 0} produto(s) XBZ oculto(s) atualmente da vitrine pública`;
      }

      renderCurationSideList(els.curFeaturedList, data.featuredItems || [], 'unfeature', 'Remover destaque', 'Nenhum produto XBZ pinado em destaque.');
      renderCurationSideList(els.curHiddenList, data.hiddenItems || [], 'unhide', 'Reexibir na vitrine', 'Nenhum produto XBZ ocultado manualmente.');

      if (busca.length >= 2 && els.curSearchResults) {
        const results = data.searchResults || [];
        if (results.length === 0) {
          els.curSearchResults.innerHTML = '<div style="font-size:0.84rem; color:var(--text-muted); padding:12px 0;">Nenhum produto XBZ encontrado.</div>';
        } else {
          els.curSearchResults.innerHTML = results
            .map(
              (item) => `
            <div class="curation-row">
              <div class="curation-row-left">
                <img class="admin-thumb" src="${App.escapeHtml(App.resolveImageUrl(item.imagemPrincipal))}" alt="">
                <div style="min-width:0;">
                  <div style="font-size:0.86rem; font-weight:700; color:var(--text-strong);">${App.escapeHtml(App.formatProductName(item.nome))}</div>
                  <div style="font-size:0.75rem; color:var(--text-muted);">
                    Cód: <strong>${App.escapeHtml(item.codigo)}</strong> &bull; ${App.escapeHtml(item.categoria)}
                    ${formatAdminBRL(item.valorBase) ? ` &bull; <span class="admin-price-pill" style="padding:1px 6px; font-size:0.72rem;">${App.escapeHtml(formatAdminBRL(item.valorBase))}</span>` : ''}
                    ${item.ocultoEfetivo ? ' &bull; <strong style="color:var(--danger);">Oculto</strong>' : ''}
                    ${item.destaque ? ' &bull; <strong style="color:var(--secondary);">Destaque</strong>' : ''}
                  </div>
                </div>
              </div>
              <div style="display:flex; gap:6px; flex-shrink:0;">
                <button type="button" class="btn ${item.destaque ? 'btn-secondary' : 'btn-outline'} btn-sm" data-cur-act="${item.destaque ? 'unfeature' : 'feature'}" data-cur-code="${App.escapeHtml(item.codigo)}">
                  ${item.destaque ? '★ Destacado' : '☆ Destacar'}
                </button>
                <button type="button" class="btn ${item.ocultoManual ? 'btn-primary' : 'btn-danger-outline'} btn-sm" data-cur-act="${item.ocultoManual ? 'unhide' : 'hide'}" data-cur-code="${App.escapeHtml(item.codigo)}">
                  ${item.ocultoManual ? 'Reexibir' : 'Ocultar'}
                </button>
              </div>
            </div>
          `
            )
            .join('');

          els.curSearchResults.querySelectorAll('[data-cur-act]').forEach((btn) => {
            btn.addEventListener('click', () =>
              applyCurationAction(btn.getAttribute('data-cur-act'), btn.getAttribute('data-cur-code'))
            );
          });
        }
      } else if (els.curSearchResults) {
        els.curSearchResults.innerHTML = '<div style="font-size:0.82rem; color:var(--text-muted);">Digite pelo menos 2 letras ou o código de um produto XBZ acima para destacar ou ocultar da vitrine.</div>';
      }
    } catch (err) {
      state.notify(`Erro ao carregar curadoria: ${err.message}`, 'error');
    }
  }

  function renderCurationSideList(container, items, action, btnLabel, emptyText) {
    if (!container) return;
    if (items.length === 0) {
      container.innerHTML = `<div style="font-size:0.82rem; color:var(--text-muted);">${emptyText}</div>`;
      return;
    }

    container.innerHTML = items
      .map(
        (item) => `
      <div class="curation-row">
        <div class="curation-row-left">
          <img class="admin-thumb" style="width:38px; height:38px;" src="${App.escapeHtml(App.resolveImageUrl(item.imagemPrincipal))}" alt="">
          <div style="min-width:0;">
            <div style="font-size:0.82rem; font-weight:700; color:var(--text-strong); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${App.escapeHtml(App.formatProductName(item.nome))}</div>
            <div style="font-size:0.72rem; color:var(--text-muted);">
              Cód: ${App.escapeHtml(item.codigo)}${formatAdminBRL(item.valorBase) ? ` &bull; <strong style="color:var(--primary);">${App.escapeHtml(formatAdminBRL(item.valorBase))}</strong>` : ''}
            </div>
          </div>
        </div>
        <button type="button" class="btn btn-outline btn-sm" data-cur-act="${action}" data-cur-code="${App.escapeHtml(item.codigo)}">${btnLabel}</button>
      </div>
    `
      )
      .join('');

    container.querySelectorAll('[data-cur-act]').forEach((btn) => {
      btn.addEventListener('click', () =>
        applyCurationAction(btn.getAttribute('data-cur-act'), btn.getAttribute('data-cur-code'))
      );
    });
  }

  async function applyCurationAction(action, codigo) {
    try {
      await apiJson('/api/admin/curadoria', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, codigo })
      });
      state.notify('Curadoria do catálogo atualizada na vitrine!', 'success');
      await loadCuration(els.curSearchInput?.value.trim() || '');
      state.onCatalogChanged();
    } catch (err) {
      state.notify(`Erro na curadoria: ${err.message}`, 'error');
    }
  }

  function bindEvents() {
    els.chkHideNoImg?.addEventListener('change', async () => {
      try {
        await apiJson('/api/admin/curadoria', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hideWithoutImage: els.chkHideNoImg.checked })
        });
        state.notify(
          els.chkHideNoImg.checked
            ? 'Produtos XBZ sem foto ocultados da vitrine pública!'
            : 'Produtos XBZ sem foto voltaram a ser exibidos na vitrine.',
          'success'
        );
        await loadCuration(els.curSearchInput?.value.trim() || '');
        state.onCatalogChanged();
      } catch (err) {
        state.notify(`Erro ao atualizar opção: ${err.message}`, 'error');
      }
    });

    els.curSearchInput?.addEventListener('input', () => {
      clearTimeout(state.debounceTimer);
      state.debounceTimer = setTimeout(() => {
        loadCuration(els.curSearchInput.value.trim());
      }, 260);
    });

    els.resetAnalyticsBtn?.addEventListener('click', async () => {
      if (!window.confirm('Deseja zerar as estatísticas acumuladas do Radar de Demanda?')) return;
      try {
        await apiJson('/api/admin/analytics', { method: 'DELETE' });
        state.notify('Estatísticas zeradas.', 'success');
        await loadAnalytics();
      } catch (err) {
        state.notify(`Erro ao zerar métricas: ${err.message}`, 'error');
      }
    });
  }

  function init({ getSecret, notify, onCatalogChanged }) {
    state.getSecret = getSecret;
    state.notify = notify;
    state.onCatalogChanged = onCatalogChanged || (() => {});

    if (!state.initialized) {
      state.initialized = true;
      getEls();
      bindEvents();
    }

    loadAnalytics();
    loadCuration(els.curSearchInput?.value.trim() || '');
  }

  global.AdminRadarCuration = { init };
})(window);
