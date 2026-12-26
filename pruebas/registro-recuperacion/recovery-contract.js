// Simulated content comparison only; it does not validate Drive metadata or relationships.
export function classifyRecovery(record, identity, observations) {
  const nonempty = value => typeof value === 'string' && value.length > 0;
  if (!record || !identity || !['capture', 'vault', 'attempt'].every(key =>
    nonempty(record[key]) && record[key] === identity[key]) ||
    !Array.isArray(record.outputs) || record.outputs.length === 0 || !Array.isArray(observations)) return 'uncertain';

  const locations = new Set();
  let pending = false;
  for (const output of record.outputs) {
    if (!output || !nonempty(output.location) || locations.has(output.location) ||
      typeof output.previous !== 'string' || typeof output.expected !== 'string') return 'uncertain';
    locations.add(output.location);
    const matches = observations.filter(file => file && file.location === output.location);
    if (matches.length !== 1 || typeof matches[0].content !== 'string') return 'uncertain';
    if (matches[0].content === output.expected) continue;
    if (matches[0].content === output.previous) pending = true;
    else return 'uncertain';
  }
  return pending ? 'pending' : 'verified';
}
