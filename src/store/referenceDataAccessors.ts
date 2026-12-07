import type { Category } from '#domain/category';
import { useStore } from './index';
import type { CachedBrand } from './slices/appSlice';

// The device's copies of the reference data OUTSIDE React, by name. The units'
// own writers sit in `unitCacheAccessors`.

export type ReferenceDataset = 'units' | 'categories' | 'brands';

/** Keeps `categories` as the copy, read now. */
export const keepCachedCategories = (categories: Category[]): void => {
  const store = useStore.getState();
  store.setCachedCategories(categories);
  store.setLastCategoriesFetchedAt(Date.now());
};

/** Keeps `brands` as the copy, read now. */
export const keepCachedBrands = (brands: CachedBrand[]): void => {
  const store = useStore.getState();
  store.setCachedBrands(brands);
  store.setLastBrandsFetchedAt(Date.now());
};

/** Marks `dataset` read now and keeps the copy held. */
export const stampReferenceData = (dataset: ReferenceDataset): void => {
  const store = useStore.getState();
  const now = Date.now();
  switch (dataset) {
    case 'units':
      store.setLastUnitsFetchedAt(now);
      break;
    case 'categories':
      store.setLastCategoriesFetchedAt(now);
      break;
    case 'brands':
      store.setLastBrandsFetchedAt(now);
      break;
  }
};
