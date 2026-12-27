import React, { useImperativeHandle, useRef } from 'react';
import { Keyboard, View, type ViewInstance } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { Text } from '#components/atoms/Text';
import { useScrollToView } from '#context/ScrollToViewContext';

export interface RecipeFormSectionProps {
  /** Takes a form's `field.ref`: a section in error is scrolled to, as it has no input to focus. */
  ref?: React.Ref<{ focus: () => void }>;
  /** The section's own refusal: an empty list, or a blank entry in it. */
  error?: string;
}

/** A list of the recipe form: its title, what is wrong with it, its rows and buttons. */
export const RecipeFormSection: React.FC<
  RecipeFormSectionProps & { title: string; children: React.ReactNode }
> = ({ ref, title, error, children }) => {
  const scrollToView = useScrollToView();
  const section = useRef<ViewInstance>(null);
  useImperativeHandle(ref, () => ({
    focus: () => {
      // The field left behind keeps the keyboard, over the sheet a row opens.
      Keyboard.dismiss();
      if (section.current) scrollToView?.(section.current);
    },
  }));

  return (
    <View ref={section}>
      <SectionHeader variant="title" style={styles.title}>
        {title}
      </SectionHeader>
      {!!error && (
        <Text role="error" tone="error" style={styles.error}>
          {error}
        </Text>
      )}
      {children}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  title: {
    marginBottom: theme.spacing.sm,
  },
  // Above the rows, so a section scrolled to shows it however long its list is.
  error: {
    marginBottom: theme.spacing.sm,
  },
}));
