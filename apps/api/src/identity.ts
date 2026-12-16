import { randomBytes, createHash, createPublicKey, verify } from 'node:crypto';

export const token = () => randomBytes(32).toString('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const now = () => Math.floor(Date.now() / 1000);
export function requireThat(ok: unknown, code = 403): asserts ok {
  if (!ok) throw Object.assign(new Error('Denied'), { status: code });
}

let keys: Map<string, ReturnType<typeof createPublicKey>> | undefined,
  validUntil = 0;
async function googleKey(kid: string) {
  if (!keys || now() >= validUntil) {
    const reply = await fetch('https://www.googleapis.com/oauth2/v3/certs', {
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    });
    requireThat(reply.ok, 503);
    const data = (await reply.json()) as {
      keys: (import('node:crypto').JsonWebKey & { kid: string; alg: string; use: string })[];
    };
    keys = new Map(
      data.keys
        .filter((k) => k.kty === 'RSA' && k.alg === 'RS256' && k.use === 'sig')
        .map((k) => [k.kid, createPublicKey({ key: k, format: 'jwk' })]),
    );
    const lifetime = Number(reply.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1] || 300);
    validUntil = now() + Math.min(lifetime, 3600);
  }
  return keys.get(kid);
}

// Only display profile photos from Google's image service, never arbitrary token URLs.
function profilePicture(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol === 'https:' &&
      /^lh[0-9]+\.googleusercontent\.com$/.test(url.hostname) &&
      !url.port &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {
    /* Optional, malformed profile field. */
  }
  return null;
}

export async function verifyGoogle(jwt: unknown, client: string, nonce: string, resolveKey = googleKey) {
  requireThat(client && nonce && typeof jwt === 'string' && jwt.length < 12288, 401);
  const parts = jwt.split('.');
  requireThat(parts.length === 3 && parts.every((p) => /^[\w-]+$/.test(p)), 401);
  const decode = (p: string): Record<string, unknown> =>
    JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as Record<string, unknown>;
  const [header, body, signature] = parts as [string, string, string];
  const h = decode(header);
  requireThat(h.alg === 'RS256' && typeof h.kid === 'string', 401);
  const key = await resolveKey(h.kid);
  requireThat(
    key &&
      verify('RSA-SHA256', Buffer.from(header + '.' + body), key, Buffer.from(signature, 'base64url')),
    401,
  );
  const claims = decode(body);
  requireThat(
    typeof claims.iss === 'string' &&
      typeof claims.exp === 'number' &&
      typeof claims.iat === 'number' &&
      (claims.nbf === undefined || typeof claims.nbf === 'number') &&
      ['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) &&
      claims.aud === client &&
      (!claims.azp || claims.azp === client) &&
      claims.nonce === nonce &&
      Number.isInteger(claims.exp) &&
      claims.exp > now() &&
      Number.isInteger(claims.iat) &&
      claims.iat <= now() + 60 &&
      claims.iat >= now() - 600 &&
      (!claims.nbf || claims.nbf <= now()) &&
      claims.email_verified === true &&
      typeof claims.email === 'string' &&
      claims.email.length < 255 &&
      typeof claims.sub === 'string' &&
      /^[a-zA-Z0-9._-]{1,255}$/.test(claims.sub),
    401,
  );
  return {
    sub: claims.sub,
    email: claims.email,
    name:
      typeof claims.name === 'string'
        ? Array.from(
            claims.name
              .normalize('NFC')
              .replace(/[\u202a-\u202e\u2066-\u2069]/gu, '')
              .replace(/\s+/gu, ' ')
              .trim(),
          )
            .slice(0, 120)
            .join('') || null
        : null,
    picture: profilePicture(claims.picture),
    hd: typeof claims.hd === 'string' ? claims.hd : undefined,
  };
}
