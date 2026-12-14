import { createMMKV, existsMMKV } from 'react-native-mmkv';
import { purgeRecoveryStorage } from '../mmkv';

jest.mock('#native/storage/deviceKey', () => ({
  DeviceKeyManager: {
    getDeviceEncryptionKey: jest.fn(async () => ({
      key: 'test-encryption-key',
      encryptionType: 'AES-256',
    })),
  },
}));

/**
 * The ids this app has shipped for what is on disk. MMKV opens a file by its id
 * and the root store reads its blob under the same string, so an update that
 * names either differently strands every installed user's data: signed in,
 * preferences and the offline queue are gone at the next launch. A change here
 * is a migration, not an edit. The keychain's are `keychainUpgrade.test.ts`.
 */
describe('storage identifiers', () => {
  it('opens the encrypted file the shipped build wrote, with the key and its cipher', async () => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    let mmkv!: typeof import('../mmkv');
    jest.isolateModules(() => {
      mmkv = jest.requireActual<typeof import('../mmkv')>('../mmkv');
    });
    process.env.NODE_ENV = env;
    jest.mocked(createMMKV).mockClear();

    await mmkv.initializeSecureStorage();

    expect(createMMKV).toHaveBeenCalledWith({
      id: 'sous-chef-storage',
      encryptionKey: 'test-encryption-key',
      encryptionType: 'AES-256',
    });
  });

  it('erases the plaintext file a quarantined launch of the shipped build left', () => {
    const clearAll = jest.fn();
    jest
      .mocked(existsMMKV)
      .mockImplementationOnce(id => id === 'sous-chef-storage-recovery');
    (createMMKV as jest.Mock).mockImplementationOnce(() => ({
      getAllKeys: () => ['sous-chef-storage'],
      clearAll,
    }));

    purgeRecoveryStorage();

    expect(clearAll).toHaveBeenCalledTimes(1);
  });
});
