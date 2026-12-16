/** A brand on one of the person's lists, with why they listed it. */
export interface BrandListBrand {
  /** The list entry's id, which a removal names. */
  readonly entryId: string;
  readonly brandId: string;
  readonly name: string;
  readonly reason: string | null;
}

/** One of the person's own brand lists; only a list switched on flags a scan. */
export interface BrandList {
  readonly id: string;
  readonly name: string;
  readonly isEnabled: boolean;
  /** By name. */
  readonly brands: readonly BrandListBrand[];
}
