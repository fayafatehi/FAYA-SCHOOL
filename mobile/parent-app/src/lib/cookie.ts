/**
 * Set-Cookie capture/parsing utilities.
 *
 * React Native fetch exposes `response.headers.get('set-cookie')` (one cookie
 * per response in our flow); modern runtimes (Node 18+, iOS native) may expose
 * `response.getSetCookie?.()`. We prefer the plural API when available and
 * fall back to the singular header, per the locked mobile contract.
 */

export type HeaderBag = {
  get?: (name: string) => string | null;
};

export type ResponseLike = {
  headers?: HeaderBag;
  getSetCookie?: () => string[];
};

/** Returns every set-cookie string the response carries (0..n). */
export function extractSetCookie(res: unknown): string[] {
  const candidate = res as ResponseLike | null | undefined;
  if (candidate && typeof candidate.getSetCookie === 'function') {
    try {
      const list = candidate.getSetCookie();
      if (Array.isArray(list)) {
        return list.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0);
      }
    } catch {
      // fall through to the singular header below
    }
  }
  const headers = candidate?.headers;
  if (headers && typeof headers.get === 'function') {
    const single = headers.get('set-cookie');
    if (typeof single === 'string' && single.length > 0) return [single];
  }
  return [];
}

/**
 * Extracts NAME=VALUE from one Set-Cookie header (value only, up to the first
 * `;`, quotes stripped). Requires the pair to start the header or follow a
 * boundary (`;` `,` or space) so substrings of other attributes never match.
 */
export function cookieFromHeader(header: string, name: string): string | null {
  if (!header || !name) return null;
  const target = `${name}=`;
  let from = 0;
  for (;;) {
    const idx = header.indexOf(target, from);
    if (idx === -1) return null;
    const boundary = idx === 0 || header[idx - 1] === ';' || header[idx - 1] === ',' || header[idx - 1] === ' ';
    if (boundary) {
      const end = header.indexOf(';', idx);
      const raw = end === -1 ? header.slice(idx + target.length) : header.slice(idx + target.length, end);
      const value = raw.trim().replace(/^"(.*)"$/, '$1');
      return value.length > 0 ? value : null;
    }
    from = idx + 1;
  }
}

/** Scans one or many Set-Cookie strings for the given cookie name. */
export function parseCookieValue(
  input: string | string[] | null | undefined,
  name: string,
): string | null {
  if (!input) return null;
  const list = Array.isArray(input) ? input : [input];
  for (const header of list) {
    const value = cookieFromHeader(header, name);
    if (value !== null) return value;
  }
  return null;
}
