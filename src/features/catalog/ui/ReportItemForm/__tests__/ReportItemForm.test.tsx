import React from 'react';
import { CreateOutcome, ErrorCode } from '#graphql/generated/schemaTypes';
import { act, screen, userEvent } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { InFormSheet } from '#/test-utils/inFormSheet';
import { CreateItemReportDocument } from '#operations/item/item.generated';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { ReportItemForm } from '../ReportItemForm';

const t = translateIn('catalog');

const REASON = 'The photo shows a completely different product.';

const CANDIDATES = [
  { id: 'item-1', name: 'Milk', brandName: 'Alpro' },
  { id: 'item-2', name: 'Milk Chocolate' },
];

const renderForm = (
  props: Partial<React.ComponentProps<typeof ReportItemForm>> = {},
  server = new EdgeServer(),
) => {
  const onClose = jest.fn();
  renderOnDevice(
    <InFormSheet>
      <ReportItemForm candidates={CANDIDATES} onClose={onClose} {...props} />
    </InFormSheet>,
    { link: server.link },
  );
  return { onClose };
};

/** Types the reason and sends it, waiting for the server's answer. */
async function send(server: EdgeServer) {
  await userEvent.type(screen.getByTestId('report-item-reason-input'), REASON);
  await userEvent.press(screen.getByTestId('report-item-submit-button'));
  await server.answered(CreateItemReportDocument);
  await act(async () => undefined);
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ReportItemForm', () => {
  it('asks which item when there is more than one candidate', () => {
    renderForm();

    expect(screen.getByText('Which item has wrong details?')).toBeTruthy();
    expect(screen.queryByTestId('report-item-reason-input')).toBeNull();
  });

  it('skips the picker when only one item could be meant', () => {
    renderForm({ candidates: [CANDIDATES[0]!] });

    expect(screen.queryByText('Which item has wrong details?')).toBeNull();
    expect(screen.getByTestId('report-item-reason-input')).toBeTruthy();
  });

  it('moves to the reason form once a candidate is picked', async () => {
    renderForm();

    await userEvent.press(screen.getByText('Milk Chocolate'));

    expect(screen.getByText(t('reportItem.reasonLabel'))).toHaveProp(
      'nativeID',
      screen.getByTestId('report-item-reason-input').props
        .accessibilityLabelledBy,
    );
  });

  it('sends the report and returns to the search step on success', async () => {
    const server = new EdgeServer().answers(CreateItemReportDocument, {
      createItemReport: {
        __typename: 'CreateItemReportPayload',
        outcome: CreateOutcome.Created,
        item: { id: 'item-1' },
      },
    });
    const { onClose } = renderForm({ candidates: [CANDIDATES[0]!] }, server);

    await send(server);

    expect(onClose).toHaveBeenCalled();
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(server.requestsFor(CreateItemReportDocument)).toEqual([
      { input: { itemId: 'item-1', reason: REASON } },
    ]);
  });

  // The reason has to survive a retry, so a refusal must leave the step in place.
  it('stays on the step when the report is refused', async () => {
    const server = new EdgeServer().answers(CreateItemReportDocument, {
      createItemReport: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        message: 'Reason too short',
        issues: [{ path: 'reason' }],
      },
    });
    const { onClose } = renderForm({ candidates: [CANDIDATES[0]!] }, server);

    await send(server);

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('report-item-reason-input').props.value).toBe(
      REASON,
    );
  });

  it('does not submit a reason shorter than the minimum', async () => {
    const server = new EdgeServer();
    const { onClose } = renderForm({ candidates: [CANDIDATES[0]!] }, server);

    await userEvent.type(screen.getByTestId('report-item-reason-input'), 'bad');
    await userEvent.press(screen.getByTestId('report-item-submit-button'));

    expect(onClose).not.toHaveBeenCalled();
    expect(server.requestsFor(CreateItemReportDocument)).toEqual([]);
  });

  // RN's TextInput defaults to dark text, so an input style without an explicit
  // color renders what the user typed nearly invisible on the dark theme.
  it('gives the reason input a themed text color', () => {
    renderForm({ candidates: [CANDIDATES[0]!] });

    const input = screen.getByTestId('report-item-reason-input');
    const color = [input.props.style]
      .flat(Infinity)
      .filter(Boolean)
      .map(style => (style as { color?: string }).color)
      .find(Boolean);

    expect(color).toBeTruthy();
  });

  it('returns to the search step without reporting when cancelled', async () => {
    const { onClose } = renderForm();

    await userEvent.press(screen.getByTestId('report-item-cancel-button'));

    expect(onClose).toHaveBeenCalled();
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('asks before going back drops a typed reason', async () => {
    const { onClose } = renderForm({ candidates: [CANDIDATES[0]!] });
    await userEvent.type(
      screen.getByTestId('report-item-reason-input'),
      REASON,
    );

    await userEvent.press(screen.getByTestId('report-item-cancel-button'));

    expect(onClose).not.toHaveBeenCalled();
    const [title, , buttons] =
      jest.mocked(alertService.alert).mock.calls.at(-1) ?? [];
    expect(title).toBe(t('confirmations.discardChangesTitle'));
    act(() => {
      buttons?.find(button => button.text === t('labels.cancel'))?.onPress?.();
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('report-item-reason-input')).toHaveDisplayValue(
      REASON,
    );
    act(() => {
      buttons?.find(button => button.text === t('labels.discard'))?.onPress?.();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
