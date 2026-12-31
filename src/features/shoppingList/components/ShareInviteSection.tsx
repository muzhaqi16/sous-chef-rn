import React, { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { View } from 'react-native';
import { Text } from '#components/atoms/Text';
import { IconButton } from '#components/atoms/IconButton';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { EmailInput } from '#components/molecules/EmailInput';
import { ChipScrollRow } from '#components/molecules/ChipScrollRow';
import { useInviteCollaborator } from '#features/shoppingList/hooks/useInviteCollaborator';
import type { CollaboratorRole } from '#entities/shoppingList/domain/collaborator';
import { ROLE_ICONS } from '#features/shoppingList/components/collaboratorRoles';
import { firstInviteRole } from '#features/shoppingList/domain/shoppingListPermissions';
import { formatRoleDisplay } from '#features/shoppingList/utils/ownershipHelpers';
import { useVerifiedEmailGate } from '#hooks/auth/useEmailVerification';
import type { Translate } from '#i18n/types';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { SectionHeader } from '#components/atoms/SectionHeader';
import {
  shareInviteSchema,
  shareInviteDefaults,
  type ShareInviteFormValues,
} from '#features/shoppingList/utils/shareInviteFormConfig';
import { reportValidationErrors } from '#utils/validation/common';

const buildRoleOptions = (
  t: Translate<'shoppingList'>,
  roles: readonly CollaboratorRole[],
) =>
  roles.map(role => ({
    key: role,
    icon: ROLE_ICONS[role],
    label: formatRoleDisplay(role, t),
  }));

interface ShareInviteSectionProps {
  listId: string;
  /** The roles the viewer may invite; never empty. */
  roles: readonly CollaboratorRole[];
}

/** Invite-by-email section of the Share screen. */
export const ShareInviteSection: React.FC<ShareInviteSectionProps> = ({
  listId,
  roles,
}) => {
  const { t } = useTranslation('shoppingList');
  const roleOptions = buildRoleOptions(t, roles);

  const { control, handleSubmit, reset } = useForm<ShareInviteFormValues>({
    resolver: yupResolver(shareInviteSchema),
    defaultValues: shareInviteDefaults(),
  });
  const [selectedRole, setSelectedRole] = useState(() =>
    firstInviteRole(roles),
  );
  const [sharing, setSharing] = useState(false);

  const { requireVerifiedEmail } = useVerifiedEmailGate();
  const { inviteCollaborator } = useInviteCollaborator(listId);

  // A blank or malformed address renders under the input. Reaching the body
  // means it is neither; a SEND failure is not a field the user can edit, so it
  // stays an alert.
  const handleShare = handleSubmit(values => {
    if (!requireVerifiedEmail()) return;

    // The settle reports a refusal in this section's copy, resolved from the
    // failure's CODE — never the server's English.
    void executeWithLoadingState(async () => {
      const sent = await inviteCollaborator(
        values.email.trim(),
        selectedRole,
        t('errors.sendInviteFailed'),
      );
      if (sent) reset();
    }, setSharing);
  }, reportValidationErrors);

  return (
    <View>
      <SectionHeader style={styles.sectionTitleSpacing}>
        {t('labels.inviteMembers')}
      </SectionHeader>
      <View style={styles.inputRow}>
        <Controller
          control={control}
          name="email"
          render={({ field, fieldState }) => (
            <EmailInput
              ref={field.ref}
              containerStyle={styles.emailInputContainer}
              value={field.value}
              onChangeText={field.onChange}
              errorMessage={fieldState.error?.message}
            />
          )}
        />
        <IconButton
          name="send"
          size="sm"
          tone="onPrimary"
          onPress={() => {
            void handleShare();
          }}
          accessibilityLabel={t('labels.inviteMembers')}
          filled={{ size: 'xl', tone: 'primary' }}
          loading={sharing}
          pulled="end"
          style={styles.sendButton}
        />
      </View>
      <Text role="bodyStrong" style={styles.roleLabel}>
        {t('labels.role')}
      </Text>
      <ChipScrollRow
        options={roleOptions}
        selected={selectedRole}
        onSelect={setSelectedRole}
        edgeFadeColor="background"
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  emailInputContainer: {
    flex: 1,
  },
  sendButton: {
    marginLeft: theme.spacing.base,
  },
  roleLabel: {
    color: theme.colors.textSecondary,
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.sm,
  },
  sectionTitleSpacing: {
    marginBottom: theme.spacing.base,
  },
}));
