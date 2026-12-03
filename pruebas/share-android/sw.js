const shareUrl = new URL('share', self.registration.scope);

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'POST' || url.origin !== shareUrl.origin || url.pathname !== shareUrl.pathname) return;
  event.respondWith((async () => {
    try {
      const form = await request.formData();
      const fields = ['title', 'text', 'url'].flatMap((key) => {
        const value = form.get(key);
        return typeof value === 'string' && value ? [`${key}: ${value}`] : [];
      });
      if (!fields.length) {
        return new Response('No se recibió texto o enlace. No se guardó en Drive.', {
          status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      let html;
      try {
        const page = await fetch(new URL('index.html', self.registration.scope));
        if (!page.ok) throw new Error('No se pudo cargar la página');
        const template = await page.text();
        const script = '<script type="module" src="./main.js"></script>';
        if (!template.includes(script)) throw new Error('Página incompatible');
        html = template.replace(script,
          () => `<textarea id="received" hidden>${escapeHtml(fields.join('\n'))}</textarea>${script}`,
        );
      } catch {
        html = `<!doctype html><html lang="es"><meta charset="utf-8"><title>Contenido recibido</title><h1>Contenido recibido</h1><p>No se pudo cargar la página. No se guardó en Drive. Copiá el contenido antes de salir.</p><pre>${escapeHtml(fields.join('\n'))}</pre></html>`;
      }
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    } catch {
      return new Response('No se pudo leer o mostrar el contenido compartido. No se guardó en Drive.', {
        status: 400,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
  })());
});
