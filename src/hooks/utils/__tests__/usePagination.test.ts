import { act } from '@testing-library/react-native';
import { gql, type TypedDocumentNode } from '@apollo/client';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { Telemetry } from '#services/telemetry';
import { useStore } from '#store';
import { usePagination, type PaginationConfig } from '../usePagination';

/** A page as the list asks for it; its variables are what the hook sends. */
const PAGE: TypedDocumentNode<
  { me: { __typename: 'User'; id: string } | null },
  Record<string, unknown>
> = gql`
  query Page($cursor: String, $itemsCursor: String, $id: ID) {
    me {
      id
    }
  }
`;

const OBSERVABLE = { query: PAGE, variables: {} };

/** The API, answering every page; a test refuses or holds what it names. */
const answering = () =>
  new EdgeServer().answers(PAGE, { me: { __typename: 'User', id: 'me' } });

const LIST = {
  pageInfo: { hasNextPage: true, endCursor: 'abc' },
  loading: false,
  itemCount: 10,
  observable: OBSERVABLE,
} satisfies PaginationConfig;

function renderPagination<TProps>(
  config: (props: TProps) => PaginationConfig,
  {
    server = answering(),
    initialProps,
  }: { server?: EdgeServer; initialProps?: TProps } = {},
) {
  let props = initialProps as TProps;
  const view = renderHookOnDevice(() => usePagination(config(props)), {
    link: server.link,
  });
  const rerender = (next: TProps) => {
    props = next;
    view.rerender({});
  };
  return { ...view, rerender, sent: () => server.requestsFor(PAGE) };
}

/** Lets a request the last change started reach the network, if one did. */
const settle = () => act(() => Promise.resolve());

/** Jest draws no frames: each frame runs as soon as it is asked for. */
const framesRunAtOnce = () =>
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(run => {
    run(0);
    return 1;
  });

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ isOnline: true, apiReachable: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('offline', () => {
  const goOffline = () => {
    useStore.setState({ isOnline: false, apiReachable: null });
  };
  const comeBack = () => {
    act(() => {
      useStore.setState({ isOnline: true, apiReachable: true });
    });
  };

  it('asks for no page, and reports no failure', async () => {
    goOffline();
    const { result, sent } = renderPagination(() => LIST);

    await act(() => result.current.loadMore());

    expect(sent()).toHaveLength(0);
    expect(result.current.loadMoreError).toBe(false);
    expect(result.current.isLoadingMore).toBe(false);
    expect(result.current.hasMore).toBe(true);
  });

  it('loads the page it held back once the server can answer', async () => {
    goOffline();
    const server = answering();
    const { result, sent } = renderPagination(() => LIST, { server });
    await act(() => result.current.loadMore());

    comeBack();
    await server.receives(PAGE);

    expect(sent()).toEqual([{ cursor: 'abc' }]);
  });

  it('waits for a read running at reconnect before asking', async () => {
    goOffline();
    const server = answering();
    const { result, rerender, sent } = renderPagination(
      ({ loading }: { loading: boolean }) => ({ ...LIST, loading }),
      { server, initialProps: { loading: false } },
    );
    await act(() => result.current.loadMore());

    rerender({ loading: true });
    comeBack();
    await settle();
    expect(sent()).toHaveLength(0);

    rerender({ loading: false });
    await server.receives(PAGE);
    expect(sent()).toHaveLength(1);
  });

  it('asks for nothing at reconnect when no page was held back', async () => {
    goOffline();
    const { sent } = renderPagination(() => LIST);

    comeBack();
    await settle();

    expect(sent()).toHaveLength(0);
  });

  it('reads a connection lost mid-page as offline, not as a failure', async () => {
    const server = answering()
      .holds(PAGE, { times: 1 })
      .fails(PAGE, new Error('Network request failed'), { times: 1 });
    const { result, sent } = renderPagination(() => LIST, { server });

    let loading!: Promise<void>;
    act(() => {
      loading = result.current.loadMore();
    });
    await server.receives(PAGE);
    goOffline();
    await server.release(PAGE);
    await act(() => loading);

    expect(Telemetry.trackError).not.toHaveBeenCalled();
    expect(Telemetry.warn).not.toHaveBeenCalled();
    expect(result.current.loadMoreError).toBe(false);

    comeBack();
    await server.receives(PAGE, 2);
    expect(sent()).toHaveLength(2);
  });

  it.each([
    ['fails', () => answering().fails(PAGE, new Error('boom'))],
    [
      'comes beside a failure',
      () =>
        new EdgeServer().answers(
          PAGE,
          { me: { __typename: 'User', id: 'me' } },
          { errors: [aRefusal(TopLevelErrorCode.InternalServerError)] },
        ),
    ],
  ])('still reports a page that %s online', async (_, failing) => {
    const { result } = renderPagination(() => LIST, { server: failing() });

    await act(() => result.current.loadMore());

    expect(Telemetry.trackError).toHaveBeenCalledTimes(1);
    expect(result.current.loadMoreError).toBe(true);
  });
});

it.each([true, false])(
  'hasMore follows pageInfo.hasNextPage %s',
  hasNextPage => {
    const { result } = renderPagination(() => ({
      ...LIST,
      pageInfo: { hasNextPage, endCursor: 'abc' },
    }));

    expect(result.current.hasMore).toBe(hasNextPage);
  },
);

it('asks for the page with the cursor and the extra variables', async () => {
  const { result, sent } = renderPagination(() => ({
    ...LIST,
    pageInfo: { hasNextPage: true, endCursor: 'cursor-abc' },
    fetchMoreVariables: { id: 'list-1' },
  }));

  await act(() => result.current.loadMore());

  expect(sent()).toEqual([{ id: 'list-1', cursor: 'cursor-abc' }]);
});

it('sends the cursor under the name the connection gives it', async () => {
  const { result, sent } = renderPagination(() => ({
    ...LIST,
    pageInfo: { hasNextPage: true, endCursor: 'cursor-xyz' },
    cursorVariableName: 'itemsCursor',
  }));

  await act(() => result.current.loadMore());

  expect(sent()).toEqual([{ itemsCursor: 'cursor-xyz' }]);
});

it('restarts when the server refuses a cursor the connection names its own way', async () => {
  // The pantry is the one caller that supplies `restart`, and its cursor
  // argument is `itemsCursor` — so a recogniser keyed on `after`/`cursor`
  // leaves exactly that list stranded at the page it stopped on.
  const server = answering().fails(PAGE, aRefusal('VALIDATION_FAILED'));
  const restart = jest.fn().mockResolvedValue({});
  const { result } = renderPagination(
    () => ({
      ...LIST,
      pageInfo: { hasNextPage: true, endCursor: 'stale-cursor' },
      cursorVariableName: 'itemsCursor',
      restart,
    }),
    { server },
  );

  await act(() => result.current.loadMore());

  expect(restart).toHaveBeenCalledTimes(1);
  expect(result.current.loadMoreError).toBe(false);
});

it.each([
  {
    without: 'a next page',
    hasNextPage: false,
    endCursor: 'cursor-abc',
    loading: false,
  },
  {
    without: 'the list settled',
    hasNextPage: true,
    endCursor: 'cursor-abc',
    loading: true,
  },
  { without: 'a cursor', hasNextPage: true, endCursor: null, loading: false },
])(
  'asks for nothing without $without',
  async ({ hasNextPage, endCursor, loading }) => {
    const { result, sent } = renderPagination(() => ({
      ...LIST,
      pageInfo: { hasNextPage, endCursor },
      loading,
    }));

    await act(() => result.current.loadMore());

    expect(sent()).toHaveLength(0);
  },
);

it.each([5, 0])(
  'is not loading more during the first read, with %i rows held',
  itemCount => {
    const { result } = renderPagination(() => ({
      ...LIST,
      loading: true,
      itemCount,
    }));

    expect(result.current.isLoadingMore).toBe(false);
  },
);

it('is loading more while a page is out, and not after', async () => {
  const server = answering().holds(PAGE);
  const { result } = renderPagination(() => LIST, { server });
  expect(result.current.isLoadingMore).toBe(false);

  let loading!: Promise<void>;
  act(() => {
    loading = result.current.loadMore();
  });
  expect(result.current.isLoadingMore).toBe(true);

  await server.release(PAGE);
  await act(() => loading);
  expect(result.current.isLoadingMore).toBe(false);
});

it('clears a failure as soon as the next try starts', async () => {
  framesRunAtOnce();
  const server = answering().fails(PAGE, new Error('boom'), { times: 1 });
  const { result } = renderPagination(() => LIST, { server });
  await act(() => result.current.loadMore());
  expect(result.current.loadMoreError).toBe(true);

  server.holds(PAGE);
  let loading!: Promise<void>;
  act(() => {
    loading = result.current.loadMore();
  });
  expect(result.current.loadMoreError).toBe(false);

  await server.release(PAGE);
  await act(() => loading);
  expect(result.current.loadMoreError).toBe(false);
});

it('opens for the next page after one that settles in a single render', async () => {
  framesRunAtOnce();
  const { result, sent } = renderPagination(() => LIST, {
    server: answering().fails(PAGE, new Error('network unavailable'), {
      times: 1,
    }),
  });

  await act(() => result.current.loadMore());
  await act(() => result.current.loadMore());

  expect(sent()).toHaveLength(2);
});

it('asks for nothing more while a page is out', async () => {
  const server = answering().holds(PAGE);
  const { result, sent } = renderPagination(() => LIST, { server });

  let loading!: Promise<void>;
  act(() => {
    loading = result.current.loadMore();
  });
  await act(() => result.current.loadMore());
  expect(sent()).toHaveLength(1);

  await server.release(PAGE);
  await act(() => loading);
});

it('reads the new pageInfo before asking again, not the closure it started with', async () => {
  // The page lands and Apollo publishes the last page: a stale onEndReached
  // with the old cursor must not ask again.
  const server = answering().holds(PAGE);
  const { result, rerender, sent } = renderPagination(
    (props: { hasMore: boolean; endCursor: string }) => ({
      ...LIST,
      pageInfo: { hasNextPage: props.hasMore, endCursor: props.endCursor },
    }),
    { server, initialProps: { hasMore: true, endCursor: 'cursor-60' } },
  );

  let loading!: Promise<void>;
  act(() => {
    loading = result.current.loadMore();
  });
  await server.release(PAGE);
  await act(() => loading);
  rerender({ hasMore: false, endCursor: 'cursor-79' });
  await act(() => result.current.loadMore());

  expect(sent()).toHaveLength(1);
});

it('sends one page for two calls made before a render', async () => {
  const server = answering().holds(PAGE);
  const { result, sent } = renderPagination(() => LIST, { server });

  let first!: Promise<void>;
  let second!: Promise<void>;
  act(() => {
    first = result.current.loadMore();
    second = result.current.loadMore();
  });
  expect(sent()).toHaveLength(1);

  await server.release(PAGE);
  await act(async () => {
    await first;
    await second;
  });
});

it('a page settling does not re-open for the next page until a frame later', async () => {
  // The append and `setIsFetchingMore(false)` batch into one commit, and
  // `endCursor` has already advanced by then. Releasing the guard inside that
  // commit let a fling's next onEndReached start page N+1 while page N was
  // still mounting, so two pages landed together.
  const raf = jest
    .spyOn(globalThis, 'requestAnimationFrame')
    .mockImplementation(() => 1);
  const { result, rerender, sent } = renderPagination(
    (props: { endCursor: string }) => ({
      ...LIST,
      pageInfo: { hasNextPage: true, endCursor: props.endCursor },
      itemCount: 25,
    }),
    { initialProps: { endCursor: 'cursor-25' } },
  );

  await act(() => result.current.loadMore());
  rerender({ endCursor: 'cursor-50' });
  await act(() => result.current.loadMore());
  expect(sent()).toHaveLength(1);

  const release = raf.mock.calls.at(-1)?.[0];
  act(() => release?.(0));
  await act(() => result.current.loadMore());

  expect(sent()).toEqual([{ cursor: 'cursor-25' }, { cursor: 'cursor-50' }]);
});
