/* Lightweight public login page (vanilla JS, no React/app bundle). Generated from public messages. */
(function () {
  var M = {"es":{"app.loading":"Cargando Güire…","common.close":"Cerrar","common.loading":"Cargando…","common.retry":"Reintentar","common.error":"Error","common.less":"Ver menos","shell.steamAccount":"Cuenta de Steam","login.shelfHead":"Tu biblioteca de Steam","login.shelfPreview":"Vista previa","login.shelfCount":"214 juegos","login.legal":"Güire no está afiliado a Valve ni a Steam. Steam es una marca de Valve Corporation.","login.title":"Iniciar sesión","login.sub":"Inicia sesión con tu cuenta de Steam para comenzar.","login.steamError":"No se pudo completar el inicio de sesión con Steam. Inténtalo de nuevo.","login.localAccounts":"Cuentas en este equipo","login.online":"En línea","login.seeAll":"Ver todas ({n})","login.steamBtn":"Iniciar sesión con Steam","login.noPassword":"Güire nunca ve tu contraseña.","login.report":"Reportar un problema","settings.downloadWindows":"Descargar app para Windows","legal.navAria":"Enlaces legales","legal.privacy":"Privacidad","legal.terms":"Términos","legal.claims":"Libro de Reclamaciones","legal.support":"Soporte","login.privateBadge":"Acceso privado","login.privateNotice":"Güire está en acceso privado mientras terminamos los últimos detalles. Por ahora solo la cuenta del creador puede iniciar sesión.","login.privateError":"Acceso privado: esta cuenta de Steam todavía no tiene acceso. Por ahora solo la cuenta del creador puede entrar.","login.hook":"Tu Steam, ordenado","login.value1":"Tus horas y logros, siempre a mano","login.value2":"Biblioteca, reseñas y Top 5 en un solo lugar","login.value3":"Amigos, retos y lanzamientos sin salir de Güire","login.installApp":"Instalar como app","offline.banner":"Sin conexión · mostrando datos guardados","offline.updating":"Mostrando datos guardados · Actualizando…"},"en":{"app.loading":"Loading Güire…","common.close":"Close","common.loading":"Loading…","common.retry":"Retry","common.error":"Error","common.less":"Show less","shell.steamAccount":"Steam account","login.shelfHead":"Your Steam library","login.shelfPreview":"Preview","login.shelfCount":"214 games","login.legal":"Güire is not affiliated with Valve or Steam. Steam is a trademark of Valve Corporation.","login.title":"Sign in","login.sub":"Sign in with your Steam account to get started.","login.steamError":"Steam sign-in could not be completed. Please try again.","login.localAccounts":"Accounts on this PC","login.online":"Online","login.seeAll":"Show all ({n})","login.steamBtn":"Sign in with Steam","login.noPassword":"Güire never sees your password.","login.report":"Report a problem","settings.downloadWindows":"Download app for Windows","legal.navAria":"Legal links","legal.privacy":"Privacy","legal.terms":"Terms","legal.claims":"Complaints Book","legal.support":"Support","login.privateBadge":"Private access","login.privateNotice":"Güire is in private access while we finish the final details. For now, only the creator's account can sign in.","login.privateError":"Private access: this Steam account does not have access yet. For now, only the creator's account can sign in.","login.hook":"Your Steam, organized","login.value1":"Your playtime and achievements, always at hand","login.value2":"Library, reviews and Top 5 in one place","login.value3":"Friends, challenges and releases without leaving Güire","login.installApp":"Install as app","offline.banner":"Offline · showing saved data","offline.updating":"Showing saved data · Updating…"},"pt":{"app.loading":"Carregando Güire…","common.close":"Fechar","common.loading":"Carregando…","common.retry":"Tentar novamente","common.error":"Erro","common.less":"Ver menos","shell.steamAccount":"Conta do Steam","login.shelfHead":"Sua biblioteca do Steam","login.shelfPreview":"Prévia","login.shelfCount":"214 jogos","login.legal":"O Güire não é afiliado à Valve nem ao Steam. Steam é uma marca da Valve Corporation.","login.title":"Entrar","login.sub":"Entre com sua conta Steam para começar.","login.steamError":"Não foi possível concluir o login com o Steam. Tente novamente.","login.localAccounts":"Contas neste PC","login.online":"Online","login.seeAll":"Ver todas ({n})","login.steamBtn":"Entrar com o Steam","login.noPassword":"O Güire nunca vê sua senha.","login.report":"Relatar um problema","settings.downloadWindows":"Baixar app para Windows","legal.navAria":"Links legais","legal.privacy":"Privacidade","legal.terms":"Termos","legal.claims":"Livro de Reclamações","legal.support":"Suporte","login.privateBadge":"Acesso privado","login.privateNotice":"O Güire está em acesso privado enquanto finalizamos os últimos detalhes. Por enquanto, apenas a conta do criador pode iniciar sessão.","login.privateError":"Acesso privado: esta conta Steam ainda não tem acesso. Por enquanto, apenas a conta do criador pode entrar.","login.hook":"Seu Steam, organizado","login.value1":"Suas horas e conquistas, sempre à mão","login.value2":"Biblioteca, análises e Top 5 em um só lugar","login.value3":"Amigos, desafios e lançamentos sem sair do Güire","login.installApp":"Instalar como app","offline.banner":"Sem conexão · mostrando dados salvos","offline.updating":"Mostrando dados salvos · Atualizando…"},"fr":{"app.loading":"Chargement de Güire…","common.close":"Fermer","common.loading":"Chargement…","common.retry":"Réessayer","common.error":"Erreur","common.less":"Voir moins","shell.steamAccount":"Compte Steam","login.shelfHead":"Votre bibliothèque Steam","login.shelfPreview":"Aperçu","login.shelfCount":"214 jeux","login.legal":"Güire n'est pas affilié à Valve ni à Steam. Steam est une marque de Valve Corporation.","login.title":"Se connecter","login.sub":"Connectez-vous avec votre compte Steam pour commencer.","login.steamError":"La connexion Steam n'a pas pu aboutir. Réessayez.","login.localAccounts":"Comptes sur ce PC","login.online":"En ligne","login.seeAll":"Voir tous ({n})","login.steamBtn":"Se connecter avec Steam","login.noPassword":"Güire ne voit jamais votre mot de passe.","login.report":"Signaler un problème","settings.downloadWindows":"Télécharger l'appli Windows","legal.navAria":"Liens juridiques","legal.privacy":"Confidentialité","legal.terms":"Conditions","legal.claims":"Registre de réclamations","legal.support":"Assistance","login.privateBadge":"Accès privé","login.privateNotice":"Güire est en accès privé pendant que nous finalisons les derniers détails. Pour l'instant, seul le compte du créateur peut se connecter.","login.privateError":"Accès privé : ce compte Steam n'a pas encore accès. Pour l'instant, seul le compte du créateur peut se connecter.","login.hook":"Votre Steam, bien organisé","login.value1":"Vos heures et succès, toujours à portée de main","login.value2":"Bibliothèque, avis et Top 5 au même endroit","login.value3":"Amis, défis et sorties sans quitter Güire","login.installApp":"Installer comme appli","offline.banner":"Hors ligne · données enregistrées affichées","offline.updating":"Données enregistrées affichées · Mise à jour…"},"de":{"app.loading":"Güire wird geladen…","common.close":"Schließen","common.loading":"Wird geladen…","common.retry":"Erneut versuchen","common.error":"Fehler","common.less":"Weniger anzeigen","shell.steamAccount":"Steam-Konto","login.shelfHead":"Deine Steam-Bibliothek","login.shelfPreview":"Vorschau","login.shelfCount":"214 Spiele","login.legal":"Güire ist weder mit Valve noch mit Steam verbunden. Steam ist eine Marke der Valve Corporation.","login.title":"Anmelden","login.sub":"Melde dich mit deinem Steam-Konto an, um zu starten.","login.steamError":"Die Steam-Anmeldung konnte nicht abgeschlossen werden. Versuche es erneut.","login.localAccounts":"Konten auf diesem PC","login.online":"Online","login.seeAll":"Alle anzeigen ({n})","login.steamBtn":"Mit Steam anmelden","login.noPassword":"Güire sieht dein Passwort nie.","login.report":"Problem melden","settings.downloadWindows":"Windows-App herunterladen","legal.navAria":"Rechtliche Links","legal.privacy":"Datenschutz","legal.terms":"Bedingungen","legal.claims":"Beschwerdebuch","legal.support":"Support","login.privateBadge":"Privater Zugang","login.privateNotice":"Güire befindet sich im privaten Zugang, während wir die letzten Details fertigstellen. Derzeit kann sich nur das Konto des Erstellers anmelden.","login.privateError":"Privater Zugang: Dieses Steam-Konto hat noch keinen Zugang. Derzeit kann nur das Konto des Erstellers anmelden.","login.hook":"Dein Steam, aufgeräumt","login.value1":"Spielzeit und Erfolge immer griffbereit","login.value2":"Bibliothek, Reviews und Top 5 an einem Ort","login.value3":"Freunde, Herausforderungen und Releases, ohne Güire zu verlassen","login.installApp":"Als App installieren","offline.banner":"Offline · gespeicherte Daten werden angezeigt","offline.updating":"Gespeicherte Daten · Wird aktualisiert…"}};
  var ERR = {"es":{"steam":"No se pudo completar el inicio de sesión con Steam. Inténtalo de nuevo.","private":"Acceso privado: esta cuenta de Steam todavía no tiene acceso. Por ahora solo la cuenta del creador puede entrar.","steam_cancelled":"Cancelaste el inicio de sesión en Steam.","steam_unavailable":"Steam no respondió a tiempo. Inténtalo de nuevo en unos segundos.","rate":"Demasiados intentos seguidos. Espera unos minutos y vuelve a probar."},"en":{"steam":"Steam sign-in could not be completed. Please try again.","private":"Private access: this Steam account does not have access yet. For now, only the creator's account can sign in.","steam_cancelled":"You cancelled the Steam sign-in.","steam_unavailable":"Steam did not answer in time. Please try again in a few seconds.","rate":"Too many attempts in a row. Please wait a few minutes and try again."},"pt":{"steam":"Não foi possível concluir o login com o Steam. Tente novamente.","private":"Acesso privado: esta conta Steam ainda não tem acesso. Por enquanto, apenas a conta do criador pode entrar."},"fr":{"steam":"La connexion Steam n'a pas pu aboutir. Réessayez.","private":"Accès privé : ce compte Steam n'a pas encore accès. Pour l'instant, seul le compte du créateur peut se connecter."},"de":{"steam":"Die Steam-Anmeldung konnte nicht abgeschlossen werden. Versuche es erneut.","private":"Privater Zugang: Dieses Steam-Konto hat noch keinen Zugang. Derzeit kann nur das Konto des Erstellers anmelden."}};
  var LANGS = ['es', 'en', 'pt', 'fr', 'de'];
  function pickLang() {
    var saved = '';
    try { saved = localStorage.getItem('guire_lang') || ''; } catch (e) {}
    if (LANGS.indexOf(saved) >= 0) return saved;
    return 'en';
  }
  var t = function (lang, key, fallback) {
    return (M[lang] && M[lang][key]) || (M.en && M.en[key]) || fallback || key;
  };
  var lang = pickLang();
  function applyLang(next) {
    if (LANGS.indexOf(next) < 0) return;
    lang = next;
    document.documentElement.lang = lang;
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('data-i18n');
      var val = t(lang, key, nodes[i].textContent);
      nodes[i].textContent = val;
    }
    var nav = document.getElementById('login-legal-nav');
    if (nav) nav.setAttribute('aria-label', t(lang, 'legal.navAria', 'Legal links'));
    document.title = t(lang, 'login.title', 'Güire') + ' · Güire';
    var params = new URLSearchParams(location.search);
    var err = params.get('error');
    var box = document.getElementById('login-error');
    if (box && err) {
      var E = ERR[lang] || ERR.en;
      var text = (lang === 'es' || lang === 'en') ? E[err] : (E[err] || ERR.en[err]);
      if (text) { box.textContent = text; box.hidden = false; }
    }
  }
  applyLang(lang);

  // Desktop shelf only: phones never create/download the artwork images.
  try {
    var wide = window.matchMedia('(min-width: 901px)');
    function mountShelf() {
      var holder = document.getElementById('login-shelf');
      var tpl = document.getElementById('login-shelf-template');
      if (!holder || !tpl || holder.childElementCount) return;
      if (wide.matches) holder.appendChild(tpl.content.cloneNode(true));
    }
    mountShelf();
    if (wide.addEventListener) wide.addEventListener('change', mountShelf);
  } catch (e) {}

  // Signed-in visitors who land on /login go straight to the app (the Worker serves this static page for /login).
  try {
    fetch('/api/me', { cache: 'no-store', credentials: 'include' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (d && d.authenticated && d.user) location.replace('/');
    }).catch(function () {});
  } catch (e) {}

  // Preferences (language) + private-beta notice; no app bundle needed.
  try {
    fetch('/api/prefs', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (d && typeof d.language === 'string') applyLang(d.language);
    }).catch(function () {});
  } catch (e) {}
  try {
    fetch('/api/health', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d) return;
      var isPublic = d.access && d.access.mode === 'public';
      if (isPublic) {
        document.getElementById('login-page').classList.add('is-public');
      } else {
        var box = document.getElementById('login-private');
        if (box) box.hidden = false;
      }
    }).catch(function () {});
  } catch (e) {}

  // Optional PWA install prompt on the public login screen.
  var deferred = null;
  window.addEventListener('beforeinstallprompt', function (ev) {
    ev.preventDefault();
    deferred = ev;
    var btn = document.getElementById('login-install');
    if (btn) btn.hidden = false;
  });
  var installBtn = document.getElementById('login-install');
  if (installBtn) installBtn.addEventListener('click', function () {
    if (!deferred) return;
    var ev = deferred;
    deferred = null;
    try { ev.prompt(); ev.userChoice.then(function () { installBtn.hidden = true; }); } catch (e) {}
  });
  window.addEventListener('appinstalled', function () {
    deferred = null;
    if (installBtn) installBtn.hidden = true;
  });
})();
