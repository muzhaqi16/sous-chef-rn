import { open } from '@op-engineering/op-sqlite';
import { DeviceKeyManager } from '../deviceKey';
import { hkdfSha256 } from '../hkdf';
import { isRecoveryStorage } from '../mmkv';
import { sqliteRowDatabase } from '../rowDatabase';

const database = (firstRead: () => unknown = () => ({ rows: [] })) => ({
  executeSync: jest.fn(firstRead),
  close: jest.fn(),
  delete: jest.fn(),
});

jest.mock('@op-engineering/op-sqlite', () => ({ open: jest.fn() }));

jest.mock('../mmkv', () => ({ isRecoveryStorage: jest.fn(() => false) }));

jest.mock('../deviceKey', () => ({
  DeviceKeyManager: {
    heldKey: jest.fn(() => ({ key: 'device-key', encryptionType: 'AES-256' })),
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(open).mockImplementation(() => database() as never);
});

describe('sqliteRowDatabase', () => {
  it('opens under a raw key drawn from the device key', () => {
    const connection = sqliteRowDatabase.open('rows');

    expect(open).toHaveBeenCalledWith({
      name: 'rows.sqlite',
      encryptionKey: `x'${hkdfSha256('device-key', 'row-database')}'`,
    });
    expect(jest.mocked(open).mock.calls[0]?.[0].encryptionKey).toMatch(
      /^x'[0-9a-f]{64}'$/,
    );
    expect(connection).not.toBeNull();
  });

  it('opens nothing before device storage has read its key', () => {
    jest.mocked(DeviceKeyManager.heldKey).mockReturnValueOnce(null);

    expect(sqliteRowDatabase.open('rows')).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('opens nothing while storage is in recovery', () => {
    jest.mocked(isRecoveryStorage).mockReturnValueOnce(true);

    expect(sqliteRowDatabase.open('rows')).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('makes a file another key wrote anew', () => {
    const unreadable = database(() => {
      throw Object.assign(new Error('file is not a database'), { code: 26 });
    });
    jest.mocked(open).mockReturnValueOnce(unreadable as never);

    expect(sqliteRowDatabase.open('rows')).not.toBeNull();

    expect(unreadable.delete).toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('passes on any other failure of the first read', () => {
    const corrupt = database(() => {
      throw Object.assign(new Error('database disk image is malformed'), {
        code: 11,
      });
    });
    jest.mocked(open).mockReturnValueOnce(corrupt as never);

    expect(() => sqliteRowDatabase.open('rows')).toThrow('malformed');
    expect(corrupt.delete).not.toHaveBeenCalled();
  });

  it('deletes a file with no key', () => {
    sqliteRowDatabase.remove('rows');

    expect(open).toHaveBeenCalledWith({ name: 'rows.sqlite' });
    const [opened] = jest.mocked(open).mock.results;
    expect(
      (opened?.value as ReturnType<typeof database> | undefined)?.delete,
    ).toHaveBeenCalled();
  });
});
