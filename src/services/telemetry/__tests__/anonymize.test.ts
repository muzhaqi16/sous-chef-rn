import { anonymizeLogEntry } from '../anonymize';
import type { LogEntry } from '../types';

const CUID = 'clx8k2v9q0001abcd1234efgh';
const UUID = '3f2b8c1a-9d4e-4f6a-8b7c-1d2e3f4a5b6c';

const anonymized = (entry: Partial<LogEntry>) =>
  anonymizeLogEntry({
    level: 'info',
    message: 'Event: something',
    timestamp: '2026-12-20T10:00:00.000Z',
    ...entry,
  });

describe('anonymizeLogEntry', () => {
  it('keeps what is the same for many users', () => {
    const entry: LogEntry = {
      level: 'info',
      message: 'Screen: PantryMain',
      timestamp: '2026-12-20T10:00:00.000Z',
      extra: {
        platform: 'android',
        env: 'production',
        app_version: '5.0.4',
        device_type: 'physical',
        git_sha: '257b30a54f1c',
        screen_name: 'PantryMain',
        item_count: 12,
        is_valid: true,
        tour_id: 'pantry',
        feature_id: 'pantry-add',
      },
    };

    expect(anonymizeLogEntry(entry)).toEqual(entry);
  });

  it.each([
    ['session_id', UUID],
    ['device_id', 'device_1'],
    ['id', 7],
    ['item_id', CUID],
    ['itemId', 'milk'],
    ['failed_error_ids', 'ERR_a_1,ERR_b_2'],
  ])('drops %s, at any depth', (key, value) => {
    const { extra } = anonymized({
      extra: {
        [key]: value,
        kept: 1,
        nested: { [key]: value, rows: [{ [key]: value, kept: 2 }] },
      },
    });

    expect(extra).toEqual({ kept: 1, nested: { rows: [{ kept: 2 }] } });
  });

  // The API's refusals quote the value refused.
  it.each([
    ['error_message', 'Not a quantity: "two milks"'],
    ['error_extensions', '{"code":"VALIDATION_FAILED","errorId":"ERR_a_1"}'],
    ['variables', { input: { name: 'Insulin pens' } }],
    ['imageUri', 'file:///cache/passport.jpg'],
  ])('drops %s, which may hold what a person typed or picked', (key, value) => {
    expect(
      anonymized({ extra: { error_code: 'VALIDATION_FAILED', [key]: value } })
        .extra,
    ).toEqual({ error_code: 'VALIDATION_FAILED' });
  });

  it('hides the ids inside text, and leaves the words', () => {
    const entry = anonymized({
      message: `PantryItem:${CUID} of ${UUID} not found`,
      extra: { operation: `Replay ${CUID}`, word: 'internationalizationally' },
      exception: {
        type: 'TypeError',
        message: `no row ${CUID}`,
        stacktrace: `at read (${UUID.toUpperCase()}.js:1)`,
      },
    });

    expect(entry).toMatchObject({
      message: 'PantryItem:[ID] of [ID] not found',
      extra: { operation: 'Replay [ID]', word: 'internationalizationally' },
      exception: {
        type: 'TypeError',
        message: 'no row [ID]',
        stacktrace: 'at read ([ID].js:1)',
      },
    });
  });
});
