import { scrypt, timingSafeEqual } from 'node:crypto';
import { now, requireThat as check } from './identity.js';

export function localVerifier(encoded: string) {
  check(/^[0-9a-f]{32}:[0-9a-f]{64}$/.test(encoded));
  const salt = Buffer.from(encoded.slice(0, 32), 'hex');
  const expected = Buffer.from(encoded.slice(33), 'hex');
  let verifying = false;
  const attempts: number[] = [];
  return async (password: unknown) => {
    check(
      typeof password === 'string' && password.length > 0 && Buffer.byteLength(password) <= 1024,
      401,
    );
    while (attempts.length && attempts[0]! <= now() - 60) attempts.shift();
    check(!verifying && attempts.length < 8, 429);
    verifying = true;
    attempts.push(now());
    try {
      const actual = await new Promise<Buffer>((resolve, reject) =>
        scrypt(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 67108864 }, (err, key) =>
          err ? reject(err) : resolve(key),
        ),
      );
      check(timingSafeEqual(actual, expected), 401);
      attempts.length = 0;
    } finally {
      verifying = false;
    }
  };
}
