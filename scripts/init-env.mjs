import { randomBytes, generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = join(root, '.env');
const secrets = join(root, '.secrets');

if (!existsSync(envPath)) {
  const example = readFileSync(join(root, '.env.example'), 'utf8');
  const password = randomBytes(18).toString('base64url');
  const jwt = randomBytes(32).toString('base64url');
  const subscription = randomBytes(24).toString('base64url');
  const admin = randomBytes(18).toString('base64url');
  const filled = example
    .replace(/^PGPASSWORD=$/m, `PGPASSWORD=${password}`)
    .replace(/^POSTGRES_PASSWORD=$/m, `POSTGRES_PASSWORD=${password}`)
    .replace(/^JWT_SECRET=$/m, `JWT_SECRET=${jwt}`)
    .replace(/^ADMIN_PASSWORD=$/m, `ADMIN_PASSWORD=${admin}`)
    .replace(/^SUBSCRIPTION_SHARED_SECRET=$/m, `SUBSCRIPTION_SHARED_SECRET=${subscription}`)
    .replace(/^EPIC_PRIVATE_KEY_PATH=$/m, 'EPIC_PRIVATE_KEY_PATH=.secrets/epic-private.pem')
    .replace(/^EPIC_PUBLIC_KEY_PATH=$/m, 'EPIC_PUBLIC_KEY_PATH=.secrets/epic-public.pem')
    .replace(/^EPIC_CLIENT_ID=$/m, 'EPIC_CLIENT_ID=local-mock-client')
    .replace(/^EPIC_BASE_URL=$/m, 'EPIC_BASE_URL=http://127.0.0.1:4100/api/FHIR/R4')
    .replace(/^EPIC_TOKEN_URL=$/m, 'EPIC_TOKEN_URL=http://127.0.0.1:4100/oauth2/token');
  writeFileSync(envPath, filled, { mode: 0o600 });
  console.log('Wrote .env with generated local secrets');
} else {
  console.log('.env already exists');
}

mkdirSync(secrets, { recursive: true });
const privatePath = join(secrets, 'epic-private.pem');
const publicPath = join(secrets, 'epic-public.pem');
if (!existsSync(privatePath) || !existsSync(publicPath)) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  writeFileSync(privatePath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  writeFileSync(publicPath, publicKey.export({ type: 'spki', format: 'pem' }), { mode: 0o644 });
  console.log('Wrote .secrets/epic-private.pem and .secrets/epic-public.pem');
}
