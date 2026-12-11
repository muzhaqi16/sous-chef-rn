import { act } from '@testing-library/react-native';
import { UpdateMembershipDocument } from '#operations/home/home.generated';
import type { MockDataFor } from '#/test-utils/apolloMockProvider';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useUpdateMembership } from '../membershipWrites';

const SAM = 'member-home-1-user-2';

const answered = (
  version: number,
): MockDataFor<typeof UpdateMembershipDocument> => ({
  updateMembership: {
    __typename: 'UpdateMembershipPayload',
    membership: { __typename: 'Membership', id: SAM, version },
  },
});

const renderWrite = (server: EdgeServer) =>
  renderHookOnDevice(() => useUpdateMembership(), {
    seed: [
      aHome({ id: 'home-1', members: [{ userId: 'user-2', name: 'Sam' }] }),
    ],
    link: server.link,
  });

describe("a member's role and rights", () => {
  it('are sent at the version the device holds', async () => {
    const server = new EdgeServer().answers(
      UpdateMembershipDocument,
      answered(2),
    );
    const { result } = renderWrite(server);

    let landed = false;
    await act(async () => {
      landed = await result.current.updateMembership(SAM, { role: 'ADMIN' });
    });

    expect(landed).toBe(true);
    expect(server.requestsFor(UpdateMembershipDocument)).toEqual([
      { input: { id: SAM, role: 'ADMIN', version: 1 } },
    ]);
  });

  it('are sent at the version the last answer carried, before the feed brings it', async () => {
    const server = new EdgeServer().answers(
      UpdateMembershipDocument,
      answered(2),
    );
    const { result } = renderWrite(server);

    await act(async () => {
      await result.current.updateMembership(SAM, { canAddItems: false });
      await result.current.updateMembership(SAM, { canEditPantry: false });
    });

    expect(server.requestsFor(UpdateMembershipDocument)).toEqual([
      { input: { id: SAM, canAddItems: false, version: 1 } },
      { input: { id: SAM, canEditPantry: false, version: 2 } },
    ]);
  });

  it('are not sent for a member the device does not hold', async () => {
    const server = new EdgeServer();
    const { result } = renderWrite(server);

    let landed = true;
    await act(async () => {
      landed = await result.current.updateMembership('member-9', {
        role: 'GUEST',
      });
    });

    expect(landed).toBe(false);
    expect(server.requestsFor(UpdateMembershipDocument)).toEqual([]);
  });
});
