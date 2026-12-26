import { classifyRecovery } from './recovery-contract.js';
import { classifyRelationships } from './recovery-relationships.js';

// Compares fictional supplied data only; never reads files or marks a capture processed.
export function classifyScenario(record, identity, observations) {
  const contentStatus = classifyRecovery(record, identity, observations);
  if (contentStatus === 'uncertain') return 'uncertain';
  const paths = [record.references?.source?.path, record.references?.wiki?.path, record.indexLocation];
  if (paths.some(path => typeof path !== 'string' || !path) || new Set(paths).size !== paths.length ||
    paths.some(path => !record.outputs.some(output => output.location === path))) return 'uncertain';
  const indexOutput = record.outputs.find(output => output.location === record.indexLocation);
  try {
    if (classifyRelationships(record.references, JSON.parse(indexOutput.expected)) !== 'verified') return 'uncertain';
    if (contentStatus === 'pending') return 'pending';
    const indexObservation = observations.find(file => file?.location === record.indexLocation);
    return classifyRelationships(record.references, JSON.parse(indexObservation.content));
  } catch {
    return 'uncertain';
  }
}
