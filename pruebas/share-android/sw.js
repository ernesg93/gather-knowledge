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
        return typeof value === 'string' ? [`${key}: ${value}`] : [];
      });
      const content = fields.length ? fields.join('\n') : 'No se recibió texto o enlace.';
      const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Contenido compartido</title></head><body><main><h1>Contenido recibido</h1><p>Solo se muestra en esta página; no se guardó en Drive.</p><pre>${escapeHtml(content)}</pre></main></body></html>`;
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    } catch {
      return new Response('No se pudo leer el contenido compartido. No se guardó en Drive.', {
        status: 400,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
  })());
});
