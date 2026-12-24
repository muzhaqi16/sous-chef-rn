import React, { useState } from 'react';
import { useTranslation } from '#i18n';
import { View, Keyboard } from 'react-native';
import { ThemedTextInput } from '#components/atoms/themedComponents';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { filterByTerm, identity } from '#hooks/search/useLocalSearch';
import { MAX_TAG_LENGTH, MAX_TAGS } from '#domain/entryLimits';
import { useLabelledField } from '#hooks/ui/useFieldAccessibility';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { Chip } from '#components/molecules/Chip';
import { ChipScrollRow } from '#components/molecules/ChipScrollRow';
import { tagToAdd } from '#features/recipes/utils/tags';

export interface TagInputProps {
  /** The heading above the field, which names it. */
  label: string;
  tags: readonly string[];
  onTagsChange: (tags: string[]) => void;
  /** What is typed and not added yet, held by the owner so a save includes it. */
  draft: string;
  onDraftChange: (draft: string) => void;
  suggestions?: string[];
  placeholder?: string;
  maxTags?: number;
}

export const TagInput: React.FC<TagInputProps> = ({
  label,
  tags,
  onTagsChange,
  draft,
  onDraftChange,
  suggestions = [],
  placeholder,
  maxTags = MAX_TAGS,
}) => {
  const { t } = useTranslation('recipes');
  const field = useLabelledField({ label });
  const [isFocused, setIsFocused] = useState(false);

  // An empty input shows nothing here, unlike a list filter: these are
  // type-ahead suggestions, and every tag is not a suggestion.
  const filteredSuggestions = (
    draft.trim()
      ? filterByTerm(suggestions, draft, [identity]).filter(
          suggestion => !tags.includes(suggestion),
        )
      : []
  ).slice(0, 5);

  const handleAddTag = (typed: string) => {
    const tag = tagToAdd(tags, typed, maxTags);
    if (tag === null) return;
    onTagsChange([...tags, tag]);
    onDraftChange('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    onTagsChange(tags.filter(tag => tag !== tagToRemove));
  };

  const handleSubmit = () => handleAddTag(draft);

  const handleKeyPress = (e: { nativeEvent: { key: string } }) => {
    // Handle backspace to remove last tag when input is empty
    const lastTag = tags[tags.length - 1];
    if (e.nativeEvent.key === 'Backspace' && !draft && lastTag) {
      handleRemoveTag(lastTag);
    }
  };

  return (
    <View style={styles.container}>
      <SectionHeader variant="overline" {...field.labelProps}>
        {label}
      </SectionHeader>
      {/* Tags display */}
      <View style={styles.tagsContainer}>
        {tags.map((tag, index) => (
          <Chip
            key={`${tag}-${index}`}
            label={tag}
            removable
            onPress={() => handleRemoveTag(tag)}
            accessibilityLabel={t('a11y.removeNamed', { name: tag })}
          />
        ))}

        {/* Input field */}
        {tags.length < maxTags && (
          <ThemedTextInput
            {...field.inputProps}
            style={styles.input}
            value={draft}
            onChangeText={onDraftChange}
            // The API holds a tag to this length, trimmed.
            maxLength={MAX_TAG_LENGTH}
            placeholder={
              tags.length === 0 ? placeholder ?? t('tagInput.placeholder') : ''
            }
            onSubmitEditing={handleSubmit}
            onFocus={() => setIsFocused(true)}
            onBlur={() => {
              setIsFocused(false);
              handleSubmit();
            }}
            onKeyPress={handleKeyPress}
            autoCapitalize="none"
            autoCorrect={false}
            submitBehavior="submit"
          />
        )}
      </View>
      {/* Tag limit indicator */}
      {tags.length >= maxTags && (
        <Text role="caption" tone="secondary" align="right">
          {t('tagInput.maxTagsReached', { count: maxTags })}
        </Text>
      )}
      {/* Suggestions dropdown */}
      {!!isFocused && filteredSuggestions.length > 0 && (
        <View style={styles.suggestionsContainer}>
          <ChipScrollRow
            options={filteredSuggestions.map(tag => ({ key: tag, label: tag }))}
            onSelect={tag => {
              handleAddTag(tag);
              Keyboard.dismiss();
            }}
          />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    gap: theme.spacing.sm,
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.spacing.sm,
    padding: theme.spacing.base,
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.border,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.surface,
    minHeight: 48,
  },
  input: {
    flex: 1,
    minWidth: 80,
    ...theme.type.body,
    color: theme.colors.textPrimary,
    paddingVertical: theme.spacing.xs,
    paddingHorizontal: 0,
  },
  suggestionsContainer: {
    paddingVertical: theme.spacing.sm,
  },
}));
