import { useForm, useWatch, type PathValue } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import type { Diet, Intolerance } from '#domain/diet';
import type { HealthGoal } from '#entities/account/domain/dietaryRestriction';
import type { CaptureDraft } from '#features/recipes/domain/capture';
import type {
  EditableRecipe,
  NewRecipe,
  RecipeContent,
  RecipeEdit,
  RecipeLineContent,
  RecipeStepContent,
} from '#features/recipes/domain/recipeContent';
import type {
  IngredientFormState,
  StepFormState,
  RecipeFormState,
} from '#features/recipes/types';
import {
  DEFAULT_SERVINGS,
  recipeFormSchema,
  recipeFormDefaults,
} from '#features/recipes/utils/recipeFormConfig';
import { parseCommaTags } from '#utils/validation/common';
import { stripPriceFromName } from '#features/recipes/utils/stripPriceFromName';
import { toPastedIngredient } from '#features/recipes/utils/pastedIngredients';
import { parseFractionalInput } from '#utils/fractionUtils';
import { formatNumberForInput } from '#utils/formatters/number';
import { firstNonBlank } from '#domain/firstNonBlank';
import { unitLabel } from '#utils/formatQuantity';

/** What the step editor saves of a step. */
type StepText = Pick<StepFormState, 'instruction' | 'section'>;

let nextTempId = 1;
function generateTempId(): string {
  return `temp-${nextTempId++}`;
}

// A loaded ingredient name may carry a legacy " $X.XX" token, and the API
// stores names verbatim, so it is stripped here rather than re-persisted.
const lineContentOf = (ing: IngredientFormState): RecipeLineContent => ({
  name: stripPriceFromName(ing.name),
  quantity: ing.quantity,
  unitId: ing.unitId ?? null,
  itemId: ing.itemId ?? null,
  originalText: ing.originalText ?? null,
  preparation: firstNonBlank(ing.preparation)?.trim() ?? null,
  section: firstNonBlank(ing.section)?.trim() ?? null,
  notes: firstNonBlank(ing.notes)?.trim() ?? null,
  isOptional: ing.isOptional,
});

/** Minutes of none are a time not stated, as the form shows them. */
const minutesOf = (typed: string) => {
  const minutes = parseFractionalInput(typed);
  return minutes === 0 ? null : minutes;
};

/** What the form holds, in the app's values: a blank field is null. */
const contentOf = (state: RecipeFormState): RecipeContent => ({
  name: state.name.trim(),
  description: state.description.trim() || null,
  status: state.status,
  photo: state.photo,
  videoUrl: state.videoUrl.trim() || null,
  servings: parseFractionalInput(state.servings),
  prepTimeMinutes: minutesOf(state.prepTimeMinutes),
  cookTimeMinutes: minutesOf(state.cookTimeMinutes),
  caloriesPerServing: parseFractionalInput(state.caloriesPerServing),
  difficulty: state.difficulty,
  recipeCategory: state.category,
  cuisines: state.cuisines,
  diets: state.diets,
  healthGoals: state.healthGoals,
  intolerances: state.intolerances,
  lines: state.ingredients.map(lineContentOf),
  steps: state.steps.map(step => ({
    text: step.instruction.trim(),
    section: step.section.trim() || null,
  })),
  notes: state.notes.trim() || null,
  tips: state.tips.trim() || null,
  tags: parseCommaTags(state.tags),
  originalAuthor: state.originalAuthor.trim() || null,
});

const stepsOf = (steps: readonly RecipeStepContent[]): StepFormState[] =>
  steps.map(({ text, section }, index) => ({
    id: generateTempId(),
    instruction: text,
    section: section ?? '',
    sortOrder: index,
  }));

const minutesText = (minutes: number | null) =>
  minutes ? String(minutes) : '';

export function useRecipeForm() {
  const form = useForm<RecipeFormState>({
    resolver: yupResolver(recipeFormSchema),
    defaultValues: recipeFormDefaults(),
  });
  const { control, setValue, getValues, reset } = form;
  const { isSubmitted } = form.formState;

  // The pickers and lists render against a value object rather than one
  // `Controller` each, so the whole form is watched. `useWatch`, never
  // `watch()` — the React Compiler cannot memoize the function that returns.
  const state = useWatch({ control }) as RecipeFormState;

  // Field updaters
  // The children name a top-level field; react-hook-form's `PathValue` cannot
  // reduce against an unresolved generic, so the bridge carries one cast.
  const updateField = <K extends keyof RecipeFormState>(
    field: K,
    value: RecipeFormState[K],
  ) => {
    setValue(field, value as PathValue<RecipeFormState, K>, {
      shouldDirty: true,
    });
  };

  const setIngredients = (next: IngredientFormState[]) => {
    setValue('ingredients', next, {
      shouldDirty: true,
      shouldValidate: isSubmitted,
    });
  };

  const setSteps = (next: StepFormState[]) => {
    setValue('steps', next, {
      shouldDirty: true,
      shouldValidate: isSubmitted,
    });
  };

  // Ingredient management
  const addIngredient = (ingredient?: Partial<IngredientFormState>) => {
    const current = getValues('ingredients');
    setIngredients([
      ...current,
      {
        id: generateTempId(),
        name: '',
        quantity: 1,
        unitId: null,
        itemId: null,
        preparation: '',
        section: '',
        notes: '',
        isOptional: false,
        sortOrder: current.length,
        ...ingredient,
      },
    ]);
  };

  /** Rows read from pasted lines, after the ones the form holds. */
  const appendIngredients = (
    rows: readonly Omit<IngredientFormState, 'id' | 'sortOrder'>[],
  ) => {
    const current = getValues('ingredients');
    setIngredients([
      ...current,
      ...rows.map((row, index) => ({
        ...row,
        id: generateTempId(),
        sortOrder: current.length + index,
      })),
    ]);
  };

  const updateIngredient = (
    id: string,
    updates: Partial<IngredientFormState>,
  ) => {
    setIngredients(
      getValues('ingredients').map(ing =>
        ing.id === id ? { ...ing, ...updates } : ing,
      ),
    );
  };

  const removeIngredient = (id: string) => {
    setIngredients(getValues('ingredients').filter(ing => ing.id !== id));
  };

  // Step management
  const addStep = ({ instruction, section }: StepText) => {
    const current = getValues('steps');
    setSteps([
      ...current,
      {
        id: generateTempId(),
        instruction,
        section,
        sortOrder: current.length,
      },
    ]);
  };

  const updateStep = (id: string, { instruction, section }: StepText) => {
    setSteps(
      getValues('steps').map(step =>
        step.id === id ? { ...step, instruction, section } : step,
      ),
    );
  };

  const removeStep = (id: string) => {
    setSteps(getValues('steps').filter(step => step.id !== id));
  };

  // Tags
  const setDiets = (diets: Diet[]) => {
    setValue('diets', diets, { shouldDirty: true });
  };

  const setHealthGoals = (healthGoals: HealthGoal[]) => {
    setValue('healthGoals', healthGoals, { shouldDirty: true });
  };

  const setIntolerances = (intolerances: Intolerance[]) => {
    setValue('intolerances', intolerances, { shouldDirty: true });
  };

  // The builders read the form itself: `state` is the last render's, which a
  // save pressed straight after typing outruns.

  /** A new recipe from the form, and where a capture read it. */
  const buildNewRecipe = (): NewRecipe => {
    const values = getValues();
    const content = contentOf(values);
    return {
      ...content,
      servings: content.servings ?? DEFAULT_SERVINGS,
      source: values.capturedFrom?.source ?? null,
      sourceUrl: values.capturedFrom?.sourceUrl ?? null,
    };
  };

  /** The form's whole content, as an edit of the recipe it loaded. */
  const buildRecipeEdit = (): RecipeEdit => {
    const values = getValues();
    return {
      content: contentOf(values),
      seen: values.seen,
      linesUnread: values.ingredientsUnread,
    };
  };

  // Fills the form from the recipe an edit opens.
  const populateFromRecipe = (recipe: EditableRecipe) => {
    const formState: RecipeFormState = {
      name: recipe.name,
      description: recipe.description ?? '',
      photo: recipe.photo,
      videoUrl: recipe.videoUrl ?? '',
      servings: String(recipe.servings),
      prepTimeMinutes: minutesText(recipe.prepTimeMinutes),
      cookTimeMinutes: minutesText(recipe.cookTimeMinutes),
      caloriesPerServing: formatNumberForInput(recipe.caloriesPerServing),
      difficulty: recipe.difficulty,
      category: recipe.recipeCategory,
      cuisines: [...recipe.cuisines],
      status: recipe.status,
      diets: [...recipe.diets],
      healthGoals: [...recipe.healthGoals],
      intolerances: [...recipe.intolerances],
      ingredients: recipe.lines.map(line => ({
        id: generateTempId(),
        name: line.name,
        quantity: line.quantity,
        unitId: line.unit?.id ?? null,
        unitLabel: unitLabel(line.unit),
        originalText: line.originalText,
        itemId: line.item?.id ?? null,
        preparation: line.preparation ?? '',
        section: line.section ?? '',
        notes: line.notes ?? '',
        isOptional: line.isOptional,
        sortOrder: line.sortOrder,
      })),
      steps: stepsOf(recipe.steps),
      notes: recipe.notes ?? '',
      tips: recipe.tips ?? '',
      originalAuthor: recipe.originalAuthor ?? '',
      capturedFrom: null,
      tags: recipe.tags.join(', '),
      seen: recipe.seen,
      ingredientsUnread: recipe.linesUnread,
    };
    // `reset` re-baselines `isDirty`, so loading a recipe does not read as an
    // edit — which is what the hand-rolled initial-state snapshot was for.
    reset(formState);
  };

  /**
   * A new recipe filled with what a capture read, and the link this device sent
   * it. Nothing is saved until the user saves.
   */
  const populateFromCapture = (
    draft: CaptureDraft,
    sourceUrl: string | null,
  ) => {
    const defaults = recipeFormDefaults();
    reset({
      ...defaults,
      name: draft.name ?? '',
      description: draft.description ?? '',
      servings: draft.servings ? String(draft.servings) : defaults.servings,
      prepTimeMinutes: minutesText(draft.prepTimeMinutes),
      cookTimeMinutes: minutesText(draft.cookTimeMinutes),
      caloriesPerServing: formatNumberForInput(draft.caloriesPerServing),
      category: draft.category,
      diets: [...draft.diets],
      originalAuthor: draft.authorName ?? '',
      photo: draft.imageUploadKey
        ? { uri: null, uploadKey: draft.imageUploadKey }
        : null,
      capturedFrom: { source: draft.sourceName, sourceUrl },
      // A line is linked only where the server was confident; the rest keep
      // their line as written for the user to match.
      ingredients: draft.lines.map((line, index) => ({
        ...toPastedIngredient(line),
        id: generateTempId(),
        sortOrder: index,
      })),
      steps: stepsOf(draft.steps),
    });
  };

  return {
    control,
    state,
    errors: form.formState.errors,
    isDirty: form.formState.isDirty,
    handleSubmit: form.handleSubmit,
    setError: form.setError,
    updateField,
    addIngredient,
    appendIngredients,
    updateIngredient,
    removeIngredient,
    addStep,
    updateStep,
    removeStep,
    setDiets,
    setHealthGoals,
    setIntolerances,
    buildNewRecipe,
    buildRecipeEdit,
    populateFromRecipe,
    populateFromCapture,
  };
}
