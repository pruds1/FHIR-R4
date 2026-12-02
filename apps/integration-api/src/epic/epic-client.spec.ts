import { generateKeyPairSync } from 'crypto';
import { EpicSmartBackendClient } from './epic-client';
import { startEpicMock } from '../../../epic-mock/src/server';

describe('Epic SMART Backend Services client', () => {
  it('obtains an RS384 client-assertion token and pages observations', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const mock = await startEpicMock({ publicKey });
    const client = new EpicSmartBackendClient({
      baseUrl: mock.fhirBase,
      tokenUrl: mock.tokenUrl,
      clientId: 'local-epic-client',
      privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      scopes: 'system/Patient.read system/Observation.read',
      timeoutMs: 5000,
    });
    try {
      const status = await client.status();
      expect(status.authenticated).toBe(true);
      const patient = await client.getPatient('e1001') as { id: string; name: Array<{ family: string }> };
      expect(patient.id).toBe('e1001');
      expect(patient.name[0]?.family).toBe('SAMPLE');
      const pages = await client.searchObservations('e1001');
      expect(pages).toHaveLength(2);
      const again = await client.getPatient('e1001');
      expect((again as { id: string }).id).toBe('e1001');
    } finally {
      await mock.close();
    }
  });

  it('reports that a client without configuration cannot authenticate', async () => {
    const client = new EpicSmartBackendClient({
      baseUrl: '',
      tokenUrl: '',
      clientId: '',
      privateKeyPem: '',
      scopes: '',
      timeoutMs: 1000,
    });
    await expect(client.status()).resolves.toEqual({ configured: false, authenticated: false });
  });
});
