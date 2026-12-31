import { mixed, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import {
  COLLABORATOR_ROLES,
  type CollaboratorRole,
} from '#entities/shoppingList/domain/collaborator';
import { isEmailAddress } from '#utils/validation/common';

const t = translateIn('shoppingList');

export interface ShareInviteFormValues {
  email: string;
  role: CollaboratorRole;
}

export const shareInviteSchema: ObjectSchema<ShareInviteFormValues> = object({
  email: string()
    .trim()
    .required(() => t('labels.pleaseEnterAnEmailAddress'))
    // Shape, not just presence: a typo caught here costs no round trip, and the
    // server's refusal for one is unlocalizable English.
    .test('email', () => t('commonValidation.emailInvalid'), isEmailAddress),
  role: mixed<CollaboratorRole>().oneOf(COLLABORATOR_ROLES).required(),
});

export const shareInviteDefaults = (): ShareInviteFormValues => ({
  email: '',
  role: 'CONTRIBUTOR',
});
