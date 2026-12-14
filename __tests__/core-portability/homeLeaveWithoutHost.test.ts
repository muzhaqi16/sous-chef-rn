/**
 * Leaving a home, a write that moved out of a screen into the core, in node
 * with every React Native package unloadable: confirmed through the host's
 * alert presenter, it moves the selection to the home that is left.
 */
import { act } from 'react';
import { LeaveHomeDocument } from '#operations/home/home.generated';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import { useHomeMembership } from '#features/home/hooks/useHomeMembership';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { aHome } from '#/test-utils/builders/home';
import { deviceClient } from '#/test-utils/builders/deviceClient';
import { EdgeServer } from '#/test-utils/builders/edgeServer';
import { renderHookInNode } from './renderInNode';

beforeAll(() => {
  // The host's dialog: every confirmation is confirmed.
  alertService.init(({ buttons }) => {
    buttons.find(button => button.style === 'destructive')?.onPress?.();
  });
});

it('leaves a home and moves the selection on, with no device', async () => {
  const server = new EdgeServer()
    .answers(LeaveHomeDocument, {
      leaveHome: {
        __typename: 'LeaveHomePayload',
        converged: false,
        membership: { id: 'm-1' },
      },
    })
    .answers(MarkHomeAsDefaultDocument, {
      markHomeAsDefault: { __typename: 'MarkHomeAsDefaultPayload' },
    });
  const client = deviceClient({
    seed: [
      aHome({ id: 'home-2', name: 'City Flat' }),
      aHome({ id: 'home-1', name: 'Beach House' }),
    ],
    server,
  });
  const membership = await renderHookInNode(
    () => useHomeMembership('home-1'),
    client,
  );

  let left = false;
  await act(async () => {
    left = await membership.current.leaveHome('Beach House');
  });

  expect(left).toBe(true);
  expect(server.requestsFor(LeaveHomeDocument)).toEqual([
    { input: { id: 'home-1' } },
  ]);
  expect(useStore.getState().selectedHomeId).toBe('home-2');
  // In the background, the home that remains becomes the account's default.
  await act(() => server.answered(MarkHomeAsDefaultDocument));
  expect(server.requestsFor(MarkHomeAsDefaultDocument)).toEqual([
    expect.objectContaining({
      input: expect.objectContaining({ id: 'home-2' }),
    }),
  ]);
});
