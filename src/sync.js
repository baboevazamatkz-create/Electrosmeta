const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keyed = value => Array.isArray(value) && value.every(item => object(item) && typeof item.id === 'string');

// Apply only fields changed locally since base to the latest server state.
export function mergeState(base, local, remote) {
  if (same(local, base)) return structuredClone(remote);
  if (keyed(base) && keyed(local) && keyed(remote)) {
    const old = new Map(base.map(item => [item.id, item]));
    const current = new Map(local.map(item => [item.id, item]));
    const latest = new Map(remote.map(item => [item.id, item]));
    const removed = new Set(base.filter(item => !current.has(item.id)).map(item => item.id));
    const ids = [...new Set([...local.map(item => item.id), ...remote.map(item => item.id)])];
    return ids.filter(id => !removed.has(id) && (current.has(id) || !old.has(id)) && (latest.has(id) || !old.has(id) || !same(current.get(id), old.get(id)))).map(id => {
      if (!current.has(id)) return structuredClone(latest.get(id));
      if (!latest.has(id)) return structuredClone(current.get(id));
      return old.has(id) ? mergeState(old.get(id), current.get(id), latest.get(id)) : structuredClone(current.get(id));
    });
  }
  if (object(base) && object(local) && object(remote)) {
    const result = structuredClone(remote);
    for (const key of new Set([...Object.keys(base), ...Object.keys(local)])) {
      if (!(key in local)) { if (key in base) delete result[key]; continue; }
      if (key in base) result[key] = mergeState(base[key], local[key], remote[key]);
      else result[key] = structuredClone(local[key]);
    }
    return result;
  }
  return structuredClone(local);
}
