import { array, object, string, type ObjectSchema } from 'yup';
import { DEFAULT_RECIPE_FOLDER } from '#features/recipes/utils/folders';

export interface SaveRecipeFormValues {
  /** Null files the recipe in no folder. */
  folder: string | null;
  tags: string[];
  /** A tag typed and not added yet, which a save adds. */
  tagDraft: string;
  notes: string;
}

// Each field is optional; the inputs hold a tag and the notes to their limits.
export const saveRecipeSchema: ObjectSchema<SaveRecipeFormValues> = object({
  folder: string().nullable().defined(),
  tags: array().of(string().defined()).defined(),
  tagDraft: string().defined(),
  notes: string().defined(),
});

export const saveRecipeDefaults: SaveRecipeFormValues = {
  folder: DEFAULT_RECIPE_FOLDER,
  tags: [],
  tagDraft: '',
  notes: '',
};
