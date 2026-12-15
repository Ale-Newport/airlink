/**
 * Canonical JSON, the exact byte string that report and list signatures cover.
 *
 * - Object keys sorted by JavaScript's default string order (UTF-16 code units),
 *   at every level. Keys whose value is `undefined` are left out.
 * - Arrays keep their order.
 * - No whitespace anywhere.
 * - Strings, numbers, booleans and null are written exactly as JSON.stringify
 *   writes them. Non-finite numbers are refused.
 *
 * The app implements the same function; docs/moderation/BACKEND.md is the spec
 * and neon/src/shared/canonical.test-vector.json pins it down.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return JSON.stringify(value);
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError('canonicalJson: non-finite number');
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
      const record = value as Record<string, unknown>;
      const parts: string[] = [];
      for (const key of Object.keys(record).sort()) {
        if (record[key] === undefined) continue;
        parts.push(`${JSON.stringify(key)}:${canonicalJson(record[key])}`);
      }
      return `{${parts.join(',')}}`;
    }
    default:
      throw new TypeError(`canonicalJson: unsupported type ${typeof value}`);
  }
}

/** The bytes a signature covers: canonical JSON of the object without `signature`. */
export function signedBytes(body: Record<string, unknown>): Uint8Array {
  const { signature: _ignored, ...rest } = body;
  return new TextEncoder().encode(canonicalJson(rest));
}
