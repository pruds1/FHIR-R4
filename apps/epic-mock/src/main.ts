import { readFileSync } from 'fs';
import { startEpicMock } from './server';

const publicKeyPath = process.env.EPIC_PUBLIC_KEY_PATH;
if (!publicKeyPath) {
  console.error('EPIC_PUBLIC_KEY_PATH is required');
  process.exit(1);
}

const port = Number(process.env.PORT || 4100);
startEpicMock({
  publicKey: readFileSync(publicKeyPath, 'utf8'),
  port,
  host: process.env.HOST || '0.0.0.0',
})
  .then((handle) => {
    console.log(JSON.stringify({ fhirBase: handle.fhirBase, tokenUrl: handle.tokenUrl, port: handle.port }));
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Epic mock failed to start');
    process.exit(1);
  });
