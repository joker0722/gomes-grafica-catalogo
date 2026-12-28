'use strict';

(function () {
  const App = window.CatalogoApp;

  // Limpa eventual segredo legado que tenha ficado em sessionStorage de versões anteriores
  try { sessionStorage.removeItem('catalogo_admin_secret_v1'); } catch (_) {}

  let isAuthenticated = false;
  let propriosCache = [];
  let catalogCategoriesCache = [];
  let lastStatusSnapshot = null;

  // Modelos rápidos por área para agilizar criação de itens de Comunicação Visual e demais áreas
  const PRODUCT_TEMPLATES = [
    {
      badge: 'Comunicação Visual',
      badgeClass: '',
      title: 'Wind Banner / Bandeira',
      desc: 'Tecido poliéster dupla face + haste + base',
      data: {
        area: 'Comunicação Visual',
        categoria: 'Comunicação Visual',
        subcategoria: 'Wind Banners & Bandeiras',
        nome: 'Wind Banner Personalizado 2,5m Completo',
        descricao: 'Wind Banner dupla face em tecido poliéster de alta resistência com impressão sublimática vibrante. Ideal para ações externas, feiras e fachadas. Acompanha haste flexível e base preenchível.',
        imagemPrincipal: '/img/proprios/wind-banner.svg',
        especificacoes: {
          material: 'Tecido poliéster microperfurado + haste fibra + base PEAD',
          acabamento: 'Costura dupla reforçada',
          impressao: 'Sublimação digital dupla face',
          medidas: '2m, 2,5m ou 3m',
          prazo: '3 a 5 dias úteis',
          unidade: 'un.',
          qtdMinima: 1
        },
        variacoes: [
          { sku: 'FACA-25M', cor: 'Personalizado', corSecundaria: 'Modelo Faca / Pena', emEstoque: true },
          { sku: 'GOTA-25M', cor: 'Colorido', corSecundaria: 'Modelo Gota / Vela', emEstoque: true }
        ]
      }
    },
    {
      badge: 'Comunicação Visual',
      badgeClass: '',
      title: 'Banner / Faixa em Lona',
      desc: 'Lona 440g com bastão, cordão ou ilhós',
      data: {
        area: 'Comunicação Visual',
        categoria: 'Comunicação Visual',
        subcategoria: 'Banners & Faixas',
        nome: 'Banner Lona 440g Personalizado',
        descricao: 'Banner promocional impresso em lona 440g alta definição 1440dpi resistente ao sol e chuva. Opção com bastão e cordão ou acabamento com ilhós metálicos.',
        imagemPrincipal: '/img/proprios/banner-lona.svg',
        especificacoes: {
          material: 'Lona Frontlight 440g (fosca ou brilho)',
          acabamento: 'Bastão + cordão ou solda eletrônica com ilhós',
          impressao: 'Digital Eco-Solvente 1440dpi',
          medidas: '80x120 cm, 100x150 cm ou sob medida',
          prazo: '2 a 4 dias úteis',
          unidade: 'un.',
          qtdMinima: 1
        },
        variacoes: [
          { sku: 'BASTAO', cor: 'Personalizado', corSecundaria: 'Acabamento Bastão', emEstoque: true },
          { sku: 'ILHOS', cor: 'Personalizado', corSecundaria: 'Acabamento Ilhós', emEstoque: true }
        ]
      }
    },
    {
      badge: 'Comunicação Visual',
      badgeClass: '',
      title: 'Adesivo / Rótulo Vinil',
      desc: 'Vinil à prova d’água com recorte eletrônico',
      data: {
        area: 'Comunicação Visual',
        categoria: 'Comunicação Visual',
        subcategoria: 'Adesivos & Rótulos',
        nome: 'Adesivo Vinil Recorte Especial Personalizado',
        descricao: 'Adesivos personalizados em vinil autoadesivo resistente à água com recorte eletrônico no formato exato da sua logo ou arte.',
        imagemPrincipal: '/img/proprios/adesivo-vinil.svg',
        especificacoes: {
          material: 'Vinil adesivo polimérico à prova d’água',
          acabamento: 'Meio-corte / recorte eletrônico especial',
          impressao: 'Digital UV / Eco-Solvente alta resolução',
          medidas: 'Sob medida (cartelas ou unidades)',
          prazo: '2 a 4 dias úteis',
          unidade: 'un.',
          qtdMinima: 50
        },
        variacoes: [
          { sku: 'BRILHO', cor: 'Branco', corSecundaria: 'Vinil Brilho', emEstoque: true },
          { sku: 'FOSCO', cor: 'Preto', corSecundaria: 'Vinil Fosco', emEstoque: true },
          { sku: 'CRISTAL', cor: 'Transparente', corSecundaria: 'Vinil Cristal', emEstoque: true }
        ]
      }
    },
    {
      badge: 'Comunicação Visual',
      badgeClass: '',
      title: 'Placa / Fachada ACM ou PVC',
      desc: 'Sinalização corporativa corte CNC + inox',
      data: {
        area: 'Comunicação Visual',
        categoria: 'Comunicação Visual',
        subcategoria: 'Placas & Sinalização',
        nome: 'Placa Corporativa ACM / PVC com Espaçadores',
        descricao: 'Placa sob medida para recepção, fachadas ou sinalização interna e externa. Acabamento premium com impressão UV direta ou vinil laminado.',
        imagemPrincipal: '/img/proprios/placa-acm.svg',
        especificacoes: {
          material: 'ACM 3mm ou PVC Expandido 3mm / 5mm',
          acabamento: 'Corte CNC + espaçadores inox ou fita VHB',
          impressao: 'Impressão UV direta ou vinil laminado',
          medidas: '40x60 cm, 60x90 cm ou sob medida',
          prazo: '4 a 6 dias úteis',
          unidade: 'un.',
          qtdMinima: 1
        },
        variacoes: [
          { sku: 'ACM3MM', cor: 'Preto', corSecundaria: 'ACM 3mm + Espaçadores Inox', emEstoque: true },
          { sku: 'PVC3MM', cor: 'Branco', corSecundaria: 'PVC Expandido 3mm', emEstoque: true }
        ]
      }
    },
    {
      badge: 'Comunicação Visual',
      badgeClass: '',
      title: 'Painel / Envelopamento m²',
      desc: 'Orçamento por metro quadrado (m²)',
      data: {
        area: 'Comunicação Visual',
        categoria: 'Comunicação Visual',
        subcategoria: 'Adesivação & Vitrine',
        nome: 'Adesivação de Vitrine / Parede Personalizada (m²)',
        descricao: 'Impressão digital de grande formato em vinil fosco, brilho ou perfurado para vitrines, paredes corporativas e estandes de feiras.',
        imagemPrincipal: '/img/proprios/banner-lona.svg',
        especificacoes: {
          material: 'Vinil adesivo fosco, brilho ou perfurado',
          acabamento: 'Laminação protetora UV opcional',
          impressao: 'Digital grande formato alta resolução',
          medidas: 'Cálculo por metro quadrado (m²)',
          prazo: '3 a 5 dias úteis',
          unidade: 'm²',
          qtdMinima: 1
        },
        variacoes: [
          { sku: 'VINIL-FOSCO', cor: 'Personalizado', corSecundaria: 'Vinil Fosco', emEstoque: true },
          { sku: 'PERFURADO', cor: 'Personalizado', corSecundaria: 'Vinil Perfurado Vitrine', emEstoque: true }
        ]
      }
    },
    {
      badge: 'Kits Montados',
      badgeClass: 'purple',
      title: 'Kit Corporativo Sob Medida',
      desc: 'Caixa rígida + itens combinados',
      data: {
        area: 'Kits Corporativos',
        categoria: 'Kits Corporativos',
        subcategoria: 'Kits Onboarding & VIP',
        nome: 'Kit Corporativo Personalizado com Caixa Rígida',
        descricao: 'Kit corporativo exclusivo com montagem personalizada e gravação da marca em todos os itens e embalagem.',
        imagemPrincipal: '/img/proprios/kit-boas-vindas.svg',
        especificacoes: {
          material: 'Caixa rígida + berço de espuma sob medida',
          acabamento: 'Fechamento imantado + personalização completa',
          impressao: 'Laser nos brindes + UV/Silk na caixa',
          medidas: 'Sob medida conforme itens escolhidos',
          prazo: '7 a 10 dias úteis',
          unidade: 'kit',
          qtdMinima: 10
        },
        variacoes: [
          { sku: 'PRETO', cor: 'Preto', corSecundaria: 'Acabamento Fosco', emEstoque: true },
          { sku: 'AZUL', cor: 'Azul Royal', corSecundaria: 'Acabamento Fosco', emEstoque: true }
        ]
      }
    },
    {
      badge: 'Impressos Gráficos',
      badgeClass: 'purple',
      title: 'Impresso Gráfico / Papelaria',
      desc: 'Cartões, pastas, folders e embalagens',
      data: {
        area: 'Impressos Gráficos',
        categoria: 'Impressos Gráficos',
        subcategoria: 'Papelaria Corporativa',
        nome: 'Cartão de Visita / Folder Personalizado',
        descricao: 'Impresso gráfico corporativo em papel couchê de alta gramatura com acabamento premium fosco ou brilho.',
        imagemPrincipal: '/img/proprios/cartao-visita.svg',
        especificacoes: {
          material: 'Papel Couchê 300g',
          acabamento: 'Laminação fosca + verniz localizado',
          impressao: 'Offset 4x4 cores',
          medidas: '9x5 cm (ou formato personalizado)',
          prazo: '5 a 7 dias úteis',
          unidade: 'un.',
          qtdMinima: 500
        },
        variacoes: [
          { sku: '4X4', cor: 'Colorido', corSecundaria: 'Frente e Verso', emEstoque: true }
        ]
      }
    },
    {
      badge: 'Vestuário',
      badgeClass: 'purple',
      title: 'Uniforme / Camiseta / Boné',
      desc: 'Algodão 30.1, Dry-Fit • Silk, DTF ou Bordado',
      data: {
        area: 'Vestuário e Uniformes',
        categoria: 'Vestuário e Uniformes',
        subcategoria: 'Camisetas & Uniformes',
        nome: 'Camiseta Corporativa Personalizada',
        descricao: 'Uniforme e camiseta promocional com excelente caimento e durabilidade. Grade completa de tamanhos com estampa ou bordado da sua marca.',
        imagemPrincipal: '/img/proprios/camiseta-corp.svg',
        especificacoes: {
          material: '100% Algodão Fio 30.1 ou Dry-Fit',
          acabamento: 'Grade P ao XG com reforço de gola',
          impressao: 'Silk Screen, DTF Full Color ou Bordado',
          medidas: 'Tamanhos P, M, G, GG, XG',
          prazo: '7 a 12 dias úteis',
          unidade: 'un.',
          qtdMinima: 15
        },
        variacoes: [
          { sku: 'PRETO', cor: 'Preto', corSecundaria: 'Algodão 30.1', emEstoque: true },
          { sku: 'BRANCO', cor: 'Branco', corSecundaria: 'Algodão 30.1', emEstoque: true }
        ]
      }
    }
  ];

  const els = {
    loginSection: document.getElementById('adminLoginSection'),
    dashboardSection: document.getElementById('adminDashboardSection'),
    loginForm: document.getElementById('adminLoginForm'),
    secretInput: document.getElementById('adminSecretInput'),
    loginErrorBox: document.getElementById('loginErrorBox'),
    logoutBtn: document.getElementById('adminLogoutBtn'),
    feedbackBox: document.getElementById('adminFeedbackBox'),
    refreshStatusBtn: document.getElementById('refreshStatusBtn'),
    quickNewProprioBtn: document.getElementById('quickNewProprioBtn'),
    triggerSyncBtn: document.getElementById('triggerSyncBtn'),
    syncDetailsBox: document.getElementById('syncDetailsBox'),
    statLastSync: document.getElementById('statLastSync'),
    statSyncMode: document.getElementById('statSyncMode'),
    statXbzCount: document.getElementById('statXbzCount'),
    statXbzRaw: document.getElementById('statXbzRaw'),
    statPropriosCount: document.getElementById('statPropriosCount'),
    statAreasSummary: document.getElementById('statAreasSummary'),
    statQuota: document.getElementById('statQuota'),
    statQuotaNote: document.getElementById('statQuotaNote'),
    tabBtns: document.querySelectorAll('[data-admin-tab]'),
    tabViewProdutos: document.getElementById('tabViewProdutos'),
    tabViewPdf: document.getElementById('tabViewPdf'),
    tabViewRadar: document.getElementById('tabViewRadar'),
    tabViewVisual: document.getElementById('tabViewVisual'),
    tabViewSync: document.getElementById('tabViewSync'),
    adminSearchProprios: document.getElementById('adminSearchProprios'),
    adminFilterArea: document.getElementById('adminFilterArea'),
    adminProprioMinPrice: document.getElementById('adminProprioMinPrice'),
    adminProprioMaxPrice: document.getElementById('adminProprioMaxPrice'),
    propriosTableBody: document.getElementById('propriosTableBody'),
    newProprioBtn: document.getElementById('newProprioBtn'),
    proprioFormCard: document.getElementById('proprioFormCard'),
    proprioFormTitle: document.getElementById('proprioFormTitle'),
    productTemplateGrid: document.getElementById('productTemplateGrid'),
    proprioForm: document.getElementById('proprioForm'),
    editingOriginalCode: document.getElementById('editingOriginalCode'),
    propArea: document.getElementById('propArea'),
    propCodigo: document.getElementById('propCodigo'),
    propNome: document.getElementById('propNome'),
    propCategoria: document.getElementById('propCategoria'),
    propSubcategoria: document.getElementById('propSubcategoria'),
    propDescricao: document.getElementById('propDescricao'),
    propImagem: document.getElementById('propImagem'),
    propUploadFile: document.getElementById('propUploadFile'),
    propImgPreview: document.getElementById('propImgPreview'),
    specMaterial: document.getElementById('specMaterial'),
    specAcabamento: document.getElementById('specAcabamento'),
    specImpressao: document.getElementById('specImpressao'),
    specMedidas: document.getElementById('specMedidas'),
    specPrazo: document.getElementById('specPrazo'),
    specUnidade: document.getElementById('specUnidade'),
    specQtdMinima: document.getElementById('specQtdMinima'),
    propValorInterno: document.getElementById('propValorInterno'),
    propAltura: document.getElementById('propAltura'),
    propLargura: document.getElementById('propLargura'),
    propProfundidade: document.getElementById('propProfundidade'),
    propPeso: document.getElementById('propPeso'),
    propEmEstoque: document.getElementById('propEmEstoque'),
    propDestaque: document.getElementById('propDestaque'),
    propPonta: document.getElementById('propPonta'),
    addVariationRowBtn: document.getElementById('addVariationRowBtn'),
    variationsEditorList: document.getElementById('variationsEditorList'),
    cancelProprioFormBtn: document.getElementById('cancelProprioFormBtn'),
    cancelProprioFormBtn2: document.getElementById('cancelProprioFormBtn2'),
    visualHealthGrid: document.getElementById('visualHealthGrid'),
    settingsForm: document.getElementById('settingsForm'),
    setStoreName: document.getElementById('setStoreName'),
    setStoreTagline: document.getElementById('setStoreTagline'),
    setDefaultTheme: document.getElementById('setDefaultTheme'),
    setShowAnnouncement: document.getElementById('setShowAnnouncement'),
    setShowHero: document.getElementById('setShowHero'),
    setAnnouncementText: document.getElementById('setAnnouncementText'),
    setHeroKicker: document.getElementById('setHeroKicker'),
    setHeroTitlePrefix: document.getElementById('setHeroTitlePrefix'),
    setHeroTitleHighlight: document.getElementById('setHeroTitleHighlight'),
    setHeroSubtitle: document.getElementById('setHeroSubtitle'),
    setFooterDesc: document.getElementById('setFooterDesc'),
    setBusinessHours: document.getElementById('setBusinessHours'),
    setCityRegion: document.getElementById('setCityRegion'),
    setInstagram: document.getElementById('setInstagram'),
    setEmail: document.getElementById('setEmail'),
    setSiteUrl: document.getElementById('setSiteUrl'),
    setCompanyLegalName: document.getElementById('setCompanyLegalName'),
    setCompanyCnpj: document.getElementById('setCompanyCnpj'),
    setCompanyAddress: document.getElementById('setCompanyAddress'),
    setDpoEmail: document.getElementById('setDpoEmail'),
    setShowHomeBanner: document.getElementById('setShowHomeBanner'),
    setHomeBannerIntervalMs: document.getElementById('setHomeBannerIntervalMs'),
    homeBannerCountBadge: document.getElementById('homeBannerCountBadge'),
    homeBannerModeInfo: document.getElementById('homeBannerModeInfo'),
    homeBannerMultiUpload: document.getElementById('homeBannerMultiUpload'),
    addHomeBannerUrlBtn: document.getElementById('addHomeBannerUrlBtn'),
    homeBannerEditorList: document.getElementById('homeBannerEditorList'),
    setShowFaq: document.getElementById('setShowFaq'),
    addFaqItemBtn: document.getElementById('addFaqItemBtn'),
    faqEditorList: document.getElementById('faqEditorList')
  };

  function showFeedback(message, type = 'info') {
    els.feedbackBox.className = `alert-banner alert-${type}`;
    els.feedbackBox.textContent = message;
    els.feedbackBox.style.display = 'block';
  }

  function hideFeedback() {
    els.feedbackBox.style.display = 'none';
  }

  function switchTab(tabName) {
    els.tabBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-admin-tab') === tabName);
    });
    els.tabViewProdutos.classList.toggle('active', tabName === 'produtos');
    els.tabViewPdf?.classList.toggle('active', tabName === 'pdf');
    els.tabViewRadar?.classList.toggle('active', tabName === 'radar');
    els.tabViewVisual.classList.toggle('active', tabName === 'visual');
    els.tabViewSync.classList.toggle('active', tabName === 'sync');

    if (tabName === 'pdf' && window.AdminPdfBuilder) {
      window.AdminPdfBuilder.init({
        getSecret: () => '',
        notify: showFeedback
      });
    }

    if (tabName === 'radar' && window.AdminRadarCuration) {
      window.AdminRadarCuration.init({
        getSecret: () => '',
        notify: showFeedback,
        onCatalogChanged: () => loadDashboard().catch(() => {})
      });
    }
  }

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      credentials: 'same-origin',
      headers: Object.assign({}, options.headers || {})
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      logout('Sessão expirada ou acesso não autorizado. Faça login novamente.', false);
      throw new Error(data.error || 'Não autorizado');
    }
    if (!res.ok) {
      throw new Error(data.error || data.message || `HTTP ${res.status}`);
    }
    return data;
  }

  function logout(errorMsg = '', callApi = true) {
    isAuthenticated = false;
    try { sessionStorage.removeItem('catalogo_admin_secret_v1'); } catch (_) {}
    if (callApi) {
      fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' })
        .catch(() => {})
        .finally(() => {
          window.location.href = '/';
        });
      return;
    }
    els.dashboardSection.style.display = 'none';
    els.logoutBtn.style.display = 'none';
    els.loginSection.style.display = 'block';
    els.secretInput.value = '';
    if (errorMsg) {
      els.loginErrorBox.textContent = errorMsg;
      els.loginErrorBox.style.display = 'block';
    } else {
      els.loginErrorBox.style.display = 'none';
    }
  }

  function formatDateTimeBR(iso) {
    if (!iso) return 'Ainda não sincronizado';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  }

  function nextSuggestedCode() {
    let maxNum = 0;
    for (const p of propriosCache) {
      const m = String(p.codigo || '').match(/PROP-(\d+)/i);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }
    return `PROP-${String(maxNum + 1).padStart(3, '0')}`;
  }

  function renderTemplates() {
    els.productTemplateGrid.innerHTML = PRODUCT_TEMPLATES.map(
      (tpl, idx) => `
      <button type="button" class="template-card-btn" data-tpl-idx="${idx}">
        <span class="template-tag ${tpl.badgeClass}">${App.escapeHtml(tpl.badge)}</span>
        <strong>${App.escapeHtml(tpl.title)}</strong>
        <span>${App.escapeHtml(tpl.desc)}</span>
      </button>
    `
    ).join('');

    els.productTemplateGrid.querySelectorAll('[data-tpl-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tpl = PRODUCT_TEMPLATES[parseInt(btn.getAttribute('data-tpl-idx'), 10)];
        if (!tpl) return;
        const code = els.editingOriginalCode.value || els.propCodigo.value.trim() || nextSuggestedCode();
        const d = tpl.data;
        els.propArea.value = d.area;
        els.propCategoria.value = d.categoria;
        els.propSubcategoria.value = d.subcategoria;
        els.propNome.value = d.nome;
        els.propDescricao.value = d.descricao;
        els.propImagem.value = d.imagemPrincipal || '';
        updateImgPreview();

        els.specMaterial.value = d.especificacoes.material || '';
        els.specAcabamento.value = d.especificacoes.acabamento || '';
        els.specImpressao.value = d.especificacoes.impressao || '';
        els.specMedidas.value = d.especificacoes.medidas || '';
        els.specPrazo.value = d.especificacoes.prazo || '';
        els.specUnidade.value = d.especificacoes.unidade || 'un.';
        els.specQtdMinima.value = d.especificacoes.qtdMinima || '';

        els.variationsEditorList.innerHTML = '';
        (d.variacoes || []).forEach((v) => {
          addVariationRow({
            sku: `${code}-${v.sku}`,
            cor: v.cor,
            corSecundaria: v.corSecundaria,
            imagem: d.imagemPrincipal || '',
            emEstoque: v.emEstoque !== false
          });
        });

        showFeedback(`Modelo "${tpl.title}" aplicado! Ajuste os detalhes e clique em Salvar Produto.`, 'info');
      });
    });
  }

  function renderVisualHealth(statusData) {
    const cat = statusData.catalogo || {};
    const s = statusData.settings || {};
    const areas = cat.areasProprios || {};
    const cvCount = areas['Comunicação Visual'] || 0;

    const homeBannersActive = (s.homeBannerImages || []).filter((b) => b && b.ativo !== false && b.imagem);
    const items = [
      {
        ok: homeBannersActive.length > 0,
        title:
          homeBannersActive.length === 0
            ? 'Banner / Carrossel de imagens pronto para uso'
            : homeBannersActive.length === 1
            ? 'Banner principal estático ativo (1 imagem)'
            : `Carrossel principal ativo (${homeBannersActive.length} imagens • ${Math.round((s.homeBannerIntervalMs || 5000) / 1000)}s)`,
        desc:
          homeBannersActive.length === 0
            ? 'Envie de 1 a 10 imagens abaixo para destacar campanhas e serviços no topo da página inicial.'
            : homeBannersActive.length === 1
            ? 'Exibição fixa sem rotação. Envie mais imagens (até 10) se quiser ativar o carrossel.'
            : 'Passagem automática suave configurada e controlada por aqui.'
      },
      {
        ok: true,
        title: 'Tema Claro & Escuro ativo em todo o site',
        desc: `Tema padrão atual: "${s.defaultTheme === 'dark' ? 'Escuro' : s.defaultTheme === 'auto' ? 'Automático' : 'Claro'}". Visitantes podem alternar a qualquer momento.`
      },
      {
        ok: cvCount > 0,
        title: cvCount > 0 ? `Comunicação Visual integrada (${cvCount} itens)` : 'Cadastre itens de Comunicação Visual',
        desc: cvCount > 0
          ? 'Seus banners, placas e adesivos já aparecem na barra de categorias e busca unificada.'
          : 'Use os modelos rápidos na aba Produtos para cadastrar banners, wind banners, adesivos e placas.'
      },
      {
        ok: (cat.semFotoProprios || 0) === 0,
        title: (cat.semFotoProprios || 0) === 0 ? 'Todos os produtos próprios têm imagem' : `${cat.semFotoProprios} produto(s) próprio(s) sem foto`,
        desc: (cat.semFotoProprios || 0) === 0
          ? 'Substitua as ilustrações de exemplo por fotos reais dos seus trabalhos para aumentar ainda mais a conversão.'
          : 'Envie fotos reais pelo botão de upload para aumentar a confiança comercial.'
      },
      {
        ok: Boolean(s.instagramUrl || s.emailContact),
        title: s.instagramUrl || s.emailContact ? 'Canais extras configurados no rodapé' : 'Dica: adicione Instagram ou E-mail no rodapé',
        desc: s.instagramUrl || s.emailContact
          ? 'Seus links institucionais já estão visíveis no novo rodapé.'
          : 'Preencha Instagram e/ou E-mail comercial abaixo para reforçar a presença da marca sem expor número de telefone.'
      },
      {
        ok: s.storeName && s.storeName !== 'Catálogo de Brindes',
        title: s.storeName && s.storeName !== 'Catálogo de Brindes' ? `Marca personalizada: ${s.storeName}` : 'Personalize o nome oficial da empresa',
        desc: 'Altere o campo "Nome da Marca / Loja" abaixo para exibir o nome fantasia da sua empresa no topo e rodapé.'
      }
    ];

    els.visualHealthGrid.innerHTML = items
      .map(
        (item) => `
      <div class="health-item">
        <div class="health-badge ${item.ok ? 'ok' : 'tip'}">${item.ok ? '&#10003;' : '&#9733;'}</div>
        <div>
          <strong>${App.escapeHtml(item.title)}</strong>
          <span>${App.escapeHtml(item.desc)}</span>
        </div>
      </div>
    `
      )
      .join('');
  }

  const MAX_HOME_BANNERS = 10;

  function parseBannerAction(rawAction) {
    const raw = String(rawAction || '').trim();
    if (!raw) return { type: '', value: '' };
    if (raw.startsWith('categoria:')) {
      return { type: 'categoria', value: raw.slice('categoria:'.length).trim() };
    }
    if (raw.startsWith('busca:')) {
      return { type: 'busca', value: raw.slice('busca:'.length).trim() };
    }
    if (raw.startsWith('origem:')) {
      const o = raw.slice('origem:'.length).trim().toLowerCase();
      const norm = o === 'proprio' ? 'proprio' : (o === 'brindes' || o === 'xbz') ? 'brindes' : 'todos';
      return { type: 'origem', value: norm };
    }
    if (raw === 'ponta:1' || raw === 'ponta') {
      return { type: 'ponta', value: '1' };
    }
    if (raw.startsWith('secao:')) {
      const sec = raw.slice('secao:'.length).trim().toLowerCase();
      return { type: 'secao', value: ['catalogo', 'como-funciona', 'faq'].includes(sec) ? sec : 'catalogo' };
    }
    if (raw === 'whatsapp') {
      return { type: 'whatsapp', value: '' };
    }
    return { type: 'url', value: raw };
  }

  function buildBannerAction(type, value) {
    const val = String(value || '').trim();
    switch (type) {
      case 'categoria':
        return val ? `categoria:${val}` : '';
      case 'busca':
        return val ? `busca:${val}` : '';
      case 'origem':
        return `origem:${val || 'todos'}`;
      case 'ponta':
        return 'ponta:1';
      case 'secao':
        return `secao:${val || 'catalogo'}`;
      case 'whatsapp':
        return 'whatsapp';
      case 'url':
        return val;
      default:
        return '';
    }
  }

  function formatBannerActionSummary(linkAcao) {
    const parsed = parseBannerAction(linkAcao);
    if (!linkAcao) {
      return 'Sem redirecionamento (imagem apenas decorativa).';
    }
    switch (parsed.type) {
      case 'categoria':
        return `Ao clicar, abre a aba/categoria <strong>${App.escapeHtml(parsed.value)}</strong> no catálogo.`;
      case 'busca':
        return `Ao clicar, faz pesquisa direcionada por <strong>"${App.escapeHtml(parsed.value)}"</strong> no catálogo.`;
      case 'origem': {
        const label = parsed.value === 'proprio'
          ? 'Linha Própria (Gráfica & Comunicação Visual)'
          : parsed.value === 'brindes'
          ? 'Brindes Corporativos'
          : 'Todos os Produtos';
        return `Ao clicar, abre a aba <strong>${label}</strong> no catálogo.`;
      }
      case 'ponta':
        return 'Ao clicar, abre diretamente o filtro de <strong>Ponta de Estoque</strong>.';
      case 'secao': {
        const label = parsed.value === 'como-funciona'
          ? 'Como funciona o orçamento'
          : parsed.value === 'faq'
          ? 'Perguntas Frequentes (FAQ)'
          : 'Vitrine do Catálogo';
        return `Ao clicar, rola até a seção <strong>${label}</strong>.`;
      }
      case 'whatsapp':
        return 'Ao clicar, abre atendimento de orçamento no <strong>WhatsApp</strong>.';
      case 'url':
        return `Ao clicar, redireciona para <strong>${App.escapeHtml(parsed.value)}</strong>.`;
      default:
        return 'Sem redirecionamento.';
    }
  }

  function buildCategoryOptionsHtml(selectedCategory) {
    const seen = new Set();
    const opts = ['<option value="">Selecione uma categoria do site...</option>'];
    const list = Array.isArray(catalogCategoriesCache) ? catalogCategoriesCache : [];
    for (const c of list) {
      const name = String(c.nome || '').trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      const countLabel = Number.isFinite(Number(c.total)) ? ` (${Number(c.total).toLocaleString('pt-BR')})` : '';
      const sel = name.toLowerCase() === String(selectedCategory || '').trim().toLowerCase() ? 'selected' : '';
      opts.push(`<option value="${App.escapeHtml(name)}" ${sel}>${App.escapeHtml(name)}${countLabel}</option>`);
    }
    const cleanSel = String(selectedCategory || '').trim();
    if (cleanSel && !seen.has(cleanSel.toLowerCase())) {
      opts.push(`<option value="${App.escapeHtml(cleanSel)}" selected>${App.escapeHtml(cleanSel)}</option>`);
    }
    return opts.join('');
  }

  function updateHomeBannerMetaUi() {
    if (!els.homeBannerEditorList) return;
    const rows = Array.from(els.homeBannerEditorList.querySelectorAll('.home-banner-editor-row'));
    const total = rows.length;
    const activeValid = rows.filter(
      (r) => r.querySelector('.hb-ativo')?.checked && (r.querySelector('.hb-img')?.value || '').trim()
    ).length;

    rows.forEach((row, idx) => {
      const numEl = row.querySelector('.hb-index-label');
      if (numEl) numEl.textContent = `Imagem #${idx + 1}`;
      const upBtn = row.querySelector('.hb-up');
      const downBtn = row.querySelector('.hb-down');
      if (upBtn) upBtn.disabled = idx === 0;
      if (downBtn) downBtn.disabled = idx === rows.length - 1;
    });

    if (els.homeBannerCountBadge) {
      els.homeBannerCountBadge.textContent = `${total} / ${MAX_HOME_BANNERS}`;
    }
    if (els.addHomeBannerUrlBtn) {
      els.addHomeBannerUrlBtn.disabled = total >= MAX_HOME_BANNERS;
    }

    const sec = Math.round((parseInt(els.setHomeBannerIntervalMs?.value || '5000', 10) || 5000) / 1000);
    if (els.homeBannerModeInfo) {
      if (activeValid === 0) {
        els.homeBannerModeInfo.className = 'alert-banner alert-info';
        els.homeBannerModeInfo.innerHTML =
          '<strong>Sem imagens ativas:</strong> a página inicial exibe o banner institucional limpo padrão. Envie de 1 a 10 imagens para ativar.';
      } else if (activeValid === 1) {
        els.homeBannerModeInfo.className = 'alert-banner alert-success';
        els.homeBannerModeInfo.innerHTML =
          '<strong>Modo Banner Estático (1 imagem):</strong> a imagem ficará fixa no topo sem setas nem rotação.';
      } else {
        els.homeBannerModeInfo.className = 'alert-banner alert-success';
        els.homeBannerModeInfo.innerHTML =
          `<strong>Modo Carrossel Ativo (${activeValid} imagens):</strong> troca automática a cada <strong>${sec} segundos</strong> com setas e indicadores.`;
      }
    }
  }

  function addHomeBannerRow(b = {}) {
    if (!els.homeBannerEditorList) return false;
    const currentCount = els.homeBannerEditorList.querySelectorAll('.home-banner-editor-row').length;
    if (currentCount >= MAX_HOME_BANNERS) {
      showFeedback(`Limite máximo de ${MAX_HOME_BANNERS} imagens no carrossel atingido.`, 'error');
      return false;
    }

    const card = document.createElement('div');
    card.className = 'admin-inline-editor-card home-banner-editor-row';
    const imgVal = String(b.imagem || '').trim();
    const initialLink = String(b.linkAcao || '').trim();
    const parsedAction = parseBannerAction(initialLink);

    card.innerHTML = `
      <div class="hb-row-top">
        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
          <strong class="hb-index-label" style="font-size:0.84rem; color:var(--text-strong);">Imagem #${currentCount + 1}</strong>
          <label class="check-pill" style="font-size:0.78rem;">
            <input type="checkbox" class="hb-ativo" ${b.ativo !== false ? 'checked' : ''}>
            <span>Ativa no site</span>
          </label>
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <button type="button" class="pdf-mini-icon-btn hb-up" title="Mover para cima">&uarr;</button>
          <button type="button" class="pdf-mini-icon-btn hb-down" title="Mover para baixo">&darr;</button>
          <button type="button" class="btn btn-danger-outline btn-sm hb-remove" style="padding:4px 9px; font-size:0.75rem;">Remover</button>
        </div>
      </div>

      <div class="hb-row-body">
        <div class="hb-preview-frame">
          <img class="hb-preview-img" src="${App.escapeHtml(App.resolveImageUrl(imgVal))}" alt="Prévia do banner">
        </div>
        <div class="hb-fields-col">
          <div class="form-grid-2">
            <div class="field-group">
              <label>Imagem do Banner *</label>
              <div style="display:flex; gap:6px;">
                <input type="text" class="text-input hb-img" value="${App.escapeHtml(imgVal)}" placeholder="/img/banners/... ou URL da imagem">
                <label class="btn btn-outline btn-sm" style="margin:0; cursor:pointer; white-space:nowrap;">
                  Trocar foto
                  <input type="file" accept=".png,.jpg,.jpeg,.webp,.svg" class="hb-file" style="display:none;">
                </label>
              </div>
            </div>
            <div class="field-group">
              <label>Descrição / Alt (opcional)</label>
              <input type="text" class="text-input hb-alt" value="${App.escapeHtml(b.alt || '')}" placeholder="Ex.: Caderno Ecológico com Caneta — Gomes Gráfica">
            </div>
          </div>

          <div class="hb-redirect-box">
            <div class="hb-redirect-header">
              <span class="hb-redirect-title">Direcionamento ao clicar na imagem</span>
              <span class="hb-redirect-code" title="Ação salva no sistema">${App.escapeHtml(initialLink || 'sem ação')}</span>
            </div>
            <div class="hb-redirect-grid">
              <div class="field-group" style="margin:0;">
                <label>Tipo de redirecionamento</label>
                <select class="select-input hb-action-type">
                  <option value="" ${parsedAction.type === '' ? 'selected' : ''}>Sem ação (apenas imagem)</option>
                  <option value="categoria" ${parsedAction.type === 'categoria' ? 'selected' : ''}>Aba / Categoria do site</option>
                  <option value="busca" ${parsedAction.type === 'busca' ? 'selected' : ''}>Pesquisa direcionada no catálogo</option>
                  <option value="origem" ${parsedAction.type === 'origem' ? 'selected' : ''}>Aba principal (Todos / Brindes / Linha Própria)</option>
                  <option value="ponta" ${parsedAction.type === 'ponta' ? 'selected' : ''}>Ponta de Estoque</option>
                  <option value="secao" ${parsedAction.type === 'secao' ? 'selected' : ''}>Seção da página inicial</option>
                  <option value="whatsapp" ${parsedAction.type === 'whatsapp' ? 'selected' : ''}>Abrir WhatsApp (Orçamento)</option>
                  <option value="url" ${parsedAction.type === 'url' ? 'selected' : ''}>Link / URL personalizada</option>
                </select>
              </div>

              <div class="field-group hb-dest-wrap" style="margin:0;">
                <label class="hb-dest-label">Destino</label>
                <select class="select-input hb-action-cat" style="display:none;">
                  ${buildCategoryOptionsHtml(parsedAction.type === 'categoria' ? parsedAction.value : '')}
                </select>
                <input
                  type="text"
                  class="text-input hb-action-search"
                  style="display:none;"
                  value="${App.escapeHtml(parsedAction.type === 'busca' ? parsedAction.value : '')}"
                  placeholder="Ex.: Caderno Ecológico, Agenda, Garrafa Térmica..."
                >
                <select class="select-input hb-action-origin" style="display:none;">
                  <option value="todos" ${parsedAction.type === 'origem' && parsedAction.value === 'todos' ? 'selected' : ''}>Todos os Produtos</option>
                  <option value="brindes" ${parsedAction.type === 'origem' && parsedAction.value === 'brindes' ? 'selected' : ''}>Brindes Corporativos</option>
                  <option value="proprio" ${parsedAction.type === 'origem' && parsedAction.value === 'proprio' ? 'selected' : ''}>Linha Própria (Gráfica &amp; Comunicação Visual)</option>
                </select>
                <select class="select-input hb-action-section" style="display:none;">
                  <option value="catalogo" ${parsedAction.type === 'secao' && parsedAction.value === 'catalogo' ? 'selected' : ''}>Vitrine do Catálogo</option>
                  <option value="como-funciona" ${parsedAction.type === 'secao' && parsedAction.value === 'como-funciona' ? 'selected' : ''}>Como funciona o orçamento</option>
                  <option value="faq" ${parsedAction.type === 'secao' && parsedAction.value === 'faq' ? 'selected' : ''}>Perguntas Frequentes (FAQ)</option>
                </select>
                <input
                  type="text"
                  class="text-input hb-action-url"
                  style="display:none;"
                  value="${App.escapeHtml(parsedAction.type === 'url' ? parsedAction.value : '')}"
                  placeholder="Ex.: /produto?id=123 ou https://..."
                >
              </div>
            </div>
            <div class="hb-redirect-summary"></div>
            <input type="hidden" class="hb-link" value="${App.escapeHtml(initialLink)}">
          </div>
        </div>
      </div>
    `;

    const imgInput = card.querySelector('.hb-img');
    const previewImg = card.querySelector('.hb-preview-img');
    const actionTypeEl = card.querySelector('.hb-action-type');
    const destWrapEl = card.querySelector('.hb-dest-wrap');
    const destLabelEl = card.querySelector('.hb-dest-label');
    const catSelectEl = card.querySelector('.hb-action-cat');
    const searchInputEl = card.querySelector('.hb-action-search');
    const originSelectEl = card.querySelector('.hb-action-origin');
    const sectionSelectEl = card.querySelector('.hb-action-section');
    const urlInputEl = card.querySelector('.hb-action-url');
    const hiddenLinkEl = card.querySelector('.hb-link');
    const summaryEl = card.querySelector('.hb-redirect-summary');
    const codeBadgeEl = card.querySelector('.hb-redirect-code');

    const syncRedirectFields = () => {
      const type = actionTypeEl.value;
      catSelectEl.style.display = type === 'categoria' ? '' : 'none';
      searchInputEl.style.display = type === 'busca' ? '' : 'none';
      originSelectEl.style.display = type === 'origem' ? '' : 'none';
      sectionSelectEl.style.display = type === 'secao' ? '' : 'none';
      urlInputEl.style.display = type === 'url' ? '' : 'none';

      const needsSecondField = ['categoria', 'busca', 'origem', 'secao', 'url'].includes(type);
      destWrapEl.style.display = needsSecondField ? '' : 'none';

      let rawVal = '';
      if (type === 'categoria') {
        destLabelEl.textContent = 'Categoria do site';
        rawVal = catSelectEl.value;
      } else if (type === 'busca') {
        destLabelEl.textContent = 'Termo de pesquisa';
        rawVal = searchInputEl.value;
      } else if (type === 'origem') {
        destLabelEl.textContent = 'Aba principal';
        rawVal = originSelectEl.value;
      } else if (type === 'secao') {
        destLabelEl.textContent = 'Seção da página';
        rawVal = sectionSelectEl.value;
      } else if (type === 'url') {
        destLabelEl.textContent = 'URL de destino';
        rawVal = urlInputEl.value;
      }

      const finalAction = buildBannerAction(type, rawVal);
      hiddenLinkEl.value = finalAction;
      codeBadgeEl.textContent = finalAction || 'sem ação';
      summaryEl.innerHTML = formatBannerActionSummary(finalAction);
    };

    actionTypeEl.addEventListener('change', syncRedirectFields);
    catSelectEl.addEventListener('change', syncRedirectFields);
    searchInputEl.addEventListener('input', syncRedirectFields);
    originSelectEl.addEventListener('change', syncRedirectFields);
    sectionSelectEl.addEventListener('change', syncRedirectFields);
    urlInputEl.addEventListener('input', syncRedirectFields);
    syncRedirectFields();

    const syncPreview = () => {
      previewImg.dataset.fallbackApplied = '0';
      previewImg.src = App.resolveImageUrl(imgInput.value.trim());
      updateHomeBannerMetaUi();
    };

    imgInput.addEventListener('input', syncPreview);
    card.querySelector('.hb-ativo').addEventListener('change', updateHomeBannerMetaUi);

    card.querySelector('.hb-file').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        showFeedback('Enviando imagem do carrossel...', 'info');
        const url = await uploadImageFile(file);
        imgInput.value = url;
        syncPreview();
        showFeedback('Imagem enviada! Clique em "Salvar Carrossel e Aparência" para publicar.', 'success');
      } catch (err) {
        showFeedback(`Erro no upload: ${err.message}`, 'error');
      } finally {
        e.target.value = '';
      }
    });

    card.querySelector('.hb-up').addEventListener('click', () => {
      const prev = card.previousElementSibling;
      if (prev) {
        els.homeBannerEditorList.insertBefore(card, prev);
        updateHomeBannerMetaUi();
      }
    });

    card.querySelector('.hb-down').addEventListener('click', () => {
      const next = card.nextElementSibling;
      if (next) {
        els.homeBannerEditorList.insertBefore(next, card);
        updateHomeBannerMetaUi();
      }
    });

    card.querySelector('.hb-remove').addEventListener('click', () => {
      card.remove();
      updateHomeBannerMetaUi();
    });

    els.homeBannerEditorList.appendChild(card);
    updateHomeBannerMetaUi();
    return true;
  }

  function addFaqRow(f = {}) {
    if (!els.faqEditorList) return;
    const card = document.createElement('div');
    card.className = 'admin-inline-editor-card faq-editor-row';
    card.innerHTML = `
      <div class="field-group">
        <label>Pergunta *</label>
        <input type="text" class="text-input faq-q" value="${App.escapeHtml(f.pergunta || '')}" placeholder="Ex.: Como enviar minha logo?">
      </div>
      <div class="field-group">
        <label>Resposta *</label>
        <textarea class="obs-textarea faq-a" style="min-height:58px;" placeholder="Resposta clara e direta...">${App.escapeHtml(f.resposta || '')}</textarea>
      </div>
      <div style="display:flex; justify-content:flex-end;">
        <button type="button" class="btn btn-danger-outline btn-sm faq-remove">Remover Pergunta</button>
      </div>
    `;
    card.querySelector('.faq-remove').addEventListener('click', () => card.remove());
    els.faqEditorList.appendChild(card);
  }

  function fillSettingsForm(s) {
    if (!s) return;
    els.setStoreName.value = s.storeName || '';
    els.setStoreTagline.value = s.storeTagline || '';
    els.setDefaultTheme.value = s.defaultTheme || 'light';
    els.setShowAnnouncement.checked = Boolean(s.showAnnouncementBar);
    els.setShowHero.checked = s.showHero !== false;
    els.setAnnouncementText.value = s.announcementText || '';
    els.setHeroKicker.value = s.heroKicker || '';
    els.setHeroTitlePrefix.value = s.heroTitlePrefix || '';
    els.setHeroTitleHighlight.value = s.heroTitleHighlight || '';
    els.setHeroSubtitle.value = s.heroSubtitle || '';
    els.setFooterDesc.value = s.footerDescription || '';
    els.setBusinessHours.value = s.businessHours || '';
    els.setCityRegion.value = s.cityRegion || '';
    els.setInstagram.value = s.instagramUrl || '';
    els.setEmail.value = s.emailContact || '';
    if (els.setSiteUrl) els.setSiteUrl.value = s.siteUrl || '';
    if (els.setCompanyLegalName) els.setCompanyLegalName.value = s.companyLegalName || '';
    if (els.setCompanyCnpj) els.setCompanyCnpj.value = s.companyCnpj || '';
    if (els.setCompanyAddress) els.setCompanyAddress.value = s.companyAddress || '';
    if (els.setDpoEmail) els.setDpoEmail.value = s.dpoEmail || '';

    if (els.setShowHomeBanner) els.setShowHomeBanner.checked = s.showHomeBanner !== false;
    if (els.setHomeBannerIntervalMs) {
      const intervalStr = String(s.homeBannerIntervalMs || 5000);
      const hasOpt = Array.from(els.setHomeBannerIntervalMs.options).some((o) => o.value === intervalStr);
      els.setHomeBannerIntervalMs.value = hasOpt ? intervalStr : '5000';
    }
    if (els.homeBannerEditorList) {
      els.homeBannerEditorList.innerHTML = '';
      (s.homeBannerImages || []).slice(0, MAX_HOME_BANNERS).forEach((b) => addHomeBannerRow(b));
      updateHomeBannerMetaUi();
    }

    if (els.setShowFaq) els.setShowFaq.checked = s.showFaq !== false;
    if (els.faqEditorList) {
      els.faqEditorList.innerHTML = '';
      (s.faqItems || []).forEach((f) => addFaqRow(f));
    }
  }

  async function loadDashboard() {
    const [statusData, propriosData] = await Promise.all([
      apiFetch('/api/admin/status'),
      apiFetch('/api/admin/proprios')
    ]);

    lastStatusSnapshot = statusData;
    els.loginSection.style.display = 'none';
    els.dashboardSection.style.display = 'block';
    els.logoutBtn.style.display = 'inline-flex';

    const sync = statusData.sync || {};
    const cat = statusData.catalogo || {};
    const areas = cat.areasProprios || {};
    catalogCategoriesCache = Array.isArray(cat.categorias) ? cat.categorias : [];

    els.statLastSync.textContent = formatDateTimeBR(sync.lastSuccessAt);
    els.statSyncMode.textContent = `Modo: ${sync.lastMode || 'legacy'} • Cron: ${(statusData.cronHorarios || []).join(', ')}`;
    els.statXbzCount.textContent = (cat.xbzProdutos || 0).toLocaleString('pt-BR');
    els.statXbzRaw.textContent = `${(sync.totalRawItems || 0).toLocaleString('pt-BR')} variações brutas`;
    els.statPropriosCount.textContent = (cat.produtosProprios || 0).toLocaleString('pt-BR');

    const areaSummaryParts = Object.entries(areas).map(([k, v]) => `${k}: ${v}`);
    els.statAreasSummary.textContent = areaSummaryParts.join(' • ') || 'Nenhum item cadastrado';

    els.statQuota.textContent = `${sync.dailyCalls || 0} / ${sync.apiDailyLimit || 12}`;
    els.statQuotaNote.textContent = sync.blockedToday
      ? 'BLOQUEADO HOJE (HTTP 403) — retoma amanhã'
      : `Trava local: máx. ${sync.maxDailyCalls || 10} chamadas/dia (${sync.date || ''})`;

    els.syncDetailsBox.innerHTML = `
      <strong>Status atual:</strong> HTTP ${App.escapeHtml(sync.lastStatus || '—')} &bull;
      <strong>Última carga bem-sucedida:</strong> ${App.escapeHtml(formatDateTimeBR(sync.lastSuccessAt))} &bull;
      <strong>Consumo hoje:</strong> ${sync.dailyCalls || 0} de ${sync.apiDailyLimit || 12} chamadas.
      ${sync.lastError ? `<br><span style="color:var(--danger);">Último aviso: ${App.escapeHtml(sync.lastError)}</span>` : ''}
    `;

    fillSettingsForm(statusData.settings);
    renderVisualHealth(statusData);

    propriosCache = Array.isArray(propriosData.itens) ? propriosData.itens : [];
    renderPropriosTable();
    if (window.AdminPdfBuilder) {
      window.AdminPdfBuilder.refresh();
    }
  }

  function formatAdminBRL(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val)) || Number(val) <= 0) return '';
    return `R$ ${Number(val).toFixed(2).replace('.', ',')}`;
  }

  function renderPropriosTable() {
    const searchTerm = (els.adminSearchProprios?.value || '').trim().toLowerCase();
    const areaFilter = els.adminFilterArea?.value || '';
    const minPriceRaw = parseFloat(String(els.adminProprioMinPrice?.value || '').replace(',', '.'));
    const maxPriceRaw = parseFloat(String(els.adminProprioMaxPrice?.value || '').replace(',', '.'));
    const minPrice = Number.isFinite(minPriceRaw) && minPriceRaw > 0 ? minPriceRaw : null;
    const maxPrice = Number.isFinite(maxPriceRaw) && maxPriceRaw > 0 ? maxPriceRaw : null;

    const filtered = propriosCache.filter((p) => {
      if (areaFilter) {
        const itemArea = p.area || p.categoria || 'Produtos Próprios';
        if (itemArea !== areaFilter) return false;
      }
      if (searchTerm) {
        const hay = `${p.codigo} ${p.nome} ${p.subcategoria || ''} ${p.categoria || ''}`.toLowerCase();
        if (!hay.includes(searchTerm)) return false;
      }
      if (minPrice !== null || maxPrice !== null) {
        const v = Number(p.valorInterno);
        if (!Number.isFinite(v) || v <= 0) return false;
        if (minPrice !== null && v < minPrice) return false;
        if (maxPrice !== null && v > maxPrice) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      els.propriosTableBody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:24px; color:var(--text-muted);">Nenhum produto próprio encontrado para esse filtro.</td></tr>';
      return;
    }

    els.propriosTableBody.innerHTML = filtered
      .map((p) => {
        const area = p.area || p.categoria || 'Produtos Próprios';
        const isVisual = area === 'Comunicação Visual';
        const minStr = p.especificacoes?.qtdMinima
          ? `${p.especificacoes.qtdMinima} ${p.especificacoes.unidade || 'un.'}`
          : 'Sob consulta';
        const valorFmt = formatAdminBRL(p.valorInterno);

        return `
      <tr>
        <td><img class="admin-thumb" src="${App.escapeHtml(App.resolveImageUrl(p.imagemPrincipal))}" alt=""></td>
        <td><strong>${App.escapeHtml(p.codigo)}</strong></td>
        <td>
          <a href="/produto?id=${encodeURIComponent(p.codigo)}" target="_blank" style="font-weight:700; color:var(--primary);">${App.escapeHtml(p.nome)}</a>
          <div style="display:flex; gap:5px; margin-top:4px; flex-wrap:wrap;">
            ${p.destaque ? '<span class="badge badge-exclusivo">Destaque</span>' : ''}
            ${p.pontaDeEstoque ? '<span class="badge badge-ponta">Ponta</span>' : ''}
          </div>
        </td>
        <td>
          <span class="badge ${isVisual ? 'badge-visual' : 'badge-exclusivo'}" style="margin-bottom:4px;">${App.escapeHtml(area)}</span>
          <div style="font-size:0.78rem; color:var(--text-muted);">${App.escapeHtml(p.subcategoria || '—')}</div>
        </td>
        <td>
          ${valorFmt ? `<span class="admin-price-pill">${App.escapeHtml(valorFmt)}</span>` : '<span style="font-size:0.78rem; color:var(--text-muted);">Sem valor</span>'}
        </td>
        <td>${(p.variacoes || []).length}</td>
        <td>${App.escapeHtml(minStr)}</td>
        <td style="text-align:right; white-space:nowrap;">
          <button type="button" class="btn btn-outline btn-sm" data-edit-code="${App.escapeHtml(p.codigo)}">Editar</button>
          <button type="button" class="btn btn-ghost btn-sm" data-dup-code="${App.escapeHtml(p.codigo)}" title="Duplicar item">Duplicar</button>
          <button type="button" class="btn btn-danger-outline btn-sm" data-delete-code="${App.escapeHtml(p.codigo)}">Excluir</button>
        </td>
      </tr>
    `;
      })
      .join('');

    els.propriosTableBody.querySelectorAll('[data-edit-code]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = propriosCache.find((p) => p.codigo === btn.getAttribute('data-edit-code'));
        if (item) openProprioForm(item, false);
      });
    });

    els.propriosTableBody.querySelectorAll('[data-dup-code]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = propriosCache.find((p) => p.codigo === btn.getAttribute('data-dup-code'));
        if (item) openProprioForm(item, true);
      });
    });

    els.propriosTableBody.querySelectorAll('[data-delete-code]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const code = btn.getAttribute('data-delete-code');
        if (!window.confirm(`Deseja realmente excluir o produto próprio "${code}"?`)) return;
        try {
          await apiFetch(`/api/admin/proprios/${encodeURIComponent(code)}`, { method: 'DELETE' });
          showFeedback(`Produto "${code}" removido com sucesso.`, 'success');
          await loadDashboard();
        } catch (err) {
          showFeedback(`Erro ao remover: ${err.message}`, 'error');
        }
      });
    });
  }

  function updateImgPreview() {
    els.propImgPreview.dataset.fallbackApplied = '0';
    els.propImgPreview.src = App.resolveImageUrl(els.propImagem.value.trim());
  }

  async function uploadImageFile(file) {
    const formData = new FormData();
    formData.append('imagem', file);
    const data = await apiFetch('/api/admin/upload', {
      method: 'POST',
      body: formData
    });
    return data.url;
  }

  function addVariationRow(v = {}) {
    const row = document.createElement('div');
    row.className = 'variation-editor-row';
    row.innerHTML = `
      <input type="text" class="text-input var-sku" placeholder="SKU (ex.: PROP-009-PT)" value="${App.escapeHtml(v.sku || '')}">
      <input type="text" class="text-input var-cor" placeholder="Cor / Opção" value="${App.escapeHtml(v.cor || '')}">
      <input type="text" class="text-input var-cor2" placeholder="Detalhe / Medida" value="${App.escapeHtml(v.corSecundaria || '')}">
      <input type="text" class="text-input var-img" placeholder="URL da imagem (opcional)" value="${App.escapeHtml(v.imagem || '')}">
      <label class="btn btn-outline btn-sm" style="margin:0; cursor:pointer;" title="Upload foto da variação">
        Foto
        <input type="file" accept=".png,.jpg,.jpeg,.webp,.svg" class="var-file" style="display:none;">
      </label>
      <label class="check-pill" style="font-size:0.78rem;"><input type="checkbox" class="var-stock" ${v.emEstoque !== false ? 'checked' : ''}> Disp.</label>
      <button type="button" class="btn btn-danger-outline btn-sm var-remove" title="Remover variação">&times;</button>
    `;

    row.querySelector('.var-remove').addEventListener('click', () => row.remove());
    row.querySelector('.var-file').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        showFeedback('Enviando imagem da variação...', 'info');
        const url = await uploadImageFile(file);
        row.querySelector('.var-img').value = url;
        showFeedback(`Foto da variação enviada: ${url}`, 'success');
      } catch (err) {
        showFeedback(`Erro no upload: ${err.message}`, 'error');
      }
    });

    els.variationsEditorList.appendChild(row);
  }

  function openProprioForm(product = null, isDuplicate = false) {
    switchTab('produtos');
    hideFeedback();
    els.proprioFormCard.style.display = 'block';
    els.variationsEditorList.innerHTML = '';
    els.propUploadFile.value = '';

    if (product) {
      const newCode = isDuplicate ? nextSuggestedCode() : product.codigo;
      els.proprioFormTitle.textContent = isDuplicate
        ? `Duplicar Produto (${product.codigo} → ${newCode})`
        : `Editar Produto — ${product.codigo}`;
      els.editingOriginalCode.value = isDuplicate ? '' : product.codigo;
      els.propArea.value = product.area || product.categoria || 'Comunicação Visual';
      els.propCodigo.value = newCode;
      els.propNome.value = isDuplicate ? `${product.nome} (Cópia)` : product.nome;
      els.propCategoria.value = product.categoria || els.propArea.value;
      els.propSubcategoria.value = product.subcategoria || '';
      els.propDescricao.value = product.descricao || '';
      els.propImagem.value = product.imagemPrincipal || '';

      const sp = product.especificacoes || {};
      els.specMaterial.value = sp.material || '';
      els.specAcabamento.value = sp.acabamento || '';
      els.specImpressao.value = sp.impressao || '';
      els.specMedidas.value = sp.medidas || '';
      els.specPrazo.value = sp.prazo || '';
      els.specUnidade.value = sp.unidade || 'un.';
      els.specQtdMinima.value = sp.qtdMinima || '';
      if (els.propValorInterno) els.propValorInterno.value = product.valorInterno || '';

      els.propAltura.value = product.dimensoes?.altura || '';
      els.propLargura.value = product.dimensoes?.largura || '';
      els.propProfundidade.value = product.dimensoes?.profundidade || '';
      els.propPeso.value = product.dimensoes?.peso || '';
      els.propEmEstoque.checked = Boolean(product.emEstoque);
      els.propDestaque.checked = Boolean(product.destaque);
      els.propPonta.checked = Boolean(product.pontaDeEstoque);

      const vars = Array.isArray(product.variacoes) && product.variacoes.length > 0 ? product.variacoes : [{}];
      vars.forEach((v, idx) =>
        addVariationRow({
          ...v,
          sku: isDuplicate ? `${newCode}-V${idx + 1}` : v.sku
        })
      );
    } else {
      const code = nextSuggestedCode();
      els.proprioFormTitle.textContent = 'Novo Produto Próprio / Comunicação Visual';
      els.editingOriginalCode.value = '';
      els.propArea.value = 'Comunicação Visual';
      els.propCodigo.value = code;
      els.propNome.value = '';
      els.propCategoria.value = 'Comunicação Visual';
      els.propSubcategoria.value = '';
      els.propDescricao.value = '';
      els.propImagem.value = '';
      els.specMaterial.value = '';
      els.specAcabamento.value = '';
      els.specImpressao.value = '';
      els.specMedidas.value = '';
      els.specPrazo.value = '';
      els.specUnidade.value = 'un.';
      els.specQtdMinima.value = '1';
      if (els.propValorInterno) els.propValorInterno.value = '';
      els.propAltura.value = '';
      els.propLargura.value = '';
      els.propProfundidade.value = '';
      els.propPeso.value = '';
      els.propEmEstoque.checked = true;
      els.propDestaque.checked = false;
      els.propPonta.checked = false;
      addVariationRow({ sku: `${code}-PADRAO`, cor: 'Personalizado', emEstoque: true });
    }

    updateImgPreview();
    els.proprioFormCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function closeProprioForm() {
    els.proprioFormCard.style.display = 'none';
  }

  function bindEvents() {
    els.loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      els.loginErrorBox.style.display = 'none';
      const secretVal = els.secretInput.value.trim();
      try {
        const res = await fetch('/api/admin/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ secret: secretVal })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Chave administrativa inválida.');
        }
        isAuthenticated = true;
        els.secretInput.value = '';
        await loadDashboard();
      } catch (err) {
        els.loginErrorBox.textContent = err.message || 'Falha na autenticação.';
        els.loginErrorBox.style.display = 'block';
      }
    });

    els.logoutBtn.addEventListener('click', () => logout());
    els.refreshStatusBtn.addEventListener('click', () => {
      hideFeedback();
      loadDashboard().catch((err) => showFeedback(err.message, 'error'));
    });

    els.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-admin-tab')));
    });

    els.quickNewProprioBtn.addEventListener('click', () => openProprioForm(null));
    els.newProprioBtn.addEventListener('click', () => openProprioForm(null));
    els.cancelProprioFormBtn.addEventListener('click', closeProprioForm);
    els.cancelProprioFormBtn2.addEventListener('click', closeProprioForm);
    els.addVariationRowBtn.addEventListener('click', () => addVariationRow({ emEstoque: true }));

    // Sincroniza Categoria quando muda a Área
    els.propArea.addEventListener('change', () => {
      els.propCategoria.value = els.propArea.value;
    });

    els.propImagem.addEventListener('input', updateImgPreview);

    els.adminSearchProprios.addEventListener('input', renderPropriosTable);
    els.adminFilterArea.addEventListener('change', renderPropriosTable);
    els.adminProprioMinPrice?.addEventListener('input', renderPropriosTable);
    els.adminProprioMaxPrice?.addEventListener('input', renderPropriosTable);

    els.propUploadFile.addEventListener('change', async () => {
      const file = els.propUploadFile.files?.[0];
      if (!file) return;
      try {
        showFeedback('Enviando imagem principal...', 'info');
        const url = await uploadImageFile(file);
        els.propImagem.value = url;
        updateImgPreview();
        showFeedback(`Imagem enviada com sucesso: ${url}`, 'success');
      } catch (err) {
        showFeedback(`Erro no upload: ${err.message}`, 'error');
      }
    });

    els.proprioForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideFeedback();

      const codigo = els.propCodigo.value.trim();
      const area = els.propArea.value.trim() || 'Produtos Próprios';
      const imagemPrincipal = els.propImagem.value.trim();

      const variacoes = Array.from(els.variationsEditorList.querySelectorAll('.variation-editor-row'))
        .map((row) => ({
          sku: row.querySelector('.var-sku').value.trim() || codigo,
          codigoXbz: codigo,
          cor: row.querySelector('.var-cor').value.trim() || 'Personalizado',
          corSecundaria: row.querySelector('.var-cor2').value.trim(),
          imagem: row.querySelector('.var-img').value.trim() || imagemPrincipal,
          emEstoque: row.querySelector('.var-stock').checked,
          reposicao: null
        }))
        .filter((v) => v.sku || v.cor);

      const payload = {
        codigo,
        origem: 'proprio',
        area,
        nome: els.propNome.value.trim(),
        categoria: els.propCategoria.value.trim() || area,
        subcategoria: els.propSubcategoria.value.trim(),
        descricao: els.propDescricao.value.trim(),
        imagemPrincipal,
        emEstoque: els.propEmEstoque.checked,
        destaque: els.propDestaque.checked,
        pontaDeEstoque: els.propPonta.checked,
        valorInterno: els.propValorInterno?.value ? parseFloat(String(els.propValorInterno.value).replace(',', '.')) : null,
        dimensoes: {
          altura: els.propAltura.value || null,
          largura: els.propLargura.value || null,
          profundidade: els.propProfundidade.value || null,
          peso: els.propPeso.value || null
        },
        especificacoes: {
          material: els.specMaterial.value.trim(),
          acabamento: els.specAcabamento.value.trim(),
          impressao: els.specImpressao.value.trim(),
          medidas: els.specMedidas.value.trim(),
          prazo: els.specPrazo.value.trim(),
          unidade: els.specUnidade.value || 'un.',
          qtdMinima: els.specQtdMinima.value ? parseInt(els.specQtdMinima.value, 10) : null
        },
        variacoes
      };

      const originalCode = els.editingOriginalCode.value.trim();
      const isEdit = Boolean(originalCode);
      const url = isEdit
        ? `/api/admin/proprios/${encodeURIComponent(originalCode)}`
        : '/api/admin/proprios';

      try {
        await apiFetch(url, {
          method: isEdit ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        showFeedback(
          isEdit
            ? `Produto "${codigo}" atualizado e integrado à vitrine!`
            : `Produto "${codigo}" cadastrado e integrado à vitrine!`,
          'success'
        );
        closeProprioForm();
        await loadDashboard();
      } catch (err) {
        showFeedback(`Erro ao salvar produto: ${err.message}`, 'error');
      }
    });

    // Controles do Carrossel de Imagens da Página Inicial (1 a 10)
    els.addHomeBannerUrlBtn?.addEventListener('click', () => addHomeBannerRow({ ativo: true }));
    els.setHomeBannerIntervalMs?.addEventListener('change', updateHomeBannerMetaUi);
    els.homeBannerMultiUpload?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;

      const existingCount = els.homeBannerEditorList?.querySelectorAll('.home-banner-editor-row').length || 0;
      const available = MAX_HOME_BANNERS - existingCount;
      if (available <= 0) {
        showFeedback(`O limite máximo de ${MAX_HOME_BANNERS} imagens no carrossel já foi atingido.`, 'error');
        e.target.value = '';
        return;
      }

      const toUpload = files.slice(0, available);
      showFeedback(`Enviando ${toUpload.length} imagem(ns) para o carrossel...`, 'info');
      let uploaded = 0;

      for (const file of toUpload) {
        try {
          const url = await uploadImageFile(file);
          const cleanAlt = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
          addHomeBannerRow({ imagem: url, alt: cleanAlt, ativo: true, linkAcao: '' });
          uploaded++;
        } catch (err) {
          showFeedback(`Erro ao enviar "${file.name}": ${err.message}`, 'error');
        }
      }

      e.target.value = '';
      if (uploaded > 0) {
        const extraNote = files.length > available ? ` (${files.length - available} ignorada(s) pelo limite de 10)` : '';
        showFeedback(
          `${uploaded} imagem(ns) adicionada(s)!${extraNote} Clique em "Salvar Carrossel e Aparência" para publicar no site.`,
          'success'
        );
      }
    });

    // Botão de adicionar Pergunta FAQ
    els.addFaqItemBtn?.addEventListener('click', () => addFaqRow());

    // Salvar Configurações Visuais, Carrossel de Imagens e FAQ
    els.settingsForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideFeedback();

      const homeBannerImages = Array.from(document.querySelectorAll('.home-banner-editor-row'))
        .map((row, idx) => ({
          id: `banner-${idx + 1}`,
          ativo: Boolean(row.querySelector('.hb-ativo')?.checked),
          imagem: (row.querySelector('.hb-img')?.value || '').trim(),
          alt: (row.querySelector('.hb-alt')?.value || '').trim(),
          linkAcao: (row.querySelector('.hb-link')?.value || '').trim()
        }))
        .filter((b) => b.imagem)
        .slice(0, MAX_HOME_BANNERS);

      const faqItems = Array.from(document.querySelectorAll('.faq-editor-row'))
        .map((row) => ({
          pergunta: row.querySelector('.faq-q').value.trim(),
          resposta: row.querySelector('.faq-a').value.trim()
        }))
        .filter((f) => f.pergunta && f.resposta);

      const payload = {
        storeName: els.setStoreName.value.trim(),
        storeTagline: els.setStoreTagline.value.trim(),
        defaultTheme: els.setDefaultTheme.value,
        showAnnouncementBar: els.setShowAnnouncement.checked,
        showHero: els.setShowHero.checked,
        announcementText: els.setAnnouncementText.value.trim(),
        heroKicker: els.setHeroKicker.value.trim(),
        heroTitlePrefix: els.setHeroTitlePrefix.value.trim(),
        heroTitleHighlight: els.setHeroTitleHighlight.value.trim(),
        heroSubtitle: els.setHeroSubtitle.value.trim(),
        footerDescription: els.setFooterDesc.value.trim(),
        businessHours: els.setBusinessHours.value.trim(),
        cityRegion: els.setCityRegion.value.trim(),
        instagramUrl: els.setInstagram.value.trim(),
        emailContact: els.setEmail.value.trim(),
        siteUrl: els.setSiteUrl ? els.setSiteUrl.value.trim() : '',
        companyLegalName: els.setCompanyLegalName ? els.setCompanyLegalName.value.trim() : '',
        companyCnpj: els.setCompanyCnpj ? els.setCompanyCnpj.value.trim() : '',
        companyAddress: els.setCompanyAddress ? els.setCompanyAddress.value.trim() : '',
        dpoEmail: els.setDpoEmail ? els.setDpoEmail.value.trim() : '',
        showHomeBanner: Boolean(els.setShowHomeBanner?.checked),
        homeBannerIntervalMs: parseInt(els.setHomeBannerIntervalMs?.value || '5000', 10) || 5000,
        homeBannerImages,
        showPromoCarousel: false,
        promoBanners: lastStatusSnapshot?.settings?.promoBanners || [],
        showFaq: Boolean(els.setShowFaq?.checked),
        faqItems
      };

      try {
        await apiFetch('/api/admin/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        await App.loadConfig();
        await loadDashboard();
        showFeedback('Configurações visuais, carrossel de imagens e FAQ salvos e aplicados em todo o site!', 'success');
      } catch (err) {
        showFeedback(`Erro ao salvar configurações visuais: ${err.message}`, 'error');
      }
    });

    // Sincronização Manual XBZ
    els.triggerSyncBtn.addEventListener('click', async () => {
      const ok = window.confirm(
        'Deseja disparar uma sincronização manual com a API XBZ agora?\n\nLembre-se: a API XBZ possui limite de 12 acessos por dia (trava local em 10).'
      );
      if (!ok) return;

      els.triggerSyncBtn.disabled = true;
      els.triggerSyncBtn.textContent = 'Sincronizando...';
      showFeedback('Conectando à API XBZ e atualizando o cache local...', 'info');

      try {
        const res = await apiFetch('/api/admin/sync', { method: 'POST' });
        if (res.ok && !res.skipped) {
          showFeedback(
            `Sincronização concluída! ${res.totalRawItems} variações agrupadas em ${res.totalGroupedProducts} produtos.`,
            'success'
          );
        } else {
          showFeedback(res.message || 'Sincronização não executada.', 'error');
        }
        await loadDashboard();
      } catch (err) {
        showFeedback(`Falha na sincronização: ${err.message}`, 'error');
      } finally {
        els.triggerSyncBtn.disabled = false;
        els.triggerSyncBtn.textContent = 'Sincronizar XBZ Agora';
      }
    });
  }

  async function init() {
    await App.loadConfig();
    renderTemplates();
    bindEvents();
    try {
      const sessionRes = await fetch('/api/admin/session', { credentials: 'same-origin' });
      const sessionData = await sessionRes.json().catch(() => ({}));
      if (sessionData.authenticated) {
        isAuthenticated = true;
        await loadDashboard();
      }
    } catch (_) {}
  }

  document.addEventListener('DOMContentLoaded', init);
})();
