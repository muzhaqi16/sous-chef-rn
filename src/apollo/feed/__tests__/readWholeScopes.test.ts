import { SyncPageStatus } from '#graphql/generated/schemaTypes';
import {
  readWholeScopes,
  STOPPED_TO_WAIT,
  type SnapshotsPage,
} from '../readWholeScopes';

/** Page 1 finishes `list-a` and starts `list-b`, which page 2 would finish. */
const FIRST_PAGE: SnapshotsPage<string> = {
  endCursor: 'page-2',
  hasMore: true,
  scopes: [
    {
      id: 'list-a',
      status: SyncPageStatus.Current,
      cursor: 'list-a-at',
      hasMore: false,
      rows: ['a-1'],
    },
    {
      id: 'list-b',
      status: SyncPageStatus.Current,
      cursor: null,
      hasMore: true,
      rows: ['b-1'],
    },
  ],
};

const LIST_A = {
  id: 'list-a',
  status: SyncPageStatus.Current,
  cursor: 'list-a-at',
  rows: ['a-1'],
};

describe('a full read that stops after its first page', () => {
  it('gives the scope page 1 finished, with the error page 2 met', async () => {
    const refused = new Error('Refused');

    const answer = await readWholeScopes<string>(after =>
      Promise.resolve(after ? { error: refused } : { data: FIRST_PAGE }),
    );

    expect(answer).toEqual({ data: [LIST_A], error: refused });
  });

  it('asks before each page, and stops to wait when it may not ask', async () => {
    let asked = 0;
    const readPage = jest.fn((after: string | null) =>
      Promise.resolve(
        after ? { error: new Error('Unasked') } : { data: FIRST_PAGE },
      ),
    );

    const answer = await readWholeScopes<string>(readPage, () => {
      asked += 1;
      return asked === 1;
    });

    expect(readPage).toHaveBeenCalledTimes(1);
    expect(answer).toEqual({ data: [LIST_A], error: STOPPED_TO_WAIT });
  });
});
