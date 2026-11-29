import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { commonStyles } from '#styles/commonStyles';
import { useTranslation } from '#i18n';
import { Header } from '#components/organisms/Header';
import { useEnclosingSheetCloseGuard } from './SheetCloseGuard';

interface SheetConfirm {
  onPress: () => void;
  /** `add` for a confirm that adds what the sheet shows, drawn as +; else ✓. */
  kind?: 'save' | 'add';
  /** Defaults to "Save". */
  accessibilityLabel?: string;
  disabled?: boolean;
  loading?: boolean;
  testID?: string;
}

interface SheetHeaderProps {
  /** Horizontal padding on the parent sheet body, cancelled for the header. */
  contentPadding?: 'md' | 'lg';
  title: string;
  /** Leaves the sheet, or with `leading: 'back'` the step it shows. */
  onClose: () => void;
  /** `back` for a step inside one sheet, such as a form opened from a list. */
  leading?: 'close' | 'back';
  /** The sheet's confirm action; omit it for a sheet that only closes. */
  confirm?: SheetConfirm;
  borderless?: boolean;
  leadingTestID?: string;
  titleTestID?: string;
}

/**
 * A form sheet's header: close on the leading side, the title centred, confirm
 * on the trailing side — the same bar, glyph positions and confirm colour in
 * every sheet, as `FormScreen` gives a full-screen form.
 */
export const SheetHeader: React.FC<SheetHeaderProps> = ({
  contentPadding,
  title,
  onClose,
  leading = 'close',
  confirm,
  borderless,
  leadingTestID,
  titleTestID,
}) => {
  const { t } = useTranslation();
  // Leaving the sheet asks first while its content holds unsaved input; a
  // step back inside it does not leave.
  const closeGuard = useEnclosingSheetCloseGuard();
  const close = () => {
    if (closeGuard) closeGuard.requestClose(onClose);
    else onClose();
  };
  return (
    <View
      style={[
        commonStyles.sheetHeaderBleed(contentPadding),
        !borderless && styles.belowDivider,
      ]}
    >
      <Header
        title={title}
        centerTitle
        onClose={leading === 'close' ? close : undefined}
        onBack={leading === 'back' ? onClose : undefined}
        borderless={borderless}
        leadingTestID={leadingTestID}
        titleTestID={titleTestID}
        rightActions={
          confirm
            ? [
                {
                  icon: confirm.kind === 'add' ? 'add' : 'checkmark',
                  accessibilityLabel:
                    confirm.accessibilityLabel ?? t('labels.save'),
                  onPress: confirm.onPress,
                  variant: 'primary',
                  disabled: !!confirm.disabled || !!confirm.loading,
                  loading: confirm.loading,
                  testID: confirm.testID,
                },
              ]
            : []
        }
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  // The body starts clear of the divider in every sheet: the space sits inside
  // the header, under its rule, so the header carries no outer margin.
  belowDivider: {
    paddingBottom: theme.layout.stackGap,
  },
}));
