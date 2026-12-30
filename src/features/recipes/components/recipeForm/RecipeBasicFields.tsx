import React from 'react';
import { Controller, type Control } from 'react-hook-form';
import { useTranslation } from '#i18n';
import { FieldRow } from '#components/atoms/FieldRow';
import { FormInput } from '#components/atoms/FormInput';
import { FormTextArea } from '#components/atoms/FormTextArea';
import { AmountInput } from '#components/molecules/AmountInput';
import type { RecipeFormState } from '#features/recipes/types';
import { RecipePhotoField } from './RecipePhotoField';

interface RecipeBasicFieldsProps {
  control: Control<RecipeFormState>;
}

export const RecipeBasicFields: React.FC<RecipeBasicFieldsProps> = ({
  control,
}) => {
  const { t } = useTranslation('recipes');
  return (
    <>
      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('recipes.name')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            placeholder={t('recipes.namePlaceholder')}
            error={fieldState.error?.message}
            required
          />
        )}
      />

      <Controller
        control={control}
        name="description"
        render={({ field, fieldState }) => (
          <FormTextArea
            ref={field.ref}
            label={t('labels.description')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            placeholder={t('recipes.descriptionPlaceholder')}
            error={fieldState.error?.message}
          />
        )}
      />

      <Controller
        control={control}
        name="photo"
        render={({ field }) => (
          <RecipePhotoField value={field.value} onChange={field.onChange} />
        )}
      />

      <Controller
        control={control}
        name="videoUrl"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('recipes.videoUrl')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            placeholder={t('recipes.imageUrlPlaceholder')}
            keyboardType="url"
            autoCapitalize="none"
            error={fieldState.error?.message}
          />
        )}
      />

      <FieldRow>
        <Controller
          control={control}
          name="servings"
          render={({ field, fieldState }) => (
            <AmountInput
              ref={field.ref}
              label={t('labels.servings')}
              value={field.value}
              onChangeText={field.onChange}
              error={fieldState.error?.message}
              placeholder=""
              min={1}
              step={1}
              notation="decimal"
            />
          )}
        />
        <Controller
          control={control}
          name="caloriesPerServing"
          render={({ field, fieldState }) => (
            <AmountInput
              ref={field.ref}
              label={t('recipes.caloriesPerServing')}
              value={field.value}
              onChangeText={field.onChange}
              error={fieldState.error?.message}
              placeholder=""
              min={0}
              step={10}
              notation="decimal"
            />
          )}
        />
      </FieldRow>

      <FieldRow>
        <Controller
          control={control}
          name="prepTimeMinutes"
          render={({ field, fieldState }) => (
            <AmountInput
              ref={field.ref}
              label={t('recipes.prepTimeMin')}
              value={field.value}
              onChangeText={field.onChange}
              error={fieldState.error?.message}
              placeholder=""
              min={0}
              step={5}
              notation="decimal"
            />
          )}
        />
        <Controller
          control={control}
          name="cookTimeMinutes"
          render={({ field, fieldState }) => (
            <AmountInput
              ref={field.ref}
              label={t('recipes.cookTimeMin')}
              value={field.value}
              onChangeText={field.onChange}
              error={fieldState.error?.message}
              placeholder=""
              min={0}
              step={5}
              notation="decimal"
            />
          )}
        />
      </FieldRow>

      <Controller
        control={control}
        name="tips"
        render={({ field, fieldState }) => (
          <FormTextArea
            ref={field.ref}
            label={t('labels.tips')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            placeholder={t('recipes.tipsPlaceholder')}
            error={fieldState.error?.message}
          />
        )}
      />

      <Controller
        control={control}
        name="tags"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('labels.tags')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            placeholder={t('labels.commaSeparated')}
            autoCapitalize="none"
            error={fieldState.error?.message}
          />
        )}
      />

      <Controller
        control={control}
        name="originalAuthor"
        render={({ field, fieldState }) => (
          <FormInput
            ref={field.ref}
            label={t('recipes.originalAuthor')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            placeholder={t('recipes.originalAuthorPlaceholder')}
            error={fieldState.error?.message}
          />
        )}
      />
    </>
  );
};
