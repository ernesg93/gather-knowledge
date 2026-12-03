if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {
    document.querySelector('#shared').textContent = 'No se pudo registrar el service worker; no se puede recibir contenido compartido.';
  });
}
