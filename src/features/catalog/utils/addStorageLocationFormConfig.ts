import { object, type ObjectSchema } from 'yup';
import { storageLocationNameRule } from './storageLocationFormConfig';

export interface AddStorageLocationFormValues {
  name: string;
}

export const addStorageLocationSchema: ObjectSchema<AddStorageLocationFormValues> =
  object({
    name: storageLocationNameRule,
  });
