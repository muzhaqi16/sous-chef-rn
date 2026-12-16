import { CreateStoreFromPlaceDocument } from '#features/catalog/hooks/useCreateStoreFromPlace.generated';
import { UpdateHomeItemPhotoDocument } from '#features/catalog/hooks/useEntryPhoto.generated';
import { MarkItemImageAsPrimaryDocument } from '#features/catalog/hooks/useMarkPrimaryItemImage.generated';
import {
  CreateItemEditSuggestionDocument,
  UpdateItemDocument,
} from '#features/catalog/hooks/useSuggestItemEdit.generated';
import { CreateItemReportDocument } from '#operations/item/item.generated';
import {
  defineOnlineWrite,
  type OnlineWrite,
} from '#apollo/pendingWrites/defineOnlineWrite';

export const CATALOG_ONLINE_WRITES: readonly OnlineWrite[] = [
  defineOnlineWrite(CreateItemReportDocument, { needs: 'report' }),
  defineOnlineWrite(CreateItemEditSuggestionDocument, {
    needs: 'sharedCatalog',
  }),
  defineOnlineWrite(UpdateItemDocument, { needs: 'sharedCatalog' }),
  defineOnlineWrite(CreateStoreFromPlaceDocument, { needs: 'sharedCatalog' }),
  defineOnlineWrite(MarkItemImageAsPrimaryDocument, { needs: 'sharedCatalog' }),
  defineOnlineWrite(UpdateHomeItemPhotoDocument, { needs: 'upload' }),
];
