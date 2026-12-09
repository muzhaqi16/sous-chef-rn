'use no memo';

import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { kitTestIDs } from '#components/testIDs';
import { t } from '#i18n';
import { ResolveShareLinkDocument } from '#operations/home/home.generated';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { JoinByLinkScreen } from '../JoinByLinkScreen';

const mockDispatch = jest.fn();
const mockGoBack = jest.fn();
const mockReplace = jest.fn((name: string, params: unknown) => ({
  type: 'REPLACE',
  payload: { name, params },
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: jest.fn(() => ({
    dispatch: mockDispatch,
    goBack: mockGoBack,
  })),
  StackActions: {
    replace: (name: string, params: unknown) => mockReplace(name, params),
  },
}));

jest.mock('#components/organisms/Header', () => ({ Header: () => null }));

const open = (code: string, server: EdgeServer) =>
  renderOnDevice(<JoinByLinkScreen route={{ params: { code } }} />, {
    link: server.link,
  });

const opens = (targetType: 'HOME_JOIN' | 'LIST_JOIN') =>
  new EdgeServer().answers(ResolveShareLinkDocument, {
    resolveShareLink: { targetType },
  });

describe('JoinByLinkScreen', () => {
  beforeEach(() => jest.clearAllMocks());

  it("routes a home's join code to the JoinHomeByCode screen", async () => {
    const server = opens('HOME_JOIN');
    open('HOME9', server);
    await server.answered(ResolveShareLinkDocument);

    expect(mockReplace).toHaveBeenCalledWith('JoinHomeByCode', {
      joinCode: 'HOME9',
    });
    expect(mockDispatch).toHaveBeenCalled();
  });

  it("routes a list's share code to the JoinByShareCode screen", async () => {
    const server = opens('LIST_JOIN');
    open('LIST9', server);
    await server.answered(ResolveShareLinkDocument);

    expect(mockReplace).toHaveBeenCalledWith('JoinByShareCode', {
      shareCode: 'LIST9',
    });
  });

  it('says the link is not found when its code names nothing', async () => {
    const server = new EdgeServer().answers(ResolveShareLinkDocument, {
      resolveShareLink: null,
    });
    open('BADCODE', server);
    await server.answered(ResolveShareLinkDocument);

    expect(screen.getByText(t('joinLink.invalidTitle'))).toBeTruthy();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('offers a retry when the link cannot be read, never calling it invalid', async () => {
    const server = opens('HOME_JOIN').fails(
      ResolveShareLinkDocument,
      new Error('network down'),
      { times: 1 },
    );
    open('HOME9', server);
    await server.answered(ResolveShareLinkDocument);

    expect(screen.getByTestId(kitTestIDs.stateError)).toBeTruthy();
    expect(screen.queryByText(t('joinLink.invalidTitle'))).toBeNull();

    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    await server.answered(ResolveShareLinkDocument, 2);

    expect(mockReplace).toHaveBeenCalledWith('JoinHomeByCode', {
      joinCode: 'HOME9',
    });
  });
});
