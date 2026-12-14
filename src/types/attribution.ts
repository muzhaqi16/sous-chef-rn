/**
 * What a credit or notice shows, as plain data: the store, the core hooks and
 * the components that render them all name these without importing a component.
 */
import type { CatalogSource } from '#domain/catalogRecipes';

/** A licensed photo's attribution. */
export interface PhotoCreditValue {
  text: string;
  license: string;
  licenseUrl: string;
  sourceUrl: string;
}

/** A data provider's notice, such as a recipe provider's backlink. */
export interface DataAttributionValue {
  source: CatalogSource;
  notice: string;
  licenseUrl: string | null;
  sourceUrl: string | null;
}
