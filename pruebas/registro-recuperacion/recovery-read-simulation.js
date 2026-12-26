import { classifyScenario } from './recovery-scenario.js';

// Fictional observations only: no network, persistence, or processed-state changes.
export function classifyReadSimulation({ record, identity, capture, recovery, files } = {}) {
  const validText = value => typeof value === 'string' && value.length > 0;
  const matches = (file, id, parent, mimeType) => validText(id) && validText(parent) && validText(mimeType) &&
    file && file.id === id && file.mimeType === mimeType && file.trashed === false &&
    Array.isArray(file.parents) && file.parents.length === 1 && file.parents[0] === parent && typeof file.content === 'string';
  if (!record || !identity || !Array.isArray(record.outputs) || !Array.isArray(files) ||
    !matches(capture, identity.capture, record.captureFolder, 'text/markdown') ||
    !matches(recovery, record.recordId, record.recordFolder, 'application/json') ||
    recovery.content !== JSON.stringify(record)) return 'uncertain';
  if (record.outputs.find(output => output?.location === record.references?.source?.path)?.id !== record.references?.source?.fileId ||
    record.outputs.find(output => output?.location === record.references?.wiki?.path)?.id !== record.references?.wiki?.fileId) return 'uncertain';
  const observations = [];
  for (const output of record.outputs) {
    if (!output) return 'uncertain';
    const found = files.filter(file => file?.location === output.location);
    if (found.length !== 1 || !matches(found[0], output.id, output.parent, output.mimeType)) return 'uncertain';
    observations.push({ location: output.location, content: found[0].content });
  }
  return classifyScenario(record, identity, observations);
}
