import type {
  PantryItemOrder,
  PantryItemOrderField,
} from '#entities/account/domain/account';

export enum PantrySortOption {
  NAME = 'name',
  EXPIRY = 'expiry',
  QUANTITY = 'quantity',
  RECENT = 'recent',
}

export enum PantrySortDirection {
  ASC = 'asc',
  DESC = 'desc',
}

/** How the pantry lists its items, as the person picks it. */
export interface PantrySort {
  readonly option: PantrySortOption;
  readonly direction: PantrySortDirection;
}

/** The account's default: the newest first. */
export const DEFAULT_PANTRY_SORT: PantrySort = {
  option: PantrySortOption.RECENT,
  direction: PantrySortDirection.DESC,
};

const FIELD_OF: Readonly<Record<PantrySortOption, PantryItemOrderField>> = {
  [PantrySortOption.NAME]: 'ITEM_NAME',
  [PantrySortOption.EXPIRY]: 'EXPIRES_ON',
  [PantrySortOption.QUANTITY]: 'CURRENT_QUANTITY',
  [PantrySortOption.RECENT]: 'ADDED_AT',
};

/** `CREATED_AT` orders as `ADDED_AT` does: the API sets both at the insert. */
const OPTION_OF: Readonly<Record<PantryItemOrderField, PantrySortOption>> = {
  ITEM_NAME: PantrySortOption.NAME,
  EXPIRES_ON: PantrySortOption.EXPIRY,
  CURRENT_QUANTITY: PantrySortOption.QUANTITY,
  ADDED_AT: PantrySortOption.RECENT,
  CREATED_AT: PantrySortOption.RECENT,
};

/** The order the account keeps for a sort. */
export const orderOf = ({
  option,
  direction,
}: PantrySort): PantryItemOrder => ({
  field: FIELD_OF[option],
  direction: direction === PantrySortDirection.ASC ? 'ASC' : 'DESC',
});

/** The sort the pantry shows for the account's order. */
export const sortOf = ({ field, direction }: PantryItemOrder): PantrySort => ({
  option: OPTION_OF[field],
  direction:
    direction === 'ASC' ? PantrySortDirection.ASC : PantrySortDirection.DESC,
});
