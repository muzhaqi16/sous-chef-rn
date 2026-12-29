import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Card } from '#components/atoms/Card';
import { SectionHeader } from '#components/atoms/SectionHeader';

interface DetailSectionProps {
  title?: string;
  /** Drops horizontal padding for children that manage their own insets. */
  flush?: boolean;
  /**
   * Its rows each draw a divider below them, so the last one is clipped and a
   * divider only ever separates two rows. Never over a child with a shadow,
   * which the clip would cut to a box.
   */
  dividedRows?: boolean;
  children: React.ReactNode;
}

/**
 * The single detail-card primitive, so radius, shadow, heading and the built-in
 * vertical rhythm stay identical everywhere. It carries no horizontal inset: the
 * page container it sits in owns the gutter.
 */
export const DetailSection: React.FC<DetailSectionProps> = ({
  title,
  flush,
  dividedRows,
  children,
}) => (
  <Card
    radius="xl"
    padding="none"
    style={flush ? styles.sectionFlush : styles.section}
  >
    {!!title && (
      <SectionHeader style={styles.sectionHeading}>{title}</SectionHeader>
    )}
    {dividedRows ? (
      <View style={styles.clipLastDivider}>
        <View style={styles.rows}>{children}</View>
      </View>
    ) : (
      children
    )}
  </Card>
);

const styles = StyleSheet.create(theme => ({
  section: {
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.md,
  },
  sectionFlush: {
    paddingVertical: theme.spacing.xs,
  },
  clipLastDivider: {
    overflow: 'hidden',
  },
  rows: {
    marginBottom: -theme.borderWidth.hairline,
  },
  sectionHeading: {
    color: theme.colors.textPrimary,
    marginBottom: theme.spacing.sm,
  },
}));
