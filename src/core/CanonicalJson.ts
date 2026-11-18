/** Stable JSON ordering. No timing, timestamp, or output-path fields enter the scientific payload. */
export function canonicalScientificJson(value: unknown): string {
  const visit = (item: unknown, depth: number): string => {
    if (depth > 40) throw new Error('Scientific data exceeds maximum nesting depth.');
    if (item === null) return 'null';
    if (typeof item === 'number') { if (!Number.isFinite(item)) throw new Error('Scientific data must contain finite numbers.'); return JSON.stringify(item); }
    if (typeof item === 'boolean' || typeof item === 'string') return JSON.stringify(item);
    if (Array.isArray(item)) return `[${item.map(child => visit(child, depth + 1)).join(',')}]`;
    if (typeof item === 'object') {
      const record = item as Record<string, unknown>;
      return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${visit(record[key], depth + 1)}`).join(',')}}`;
    }
    throw new Error('Scientific data must contain only JSON values.');
  };
  return visit(value, 0);
}
