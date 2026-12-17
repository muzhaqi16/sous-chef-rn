import { act } from '@testing-library/react-native';
import {
  DisableHomeJoinLinkDocument,
  EnableHomeJoinLinkDocument,
} from '#operations/home/home.generated';
import { alertService } from '#services/alertService';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useHomeJoinLink } from '../joinLinkWrites';

/** The join link writes of `homeId`, over a device holding `home-1`. */
const joinLinkOf = (homeId: string, server: EdgeServer) =>
  renderHookOnDevice(() => useHomeJoinLink(homeId), {
    seed: [aHome({ id: 'home-1' })],
    link: server.link,
  }).result;

beforeEach(() => {
  jest.clearAllMocks();
});

// `sync/versioned-overwrites` § An overwrite is sent with the version the device holds.
describe("a home's join link", () => {
  it('opens at the version of the home the device holds', async () => {
    const server = new EdgeServer().answers(EnableHomeJoinLinkDocument, {
      enableHomeJoinLink: { __typename: 'UpdateHomePayload' },
    });
    const result = joinLinkOf('home-1', server);

    let landed = false;
    await act(async () => {
      landed = await result.current.enableJoinLink();
    });

    expect(landed).toBe(true);
    expect(server.requestsFor(EnableHomeJoinLinkDocument)).toEqual([
      { input: { id: 'home-1', version: 1 } },
    ]);
  });

  it('closes through its own write, at the version the device holds', async () => {
    const server = new EdgeServer().answers(DisableHomeJoinLinkDocument, {
      disableHomeJoinLink: { __typename: 'UpdateHomePayload' },
    });
    const result = joinLinkOf('home-1', server);

    let landed = false;
    await act(async () => {
      landed = await result.current.disableJoinLink();
    });

    expect(landed).toBe(true);
    expect(server.requestsFor(DisableHomeJoinLinkDocument)).toEqual([
      { input: { id: 'home-1', version: 1 } },
    ]);
  });

  it('closes at the version the opening answered, before the feed brings it', async () => {
    const server = new EdgeServer()
      .answers(EnableHomeJoinLinkDocument, {
        enableHomeJoinLink: {
          __typename: 'UpdateHomePayload',
          home: { id: 'home-1', version: 2 },
        },
      })
      .answers(DisableHomeJoinLinkDocument, {
        disableHomeJoinLink: { __typename: 'UpdateHomePayload' },
      });
    const result = joinLinkOf('home-1', server);

    await act(async () => {
      await result.current.enableJoinLink();
      await result.current.disableJoinLink();
    });

    expect(server.requestsFor(DisableHomeJoinLinkDocument)).toEqual([
      { input: { id: 'home-1', version: 2 } },
    ]);
  });

  // § The record is not held.
  it('is not sent for a home the device does not hold, and says so', async () => {
    const server = new EdgeServer();
    const result = joinLinkOf('home-9', server);

    let landed = true;
    await act(async () => {
      landed = await result.current.disableJoinLink();
    });

    expect(landed).toBe(false);
    expect(server.requestsFor(DisableHomeJoinLinkDocument)).toEqual([]);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });
});
