(function () {
  var M = {
    es: { kicker: 'Sin conexión', title: 'No hay conexión', text: 'Vuelve a intentarlo cuando recuperes la señal. Tus últimos datos guardados siguen disponibles en Güire.', retry: 'Reintentar' },
    en: { kicker: 'Offline', title: 'No connection', text: 'Try again once you are back online. Your latest saved data is still available in Güire.', retry: 'Retry' },
    pt: { kicker: 'Sem conexão', title: 'Sem conexão', text: 'Tente novamente quando a conexão voltar. Seus últimos dados salvos continuam disponíveis no Güire.', retry: 'Tentar novamente' },
    fr: { kicker: 'Hors ligne', title: 'Aucune connexion', text: 'Réessayez dès que la connexion revient. Vos dernières données enregistrées restent disponibles dans Güire.', retry: 'Réessayer' },
    de: { kicker: 'Offline', title: 'Keine Verbindung', text: 'Versuche es erneut, sobald du wieder online bist. Deine zuletzt gespeicherten Daten sind weiterhin in Güire verfügbar.', retry: 'Erneut versuchen' },
  };
  var saved = '';
  try { saved = localStorage.getItem('guire_lang') || ''; } catch (e) {}
  var lang = (saved || navigator.language || 'es').slice(0, 2).toLowerCase();
  var t = M[lang] || M.es;
  var nodes = document.querySelectorAll('[data-offline]');
  for (var i = 0; i < nodes.length; i++) {
    var key = nodes[i].getAttribute('data-offline');
    if (key && t[key]) nodes[i].textContent = t[key];
  }
  document.documentElement.lang = M[lang] ? lang : 'es';
})();
