import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import type { ListDetail } from '#entities/shoppingList/domain/shoppingList';
import {
  EMPTY_LIST_SETTINGS,
  listSettingsSchema,
  type ListSettingsValues,
} from '#features/shoppingList/utils/listSettingsFormConfig';
import { reportValidationErrors } from '#utils/validation/common';

interface ListSettingsFormOptions {
  listId: string | undefined;
  shoppingList: ListDetail | null;
  templates: readonly { id: string; displayName: string }[];
  save: (values: ListSettingsValues) => Promise<void>;
}

/** A list's name, default flag, home and template: a new list's, or one read. */
export function useListSettingsForm({
  listId,
  shoppingList,
  templates,
  save,
}: ListSettingsFormOptions) {
  const readValues: ListSettingsValues | undefined =
    listId && shoppingList
      ? {
          name: shoppingList.name,
          isDefault: shoppingList.isDefault,
          homeId: null,
          templateId: null,
        }
      : undefined;
  const { control, handleSubmit, setValue, getValues } =
    useForm<ListSettingsValues>({
      resolver: yupResolver(listSettingsSchema),
      // `values` lands in an effect after the first render, so a list cached
      // at mount seeds the defaults too.
      defaultValues: readValues ?? EMPTY_LIST_SETTINGS,
      // The list as read, whenever it changes; a field the user has touched
      // keeps what they typed.
      values: readValues,
      resetOptions: { keepDirtyValues: true },
    });
  const [name, isDefault, homeId, templateId] = useWatch({
    control,
    name: ['name', 'isDefault', 'homeId', 'templateId'],
  });
  const selectedTemplate = templates.find(tpl => tpl.id === templateId) ?? null;

  return {
    control,
    name,
    isDefault,
    homeId,
    selectedTemplate,
    /** What Save would write differs from the list; a new list has nothing to compare. */
    hasChanges: listId
      ? name.trim() !== shoppingList?.name ||
        isDefault !== shoppingList.isDefault
      : undefined,
    /** The name as typed now, saved or not. */
    typedName: () => getValues('name'),
    setIsDefault: (next: boolean) => setValue('isDefault', next),
    /** Null keeps the list the person's own. */
    pickHome: (id: string | null) => setValue('homeId', id),
    /** Names the new list after its template, unless a name was typed. */
    pickTemplate: (id: string | null) => {
      const next = templates.find(tpl => tpl.id === id) ?? null;
      setValue('templateId', next?.id ?? null);
      const typed = getValues('name');
      if (!typed.trim() || typed === selectedTemplate?.displayName) {
        setValue('name', next?.displayName ?? '');
      }
    },
    submit: () => {
      void handleSubmit(save, reportValidationErrors)();
    },
  };
}
