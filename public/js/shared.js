'use strict';

(function (global) {
  const BAG_STORAGE_KEY = 'catalogo_brindes_sacola_v1';
  const CLIENT_STORAGE_KEY = 'catalogo_brindes_cliente_v1';
  const THEME_STORAGE_KEY = 'catalogo_brindes_theme_v1';
  const CONSENT_STORAGE_KEY = 'catalogo_brindes_consent_v1';
  const CONSENT_VERSION = '2026-01';
  const FALLBACK_IMG = '/img/logo.png?v=2';

  const state = {
    config: {
      storeName: 'Catálogo de Brindes',
      whatsapp: '5519999743599',
      settings: {
        storeName: 'Catálogo de Brindes',
        storeTagline: 'Brindes Corporativos & Comunicação Visual',
        defaultTheme: 'auto',
        showAnnouncementBar: true,
        announcementText: 'Brindes Corporativos, Comunicação Visual e Kits Sob Medida • Orçamento rápido direto no WhatsApp',
        showHero: true,
        heroKicker: 'Vitrine Corporativa • Orçamento Sob Consulta',
        heroTitlePrefix: 'Brindes e comunicação visual que',
        heroTitleHighlight: 'fortalecem a sua marca',
        heroSubtitle: 'Escolha entre milhares de opções do catálogo corporativo e nossa linha exclusiva de comunicação visual, kits montados e impressos. Monte sua sacola e solicite orçamento em 1 clique.',
        footerDescription: 'Soluções completas em brindes corporativos personalizados, comunicação visual, kits sob medida e impressos gráficos para eventos, feiras e campanhas.',
        businessHours: 'Seg a Sex • 08h às 18h',
        cityRegion: 'Envio e atendimento para todo o Brasil',
        instagramUrl: '',
        emailContact: ''
      }
    },
    productCache: new Map(),
    cardSelectedSku: new Map(),
    drawerInitialized: false,
    themeBound: false,
    fabInitialized: false
  };

  // ==========================================================================
  // Consentimento de Cookies (LGPD) & Rastreamento Condicional
  // ==========================================================================

  function getCookieConsent() {
    try {
      const raw = localStorage.getItem(CONSENT_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      return {
        essential: true,
        analytics: Boolean(parsed.analytics),
        version: String(parsed.version || CONSENT_VERSION),
        updatedAt: parsed.updatedAt || null
      };
    } catch (_) {
      return null;
    }
  }

  function saveCookieConsent(analyticsAllowed) {
    const record = {
      essential: true,
      analytics: Boolean(analyticsAllowed),
      version: CONSENT_VERSION,
      updatedAt: new Date().toISOString()
    };
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(record));
    } catch (_) {}
    return record;
  }

  function hasAnalyticsConsent() {
    const c = getCookieConsent();
    return Boolean(c && c.analytics === true);
  }

  function trackEvent(event, meta = {}) {
    if (!hasAnalyticsConsent()) return;
    try {
      const payload = JSON.stringify({ event, meta });
      if (navigator.sendBeacon) {
        const blob = new Blob([payload], { type: 'application/json' });
        navigator.sendBeacon('/api/track', blob);
      } else {
        fetch('/api/track', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true
        }).catch(() => {});
      }
    } catch (_) {}
  }

  function initCookieConsent() {
    // Não exibir banner de cookies dentro do painel administrativo
    if (document.getElementById('adminDashboardSection')) return;
    if (document.getElementById('cookiePrefsModal')) return;

    const modalWrap = document.createElement('div');
    modalWrap.innerHTML = `
      <div class="cookie-banner" id="cookieConsentBanner" role="region" aria-label="Aviso de privacidade e cookies" hidden>
        <div class="container cookie-banner-inner">
          <div class="cookie-banner-text">
            <strong>Privacidade e Cookies (LGPD)</strong>
            <p>
              Utilizamos armazenamento local essencial para a sua Sacola de Orçamento e preferência de tema, além de medição anônima opcional para melhorar o catálogo. Confira nossa
              <a href="/privacidade">Política de Privacidade</a> e <a href="/cookies">Política de Cookies</a>.
            </p>
          </div>
          <div class="cookie-banner-actions">
            <button type="button" class="btn btn-outline btn-sm" id="cookieOpenPrefsBtn">Preferências</button>
            <button type="button" class="btn btn-outline btn-sm" id="cookieRejectBtn">Apenas essenciais</button>
            <button type="button" class="btn btn-primary btn-sm" id="cookieAcceptAllBtn">Aceitar todos</button>
          </div>
        </div>
      </div>

      <div class="cookie-modal-backdrop" id="cookiePrefsModal" role="dialog" aria-modal="true" aria-labelledby="cookiePrefsTitle" aria-hidden="true" inert>
        <div class="cookie-modal-card">
          <div class="cookie-modal-head">
            <h2 id="cookiePrefsTitle">Preferências de Privacidade e Cookies</h2>
            <button type="button" class="drawer-close-btn" id="cookieModalCloseBtn" aria-label="Fechar preferências">&times;</button>
          </div>
          <p class="cookie-modal-desc">
            Você controla como seus dados são tratados neste site (LGPD &mdash; Lei nº 13.709/2018). Saiba mais na
            <a href="/privacidade">Política de Privacidade</a> e na <a href="/cookies">Política de Cookies</a>.
          </p>
          <div class="cookie-pref-list">
            <div class="cookie-pref-item">
              <div>
                <strong>Essenciais e Funcionais</strong>
                <span>Necessários para a Sacola de Orçamento, tema claro/escuro, segurança do simulador e registro desta escolha.</span>
              </div>
              <span class="cookie-always-on">Sempre ativo</span>
            </div>
            <label class="cookie-pref-item is-toggle" for="cookieAnalyticsToggle">
              <div>
                <strong>Medição Anônima e Desempenho</strong>
                <span>Contabiliza de forma agregada quais produtos e botões de orçamento são mais usados, sem armazenar IP ou dados pessoais.</span>
              </div>
              <input type="checkbox" id="cookieAnalyticsToggle" class="cookie-switch-input">
            </label>
          </div>
          <div class="cookie-modal-actions">
            <button type="button" class="btn btn-outline btn-sm" id="cookieModalEssentialBtn">Apenas essenciais</button>
            <button type="button" class="btn btn-primary btn-sm" id="cookieModalSaveBtn">Salvar preferências</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modalWrap);

    const banner = document.getElementById('cookieConsentBanner');
    const modal = document.getElementById('cookiePrefsModal');
    const toggle = document.getElementById('cookieAnalyticsToggle');
    let lastCookieFocus = null;

    const hideBanner = () => {
      if (banner) {
        banner.hidden = true;
        banner.classList.remove('open');
      }
    };

    const showBanner = () => {
      if (banner) {
        banner.hidden = false;
        requestAnimationFrame(() => banner.classList.add('open'));
      }
    };

    const openModal = () => {
      lastCookieFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const cur = getCookieConsent();
      if (toggle) toggle.checked = cur ? Boolean(cur.analytics) : true;
      modal.removeAttribute('inert');
      modal.setAttribute('aria-hidden', 'false');
      modal.classList.add('open');
      setTimeout(() => document.getElementById('cookieModalCloseBtn')?.focus(), 40);
    };

    const closeModal = () => {
      if (!modal.classList.contains('open')) return;
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
      modal.setAttribute('inert', '');
      if (lastCookieFocus) {
        try { lastCookieFocus.focus(); } catch (_) {}
        lastCookieFocus = null;
      }
    };

    const applyChoice = (allowAnalytics, msg) => {
      saveCookieConsent(allowAnalytics);
      hideBanner();
      closeModal();
      if (allowAnalytics) trackEvent('page_view');
      if (msg) showToast(msg);
    };

    document.getElementById('cookieAcceptAllBtn')?.addEventListener('click', () => {
      applyChoice(true, 'Preferências salvas: cookies essenciais e medição anônima ativados.');
    });
    document.getElementById('cookieRejectBtn')?.addEventListener('click', () => {
      applyChoice(false, 'Preferências salvas: apenas cookies essenciais ativos.');
    });
    document.getElementById('cookieOpenPrefsBtn')?.addEventListener('click', openModal);
    document.getElementById('cookieModalCloseBtn')?.addEventListener('click', closeModal);
    document.getElementById('cookieModalEssentialBtn')?.addEventListener('click', () => {
      applyChoice(false, 'Preferências atualizadas: apenas cookies essenciais ativos.');
    });
    document.getElementById('cookieModalSaveBtn')?.addEventListener('click', () => {
      applyChoice(Boolean(toggle?.checked), 'Preferências de privacidade salvas.');
    });

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.classList.contains('open')) closeModal();
    });

    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-open-cookie-prefs]')) {
        e.preventDefault();
        openModal();
      }
    });

    if (!getCookieConsent()) {
      showBanner();
    }
  }

  // ==========================================================================
  // Acesso Oculto e Seguro ao Painel Admin (Ctrl+Shift+A ou 5 cliques no ©)
  // ==========================================================================

  function initSecretAdminAccess() {
    if (document.getElementById('adminDashboardSection')) return;
    if (document.getElementById('secretAdminModal')) return;

    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div class="cookie-modal-backdrop" id="secretAdminModal" role="dialog" aria-modal="true" aria-labelledby="secretAdminTitle" aria-hidden="true" inert>
        <div class="cookie-modal-card secret-admin-card">
          <div class="cookie-modal-head">
            <h2 id="secretAdminTitle">Acesso Restrito</h2>
            <button type="button" class="drawer-close-btn" id="secretAdminCloseBtn" aria-label="Fechar">&times;</button>
          </div>
          <p class="cookie-modal-desc">Área exclusiva da administração. Sessão protegida por cookie HttpOnly.</p>
          <form id="secretAdminForm" style="display:flex; flex-direction:column; gap:12px;">
            <div class="field-group">
              <label for="secretAdminKeyInput">Chave Administrativa</label>
              <input type="password" id="secretAdminKeyInput" class="text-input" placeholder="Digite sua chave de acesso" autocomplete="current-password" required>
            </div>
            <div class="field-group" id="secretAdminTotpWrap" style="display:none;">
              <label for="secretAdminTotpInput">Código 2FA (Authenticator — 6 dígitos)</label>
              <input type="text" id="secretAdminTotpInput" class="text-input" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="000000" autocomplete="one-time-code">
            </div>
            <div id="secretAdminError" role="alert" style="display:none; font-size:0.8rem; color:var(--danger, #DC2626); font-weight:600;"></div>
            <div class="cookie-modal-actions">
              <button type="button" class="btn btn-outline btn-sm" id="secretAdminCancelBtn">Cancelar</button>
              <button type="submit" class="btn btn-primary btn-sm" id="secretAdminSubmitBtn">Entrar no Painel</button>
            </div>
          </form>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);

    const modal = document.getElementById('secretAdminModal');
    const form = document.getElementById('secretAdminForm');
    const keyInput = document.getElementById('secretAdminKeyInput');
    const totpWrap = document.getElementById('secretAdminTotpWrap');
    const totpInput = document.getElementById('secretAdminTotpInput');
    const errBox = document.getElementById('secretAdminError');
    const submitBtn = document.getElementById('secretAdminSubmitBtn');

    const closeModal = () => {
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
      modal.setAttribute('inert', '');
      if (keyInput) keyInput.value = '';
      if (totpInput) totpInput.value = '';
      if (errBox) {
        errBox.textContent = '';
        errBox.style.display = 'none';
      }
    };

    const openSecretGate = async () => {
      // Se já houver sessão HttpOnly válida, entra direto sem pedir senha novamente
      try {
        const sRes = await fetch('/api/admin/session', { credentials: 'same-origin' });
        const sData = await sRes.json().catch(() => ({}));
        if (sData.authenticated && sData.adminPath) {
          window.location.href = sData.adminPath;
          return;
        }
      } catch (_) {}

      try {
        const metaRes = await fetch('/api/admin/auth-meta');
        const meta = await metaRes.json().catch(() => ({}));
        if (totpWrap) totpWrap.style.display = meta.totpEnabled ? 'flex' : 'none';
        if (totpInput) totpInput.required = Boolean(meta.totpEnabled);
      } catch (_) {}

      modal.removeAttribute('inert');
      modal.setAttribute('aria-hidden', 'false');
      modal.classList.add('open');
      setTimeout(() => keyInput?.focus(), 40);
    };

    document.getElementById('secretAdminCloseBtn')?.addEventListener('click', closeModal);
    document.getElementById('secretAdminCancelBtn')?.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    // Atalho discreto no teclado: Ctrl + Shift + A
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.classList.contains('open')) {
        closeModal();
        return;
      }
      if (e.ctrlKey && e.shiftKey && !e.altKey && String(e.key || '').toLowerCase() === 'a') {
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        openSecretGate();
      }
    });

    // Gesto discreto para PC e Celular: 5 cliques/toques rápidos no © do rodapé
    let tapCount = 0;
    let tapTimer = null;
    document.addEventListener('click', (e) => {
      if (!e.target.closest('[data-secret-admin-trigger]')) return;
      tapCount += 1;
      clearTimeout(tapTimer);
      if (tapCount >= 5) {
        tapCount = 0;
        openSecretGate();
        return;
      }
      tapTimer = setTimeout(() => { tapCount = 0; }, 2200);
    });

    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (errBox) errBox.style.display = 'none';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Verificando...';
      }
      try {
        const res = await fetch('/api/admin/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            secret: keyInput?.value.trim() || '',
            totpCode: totpInput?.value.trim() || ''
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (data.requiresTotp && totpWrap) {
            totpWrap.style.display = 'flex';
            if (totpInput) totpInput.required = true;
          }
          throw new Error(data.error || 'Acesso negado.');
        }
        window.location.href = data.redirectTo || '/painel';
      } catch (err) {
        if (errBox) {
          errBox.textContent = err.message || 'Falha na autenticação.';
          errBox.style.display = 'block';
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Entrar no Painel';
        }
      }
    });
  }

  // ==========================================================================
  // Tema Claro / Escuro
  // ==========================================================================

  function resolvePreferredTheme() {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch (_) {}

    // Sempre acompanha o tema claro/escuro do sistema operacional/navegador do cliente
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }

  function applyTheme(theme, persist = false) {
    const mode = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', mode);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', mode === 'dark' ? '#070B14' : '#FFFFFF');
    }

    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.setAttribute('title', mode === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro');
      btn.setAttribute('aria-label', mode === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro');
    });

    if (persist) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, mode);
      } catch (_) {}
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    applyTheme(current === 'dark' ? 'light' : 'dark', true);
  }

  function initTheme() {
    applyTheme(resolvePreferredTheme(state.config.settings?.defaultTheme || 'auto'), false);
    if (state.themeBound) return;
    state.themeBound = true;

    // Atualiza automaticamente se o cliente trocar o tema claro/escuro do navegador/sistema
    if (window.matchMedia) {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const onSystemThemeChange = (e) => {
        try {
          const saved = localStorage.getItem(THEME_STORAGE_KEY);
          if (saved === 'light' || saved === 'dark') return;
        } catch (_) {}
        applyTheme(e.matches ? 'dark' : 'light', false);
      };
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', onSystemThemeChange);
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(onSystemThemeChange);
      }
    }

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-theme-toggle]');
      if (btn) toggleTheme();

      const waGen = e.target.closest('[data-whatsapp-general-link]');
      if (waGen) trackEvent('whatsapp_general');

      const topBtn = e.target.closest('[data-back-to-top]');
      if (topBtn) {
        const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
      }

      const reloadBtn = e.target.closest('[data-reload-page]');
      if (reloadBtn) window.location.reload();
    });

    // Fallback global de imagens sem precisar de onerror inline (compatível com CSP estrito)
    document.addEventListener(
      'error',
      (e) => {
        const target = e.target;
        if (target && target.tagName === 'IMG') {
          global.handleImgFallback(target);
        }
      },
      true
    );

    window.addEventListener('storage', (e) => {
      if (e.key === THEME_STORAGE_KEY && (e.newValue === 'light' || e.newValue === 'dark')) {
        applyTheme(e.newValue, false);
      }
    });
  }

  // ==========================================================================
  // Utilitários de Texto, Cores e Imagem
  // ==========================================================================

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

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

  function formatColorLabel(cor, corSecundaria) {
    const main = formatColorName(cor);
    const sec = corSecundaria ? formatColorName(corSecundaria) : '';
    if (sec && sec.toLowerCase() !== main.toLowerCase()) {
      return `${main} (${sec})`;
    }
    return main;
  }

  function getColorSwatchCss(cor) {
    const norm = String(cor || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    if (norm.includes('colorido') || norm.includes('personalizado') || norm.includes('sortido')) {
      return 'linear-gradient(135deg, #8B2CF5, #1D5CFF, #00A8E8, #B8E61E)';
    }
    if (norm.includes('transparente') || norm.includes('cristal')) {
      return 'repeating-conic-gradient(#CBD5E1 0% 25%, #FFFFFF 0% 50%) 50% / 8px 8px';
    }
    if (norm.includes('azul marinho') || norm.includes('marinho')) return '#1E3A8A';
    if (norm.includes('azul royal') || norm.includes('royal')) return '#1D5CFF';
    if (norm.includes('azul claro') || norm.includes('azul bebe') || norm.includes('celeste') || norm.includes('ciano')) return '#00A8E8';
    if (norm.includes('azul') || norm.includes('turquesa')) return '#2563EB';
    if (norm.includes('preto') || norm.includes('black')) return '#0F172A';
    if (norm.includes('branco') || norm.includes('white') || norm.includes('off')) return '#FFFFFF';
    if (norm.includes('grafite') || norm.includes('chumbo')) return '#334155';
    if (norm.includes('prata') || norm.includes('inox') || norm.includes('aluminio') || norm.includes('cromado')) {
      return 'linear-gradient(135deg, #E2E8F0, #94A3B8, #F8FAFC)';
    }
    if (norm.includes('cinza')) return '#94A3B8';
    if (norm.includes('vermelho') || norm.includes('red')) return '#DC2626';
    if (norm.includes('vinho') || norm.includes('bordo')) return '#7F1D1D';
    if (norm.includes('verde limao') || norm.includes('limao') || norm.includes('neon')) return '#B8E61E';
    if (norm.includes('verde escuro') || norm.includes('musgo')) return '#166534';
    if (norm.includes('verde')) return '#16A34A';
    if (norm.includes('amarelo')) return '#FACC15';
    if (norm.includes('dourado') || norm.includes('ouro') || norm.includes('champanhe')) return 'linear-gradient(135deg, #FDE047, #CA8A04)';
    if (norm.includes('laranja') || norm.includes('coral')) return '#F97316';
    if (norm.includes('roxo') || norm.includes('violeta')) return '#8B2CF5';
    if (norm.includes('lilas')) return '#C084FC';
    if (norm.includes('rosa') || norm.includes('pink')) return '#EC4899';
    if (norm.includes('marrom') || norm.includes('cafe') || norm.includes('madeira')) return '#78350F';
    if (norm.includes('bambu') || norm.includes('kraft') || norm.includes('bege') || norm.includes('creme') || norm.includes('natural')) return '#D6B98C';
    return '#CBD5E1';
  }

  function resolveImageUrl(url) {
    const clean = String(url || '').trim();
    if (!clean) return FALLBACK_IMG;
    if (/^\/(?!\/)/.test(clean) || /^https?:\/\//i.test(clean)) {
      return clean;
    }
    return FALLBACK_IMG;
  }

  global.handleImgFallback = function (imgEl) {
    if (!imgEl || imgEl.dataset.fallbackApplied === '1') return;
    imgEl.dataset.fallbackApplied = '1';
    imgEl.src = FALLBACK_IMG;
  };

  function formatNumberBR(num) {
    if (num === null || num === undefined || Number.isNaN(Number(num))) return '';
    return Number(num).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  }

  function formatDateBR(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  }

  // ==========================================================================
  // Configuração Pública & Aparência (/api/config)
  // ==========================================================================

  async function loadConfig() {
    try {
      const res = await fetch('/api/config');
      if (res.ok) {
        const data = await res.json();
        state.config = {
          storeName: data.storeName || state.config.storeName,
          whatsapp: data.whatsapp || state.config.whatsapp,
          settings: Object.assign({}, state.config.settings, data.settings || {})
        };
      }
    } catch (_) {}

    applyTheme(resolvePreferredTheme(), false);
    applyConfigToDom();
    return state.config;
  }

  function applyConfigToDom() {
    const s = state.config.settings || {};

    document.querySelectorAll('[data-store-name]').forEach((el) => {
      el.textContent = s.storeName || state.config.storeName;
    });
    document.querySelectorAll('[data-store-tagline]').forEach((el) => {
      if (s.storeTagline) el.textContent = s.storeTagline;
    });
    document.querySelectorAll('[data-whatsapp-general-link]').forEach((el) => {
      el.setAttribute('href', buildGeneralWhatsAppUrl());
    });

    const annEl = document.getElementById('announcementBar');
    if (annEl) {
      if (s.showAnnouncementBar && s.announcementText) {
        annEl.textContent = s.announcementText;
        annEl.classList.add('visible');
      } else {
        annEl.classList.remove('visible');
      }
    }

    const heroKickerEl = document.getElementById('heroKickerText');
    if (heroKickerEl && s.heroKicker) heroKickerEl.textContent = s.heroKicker;

    const heroTitleEl = document.getElementById('heroTitleHeading');
    if (heroTitleEl && (s.heroTitlePrefix || s.heroTitleHighlight)) {
      const frag = document.createDocumentFragment();
      frag.appendChild(document.createTextNode(`${s.heroTitlePrefix || ''} `));
      const highlightSpan = document.createElement('span');
      highlightSpan.textContent = s.heroTitleHighlight || '';
      frag.appendChild(highlightSpan);
      heroTitleEl.replaceChildren(frag);
    }

    const heroSubEl = document.getElementById('heroSubtitleText');
    if (heroSubEl && s.heroSubtitle) heroSubEl.textContent = s.heroSubtitle;

    const footerDescEl = document.getElementById('footerDescText');
    if (footerDescEl && s.footerDescription) footerDescEl.textContent = s.footerDescription;

    const footerHoursEl = document.getElementById('footerBusinessHours');
    if (footerHoursEl && s.businessHours) footerHoursEl.textContent = s.businessHours;

    const footerRegionEl = document.getElementById('footerCityRegion');
    if (footerRegionEl && s.cityRegion) footerRegionEl.textContent = s.cityRegion;

    const socialContainer = document.getElementById('footerSocialRow');
    if (socialContainer) {
      const socialFrag = document.createDocumentFragment();
      let socialCount = 0;
      if (s.instagramUrl) {
        const rawIg = String(s.instagramUrl).trim();
        let safeIgHref = '';
        if (/^https?:\/\/(www\.)?instagram\.com\/[a-zA-Z0-9._-]+\/?$/i.test(rawIg)) {
          safeIgHref = rawIg;
        } else if (/^@?[a-zA-Z0-9._-]+$/.test(rawIg)) {
          safeIgHref = `https://instagram.com/${rawIg.replace(/^@/, '')}`;
        }
        if (safeIgHref) {
          const a = document.createElement('a');
          a.className = 'footer-social-link';
          a.href = safeIgHref;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = 'Instagram';
          socialFrag.appendChild(a);
          socialCount++;
        }
      }
      if (s.emailContact) {
        const cleanEmail = String(s.emailContact).trim();
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          const a = document.createElement('a');
          a.className = 'footer-social-link';
          a.href = `mailto:${cleanEmail}`;
          a.textContent = cleanEmail;
          socialFrag.appendChild(a);
          socialCount++;
        }
      }
      socialContainer.replaceChildren(socialFrag);
      socialContainer.style.display = socialCount > 0 ? 'flex' : 'none';
    }

    // Hidratação de dados jurídicos (LGPD / Decreto do E-Commerce) no rodapé e páginas legais
    const legalName = s.companyLegalName || s.storeName || state.config.storeName;
    document.querySelectorAll('[data-legal-company-name]').forEach((el) => {
      el.textContent = legalName;
    });
    document.querySelectorAll('[data-legal-cnpj]').forEach((el) => {
      el.textContent = s.companyCnpj || '';
    });
    document.querySelectorAll('[data-legal-cnpj-row]').forEach((el) => {
      el.style.display = s.companyCnpj ? '' : 'none';
    });
    document.querySelectorAll('[data-legal-address]').forEach((el) => {
      el.textContent = s.companyAddress || '';
    });
    document.querySelectorAll('[data-legal-address-row]').forEach((el) => {
      el.style.display = s.companyAddress ? '' : 'none';
    });
    const dpoContact = s.dpoEmail || s.emailContact || '';
    document.querySelectorAll('[data-legal-dpo]').forEach((el) => {
      if (dpoContact) {
        el.textContent = dpoContact;
      }
    });

    const entityEl = document.getElementById('footerLegalEntity');
    if (entityEl) {
      const parts = [];
      if (s.companyLegalName) parts.push(s.companyLegalName);
      if (s.companyCnpj) parts.push(`CNPJ: ${s.companyCnpj}`);
      if (s.companyAddress) parts.push(s.companyAddress);
      if (dpoContact) parts.push(`Privacidade/Contato: ${dpoContact}`);
      if (parts.length > 0) {
        entityEl.textContent = parts.join(' • ');
        entityEl.style.display = 'block';
      } else {
        entityEl.style.display = 'none';
      }
    }
  }

  // ==========================================================================
  // Menu Principal de Categorias (DOM seguro + Setas Laterais + Roda do Mouse)
  // ==========================================================================

  function ensureCategoryNavArrows(containerEl) {
    const navEl = containerEl.closest('.category-nav');
    if (!navEl) return null;

    let wrap = navEl.querySelector('.category-nav-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'container category-nav-wrap';
      containerEl.classList.remove('container');
      navEl.insertBefore(wrap, containerEl);
      wrap.appendChild(containerEl);

      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'cat-nav-arrow prev';
      prevBtn.setAttribute('aria-label', 'Ver categorias anteriores');
      prevBtn.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'cat-nav-arrow next';
      nextBtn.setAttribute('aria-label', 'Ver mais categorias');
      nextBtn.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

      wrap.appendChild(prevBtn);
      wrap.appendChild(nextBtn);

      const updateArrows = () => {
        const maxScroll = Math.max(0, containerEl.scrollWidth - containerEl.clientWidth);
        const canLeft = containerEl.scrollLeft > 4;
        const canRight = maxScroll - containerEl.scrollLeft > 4;
        prevBtn.classList.toggle('is-visible', canLeft);
        nextBtn.classList.toggle('is-visible', canRight);
        prevBtn.disabled = !canLeft;
        nextBtn.disabled = !canRight;
        containerEl.classList.toggle('can-scroll-left', canLeft);
        containerEl.classList.toggle('can-scroll-right', canRight);
      };

      const scrollByStep = (dir) => {
        const step = Math.max(220, Math.round(containerEl.clientWidth * 0.65));
        const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        containerEl.scrollBy({ left: dir * step, behavior: reduced ? 'auto' : 'smooth' });
      };

      prevBtn.addEventListener('click', () => scrollByStep(-1));
      nextBtn.addEventListener('click', () => scrollByStep(1));
      containerEl.addEventListener('scroll', updateArrows, { passive: true });
      window.addEventListener('resize', updateArrows, { passive: true });

      // Roda do mouse rola horizontalmente quando o cursor está sobre a barra de categorias
      containerEl.addEventListener(
        'wheel',
        (e) => {
          if (containerEl.scrollWidth <= containerEl.clientWidth) return;
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.preventDefault();
            containerEl.scrollLeft += e.deltaY;
            updateArrows();
          }
        },
        { passive: false }
      );

      wrap._updateArrows = updateArrows;
    }

    return wrap;
  }

  function renderCategoryNav(containerEl, categories, activeState = {}, onSelect = null) {
    if (!containerEl) return;
    const wrap = ensureCategoryNavArrows(containerEl);
    const list = Array.isArray(categories) ? categories : [];
    const activeCat = String(activeState.categoria || '').trim().toLowerCase();
    const activeOrigin = String(activeState.origem || 'todos').trim().toLowerCase();

    const frag = document.createDocumentFragment();
    let activeEl = null;

    const makeItem = ({ label, href, className, isActive, payload }) => {
      const el = typeof onSelect === 'function' ? document.createElement('button') : document.createElement('a');
      if (typeof onSelect === 'function') {
        el.type = 'button';
        el.addEventListener('click', () => onSelect(payload));
      } else {
        el.href = href;
      }
      el.className = `cat-pill${className ? ` ${className}` : ''}${isActive ? ' active' : ''}`;
      if (isActive) {
        el.setAttribute('aria-current', 'page');
        activeEl = el;
      }
      el.textContent = label;
      return el;
    };

    frag.appendChild(
      makeItem({
        label: 'Todos',
        href: '/',
        isActive: !activeCat && activeOrigin === 'todos',
        payload: { origem: 'todos', categoria: '' }
      })
    );

    const hasProprios = list.some((c) => c && (c.destaque || Number(c.totalProprio || 0) > 0));
    if (hasProprios) {
      frag.appendChild(
        makeItem({
          label: 'Linha Própria',
          href: '/?origem=proprio',
          className: 'cat-proprios',
          isActive: !activeCat && activeOrigin === 'proprio',
          payload: { origem: 'proprio', categoria: '' }
        })
      );
    }

    const filteredCats = list.filter(
      (c) =>
        c &&
        c.nome &&
        !c.destaque &&
        c.nome.toLowerCase() !== 'produtos próprios' &&
        c.nome.toLowerCase() !== 'produtos proprios'
    );

    for (const cat of filteredCats) {
      const isVisual = cat.visualArea || cat.nome.toLowerCase() === 'comunicação visual';
      frag.appendChild(
        makeItem({
          label: cat.nome,
          href: `/?categoria=${encodeURIComponent(cat.nome)}`,
          className: isVisual ? 'cat-visual' : '',
          isActive: activeCat === cat.nome.toLowerCase(),
          payload: { origem: 'todos', categoria: cat.nome }
        })
      );
    }

    containerEl.replaceChildren(frag);

    if (activeEl) {
      requestAnimationFrame(() => {
        try {
          activeEl.scrollIntoView({ inline: 'nearest', block: 'nearest' });
        } catch (_) {}
        wrap?._updateArrows?.();
      });
    } else {
      requestAnimationFrame(() => wrap?._updateArrows?.());
    }
  }

  // ==========================================================================
  // Autocomplete da Barra de Busca (DOM seguro + Navegação por Teclado)
  // ==========================================================================

  function attachSearchAutocomplete(inputEl, formEl, onPickCategory) {
    if (!inputEl || !formEl) return;

    let box = formEl.querySelector('.search-suggestions');
    if (!box) {
      box = document.createElement('div');
      box.className = 'search-suggestions';
      box.id = `${inputEl.id || 'search'}-suggestions`;
      box.setAttribute('role', 'listbox');
      formEl.appendChild(box);
    }

    inputEl.setAttribute('aria-autocomplete', 'list');
    inputEl.setAttribute('aria-controls', box.id);
    inputEl.setAttribute('aria-expanded', 'false');

    let timer = null;
    let seq = 0;
    let activeIdx = -1;

    function getNavigableItems() {
      return Array.from(box.querySelectorAll('.sugg-item, .sugg-cat-chip'));
    }

    function setActiveIndex(nextIdx) {
      const items = getNavigableItems();
      items.forEach((el) => el.classList.remove('is-active'));
      if (items.length === 0 || nextIdx < 0) {
        activeIdx = -1;
        return;
      }
      activeIdx = ((nextIdx % items.length) + items.length) % items.length;
      items[activeIdx].classList.add('is-active');
      items[activeIdx].scrollIntoView({ block: 'nearest' });
    }

    function close() {
      box.classList.remove('open');
      inputEl.setAttribute('aria-expanded', 'false');
      activeIdx = -1;
    }

    inputEl.addEventListener('input', () => {
      const val = inputEl.value.trim();
      clearTimeout(timer);
      if (val.length < 2) {
        close();
        return;
      }

      timer = setTimeout(async () => {
        const curSeq = ++seq;
        try {
          const res = await fetch(`/api/sugestoes?q=${encodeURIComponent(val)}`);
          if (!res.ok) return;
          const data = await res.json();
          if (curSeq !== seq) return;

          const prods = Array.isArray(data.produtos) ? data.produtos : [];
          const cats = Array.isArray(data.categorias) ? data.categorias : [];

          if (prods.length === 0 && cats.length === 0) {
            close();
            return;
          }

          const frag = document.createDocumentFragment();
          if (cats.length > 0) {
            const catTitle = document.createElement('div');
            catTitle.className = 'sugg-section-title';
            catTitle.textContent = 'Categorias';
            frag.appendChild(catTitle);

            const catRow = document.createElement('div');
            catRow.className = 'sugg-cat-row';
            cats.forEach((c) => {
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'sugg-cat-chip';
              btn.setAttribute('role', 'option');
              btn.textContent = `${c.nome} (${c.total})`;
              btn.addEventListener('click', () => {
                close();
                if (typeof onPickCategory === 'function') {
                  onPickCategory(c.nome);
                } else {
                  window.location.href = `/?categoria=${encodeURIComponent(c.nome)}`;
                }
              });
              catRow.appendChild(btn);
            });
            frag.appendChild(catRow);
          }

          if (prods.length > 0) {
            const prodTitle = document.createElement('div');
            prodTitle.className = 'sugg-section-title';
            prodTitle.textContent = 'Produtos sugeridos';
            frag.appendChild(prodTitle);

            prods.forEach((p) => {
              const link = document.createElement('a');
              link.className = 'sugg-item';
              link.setAttribute('role', 'option');
              link.href = `/produto?id=${encodeURIComponent(p.codigo)}`;

              const img = document.createElement('img');
              img.className = 'sugg-thumb';
              img.src = resolveImageUrl(p.imagemPrincipal);
              img.alt = '';
              img.decoding = 'async';

              const info = document.createElement('div');
              info.className = 'sugg-info';

              const nameEl = document.createElement('div');
              nameEl.className = 'sugg-name';
              nameEl.textContent = formatProductName(p.nome);

              const metaEl = document.createElement('div');
              metaEl.className = 'sugg-meta';
              metaEl.textContent = `Cód: ${p.codigo} \u2022 ${p.categoria}`;

              info.appendChild(nameEl);
              info.appendChild(metaEl);
              link.appendChild(img);
              link.appendChild(info);
              frag.appendChild(link);
            });
          }

          box.replaceChildren(frag);
          activeIdx = -1;
          box.classList.add('open');
          inputEl.setAttribute('aria-expanded', 'true');
        } catch (_) {}
      }, 220);
    });

    formEl.addEventListener('submit', close);
    document.addEventListener('click', (e) => {
      if (!formEl.contains(e.target)) close();
    });
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        close();
        return;
      }
      if (!box.classList.contains('open')) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex(activeIdx + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex(activeIdx <= 0 ? getNavigableItems().length - 1 : activeIdx - 1);
      } else if (e.key === 'Enter' && activeIdx >= 0) {
        const items = getNavigableItems();
        if (items[activeIdx]) {
          e.preventDefault();
          items[activeIdx].click();
        }
      }
    });
  }

  // ==========================================================================
  // Templates Oficiais do WhatsApp
  // ==========================================================================

  function buildWhatsAppBaseUrl(message) {
    const number = String(state.config.whatsapp || '5519999743599').replace(/\D/g, '');
    return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
  }

  function buildGeneralWhatsAppUrl() {
    const msg = 'Olá! Vim pelo catálogo e gostaria de falar com um consultor para solicitar um orçamento.';
    return buildWhatsAppBaseUrl(msg);
  }

  function buildDirectWhatsAppUrl({ nome, sku, cor, quantidade, unidade = 'un.', obs, productUrl }) {
    const qty = Math.max(1, parseInt(quantidade, 10) || 1);
    const unit = String(unidade || 'un.').trim();
    const lines = [
      'Olá! Vim pelo catálogo e gostaria de solicitar um orçamento:',
      '',
      `*Produto:* ${nome}`,
      `*Código/SKU:* ${sku}`,
      `*Cor:* ${cor}`,
      `*Quantidade:* ${qty} ${unit}`
    ];

    const cleanObs = String(obs || '').trim();
    if (cleanObs) {
      lines.push(`*Observação:* ${cleanObs}`);
    }

    if (productUrl) {
      lines.push(`*Link:* ${productUrl}`);
    }

    return buildWhatsAppBaseUrl(lines.join('\n'));
  }

  function buildBagWhatsAppUrl(bagItems, clientName) {
    const lines = ['Olá! Gostaria de solicitar um orçamento pelo catálogo:'];
    const cleanClient = String(clientName || '').trim();
    if (cleanClient) {
      lines.push(`*Cliente/Empresa:* ${cleanClient}`);
    }

    lines.push('');
    lines.push('*Itens selecionados:*');

    bagItems.forEach((item, index) => {
      const qty = Math.max(1, parseInt(item.quantidade, 10) || 1);
      const unit = String(item.unidade || 'un.').trim();
      lines.push(`${index + 1}. *${item.nome}*`);
      lines.push(`   • Código: ${item.sku} | Cor: ${item.cor} | Qtd: *${qty} ${unit}*`);
      if (item.obs && String(item.obs).trim()) {
        lines.push(`   • Obs: ${String(item.obs).trim()}`);
      }
    });

    return buildWhatsAppBaseUrl(lines.join('\n'));
  }

  // ==========================================================================
  // Botão Flutuante WhatsApp (FAB)
  // ==========================================================================

  function initWhatsAppFab() {
    if (state.fabInitialized) return;
    state.fabInitialized = true;

    const a = document.createElement('a');
    a.className = 'wa-fab';
    a.href = buildGeneralWhatsAppUrl();
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.setAttribute('data-whatsapp-general-link', '');
    a.setAttribute('aria-label', 'Falar no WhatsApp');
    a.setAttribute('title', 'Falar no WhatsApp');
    a.innerHTML = `<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5l-1.406 5.156 5.281-1.391c1.469.797 3.109 1.219 4.75 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.828 14.125c-.25.703-1.438 1.344-1.984 1.422-.5.078-1.156.109-1.859-.109-.438-.141-.984-.328-1.703-.641-2.984-1.297-4.938-4.313-5.094-4.516-.141-.203-1.219-1.625-1.219-3.094 0-1.469.766-2.188 1.047-2.484.266-.297.594-.375.797-.375h.578c.188 0 .438-.078.688.516.25.609.859 2.094.938 2.25.078.156.125.344.016.547-.094.203-.156.328-.297.5-.156.172-.313.391-.453.516-.141.141-.297.297-.125.594.172.297.766 1.266 1.656 2.047 1.141 1.016 2.094 1.328 2.391 1.484.297.141.469.125.641-.078.172-.203.75-.875.953-1.172.203-.297.391-.25.656-.156.266.094 1.719.813 2.016.953.297.156.5.219.563.344.078.125.078.734-.172 1.438z"/></svg>`;
    document.body.appendChild(a);
  }

  // ==========================================================================
  // Sacola de Orçamento (localStorage) + Baixar Lista em PDF
  // ==========================================================================

  function getBag() {
    try {
      const raw = localStorage.getItem(BAG_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveBag(items) {
    try {
      localStorage.setItem(BAG_STORAGE_KEY, JSON.stringify(items));
    } catch (_) {}
    updateBagCounters(true);
    renderDrawerContent();
  }

  function getClientName() {
    try {
      return localStorage.getItem(CLIENT_STORAGE_KEY) || '';
    } catch (_) {
      return '';
    }
  }

  function saveClientName(name) {
    try {
      localStorage.setItem(CLIENT_STORAGE_KEY, String(name || ''));
    } catch (_) {}
  }

  function addToBag({ codigo, sku, nome, cor, imagem, origem, quantidade = 50, unidade = 'un.', obs = '' }) {
    const items = getBag();
    const qty = Math.max(1, parseInt(quantidade, 10) || 1);
    const key = `${codigo}::${sku}`;
    const existing = items.find((i) => i.key === key);

    if (existing) {
      existing.quantidade = Math.max(1, (parseInt(existing.quantidade, 10) || 0) + qty);
      if (obs && String(obs).trim()) {
        existing.obs = String(obs).trim();
      }
    } else {
      items.push({
        key,
        codigo,
        sku,
        nome,
        cor: cor || 'Padrão',
        imagem: resolveImageUrl(imagem),
        origem: origem || 'brindes',
        quantidade: qty,
        unidade: unidade || 'un.',
        obs: String(obs || '').trim()
      });
    }

    saveBag(items);
    const corInfo = cor || 'Padrão';
    const unitInfo = unidade || 'un.';
    showToast(`"${nome}" (${corInfo} • ${qty} ${unitInfo}) adicionado à sacola!`, {
      actionLabel: 'Ver Sacola',
      onAction: openDrawer
    });
  }

  function updateBagQty(key, newQty) {
    const items = getBag();
    const item = items.find((i) => i.key === key);
    if (!item) return;
    item.quantidade = Math.max(1, parseInt(newQty, 10) || 1);
    saveBag(items);
  }

  function updateBagObs(key, newObs) {
    const items = getBag();
    const item = items.find((i) => i.key === key);
    if (!item) return;
    item.obs = String(newObs || '').trim().slice(0, 180);
    try {
      localStorage.setItem(BAG_STORAGE_KEY, JSON.stringify(items));
    } catch (_) {}
    updateDrawerWhatsappLink();
  }

  function removeFromBag(key) {
    saveBag(getBag().filter((i) => i.key !== key));
  }

  function clearBag() {
    saveBag([]);
  }

  function updateBagCounters(animate = false) {
    const count = getBag().length;
    document.querySelectorAll('[data-bag-count]').forEach((badge) => {
      badge.textContent = String(count);
      if (animate) {
        badge.classList.remove('bump');
        void badge.offsetWidth;
        badge.classList.add('bump');
      }
    });
  }

  function ensureToastContainer() {
    let container = document.getElementById('toastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toastContainer';
      container.className = 'toast-container';
      container.setAttribute('role', 'status');
      container.setAttribute('aria-live', 'polite');
      document.body.appendChild(container);
    }
    return container;
  }

  function showToast(message, options = {}) {
    const container = ensureToastContainer();
    const toast = document.createElement('div');
    toast.className = 'toast';

    const span = document.createElement('span');
    span.textContent = message;
    toast.appendChild(span);

    if (options.actionLabel && typeof options.onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action-btn';
      btn.textContent = options.actionLabel;
      btn.addEventListener('click', () => {
        options.onAction();
        toast.remove();
      });
      toast.appendChild(btn);
    }

    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, 3400);
  }

  async function downloadBagPdf() {
    const items = getBag();
    if (items.length === 0) return;

    const btn = document.getElementById('bagDownloadPdfBtn');
    const origText = btn ? btn.textContent : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Gerando PDF...';
    }

    try {
      const clientInput = document.getElementById('bagClientInput');
      const res = await fetch('/api/sacola/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cliente: clientInput ? clientInput.value.trim() : '',
          itens: items
        })
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Erro ao gerar PDF');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'minha-selecao-orcamento.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      showToast('PDF da sua sacola baixado com sucesso!');
    } catch (err) {
      showToast(err.message || 'Falha ao gerar PDF da sacola.');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = origText;
      }
    }
  }

  function initBagDrawer() {
    if (state.drawerInitialized) return;
    state.drawerInitialized = true;

    const wrapper = document.createElement('div');
    wrapper.innerHTML = `
      <div class="drawer-backdrop" id="bagDrawerBackdrop" aria-hidden="true"></div>
      <aside class="bag-drawer" id="bagDrawer" role="dialog" aria-modal="true" aria-label="Sacola de Orçamento" aria-hidden="true" inert>
        <div class="drawer-header">
          <div class="drawer-title-group">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
            <h2>Sacola de Orçamento</h2>
            <span class="bag-badge" data-bag-count>0</span>
          </div>
          <button type="button" class="drawer-close-btn" id="closeBagDrawerBtn" aria-label="Fechar sacola">&times;</button>
        </div>

        <div class="drawer-body" id="bagDrawerBody"></div>

        <div class="drawer-footer" id="bagDrawerFooter">
          <div class="drawer-client-field">
            <label for="bagClientInput">Seu Nome ou Empresa (opcional)</label>
            <input type="text" id="bagClientInput" class="text-input" placeholder="Ex.: Empresa Exemplo Ltda" autocomplete="organization">
          </div>
          <div class="drawer-footer-actions">
            <p class="bag-legal-note">
              Ao solicitar orçamento, você declara ciência da nossa <a href="/privacidade">Política de Privacidade</a> e <a href="/termos">Termos de Uso</a>.
            </p>
            <a id="bagWhatsappSubmitBtn" href="#" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp btn-lg btn-full">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5l-1.406 5.156 5.281-1.391c1.469.797 3.109 1.219 4.75 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.828 14.125c-.25.703-1.438 1.344-1.984 1.422-.5.078-1.156.109-1.859-.109-.438-.141-.984-.328-1.703-.641-2.984-1.297-4.938-4.313-5.094-4.516-.141-.203-1.219-1.625-1.219-3.094 0-1.469.766-2.188 1.047-2.484.266-.297.594-.375.797-.375h.578c.188 0 .438-.078.688.516.25.609.859 2.094.938 2.25.078.156.125.344.016.547-.094.203-.156.328-.297.5-.156.172-.313.391-.453.516-.141.141-.297.297-.125.594.172.297.766 1.266 1.656 2.047 1.141 1.016 2.094 1.328 2.391 1.484.297.141.469.125.641-.078.172-.203.75-.875.953-1.172.203-.297.391-.25.656-.156.266.094 1.719.813 2.016.953.297.156.5.219.563.344.078.125.078.734-.172 1.438z"/></svg>
              <span>Enviar Orçamento no WhatsApp</span>
            </a>
            <button type="button" id="bagDownloadPdfBtn" class="btn btn-outline btn-full btn-sm">
              Baixar Lista em PDF
            </button>
            <button type="button" class="drawer-clear-btn" id="bagClearBtn">Limpar sacola</button>
          </div>
        </div>
      </aside>
    `;
    document.body.appendChild(wrapper);

    const drawerEl = document.getElementById('bagDrawer');
    const backdrop = document.getElementById('bagDrawerBackdrop');
    const closeBtn = document.getElementById('closeBagDrawerBtn');
    const clientInput = document.getElementById('bagClientInput');
    const clearBtn = document.getElementById('bagClearBtn');
    const waSubmit = document.getElementById('bagWhatsappSubmitBtn');
    const pdfBtn = document.getElementById('bagDownloadPdfBtn');

    clientInput.value = getClientName();
    clientInput.addEventListener('input', () => {
      saveClientName(clientInput.value);
      updateDrawerWhatsappLink();
    });

    waSubmit?.addEventListener('click', () => trackEvent('whatsapp_bag'));
    pdfBtn?.addEventListener('click', downloadBagPdf);
    backdrop.addEventListener('click', closeDrawer);
    closeBtn.addEventListener('click', closeDrawer);

    let clearConfirmTimer = null;
    clearBtn.addEventListener('click', () => {
      if (getBag().length === 0) return;
      if (clearBtn.dataset.confirming === '1') {
        clearTimeout(clearConfirmTimer);
        clearBtn.dataset.confirming = '0';
        clearBtn.classList.remove('confirming');
        clearBtn.textContent = 'Limpar sacola';
        clearBag();
        showToast('Sacola limpa.');
        return;
      }
      clearBtn.dataset.confirming = '1';
      clearBtn.classList.add('confirming');
      clearBtn.textContent = 'Confirmar limpeza da sacola?';
      clearTimeout(clearConfirmTimer);
      clearConfirmTimer = setTimeout(() => {
        clearBtn.dataset.confirming = '0';
        clearBtn.classList.remove('confirming');
        clearBtn.textContent = 'Limpar sacola';
      }, 4000);
    });

    document.addEventListener('keydown', (e) => {
      if (!drawerEl?.classList.contains('open')) return;
      if (e.key === 'Escape') {
        closeDrawer();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = Array.from(
          drawerEl.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });

    document.querySelectorAll('[data-open-bag]').forEach((btn) => {
      btn.addEventListener('click', openDrawer);
    });

    // Delegação global: troca de cor no card & botão "+ Sacola"
    document.addEventListener('click', (e) => {
      const colorBtn = e.target.closest('[data-card-color-sku]');
      if (colorBtn) {
        e.preventDefault();
        const codigo = colorBtn.getAttribute('data-card-code');
        const sku = colorBtn.getAttribute('data-card-color-sku');
        const product = state.productCache.get(codigo);
        if (!product) return;

        const chosen = product.variacoes.find((v) => v.sku === sku);
        if (!chosen) return;

        state.cardSelectedSku.set(codigo, sku);
        const card = colorBtn.closest('.product-card');
        if (card) {
          const img = card.querySelector('.card-media img');
          if (img && chosen.imagem) {
            img.dataset.fallbackApplied = '0';
            img.src = resolveImageUrl(chosen.imagem);
          }
          const detailUrl = `/produto?id=${encodeURIComponent(sku)}`;
          card.querySelectorAll('a[data-card-link]').forEach((a) => a.setAttribute('href', detailUrl));
          card.querySelectorAll('.color-dot-btn').forEach((d) => {
            d.classList.toggle('active', d.getAttribute('data-card-color-sku') === sku);
          });
        }
        return;
      }

      const quickBtn = e.target.closest('[data-quick-add]');
      if (!quickBtn) return;
      e.preventDefault();
      const codigo = quickBtn.getAttribute('data-quick-add');
      const product = state.productCache.get(codigo);
      if (!product) return;

      const selectedSku = state.cardSelectedSku.get(codigo);
      const defaultVar =
        (selectedSku && product.variacoes.find((v) => v.sku === selectedSku)) ||
        product.variacaoAtiva ||
        product.variacoes.find((v) => v.emEstoque) ||
        product.variacoes[0] || {
          sku: product.codigo,
          cor: 'Padrão',
          imagem: product.imagemPrincipal
        };

      const defaultQty = product.especificacoes?.qtdMinima || 50;
      const defaultUnit = product.especificacoes?.unidade || 'un.';

      addToBag({
        codigo: product.codigo,
        sku: defaultVar.sku || product.codigo,
        nome: formatProductName(product.nome),
        cor: formatColorName(defaultVar.cor),
        imagem: defaultVar.imagem || product.imagemPrincipal,
        origem: product.origem,
        quantidade: defaultQty,
        unidade: defaultUnit,
        obs: ''
      });
    });

    window.addEventListener('storage', (e) => {
      if (e.key === BAG_STORAGE_KEY) {
        updateBagCounters(false);
        renderDrawerContent();
      }
    });

    updateBagCounters(false);
    renderDrawerContent();
  }

  let lastDrawerFocusEl = null;

  function openDrawer() {
    initBagDrawer();
    renderDrawerContent();
    lastDrawerFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const drawer = document.getElementById('bagDrawer');
    document.getElementById('bagDrawerBackdrop')?.classList.add('open');
    if (drawer) {
      drawer.removeAttribute('inert');
      drawer.setAttribute('aria-hidden', 'false');
      drawer.classList.add('open');
      setTimeout(() => document.getElementById('closeBagDrawerBtn')?.focus(), 50);
    }
    document.body.style.overflow = 'hidden';
  }

  function closeDrawer() {
    const drawer = document.getElementById('bagDrawer');
    const wasOpen = Boolean(drawer?.classList.contains('open'));
    document.getElementById('bagDrawerBackdrop')?.classList.remove('open');
    if (drawer) {
      drawer.classList.remove('open');
      drawer.setAttribute('aria-hidden', 'true');
      drawer.setAttribute('inert', '');
    }
    document.body.style.overflow = '';
    if (wasOpen && lastDrawerFocusEl) {
      try { lastDrawerFocusEl.focus(); } catch (_) {}
      lastDrawerFocusEl = null;
    }
  }

  function updateDrawerWhatsappLink() {
    const linkEl = document.getElementById('bagWhatsappSubmitBtn');
    const clientInput = document.getElementById('bagClientInput');
    if (!linkEl) return;
    const items = getBag();
    if (items.length === 0) {
      linkEl.setAttribute('href', '#');
      return;
    }
    linkEl.setAttribute('href', buildBagWhatsAppUrl(items, clientInput ? clientInput.value : ''));
  }

  function renderDrawerContent() {
    const body = document.getElementById('bagDrawerBody');
    const footer = document.getElementById('bagDrawerFooter');
    if (!body || !footer) return;

    const items = getBag();
    if (items.length === 0) {
      footer.style.display = 'none';
      body.innerHTML = `
        <div class="bag-empty">
          <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#94A3B8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="margin:0 auto"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
          <h3>Sua sacola está vazia</h3>
          <p>Explore o catálogo, selecione os brindes ou itens de comunicação visual desejados e envie uma lista única para orçamento no WhatsApp (ou baixe em PDF).</p>
        </div>
      `;
      return;
    }

    footer.style.display = 'flex';
    body.innerHTML = items
      .map((item) => {
        const unit = item.unidade || 'un.';
        const step = item.quantidade >= 50 ? 10 : 1;
        return `
      <div class="bag-item" data-bag-key="${escapeHtml(item.key)}">
        <a href="/produto?id=${encodeURIComponent(item.sku || item.codigo)}">
          <img class="bag-item-thumb" src="${escapeHtml(resolveImageUrl(item.imagem))}" alt="${escapeHtml(item.nome)}" decoding="async">
        </a>
        <div class="bag-item-info">
          <div class="bag-item-top">
            <a class="bag-item-title" href="/produto?id=${encodeURIComponent(item.sku || item.codigo)}">${escapeHtml(item.nome)}</a>
            <button type="button" class="bag-item-remove" data-remove-key="${escapeHtml(item.key)}" title="Remover item" aria-label="Remover item">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          </div>
          <div class="bag-item-meta">SKU: <strong>${escapeHtml(item.sku)}</strong> &bull; Cor: ${escapeHtml(item.cor)}</div>
          <input
            type="text"
            class="bag-item-obs-input"
            maxlength="180"
            value="${escapeHtml(item.obs || '')}"
            placeholder="Personalização / observação (ex.: Laser 1 lado)"
            aria-label="Observação para ${escapeHtml(item.nome)}"
            data-obs-input="${escapeHtml(item.key)}"
          >
          <div class="bag-item-controls">
            <div class="bag-qty-mini">
              <button type="button" data-qty-delta="-${step}" data-qty-key="${escapeHtml(item.key)}" aria-label="Diminuir quantidade">−</button>
              <input type="number" min="1" value="${escapeHtml(item.quantidade)}" data-qty-input="${escapeHtml(item.key)}" aria-label="Quantidade">
              <button type="button" data-qty-delta="${step}" data-qty-key="${escapeHtml(item.key)}" aria-label="Aumentar quantidade">+</button>
            </div>
            <span class="bag-item-meta"><strong>${escapeHtml(item.quantidade)} ${escapeHtml(unit)}</strong></span>
          </div>
        </div>
      </div>
    `;
      })
      .join('');

    body.querySelectorAll('[data-remove-key]').forEach((btn) => {
      btn.addEventListener('click', () => removeFromBag(btn.getAttribute('data-remove-key')));
    });

    body.querySelectorAll('[data-obs-input]').forEach((input) => {
      input.addEventListener('input', () => {
        updateBagObs(input.getAttribute('data-obs-input'), input.value);
      });
    });

    body.querySelectorAll('[data-qty-delta]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-qty-key');
        const delta = parseInt(btn.getAttribute('data-qty-delta'), 10);
        const current = getBag().find((i) => i.key === key);
        if (!current) return;
        updateBagQty(key, Math.max(1, (parseInt(current.quantidade, 10) || 1) + delta));
      });
    });

    body.querySelectorAll('[data-qty-input]').forEach((input) => {
      input.addEventListener('change', () => {
        const key = input.getAttribute('data-qty-input');
        updateBagQty(key, Math.max(1, parseInt(input.value, 10) || 1));
      });
    });

    updateDrawerWhatsappLink();
  }

  // ==========================================================================
  // Renderizador Compartilhado de Card (com Troca Interativa de Cor!)
  // ==========================================================================

  function renderProductCard(product) {
    if (!product || !product.codigo) return '';
    state.productCache.set(product.codigo, product);

    const displayName = formatProductName(product.nome);
    const activeVar = product.variacaoAtiva || null;
    if (activeVar && activeVar.sku) {
      state.cardSelectedSku.set(product.codigo, activeVar.sku);
    }

    const detailTarget = activeVar?.sku || product.codigo;
    const detailUrl = `/produto?id=${encodeURIComponent(detailTarget)}`;
    const imgSrc = resolveImageUrl(activeVar?.imagem || product.imagemPrincipal);
    const variacoes = Array.isArray(product.variacoes) ? product.variacoes : [];

    // Deduplica por cor mantendo a melhor variação (com estoque/foto) para clique rápido no card
    const colorVars = [];
    const seenColors = new Set();
    for (const v of variacoes) {
      const c = formatColorName(v.cor);
      const key = c.toLowerCase();
      if (!seenColors.has(key)) {
        seenColors.add(key);
        colorVars.push({ label: c, sku: v.sku, imagem: v.imagem });
      }
    }

    const colorCount = Math.max(1, colorVars.length);
    const colorText = colorCount === 1 ? '1 opção' : `${colorCount} opções`;
    const activeSkuNow = activeVar?.sku || colorVars[0]?.sku || product.codigo;

    const dotsHtml = colorVars
      .slice(0, 5)
      .map(
        (cv) =>
          `<button type="button" class="color-dot-btn ${cv.sku === activeSkuNow ? 'active' : ''}" style="background:${getColorSwatchCss(cv.label)}" title="Ver cor: ${escapeHtml(cv.label)}" aria-label="Ver cor ${escapeHtml(cv.label)}" data-card-code="${escapeHtml(product.codigo)}" data-card-color-sku="${escapeHtml(cv.sku)}"></button>`
      )
      .join('');

    const badges = [];
    if (product.origem === 'proprio') {
      if (product.categoria === 'Comunicação Visual' || product.area === 'Comunicação Visual') {
        badges.push('<span class="badge badge-visual">Comunicação Visual</span>');
      } else {
        badges.push('<span class="badge badge-exclusivo">Exclusivo</span>');
      }
    }
    if (product.pontaDeEstoque) {
      badges.push('<span class="badge badge-ponta">Ponta de Estoque</span>');
    }
    if (!product.emEstoque) {
      badges.push('<span class="badge badge-estoque-off">Sob encomenda</span>');
    }

    const defaultQty = product.especificacoes?.qtdMinima || 50;
    const defaultUnit = product.especificacoes?.unidade || 'un.';

    return `
      <article class="product-card">
        <a class="card-media" href="${detailUrl}" data-card-link>
          <div class="card-badges">${badges.join('')}</div>
          <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(displayName)}" loading="lazy" decoding="async">
        </a>
        <div class="card-body">
          <div class="card-category ${product.origem === 'proprio' ? 'is-proprio' : ''}">
            ${escapeHtml(product.subcategoria || product.categoria)}
          </div>
          <h3 class="card-title">
            <a href="${detailUrl}" data-card-link title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</a>
          </h3>
          <div class="card-meta-row">
            <span class="card-code">Cód: ${escapeHtml(product.codigo)}</span>
            <span class="card-colors-info">
              <span class="color-dots-preview">${dotsHtml}</span>
              <span>${escapeHtml(colorText)}</span>
            </span>
          </div>
          <div class="card-consult-line">
            <span class="consult-tag">Sob consulta</span>
            <span class="stock-dot-label ${product.emEstoque ? '' : 'out'}">
              <span class="stock-dot"></span>
              ${product.emEstoque ? 'Disponível' : 'Consultar prazo'}
            </span>
          </div>
          <div class="card-actions">
            <a href="${detailUrl}" data-card-link class="btn btn-outline">Ver Detalhes</a>
            <button type="button" class="btn btn-primary" data-quick-add="${escapeHtml(product.codigo)}" title="Adicionar ${defaultQty} ${escapeHtml(defaultUnit)} à sacola">
              + Sacola
            </button>
          </div>
        </div>
      </article>
    `;
  }

  initTheme();

  document.addEventListener('DOMContentLoaded', () => {
    initCookieConsent();
    initSecretAdminAccess();
    if (document.body.classList.contains('page-legal')) {
      const yearEl = document.getElementById('footerYear');
      if (yearEl) yearEl.textContent = String(new Date().getFullYear());
      loadConfig();
    }
  });

  global.CatalogoApp = {
    get config() {
      return state.config;
    },
    getCookieConsent,
    hasAnalyticsConsent,
    trackEvent,
    initTheme,
    applyTheme,
    toggleTheme,
    loadConfig,
    renderCategoryNav,
    attachSearchAutocomplete,
    initWhatsAppFab,
    escapeHtml,
    formatProductName,
    formatColorName,
    formatColorLabel,
    getColorSwatchCss,
    resolveImageUrl,
    formatNumberBR,
    formatDateBR,
    buildDirectWhatsAppUrl,
    buildBagWhatsAppUrl,
    buildGeneralWhatsAppUrl,
    getBag,
    addToBag,
    updateBagQty,
    removeFromBag,
    clearBag,
    initBagDrawer,
    openDrawer,
    closeDrawer,
    showToast,
    renderProductCard
  };
})(window);
