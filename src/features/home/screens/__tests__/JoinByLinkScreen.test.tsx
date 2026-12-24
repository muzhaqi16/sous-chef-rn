import { screen, userEvent } from '@testing-library/react-native';
import { kitTestIDs } from '#components/testIDs';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { ShareLinkPreviewDocument } from '#operations/home/home.generated';
import {
  EdgeServer,
  renderScreenOnDevice,
  settled,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { JoinByLinkScreen } from '../JoinByLinkScreen';

const t = translateIn('home');

const open = (code: string, server: EdgeServer) =>
  renderScreenOnDevice(
    JoinByLinkScreen,
    { name: 'JoinByLink', params: { code } },
    {
      screens: { JoinHomeByCode: standIn, JoinByShareCode: standIn },
      link: server.link,
    },
  );

const opens = (targetType: 'HOME_JOIN' | 'LIST_JOIN') =>
  new EdgeServer().answers(ShareLinkPreviewDocument, {
    shareLinkPreview: { targetType },
  });

describe('JoinByLinkScreen', () => {
  beforeEach(() => jest.clearAllMocks());

  it("routes a home's join code to the JoinHomeByCode screen", async () => {
    const server = opens('HOME_JOIN');
    open('HOME9', server);
    expect(screen.getByLabelText(t('labels.pleaseWait'))).toBeVisible();
    await server.answered(ShareLinkPreviewDocument);

    expect(
      screen.getByText(standInText('JoinHomeByCode', { joinCode: 'HOME9' })),
    ).toBeVisible();
  });

  it("routes a list's share code to the JoinByShareCode screen", async () => {
    const server = opens('LIST_JOIN');
    open('LIST9', server);
    await server.answered(ShareLinkPreviewDocument);

    expect(
      screen.getByText(standInText('JoinByShareCode', { shareCode: 'LIST9' })),
    ).toBeVisible();
  });

  it('says joining needs an account without one, asks nothing, and keeps the link', async () => {
    const server = opens('HOME_JOIN');
    renderScreenOnDevice(
      JoinByLinkScreen,
      { name: 'JoinByLink', params: { code: 'HOME9' } },
      { seed: [aDeviceProfile()], link: server.link },
    );
    await settled();

    expect(screen.getByText(t('withoutAccount.joining'))).toBeVisible();
    expect(server.requestsFor(ShareLinkPreviewDocument)).toEqual([]);
    expect(useStore.getState().pendingDeepLinkAction).toMatchObject({
      type: 'join_link',
      code: 'HOME9',
    });
  });

  it('says the link is not found when its code names nothing', async () => {
    const server = new EdgeServer().answers(ShareLinkPreviewDocument, {
      shareLinkPreview: null,
    });
    open('BADCODE', server);
    await server.answered(ShareLinkPreviewDocument);

    expect(screen.getByText(t('joinLink.invalidTitle'))).toBeVisible();
  });

  it('offers a retry when the link cannot be read, never calling it invalid', async () => {
    const server = opens('HOME_JOIN').fails(
      ShareLinkPreviewDocument,
      new Error('network down'),
      { times: 1 },
    );
    open('HOME9', server);
    await server.answered(ShareLinkPreviewDocument);

    expect(screen.getByTestId(kitTestIDs.stateError)).toBeTruthy();
    expect(screen.queryByText(t('joinLink.invalidTitle'))).toBeNull();

    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    await server.answered(ShareLinkPreviewDocument, 2);

    expect(
      screen.getByText(standInText('JoinHomeByCode', { joinCode: 'HOME9' })),
    ).toBeVisible();
  });
});
