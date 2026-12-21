import {
  leftOut,
  sendOf,
  uploadOf,
  type DeviceUploads,
} from '#apollo/deviceUpload/deviceUploads';
import { HOME_TABLE } from '#entities/home/homeRows.generated';
import { CreateHomeDocument } from '#operations/home/home.generated';

/** A home goes to the account as made, its pantries apart: none is made for it. */
export const HOME_DEVICE_UPLOADS = {
  home: uploadOf(HOME_TABLE, {
    after: [],
    sends: home => [
      sendOf(CreateHomeDocument, {
        input: {
          id: home.id,
          name: home.name,
          description: home.description,
          timezone: home.timezone,
          currencyCode: home.currencyCode,
          isPublic: home.isPublic,
          maxMembers: home.maxMembers,
          shouldCreateDefaultPantry: false,
        },
      }),
    ],
    label: home => home.name,
  }),
  home_membership: leftOut(
    'The server makes its owner’s membership with the home',
  ),
} satisfies DeviceUploads;
