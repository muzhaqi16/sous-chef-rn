import { open } from '@op-engineering/op-sqlite';
import { DeviceKeyManager } from '../deviceKey';
import { hkdfSha256 } from '../hkdf';
import { createSqliteRowDatabase } from '../rowDatabase';

const sqliteRowDatabase = createSqliteRowDatabase(() => false);

const database = (firstRead: () => unknown = () => ({ rows: [] })) => ({
  executeSync: jest.fn(firstRead),
  close: jest.fn(),
  delete: jest.fn(),
});

const failing = (code: number) =>
  database(() => {
    throw Object.assign(new Error(`sqlite error ${code}`), { code });
  });

jest.mock('@op-engineering/op-sqlite', () => ({ open: jest.fn() }));

jest.mock('../deviceKey', () => ({
  DeviceKeyManager: {
    heldKey: jest.fn(() => ({ key: 'device-key', encryptionType: 'AES-256' })),
  },
}));

const MEMORY = { name: 'rows', location: ':memory:' };

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(open).mockImplementation(() => database() as never);
});

describe('sqliteRowDatabase', () => {
  it('opens its file under a raw key drawn from the device key', () => {
    const { opening } = sqliteRowDatabase.open('rows');

    expect(opening).toBe('opened');
    expect(open).toHaveBeenCalledWith({
      name: 'rows.sqlite',
      encryptionKey: `x'${hkdfSha256('device-key', 'row-database')}'`,
    });
    expect(jest.mocked(open).mock.calls[0]?.[0].encryptionKey).toMatch(
      /^x'[0-9a-f]{64}'$/,
    );
  });

  it.each([
    ['another key wrote it', 26],
    ['it is damaged', 11],
  ])('makes its file anew when %s', (_, code) => {
    const unreadable = failing(code);
    jest.mocked(open).mockReturnValueOnce(unreadable as never);

    const { opening } = sqliteRowDatabase.open('rows');

    expect(opening).toBe('remade');
    expect(unreadable.delete).toHaveBeenCalled();
    expect(open).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'rows.sqlite' }),
    );
  });

  it('holds the database in memory while storage is in recovery', () => {
    const { opening } = createSqliteRowDatabase(() => true).open('rows');

    expect(opening).toBe('memory');
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(MEMORY);
  });

  it('holds the database in memory before storage has read its key', () => {
    jest.mocked(DeviceKeyManager.heldKey).mockReturnValueOnce(null);

    expect(sqliteRowDatabase.open('rows').opening).toBe('memory');
    expect(open).toHaveBeenCalledWith(MEMORY);
  });

  it('holds the database in memory, deleting nothing, when its file cannot be used', () => {
    const busy = failing(10); // SQLITE_IOERR
    jest.mocked(open).mockReturnValueOnce(busy as never);

    const { opening } = sqliteRowDatabase.open('rows');

    expect(opening).toBe('memory');
    expect(busy.delete).not.toHaveBeenCalled();
    expect(open).toHaveBeenLastCalledWith(MEMORY);
  });

  it.each([
    ['its file is damaged', sqliteRowDatabase, failing(11)],
    ['another key wrote its file', sqliteRowDatabase, failing(26)],
    ['its file cannot be used', sqliteRowDatabase, failing(10)],
    ['storage is in recovery', createSqliteRowDatabase(() => true), database()],
  ])(
    'opens nothing in place of the only copy when %s, and leaves the file',
    (_, host, file) => {
      jest.mocked(open).mockReturnValueOnce(file as never);

      expect(() => host.open('rows', { onlyCopy: true })).toThrow();

      expect(file.delete).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalledWith(MEMORY);
    },
  );

  it('deletes a file with no key', () => {
    sqliteRowDatabase.remove('rows');

    expect(open).toHaveBeenCalledWith({ name: 'rows.sqlite' });
    const [opened] = jest.mocked(open).mock.results;
    expect(
      (opened?.value as ReturnType<typeof database> | undefined)?.delete,
    ).toHaveBeenCalled();
  });
});
