import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { ShareShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { alertService } from '#services/alertService';
import { Telemetry } from '#services/telemetry';
import { ShareCodeSection } from '../ShareCodeSection';

/** The section over a private list held at version 4, sharing through `server`. */
const renderPrivate = (server: EdgeServer) =>
  renderOnDevice(
    <ShareCodeSection listId="list-1" isPublic={false} shareCode={null} />,
    { link: server.link, seed: [aShoppingList({ id: 'list-1', version: 4 })] },
  );

const shareSwitch = () =>
  screen.getByRole('switch', { name: /^Public sharing/ });

/** Turns public sharing on, and waits for the server's answer to land. */
const sharePublicly = async (server: EdgeServer) => {
  await userEvent.setup().press(shareSwitch());
  await server.answered(ShareShoppingListDocument);
  await act(async () => undefined);
};

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => jest.clearAllMocks());

describe('ShareCodeSection', () => {
  it.each([true, false])(
    'is one switch, checked when the list is public: %s',
    isPublic => {
      renderOnDevice(
        <ShareCodeSection
          listId="list-1"
          isPublic={isPublic}
          shareCode={null}
        />,
      );

      expect(shareSwitch()).toHaveProp(
        'accessibilityState',
        expect.objectContaining({ checked: isPublic }),
      );
    },
  );

  it('counts taps on the code while its copy still shows as one invite', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup();
    renderOnDevice(
      <ShareCodeSection listId="list-1" isPublic shareCode="CODE1" />,
    );
    const copies = () =>
      jest
        .mocked(Telemetry.trackEvent)
        .mock.calls.filter(([event]) => event === 'list_invite_shared');

    await user.press(screen.getByText('CODE1'));
    await user.press(screen.getByText('CODE1'));
    expect(copies()).toEqual([['list_invite_shared', { method: 'code' }]]);

    // The copy shows for 2 s (`ShareCodeSection`'s `copied` timer).
    await act(() => jest.advanceTimersByTimeAsync(2000));
    await user.press(screen.getByText('CODE1'));
    expect(copies()).toHaveLength(2);
  });

  it('tells a throttled toggle how long to wait, not that sharing failed', async () => {
    const server = new EdgeServer().fails(
      ShareShoppingListDocument,
      aRefusal('OPERATION_RATE_LIMITED', { retryAfter: 600 }),
    );
    renderPrivate(server);

    await sharePublicly(server);

    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      'Too many requests. Please try again in 10 minutes.',
    );
    expect(server.requestsFor(ShareShoppingListDocument)).toEqual([
      { input: { id: 'list-1', version: 4, isPublic: true } },
    ]);
  });

  it("reports a failure it has no code for in the section's own words", async () => {
    const server = new EdgeServer().fails(
      ShareShoppingListDocument,
      new Error('Network request failed'),
    );
    renderPrivate(server);

    await sharePublicly(server);

    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to update share settings',
    );
  });

  it('says nothing when the change applies', async () => {
    const server = new EdgeServer().answers(ShareShoppingListDocument, {
      shareShoppingList: {
        __typename: 'ShareShoppingListPayload',
        shoppingList: { id: 'list-1' },
      },
    });
    renderPrivate(server);

    await sharePublicly(server);

    expect(server.requestsFor(ShareShoppingListDocument)).toHaveLength(1);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('sends the next change at the version the last one answered, before the feed brings it', async () => {
    const server = new EdgeServer().answers(ShareShoppingListDocument, {
      shareShoppingList: {
        __typename: 'ShareShoppingListPayload',
        shoppingList: { id: 'list-1', version: 5 },
      },
    });
    renderPrivate(server);

    await sharePublicly(server);
    await sharePublicly(server);

    expect(server.requestsFor(ShareShoppingListDocument)).toEqual([
      { input: { id: 'list-1', version: 4, isPublic: true } },
      { input: { id: 'list-1', version: 5, isPublic: true } },
    ]);
  });
});
