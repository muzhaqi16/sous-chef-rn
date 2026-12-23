import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { CreateItemReportDocument } from '#operations/item/item.generated';
import { CreateOutcome } from '#graphql/generated/schemaTypes';
import { useReportWrongPhoto } from '#features/catalog/hooks/useReportWrongPhoto';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import type { AlertButton } from '#platform/presenters';
import { changeLanguage, translateIn } from '#i18n';

const t = translateIn('catalog');

const takesReports = () =>
  new EdgeServer().answers(CreateItemReportDocument, {
    createItemReport: {
      __typename: 'CreateItemReportPayload',
      outcome: CreateOutcome.Created,
      item: { id: 'item-1' },
    },
  });

/** Asks to report the photo over `server` and returns the confirm's buttons. */
function askToReport(server: EdgeServer, imageId?: string): AlertButton[] {
  const { result } = renderHookOnDevice(() => useReportWrongPhoto(), {
    link: server.link,
  });
  act(() => {
    result.current.reportWrongPhoto('item-1', imageId);
  });
  const [, , buttons] = jest.mocked(alertService.alert).mock.calls[0] ?? [];
  return buttons ?? [];
}

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(async () => {
  await changeLanguage('en');
});

describe('useReportWrongPhoto', () => {
  it('asks first, and sends nothing when the person cancels', () => {
    const server = takesReports();
    const buttons = askToReport(server);

    expect(alertService.alert).toHaveBeenCalledWith(
      t('reportItem.wrongPhotoConfirmTitle'),
      t('reportItem.wrongPhotoConfirmBody'),
      expect.any(Array),
    );
    act(() => {
      buttons.find(button => button.style === 'cancel')?.onPress?.();
    });
    expect(server.requestsFor(CreateItemReportDocument)).toEqual([]);
  });

  // App copy translated for the reporter would reach moderators in four languages.
  it('sends the English reason and the photo on screen, whatever the language, then thanks the person', async () => {
    await changeLanguage('sq');
    const server = takesReports();
    const buttons = askToReport(server, 'photo-9');

    act(() => {
      buttons.find(button => button.style !== 'cancel')?.onPress?.();
    });
    await server.answered(CreateItemReportDocument);
    await act(async () => undefined);

    expect(server.requestsFor(CreateItemReportDocument)).toEqual([
      {
        input: {
          itemId: 'item-1',
          reason: 'The photo shows a different product.',
          imageId: 'photo-9',
        },
      },
    ]);
    expect(toastService.success).toHaveBeenCalledWith(t('reportItem.sentBody'));
  });
});
