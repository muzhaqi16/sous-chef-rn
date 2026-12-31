import React, { useState } from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { Button } from '#components/molecules/Button';
import { StyleSheet } from 'react-native-unistyles';
import { Dialog, DialogBody, DialogFooter } from '#components/templates/Dialog';
import { Icon } from '#components/atoms/Icon';
import {
  useInvitationAnswer,
  type InvitationAnswerHandlers,
} from '#features/notifications/hooks/useInvitationAnswer';
import type { InvitationData } from '#features/notifications/types';
import { Text } from '#components/atoms/Text';

interface InvitationAcceptanceModalProps extends InvitationAnswerHandlers {
  visible: boolean;
  invitation: InvitationData | null;
}

export const InvitationAcceptanceModal: React.FC<
  InvitationAcceptanceModalProps
> = ({ visible, invitation, onClose, onAccept, onReject }) => {
  // The caller clears `invitation` as it closes; the card keeps the last one
  // through the fade-out.
  const [shown, setShown] = useState(invitation);
  if (invitation && invitation !== shown) setShown(invitation);
  const open = visible && invitation != null;

  return (
    <Dialog visible={open} onRequestClose={onClose}>
      {shown ? (
        <InvitationDetails
          invitation={shown}
          onClose={onClose}
          onAccept={onAccept}
          onReject={onReject}
        />
      ) : null}
    </Dialog>
  );
};

interface InvitationDetailsProps extends InvitationAnswerHandlers {
  invitation: InvitationData;
}

const InvitationDetails: React.FC<InvitationDetailsProps> = ({
  invitation,
  onClose,
  onAccept,
  onReject,
}) => {
  const { t } = useTranslation('notifications');
  const {
    isHome,
    title,
    message,
    canAnswer,
    accepting,
    rejecting,
    accept,
    confirmReject,
  } = useInvitationAnswer(invitation, { onClose, onAccept, onReject });
  const icon = isHome ? 'home' : 'cart';

  return (
    <>
      <DialogBody>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.iconContainer}>
            <Icon name={icon} size="lg" tone="onPrimaryLight" />
          </View>
          <Text role="heading" accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          <IconButton
            name="close"
            size="md"
            tone="textSecondary"
            onPress={onClose}
            accessibilityLabel={t('labels.close')}
            pulled
          />
        </View>

        {/* Content */}
        <View style={styles.content}>
          <Text role="body">{message}</Text>

          <View style={styles.meta}>
            {!!invitation.inviterName && (
              <View style={styles.metaLine}>
                <Icon name="person" size="xs" tone="textSecondary" />
                <Text
                  role="caption"
                  tone="secondary"
                  style={styles.inviterText}
                >
                  {t('labels.invitedBy', { name: invitation.inviterName })}
                </Text>
              </View>
            )}

            <View style={styles.metaLine}>
              <Icon name={icon} size="xs" tone="textSecondary" />
              <Text role="label" tone="secondary" style={styles.entityText}>
                {invitation.entityName}
              </Text>
            </View>
          </View>
        </View>
      </DialogBody>
      <DialogFooter>
        {/* Actions. A notification that carries no invite has nothing to send,
              so it says where the invite can be opened. */}
        {!canAnswer ? (
          <Text role="caption" tone="secondary">
            {t('invitationAcceptance.unavailableHere')}
          </Text>
        ) : (
          <View style={styles.actions}>
            <Button
              variant="secondary"
              icon="close"
              title={t('labels.reject')}
              onPress={confirmReject}
              loading={rejecting}
              disabled={accepting}
              fullWidth
            />
            <Button
              icon="checkmark"
              title={t('labels.accept')}
              onPress={accept}
              loading={accepting}
              disabled={rejecting}
              fullWidth
            />
          </View>
        )}
      </DialogFooter>
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: theme.spacing.lg,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing.md,
  },
  title: {
    flex: 1,
  },
  content: {
    gap: theme.layout.stackGap,
  },
  // Who sent it and what it opens, read as one.
  meta: {
    gap: theme.spacing.sm,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  inviterText: {
    marginLeft: theme.spacing.xs,
  },
  entityText: {
    marginLeft: theme.spacing.xs,
  },
  actions: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
}));
