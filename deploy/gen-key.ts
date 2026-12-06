import { generateKeyPairSync, randomBytes } from 'node:crypto';

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = { ...privateKey.export({ format: 'jwk' }), kid: 'key1', alg: 'ES256' };

console.log(`COOKIE_SECRET=${randomBytes(32).toString('hex')}`);
console.log(`PRIVATE_KEY_JWK='${JSON.stringify(jwk)}'`);
