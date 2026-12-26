import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../../src/App.tsx';
import { state } from './drive.js';
import '../../src/index.css';

window.simulation = state;
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const files = [
  { id: 'capture-1', name: 'synapse-prueba-capture-1.md', mimeType: 'text/markdown' },
  { id: 'tracking-1', name: 'synapse-seguimiento-capture-1.json', mimeType: 'application/json' },
];
window.fetch = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  const method = (options.method || 'GET').toUpperCase();
  if (url.origin === location.origin && url.pathname === '/api/provider-status') return json({});
  if (url.origin === location.origin && url.pathname === '/api/analyze' && method === 'POST') {
    const request = JSON.parse(options.body);
    state.analysisRequests.push(request);
    return json({ kind: 'web', origin: request.url, mimeType: 'text/html', dedupeKey: request.url, title: 'Artículo ficticio', author: 'Autor ficticio', recommendedAction: 'seedbed', topAffinityScore: 0, topicSpecificity: 0, decisionReason: 'Simulación', candidates: [], tags: [], entities: [], oneLineSummary: 'Resumen ficticio', fullSummary: 'Resumen para revisar', keyTakeaways: [], wikilinks: [], wikiUpdates: [], sourceMarkdownBody: 'Contenido ficticio', providerUsed: 'simulación' });
  }
  if (url.origin === 'https://www.googleapis.com') {
    if (url.pathname === '/drive/v3/files' && method === 'GET') return json({ files });
    const id = url.pathname.split('/').pop();
    const file = files.find(item => item.id === id);
    if (!file) return json({}, 404);
    if (url.pathname.startsWith('/upload/') && method === 'PATCH' && id === 'tracking-1') {
      state.trackingWrites++;
      const record = JSON.parse(options.body);
      state.status = record.status;
      return json(record);
    }
    if (method === 'GET' && url.searchParams.get('alt') === 'media') return new Response(id === 'capture-1' ? state.original : JSON.stringify({ captureId: 'capture-1', status: state.status }));
    if (method === 'GET') return json({ ...file, parents: ['inbox'], trashed: false });
  }
  throw new Error(`Solicitud bloqueada en simulación: ${method} ${url.origin}${url.pathname}`);
};

createRoot(document.getElementById('root')).render(<App />);
