import { toastService } from '#services/toastService';
import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { ReportType } from '#graphql/generated/schemaTypes';
import type { ReportReason } from '#features/profile/domain/report';
import { t } from '#i18n';
import { profileTestIDs } from '#features/profile/testIDs';
import { CreateUserReportDocument } from '#features/profile/hooks/useReportContent.generated';
import { ReportContentSheet, type ReportTarget } from '../ReportContentSheet';

const mockToastSuccess = jest.mocked(toastService.success);
const mockToastInfo = jest.mocked(toastService.info);

const TARGET: ReportTarget = {
  reportedUserId: 'user-2',
  contentType: 'RECIPE_REVIEW',
  contentId: 'review-1',
};

const accepting = (outcome: 'CREATED' | 'MERGED') =>
  new EdgeServer().answers(CreateUserReportDocument, {
    createUserReport: { __typename: 'CreateUserReportPayload', outcome },
  });

function renderSheet(server: EdgeServer = accepting('CREATED')) {
  const onDismiss = jest.fn();
  renderOnDevice(
    <ReportContentSheet visible target={TARGET} onDismiss={onDismiss} />,
    { link: server.link },
  );
  return {
    sent: () => server.requestsFor(CreateUserReportDocument),
    onDismiss,
  };
}

const pick = (reason: ReportReason) =>
  fireEvent.press(screen.getByTestId(profileTestIDs.reportReason(reason)));
const describeIt = (text: string) =>
  fireEvent.changeText(
    screen.getByTestId(profileTestIDs.reportDescriptionInput),
    text,
  );
const send = () =>
  fireEvent.press(screen.getByTestId(profileTestIDs.reportSendButton));

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ReportContentSheet', () => {
  it('offers every reason the server lists', () => {
    renderSheet();

    for (const reason of Object.values(ReportType)) {
      expect(
        screen.getByTestId(profileTestIDs.reportReason(reason)),
      ).toBeTruthy();
    }
  });

  it('asks for a reason before sending anything', async () => {
    const { sent, onDismiss } = renderSheet();

    send();

    await drainTimers();
    expect(screen.getByText(t('reports.reasonRequired'))).toBeTruthy();
    expect(sent()).toEqual([]);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('sends a listed reason with no description', async () => {
    const { sent, onDismiss } = renderSheet();

    pick('SPAM');
    send();

    await drainTimers();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(sent()).toEqual([{ input: { ...TARGET, type: 'SPAM' } }]);
    expect(mockToastSuccess).toHaveBeenCalledWith(t('reports.sent'));
  });

  it('requires a description for "other", on the description field', async () => {
    const { sent, onDismiss } = renderSheet();

    pick('OTHER');
    describeIt('   ');
    send();

    await drainTimers();
    expect(screen.getByText(t('reports.descriptionRequired'))).toBeTruthy();
    expect(sent()).toEqual([]);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('sends "other" once it says what happened', async () => {
    const { sent, onDismiss } = renderSheet();

    pick('OTHER');
    describeIt('  Posted my address in the comments.  ');
    send();

    await drainTimers();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(sent()).toEqual([
      {
        input: {
          ...TARGET,
          type: 'OTHER',
          description: 'Posted my address in the comments.',
        },
      },
    ]);
  });

  it('drops the description requirement when the reason stops being "other"', async () => {
    renderSheet();

    pick('OTHER');
    send();
    await drainTimers();
    expect(screen.getByText(t('reports.descriptionRequired'))).toBeTruthy();

    pick('HARASSMENT');

    await drainTimers();
    expect(screen.queryByText(t('reports.descriptionRequired'))).toBeNull();
  });

  it('says a repeat is already under review instead of implying a second report', async () => {
    const { onDismiss } = renderSheet(accepting('MERGED'));

    pick('SPAM');
    send();

    await drainTimers();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(mockToastInfo).toHaveBeenCalledWith(t('reports.alreadyOpen'));
    expect(mockToastSuccess).not.toHaveBeenCalled();
  });

  it('shows a refusal and stays open with what was written', async () => {
    const { onDismiss } = renderSheet(
      new EdgeServer().answers(CreateUserReportDocument, {
        createUserReport: {
          __typename: 'ForbiddenError',
          code: 'FORBIDDEN',
          message: 'raw server words',
        },
      }),
    );

    pick('OTHER');
    describeIt('They copied my recipe.');
    send();

    await drainTimers();
    expect(screen.getByTestId(profileTestIDs.reportFailure)).toHaveTextContent(
      t('errors.codes.forbidden'),
    );
    expect(onDismiss).not.toHaveBeenCalled();
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(
      screen.getByTestId(profileTestIDs.reportDescriptionInput),
    ).toHaveProp('value', 'They copied my recipe.');
    expect(
      screen.getByTestId(profileTestIDs.reportReason('OTHER')),
    ).toBeChecked();
  });
});
