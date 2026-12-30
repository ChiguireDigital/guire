/* Static legal pages: localized chrome, TOC active state, section anchors, back-to-top and the
 * Libro de Reclamaciones Virtual form island (vanilla JS, no React/app bundle). */
(function () {
  var LANGS = ['es', 'en', 'pt', 'fr', 'de'];
  var L = {
    es: {
      'legal.navAria': 'Enlaces legales', 'legal.privacy': 'Privacidad', 'legal.terms': 'Términos', 'legal.claims': 'Libro de Reclamaciones', 'legal.support': 'Soporte',
      'legal.signIn': 'Iniciar sesión', 'legal.goToApp': 'Ir a Güire', 'legal.updatedLabel': 'Última actualización',
      'legal.spanishOnly': 'La versión oficial de este documento es la redactada en español.', 'legal.toc': 'Contenido', 'legal.tocAria': 'Secciones del documento',
      'legal.backToTop': 'Volver arriba', 'legal.openSection': 'Enlace a esta sección',
    },
    en: {
      'legal.navAria': 'Legal links', 'legal.privacy': 'Privacy', 'legal.terms': 'Terms', 'legal.claims': 'Complaints Book', 'legal.support': 'Support',
      'legal.signIn': 'Sign in', 'legal.goToApp': 'Open Güire', 'legal.updatedLabel': 'Last updated',
      'legal.spanishOnly': 'The Spanish version of this document is the official, legally binding version. In case of discrepancy, the Spanish text prevails.',
      'legal.toc': 'Contents', 'legal.tocAria': 'Document sections', 'legal.backToTop': 'Back to top', 'legal.openSection': 'Link to this section',
    },
    pt: {
      'legal.navAria': 'Links legais', 'legal.privacy': 'Privacidade', 'legal.terms': 'Termos', 'legal.claims': 'Livro de Reclamações', 'legal.support': 'Suporte',
      'legal.signIn': 'Entrar', 'legal.goToApp': 'Abrir o Güire', 'legal.updatedLabel': 'Última atualização',
      'legal.spanishOnly': 'A versão oficial deste documento é a redigida em espanhol.', 'legal.toc': 'Conteúdo', 'legal.tocAria': 'Seções do documento',
      'legal.backToTop': 'Voltar ao topo', 'legal.openSection': 'Link para esta seção',
    },
    fr: {
      'legal.navAria': 'Liens juridiques', 'legal.privacy': 'Confidentialité', 'legal.terms': 'Conditions', 'legal.claims': 'Registre de réclamations', 'legal.support': 'Assistance',
      'legal.signIn': 'Se connecter', 'legal.goToApp': 'Ouvrir Güire', 'legal.updatedLabel': 'Dernière mise à jour',
      'legal.spanishOnly': "La version officielle de ce document est la version rédigée en espagnol.", 'legal.toc': 'Sommaire', 'legal.tocAria': 'Sections du document',
      'legal.backToTop': 'Retour en haut', 'legal.openSection': 'Lien vers cette section',
    },
    de: {
      'legal.navAria': 'Rechtliche Links', 'legal.privacy': 'Datenschutz', 'legal.terms': 'Bedingungen', 'legal.claims': 'Beschwerdebuch', 'legal.support': 'Support',
      'legal.signIn': 'Anmelden', 'legal.goToApp': 'Güire öffnen', 'legal.updatedLabel': 'Zuletzt aktualisiert',
      'legal.spanishOnly': 'Die offizielle Fassung dieses Dokuments ist die spanische Version.', 'legal.toc': 'Inhalt', 'legal.tocAria': 'Abschnitte des Dokuments',
      'legal.backToTop': 'Nach oben', 'legal.openSection': 'Link zu diesem Abschnitt',
    },
  };
  var TITLES = {
    es: { privacy: 'Política de Privacidad', terms: 'Términos y Condiciones', claims: 'Libro de Reclamaciones', support: 'Soporte' },
    en: { privacy: 'Privacy Policy', terms: 'Terms and Conditions', claims: 'Complaints Book', support: 'Support' },
    pt: { privacy: 'Política de Privacidade', terms: 'Termos e Condições', claims: 'Livro de Reclamações', support: 'Suporte' },
    fr: { privacy: 'Politique de confidentialité', terms: 'Conditions générales', claims: 'Registre de réclamations', support: 'Assistance' },
    de: { privacy: 'Datenschutzerklärung', terms: 'Allgemeine Geschäftsbedingungen', claims: 'Beschwerdebuch', support: 'Support' }
  };
  function pickLang() {
    var saved = '';
    try { saved = localStorage.getItem('guire_lang') || ''; } catch (e) {}
    if (LANGS.indexOf(saved) >= 0) return saved;
    var nav = (navigator.language || 'es').slice(0, 2).toLowerCase();
    return LANGS.indexOf(nav) >= 0 ? nav : 'es';
  }
  var TITLE_KEYS = { privacy: 'legal.privacyTitle', terms: 'legal.termsTitle', claims: 'legal.claimsTitle', support: 'legal.supportTitle' };
  var IGDB = { es: 'Los metadatos de juegos son proporcionados por IGDB.com', en: 'Games metadata is powered by IGDB.com', pt: 'Os metadados dos jogos são fornecidos por IGDB.com', fr: 'Les métadonnées des jeux sont fournies par IGDB.com', de: 'Spielmetadaten werden bereitgestellt von IGDB.com' };
  var lang = pickLang();
  function tr(key) { return (L[lang] && L[lang][key]) || L.es[key] || key; }
  function applyLang(next) {
    if (LANGS.indexOf(next) < 0) return;
    lang = next;
    document.documentElement.lang = lang;
    var nodes = document.querySelectorAll('[data-legal-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      var k = nodes[i].getAttribute('data-legal-i18n');
      if (k && (L[lang][k] || L.es[k])) nodes[i].textContent = L[lang][k] || L.es[k];
    }
    var nav = document.querySelector('.legal-nav');
    if (nav) nav.setAttribute('aria-label', tr('legal.navAria'));
    var links = document.querySelectorAll('.legal-nav-link, .legal-foot-links a');
    for (var j = 0; j < links.length; j++) {
      var href = links[j].getAttribute('href') || '';
      var map = { '/privacidad': 'legal.privacy', '/terminos': 'legal.terms', '/libro-reclamaciones': 'legal.claims', '/soporte': 'legal.support' };
      if (map[href]) links[j].textContent = tr(map[href]);
    }
    var tocs = document.querySelectorAll('.legal-toc');
    for (var t = 0; t < tocs.length; t++) {
      tocs[t].setAttribute('aria-label', tr('legal.tocAria'));
      var title = tocs[t].querySelector('.legal-toc-title, summary');
      if (title) title.textContent = tr('legal.toc');
    }
    var anchors = document.querySelectorAll('.legal-anchor');
    for (var a = 0; a < anchors.length; a++) anchors[a].setAttribute('aria-label', tr('legal.openSection'));
    var top = document.getElementById('legal-backtop');
    if (top) top.setAttribute('aria-label', tr('legal.backToTop'));
    var note = document.getElementById('legal-lang-note');
    if (note) { note.textContent = tr('legal.spanishOnly'); note.hidden = lang === 'es'; }
    var docKey = (location.pathname || '').replace(/\/+$/, '').split('/').pop();
    if (!TITLE_KEYS[docKey]) docKey = ({ privacidad: 'privacy', terminos: 'terms', 'libro-reclamaciones': 'claims', soporte: 'support' })[docKey] || '';
    if (docKey) {
      var titleText = (TITLES[lang] && TITLES[lang][docKey]) || TITLES.es[docKey];
      var h1 = document.querySelector('.legal-title');
      if (h1) h1.textContent = titleText;
      document.title = titleText + ' · Güire';
    }
    var igdb = document.querySelector('.igdb-attribution');
    if (igdb) igdb.textContent = IGDB[lang] || IGDB.es;
    var navs = document.querySelectorAll('.legal-toc nav');
    for (var n = 0; n < navs.length; n++) navs[n].setAttribute('aria-label', tr('legal.tocAria'));
  }
  applyLang(lang);

  // Sync with saved server preference when available.
  fetch('/api/prefs', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (d && LANGS.indexOf(d.language) >= 0) applyLang(d.language);
  }).catch(function () {});

  // Session-aware top CTA.
  fetch('/api/me', { cache: 'no-store', credentials: 'include' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    var cta = document.querySelector('.legal-top-cta');
    if (!cta) return;
    if (d && d.authenticated && d.user) {
      cta.setAttribute('href', '/');
      var span = cta.querySelector('[data-legal-i18n]');
      if (span) { span.setAttribute('data-legal-i18n', 'legal.goToApp'); span.textContent = tr('legal.goToApp'); }
    }
  }).catch(function () {});

  // TOC active section + smooth anchors + mobile back-to-top.
  try {
    var tocLinks = Array.prototype.slice.call(document.querySelectorAll('.legal-toc a[href^="#"]'));
    var sections = tocLinks.map(function (a) { return document.getElementById(decodeURIComponent(a.getAttribute('href').slice(1))); }).filter(Boolean);
    if (tocLinks.length && sections.length && typeof IntersectionObserver !== 'undefined') {
      var setActive = function (id) {
        tocLinks.forEach(function (a) { a.classList.toggle('is-active', a.getAttribute('href') === '#' + id); });
      };
      var io = new IntersectionObserver(function (entries) {
        var visible = entries.filter(function (e) { return e.isIntersecting; }).sort(function (a, b) { return a.boundingClientRect.top - b.boundingClientRect.top; });
        if (visible.length) setActive(visible[0].target.id);
      }, { rootMargin: '-90px 0px -65% 0px', threshold: 0 });
      sections.forEach(function (s) { io.observe(s); });
    }
    document.addEventListener('click', function (ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest('a[href^="#"]') : null;
      if (!a) return;
      var id = decodeURIComponent(a.getAttribute('href').slice(1));
      var el = document.getElementById(id);
      if (!el) return;
      ev.preventDefault();
      var reduce = false;
      try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
      var details = a.closest('details');
      if (details) details.open = false;
      try { history.replaceState(null, '', '#' + id); } catch (e) {}
      var go = function () { el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); };
      // Wait a frame after closing the mobile <details> so the scroll target accounts for the shorter TOC.
      if (details) requestAnimationFrame(function () { requestAnimationFrame(go); }); else go();
    });
    var topBtn = document.getElementById('legal-backtop');
    if (topBtn) {
      var onScroll = function () { topBtn.classList.toggle('is-on', window.scrollY > 600); };
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
      topBtn.addEventListener('click', function () {
        var reduce = false;
        try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
        window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
        var h = document.querySelector('.legal-title'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
      });
    }
  } catch (e) {}

  // Support: copy email button.
  try {
    var copyBtn = document.querySelector('[data-copy-email]');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var email = 'soporte@guire.app';
        var label = copyBtn.querySelector('span');
        var done = function () { if (label) label.textContent = 'Copiado'; setTimeout(function () { if (label) label.textContent = 'Copiar correo'; }, 1800); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(email).then(done).catch(function () {});
      });
    }
  } catch (e) {}

  // Libro de Reclamaciones Virtual (public form island; same validation/API/receipt as the SPA version).
  (function claims() {
    var form = document.querySelector('form.claim-form');
    if (!form) return;
    var wrap = form.parentNode;
    var originalForm = wrap.innerHTML;
    var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    var DOC_RE = /^[A-Za-z0-9-]{5,20}$/;
    var PHONE_RE = /^[+]?[\d\s().-]{6,30}$/;
    var SUPPORT = 'soporte@guire.app';
    var PROVIDER = { name: 'MAYORA MARTINEZ DIEGO ALEJANDRO', ruc: '15616569985', tradeName: 'Güire', address: 'Lima, Perú' };
    function val(name) { var el = form.elements[name]; if (!el) return ''; if (el.type === 'checkbox') return !!el.checked; if (el.type === 'radio') return form.querySelector('input[name="' + name + '"]:checked') ? form.querySelector('input[name="' + name + '"]:checked').value : ''; return el.value || ''; }
    function setErr(msg) {
      var box = form.querySelector('.claim-error');
      if (!box) { box = document.createElement('div'); box.className = 'claim-error'; box.setAttribute('role', 'alert'); box.tabIndex = -1; form.appendChild(box); }
      box.textContent = msg || ''; box.hidden = !msg;
      if (msg) { try { box.focus(); } catch (e) {} }
    }
    function collect() {
      return {
        claimType: val('claimType') || 'reclamo', consumerName: val('consumerName'), docType: val('docType') || 'DNI', docNumber: val('docNumber'),
        consumerEmail: val('consumerEmail'), consumerPhone: val('consumerPhone'), consumerAddress: val('consumerAddress'), minor: val('minor'),
        repName: val('repName'), repDocNumber: val('repDocNumber'), repEmail: val('repEmail'), repPhone: val('repPhone'), repAddress: val('repAddress'),
        detail: val('detail'), request: val('request'), accepted: val('accepted'), website: val('website'),
      };
    }
    function validate(f) {
      var name = String(f.consumerName).replace(/\s+/g, ' ').trim();
      if (name.length < 3 || name.length > 150) return 'Ingresa tu nombre completo (entre 3 y 150 caracteres).';
      if (!DOC_RE.test(String(f.docNumber).trim())) return 'Ingresa un número de documento válido (5 a 20 caracteres, sin espacios).';
      if (!EMAIL_RE.test(String(f.consumerEmail).trim()) || String(f.consumerEmail).trim().length > 254) return 'Ingresa un correo electrónico válido.';
      if (!PHONE_RE.test(String(f.consumerPhone).trim())) return 'Ingresa un teléfono de contacto válido.';
      if (String(f.consumerAddress).replace(/\s+/g, ' ').trim().length < 5) return 'Ingresa tu domicilio.';
      if (f.minor) {
        if (String(f.repName).replace(/\s+/g, ' ').trim().length < 3) return 'Ingresa el nombre del padre, madre o representante.';
        if (!DOC_RE.test(String(f.repDocNumber).trim())) return 'Ingresa un número de documento válido para el padre, madre o representante.';
        if (!EMAIL_RE.test(String(f.repEmail).trim())) return 'Ingresa un correo electrónico válido para el padre, madre o representante.';
        if (!PHONE_RE.test(String(f.repPhone).trim())) return 'Ingresa un teléfono de contacto válido para el padre, madre o representante.';
        if (String(f.repAddress).replace(/\s+/g, ' ').trim().length < 5) return 'Ingresa el domicilio del padre, madre o representante.';
      }
      var detail = String(f.detail).replace(/\s+/g, ' ').trim();
      if (detail.length < 10) return 'Describe el detalle del reclamo o queja (mínimo 10 caracteres).';
      if (detail.length > 4000) return 'El detalle no puede superar los 4000 caracteres.';
      var request = String(f.request).replace(/\s+/g, ' ').trim();
      if (request.length < 5) return 'Indica tu pedido concreto (mínimo 5 caracteres).';
      if (request.length > 2000) return 'El pedido concreto no puede superar los 2000 caracteres.';
      if (!f.accepted) return 'Debes declarar que la información es veraz y aceptar los Términos y la Política de Privacidad.';
      return null;
    }
    function bind() {
      var radios = form.querySelectorAll('input[name="claimType"]');
      var syncTypes = function () {
        form.querySelectorAll('.claim-type').forEach(function (lab) {
          var inp = lab.querySelector('input'); lab.classList.toggle('is-on', !!(inp && inp.checked));
        });
      };
      radios.forEach(function (r) { r.addEventListener('change', syncTypes); }); syncTypes();
      var minor = form.elements['minor'];
      var rep = form.querySelector('.claim-rep');
      var syncMinor = function () { if (rep) rep.hidden = !(minor && minor.checked); };
      if (minor) { minor.addEventListener('change', syncMinor); } syncMinor();
      ['detail', 'request'].forEach(function (nm) {
        var el = form.elements[nm]; if (!el) return;
        var help = el.parentNode.querySelector('.claim-help');
        var max = nm === 'detail' ? 4000 : 2000; var min = nm === 'detail' ? 10 : 5;
        var sync = function () { if (help) help.textContent = (el.value || '').length + '/' + max + ' caracteres · mínimo ' + min; };
        el.addEventListener('input', sync); sync();
      });
      form.addEventListener('submit', onSubmit);
    }
    function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
    function mailto(r) {
      var subject = 'Copia de mi Hoja de Reclamaciones ' + r.code + ' - Güire';
      var body = ['Hoja de Reclamaciones Virtual N.º ' + r.code, 'Fecha y hora de presentación: ' + r.createdLocal + ' (hora de Lima, UTC-5)', '',
        'Proveedor: ' + PROVIDER.name + ' - RUC ' + PROVIDER.ruc + ' - ' + PROVIDER.tradeName,
        'Consumidor: ' + r.consumerName + ' - ' + r.docType + ' ' + r.docNumber, 'Domicilio: ' + r.consumerAddress,
        'Teléfono: ' + r.consumerPhone + ' - Correo: ' + r.consumerEmail,
        (r.minor ? 'Representante: ' + (r.repName || '') + ' - ' + (r.repDocNumber || '') : ''),
        '', 'Bien o servicio: ' + r.service, 'Monto: ' + r.amount,
        'Tipo: ' + (r.claimType === 'reclamo' ? 'Reclamo (disconformidad con el producto o servicio)' : 'Queja (disconformidad con la atención al público)'),
        '', 'Detalle: ' + r.detail, 'Pedido concreto: ' + r.request, '',
        'El proveedor responderá en un plazo no mayor a quince (15) días hábiles improrrogables (Ley N.º 29571, art. 24.1).'].join('\n');
      return 'mailto:' + encodeURIComponent(r.consumerEmail) + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
    }
    function renderReceipt(r) {
      var reps = r.minor ? '<div><h3>Padre, madre o representante</h3><p><b>' + escapeHtml(r.repName) + '</b><br />Documento ' + escapeHtml(r.repDocNumber) + '<br />' + escapeHtml(r.repAddress) + '<br />Tel. ' + escapeHtml(r.repPhone) + ' · ' + escapeHtml(r.repEmail) + '</p></div>' : '';
      var emailStatus = r.email && r.email.sent
        ? '<p class="claim-email-status is-ok">Se envió una copia de esta hoja a <b>' + escapeHtml(r.consumerEmail) + '</b>.</p>'
        : '<p class="claim-email-status">No se pudo enviar automáticamente la copia por correo. Imprime o guarda esta hoja en PDF; también puedes solicitar una copia escribiendo a <b>' + SUPPORT + '</b> e indicando el código <b>' + escapeHtml(r.code) + '</b>.</p>';
      var html = '<div class="claim-receipt-wrap"><section class="claim-receipt" aria-labelledby="receipt-title">' +
        '<div class="claim-receipt-head"><div><div class="kicker">LIBRO DE RECLAMACIONES VIRTUAL</div><h2 id="receipt-title">Hoja de Reclamación</h2></div><div class="claim-code"><span>N.º correlativo</span><b>' + escapeHtml(r.code) + '</b></div></div>' +
        '<p class="claim-receipt-date">Fecha y hora de presentación: <b>' + escapeHtml(r.createdLocal) + ' (hora de Lima, UTC-5)</b></p>' +
        '<div class="claim-grid"><div><h3>Proveedor</h3><p><b>' + PROVIDER.name + '</b><br />RUC ' + PROVIDER.ruc + ' · ' + PROVIDER.tradeName + '<br />' + PROVIDER.address + '<br />' + SUPPORT + '</p></div>' +
        '<div><h3>Consumidor</h3><p><b>' + escapeHtml(r.consumerName) + '</b><br />' + escapeHtml(r.docType) + ' ' + escapeHtml(r.docNumber) + '<br />' + escapeHtml(r.consumerAddress) + '<br />Tel. ' + escapeHtml(r.consumerPhone) + ' · ' + escapeHtml(r.consumerEmail) + '</p></div>' + reps +
        '<div><h3>Bien o servicio contratado</h3><p>' + escapeHtml(r.service) + '<br />Monto: ' + escapeHtml(r.amount) + '</p></div>' +
        '<div><h3>Tipo de solicitud</h3><p>' + (r.claimType === 'reclamo' ? 'Reclamo: disconformidad con el producto o servicio.' : 'Queja: disconformidad con la atención al público.') + '</p></div>' +
        '<div class="claim-wide"><h3>Detalle del reclamo o queja</h3><p>' + escapeHtml(r.detail) + '</p></div>' +
        '<div class="claim-wide"><h3>Pedido concreto del consumidor</h3><p>' + escapeHtml(r.request) + '</p></div>' +
        '<div class="claim-wide"><h3>Respuesta del proveedor</h3><p class="claim-pending">Pendiente de respuesta. El proveedor atenderá esta hoja en un plazo no mayor a quince (15) días hábiles improrrogables, conforme al artículo 24.1 de la Ley N.º 29571.</p></div>' +
        '<div class="claim-wide"><h3>Conformidad y firma del consumidor</h3><p>El consumidor declara que la información consignada es veraz y acepta los Términos y Condiciones y la Política de Privacidad de Güire. La conformidad con el contenido de esta hoja se acredita mediante la aceptación expresa al momento del registro (firma digital sustituta, artículo 5 del D.S. N.º 011-2011-PCM).</p></div></div>' +
        emailStatus +
        '<div class="claim-receipt-actions no-print"><button type="button" class="btn btn-primary" id="claim-print">Imprimir / Guardar PDF</button>' +
        (!(r.email && r.email.sent) ? '<a class="btn btn-ghost" href="' + mailto(r) + '">Enviar copia a mi correo</a>' : '') +
        '<button type="button" class="btn btn-ghost" id="claim-reset">Registrar otra hoja</button></div>' +
        '<p class="claim-receipt-foot no-print">Guarda tu código <b>' + escapeHtml(r.code) + '</b> para dar seguimiento a tu solicitud.</p>' +
        '</section></div>';
      wrap.innerHTML = html;
      wrap.querySelector('#claim-print').addEventListener('click', function () { window.print(); });
      wrap.querySelector('#claim-reset').addEventListener('click', function () { wrap.innerHTML = originalForm; form = wrap.querySelector('form.claim-form'); bind(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
      try { wrap.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
    }
    async function onSubmit(ev) {
      ev.preventDefault();
      setErr(null);
      var f = collect();
      var err = validate(f);
      if (err) { setErr(err); return; }
      var btn = form.querySelector('.claim-submit'); if (btn) { btn.disabled = true; btn.dataset.label = btn.innerHTML; btn.textContent = 'Registrando…'; }
      try {
        var res = await fetch('/api/legal/claims', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(f) });
        var data = await res.json().catch(function () { return null; });
        if (!res.ok || !data || !data.ok) { setErr(data && typeof data.error === 'string' && data.error ? data.error : 'No se pudo registrar la hoja. Inténtalo de nuevo en unos minutos.'); return; }
        renderReceipt(data.claim);
      } catch (e) {
        setErr('No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.');
      } finally {
        if (btn && btn.isConnected) { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
      }
    }
    bind();
  })();
})();
