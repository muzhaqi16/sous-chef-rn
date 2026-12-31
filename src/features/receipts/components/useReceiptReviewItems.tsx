import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import type { BadgeVariant } from '#components/atoms/Badge';
import { Icon, type IconName, type IconTone } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { rowType } from '#theme/foundations/type';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { useHeldUnitResolver } from '#features/catalog/hooks/useResolveUnit';
import { useReceiptMoney } from '../hooks/useReceiptCurrency';
import type {
  ReceiptReviewRow,
  ReceiptRowStatus,
} from '../hooks/useReceiptReview';
import {
  REVIEW_SECTION_ORDER,
  reviewRowBadge,
  reviewRowPrice,
  reviewRowSubtitle,
  reviewSectionOf,
  reviewSectionTitle,
} from '../utils/reviewRows';

interface StatusLook {
  icon: IconName;
  tone: IconTone;
  badge: BadgeVariant;
}

const STATUS_LOOK: Readonly<Record<ReceiptRowStatus, StatusLook>> = {
  add: { icon: 'checkmark-circle', tone: 'success', badge: 'primary' },
  failed: { icon: 'alert-circle', tone: 'error', badge: 'danger' },
  pending: {
    icon: 'hourglass-outline',
    tone: 'iconTertiary',
    badge: 'neutral',
  },
  unmatched: {
    icon: 'ellipse-outline',
    tone: 'iconTertiary',
    badge: 'neutral',
  },
  skipped: {
    icon: 'remove-circle-outline',
    tone: 'iconTertiary',
    badge: 'neutral',
  },
  added: { icon: 'checkmark-done-circle', tone: 'success', badge: 'success' },
  queued: {
    icon: 'cloud-upload-outline',
    tone: 'iconTertiary',
    badge: 'neutral',
  },
};

/** The review's lines as list rows, each section titled at its first row. */
export function useReceiptReviewItems(
  rows: ReceiptReviewRow[],
  matchFailed: boolean,
) {
  const { t } = useTranslation('receipts');
  const money = useReceiptMoney();
  const { unitNamedBy } = useHeldUnitResolver();

  return REVIEW_SECTION_ORDER.flatMap(section => {
    const inSection = rows.filter(row => reviewSectionOf(row) === section);
    return inSection.map((row, at) => {
      const { icon, tone, badge } = STATUS_LOOK[row.status];
      const title = row.choice?.itemName ?? row.printed;
      const subtitle = reviewRowSubtitle(row, matchFailed, t, unitNamedBy);
      const badgeText = reviewRowBadge(row, t);
      const { price, discount } = reviewRowPrice(row, money, t);
      return {
        id: String(row.index),
        title,
        subtitle,
        badge: badgeText ? { text: badgeText, variant: badge } : undefined,
        accessibilityLabel: accessibilityLabelOf(
          title,
          subtitle,
          badgeText,
          price,
          price && discount,
        ),
        leftElement: <Icon name={icon} size="md" tone={tone} />,
        rightElement:
          price === null ? undefined : (
            <View style={styles.price}>
              <Text
                role={rowType.title}
                tone={section === 'toAdd' ? 'primary' : 'secondary'}
              >
                {price}
              </Text>
              {!!discount && (
                <Text role="caption" tone="success">
                  {discount}
                </Text>
              )}
            </View>
          ),
        ...(at === 0
          ? {
              sectionTitle: reviewSectionTitle(
                section,
                inSection.length,
                matchFailed,
                t,
              ),
            }
          : {}),
      };
    });
  });
}

const styles = StyleSheet.create({
  // A price over the discount that made it.
  price: {
    alignItems: 'flex-end',
  },
});
