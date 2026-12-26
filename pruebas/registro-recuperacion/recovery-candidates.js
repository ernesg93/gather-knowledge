import { classifyReadSimulation } from './recovery-read-simulation.js';

// The caller supplies fictional search results and a separate expected identity.
export function classifyCandidates(search) {
  if (!search || search.complete !== true || !Array.isArray(search.candidates) || search.candidates.length !== 1 ||
    !search.candidates[0] || typeof search.candidates[0] !== 'object') return 'uncertain';
  return classifyReadSimulation({ ...search.candidates[0], identity: search.identity });
}
