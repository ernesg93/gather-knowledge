import { useState } from 'react';

const examples = [
  { title: 'Ejemplo ficticio: huerta lunar', link: 'https://example.com/huerta-lunar', note: 'Una nota de ejemplo sobre plantas imaginarias.', date: '2025-01-12', status: 'Pendiente', detail: 'El análisis todavía no se inició.' },
  { title: 'Ejemplo ficticio: mapas de nubes', link: 'https://example.com/mapas-de-nubes', note: 'Una nota de ejemplo sobre mapas imaginarios.', date: '2025-01-13', status: 'Analizando', detail: 'El análisis estaría en curso y el original se conservaría.' },
  { title: 'Ejemplo ficticio: biblioteca submarina', link: 'https://example.com/biblioteca-submarina', note: 'Una nota de ejemplo sobre libros imaginarios.', date: '2025-01-14', status: 'Error de análisis', detail: 'El análisis habría fallado; la captura seguiría pendiente.' },
  { title: 'Ejemplo ficticio: tren de estrellas', link: 'https://example.com/tren-de-estrellas', note: 'Una nota de ejemplo sobre un viaje imaginario.', date: '2025-01-15', status: 'Lista para revisar', detail: 'El resultado estaría disponible para revisión antes de guardarlo.' },
];

export function ExampleInboxPreview() {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-6">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="example-inbox"
        className="inline-flex min-h-12 items-center justify-center border border-slate-300 bg-white px-5 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        {open ? 'Cerrar bandeja de ejemplo' : 'Ver bandeja de ejemplo'}
      </button>
      {open && <div id="example-inbox" className="mt-4"><ExampleInboxView /></div>}
    </div>
  );
}

export function ExampleInboxView() {
  return (
    <section className="border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
      <h2 className="text-lg font-semibold text-slate-950 dark:text-white">Bandeja de ejemplos</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Estas capturas y estados son ficticios. Esta vista no está conectada a Drive, no guarda datos ni inicia análisis con IA.
      </p>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
        La bandeja de capturas pendientes es distinta del Semillero, que contiene resultados ya analizados. Guardar un enlace y una nota no guarda el video ni su transcripción.
      </p>
      <ul className="mt-5 divide-y divide-slate-200 dark:divide-slate-800">
        {examples.map((example) => (
          <li key={example.link} className="py-5 first:pt-2 last:pb-2">
            <article className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="border border-blue-200 bg-blue-50 px-2 py-1 font-semibold text-blue-800 dark:border-blue-800 dark:bg-slate-950 dark:text-blue-300">{example.status}</span>
                <time dateTime={example.date}>{example.date}</time>
              </div>
              <h3 className="mt-2 break-words text-base font-semibold text-slate-950 dark:text-white">{example.title}</h3>
              <p className="mt-1 break-all text-sm text-slate-600 dark:text-slate-400">Enlace ficticio: {example.link}</p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Nota: {example.note}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{example.detail}</p>
            </article>
          </li>
        ))}
      </ul>
    </section>
  );
}
