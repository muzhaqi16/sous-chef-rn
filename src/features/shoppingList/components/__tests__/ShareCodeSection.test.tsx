import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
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

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => jest.clearAllMocks());

describe('ShareCodeSection', () => {
  it('counts taps on the code while its copy still shows as one invite', async () => {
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

    await drainTimers();
    await user.press(screen.getByText('CODE1'));
    expect(copies()).toHaveLength(2);
  });

  it('tells a throttled toggle how long to wait, not that sharing failed', async () => {
    const user = userEvent.setup();
    const server = new EdgeServer().fails(ShareShoppingListDocument, [
      {
        message: 'Too many requests',
        extensions: { code: 'OPERATION_RATE_LIMITED', retryAfter: 600 },
      },
    ]);
    renderPrivate(server);

    await user.press(screen.getByText('Public sharing disabled'));

    await drainTimers();
    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      'Too many requests. Please try again in 10 minutes.',
    );
    expect(server.requestsFor(ShareShoppingListDocument)).toEqual([
      { input: { id: 'list-1', version: 4, isPublic: true } },
    ]);
  });

  it("reports a failure it has no code for in the section's own words", async () => {
    const user = userEvent.setup();
    renderPrivate(
      new EdgeServer().fails(
        ShareShoppingListDocument,
        new Error('Network request failed'),
      ),
    );

    await user.press(screen.getByText('Public sharing disabled'));

    await drainTimers();
    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to update share settings',
    );
  });

  it('says nothing when the change applies', async () => {
    const user = userEvent.setup();
    const server = new EdgeServer().answers(ShareShoppingListDocument, {
      shareShoppingList: {
        __typename: 'ShareShoppingListPayload',
        shoppingList: { id: 'list-1' },
      },
    });
    renderPrivate(server);

    await user.press(screen.getByText('Public sharing disabled'));

    await drainTimers();
    expect(server.requestsFor(ShareShoppingListDocument)).toHaveLength(1);
    expect(alertService.alert).not.toHaveBeenCalled();
  });
});
