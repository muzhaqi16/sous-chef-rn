import { act } from '@testing-library/react-native';
import { useHeldHome } from '#entities/home/homeData';
import { UpdateHomeDocument } from '#operations/home/home.generated';
import { alertService } from '#services/alertService';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useUpdateHome } from '../homeWrites';

const FALLBACK = 'Failed to update home';

const renderWrite = (server: EdgeServer) =>
  renderHookOnDevice(
    () => ({ ...useUpdateHome(), home: useHeldHome('home-1') }),
    { seed: [aHome({ id: 'home-1', name: 'Old Name' })], link: server.link },
  );

beforeEach(() => {
  jest.clearAllMocks();
});

describe("a home's settings", () => {
  it('show on its row before the server answers, sent at the version the device holds', async () => {
    const server = new EdgeServer()
      .answers(UpdateHomeDocument, {
        updateHome: { __typename: 'UpdateHomePayload' },
      })
      .holds(UpdateHomeDocument);
    const { result } = renderWrite(server);

    let sent: Promise<unknown> = Promise.resolve();
    await act(async () => {
      sent = result.current.updateHome(
        'home-1',
        { name: 'New Name' },
        FALLBACK,
      );
    });

    expect(result.current.home?.name).toBe('New Name');
    expect(server.requestsFor(UpdateHomeDocument)).toEqual([
      { input: { id: 'home-1', name: 'New Name', version: 1 } },
    ]);

    await server.release(UpdateHomeDocument);
    await act(() => sent);
  });

  it('close the join code through the same write', async () => {
    const server = new EdgeServer().answers(UpdateHomeDocument, {
      updateHome: { __typename: 'UpdateHomePayload' },
    });
    const { result } = renderWrite(server);

    await act(async () => {
      await result.current.updateHome(
        'home-1',
        { allowJoinCode: false },
        FALLBACK,
      );
    });

    expect(server.requestsFor(UpdateHomeDocument)).toEqual([
      { input: { id: 'home-1', allowJoinCode: false, version: 1 } },
    ]);
  });

  it('go back when the server refuses them, said once in the app’s words', async () => {
    const server = new EdgeServer().answers(UpdateHomeDocument, {
      updateHome: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        message: 'bad',
        issues: [{ path: 'name' }],
      },
    });
    const { result } = renderWrite(server);

    let failure: unknown;
    await act(async () => {
      failure = await result.current.updateHome(
        'home-1',
        { name: 'New Name' },
        FALLBACK,
      );
    });

    expect(failure).toBeDefined();
    expect(result.current.home?.name).toBe('Old Name');
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.anything(),
      'bad',
    );
  });

  it('are not sent for a home the device does not hold', async () => {
    const server = new EdgeServer();
    const { result } = renderWrite(server);

    let failure: unknown;
    await act(async () => {
      failure = await result.current.updateHome(
        'home-9',
        { name: 'New Name' },
        FALLBACK,
      );
    });

    expect(failure).toBeDefined();
    expect(server.requestsFor(UpdateHomeDocument)).toEqual([]);
  });
});
