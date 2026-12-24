import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { MarkItemImageAsPrimaryDocument } from '#features/catalog/hooks/useMarkPrimaryItemImage.generated';
import { useMarkPrimaryItemImage } from '#features/catalog/hooks/useMarkPrimaryItemImage';
import { alertService } from '#services/alertService';
import { translateIn } from '#i18n';

const t = translateIn('catalog');

/** Marks `photo-2` the hero over `server` and returns what the hook answers. */
async function markPrimaryOver(server: EdgeServer): Promise<boolean> {
  const { result } = renderHookOnDevice(() => useMarkPrimaryItemImage(), {
    link: server.link,
  });
  let succeeded = false;
  await act(async () => {
    succeeded = await result.current.markPrimary('photo-2');
  });
  return succeeded;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useMarkPrimaryItemImage', () => {
  it('answers that the photo is the hero, and alerts nothing', async () => {
    const server = new EdgeServer().answers(MarkItemImageAsPrimaryDocument, {
      markItemImageAsPrimary: {
        __typename: 'MarkItemImageAsPrimaryPayload',
        item: { id: 'item-1' },
      },
    });

    expect(await markPrimaryOver(server)).toBe(true);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  // The server's text is English by construction (no `Accept-Language`, no
  // locale on the token), so the alert says the hook's own copy instead.
  it("says a refusal in the app's own words, never the server's", async () => {
    const server = new EdgeServer().answers(MarkItemImageAsPrimaryDocument, {
      markItemImageAsPrimary: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        message: 'That photo is not approved.',
        issues: [{ path: 'id' }],
      },
    });

    expect(await markPrimaryOver(server)).toBe(false);
    expect(alertService.alert).toHaveBeenCalledWith(
      expect.any(String),
      t('itemPhotos.setPrimary.failedBody'),
    );
  });
});
