/**
 * What each meal plan and template write changes on the device, as a pending
 * layer. The server's answer writes its own rows; `commit` adds what it cannot
 * state.
 */
import { inputIdOf } from '#apollo/pendingWrites/inputId';
import type { LocalWrite } from '#apollo/pendingWrites/types';
import {
  TemplateCategory,
  type CreateMealTemplateItemInput,
  type CreateMealPlanInput,
  type CreateMealPlanItemInput,
  type CreateMealTemplateInput,
} from '#graphql/generated/schemaTypes';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { isRecord } from '#utils/isRecord';
import {
  addToMealPlans,
  hideMealPlan,
  writeLocalMealPlan,
} from '#features/mealPlan/cache/mealPlan';
import {
  adoptServerMealPlanItem,
  hideMealPlanItem,
  removeFromMealPlanItems,
  showLocalMealPlanItem,
} from '#features/mealPlan/cache/mealPlanItem';
import {
  addToMealTemplates,
  hideMealTemplate,
  writeLocalMealTemplate,
} from '#features/mealPlan/cache/mealTemplate';
import {
  addTemplateItemToCache,
  hideTemplateItem,
  linkTemplateItem,
  localTemplateItem,
  removeTemplateItemFromCache,
} from '#features/mealPlan/cache/mealTemplateItem';
import {
  removeFromMealPlans,
  removeFromMealTemplates,
} from '#features/mealPlan/cache/removals';
import { bindLocalWrite } from '#apollo/pendingWrites/bindLocalWrite';
import { entityFields } from '#apollo/pendingWrites/entityFields';
import {
  CreateMealPlanDocument,
  CreateMealPlanItemDocument,
  DeleteMealPlanDocument,
  DeleteMealPlanItemDocument,
  UpdateMealPlanDocument,
  UpdateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import {
  CreateMealTemplateItemDocument,
  CreateMealTemplateDocument,
  DeleteMealTemplateDocument,
  DeleteMealTemplateItemDocument,
  UpdateMealTemplateDocument,
  UpdateMealTemplateItemDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';

const idOf = (value: unknown): string | undefined =>
  isRecord(value) && typeof value.id === 'string' ? value.id : undefined;

export type CreatePlanInputs = {
  plan: CreateMealPlanInput & { id: string };
  creatorId?: string;
  now: string;
};

export const createPlan: LocalWrite<CreatePlanInputs> = {
  apply(cache, { inputs: { plan, creatorId, now } }) {
    if (!creatorId) return;
    const row = writeLocalMealPlan(cache, plan.id, plan, creatorId, now);
    addToMealPlans(cache, row, { position: 'start' });
  },
  commit(cache, { inputs: { plan } }) {
    addToMealPlans(
      cache,
      { __typename: 'MealPlan', id: plan.id },
      { position: 'start' },
    );
  },
};

export const removePlan: LocalWrite = {
  apply(cache, { variables }) {
    const id = inputIdOf(variables);
    if (id) hideMealPlan(cache, id);
  },
  // The answer names the row, which puts it back in the server's data.
  commit(cache, { variables }) {
    const id = inputIdOf(variables);
    if (id) removeFromMealPlans(cache, id, { evictItem: true });
  },
};

export type CreatePlanItemInputs = { item: CreateMealPlanItemInput };

export const createPlanItem: LocalWrite<CreatePlanItemInputs> = {
  apply(cache, { inputs: { item } }) {
    showLocalMealPlanItem(cache, item);
  },
  // A meal the plan already held on that day, slot and recipe answers its own id.
  commit(cache, { inputs: { item } }, data) {
    const payload: unknown = appliedPayload(data);
    const answered = idOf(isRecord(payload) ? payload.mealPlanItem : undefined);
    if (answered) {
      adoptServerMealPlanItem(cache, item.mealPlanId, answered, item.id);
    }
  },
};

export type RemovePlanItemInputs = { mealPlanId: string | null };

export const removePlanItem: LocalWrite<RemovePlanItemInputs> = {
  apply(cache, { variables, inputs: { mealPlanId } }) {
    const id = inputIdOf(variables);
    if (id && mealPlanId) hideMealPlanItem(cache, mealPlanId, id);
  },
  // The answer names the row, which puts it back in the server's data.
  commit(cache, { variables, inputs: { mealPlanId } }) {
    const id = inputIdOf(variables);
    if (id && mealPlanId) {
      removeFromMealPlanItems(cache, mealPlanId, id, { evictItem: true });
    }
  },
};

export type CreateTemplateInputs = {
  template: CreateMealTemplateInput & { id: string };
  ownerId?: string;
  now: string;
};

export const createTemplate: LocalWrite<CreateTemplateInputs> = {
  apply(cache, { inputs: { template, ownerId, now } }) {
    if (!ownerId) return;
    addToMealTemplates(
      cache,
      writeLocalMealTemplate(cache, template.id, template, ownerId, now),
    );
  },
  commit(cache, { inputs: { template } }) {
    addToMealTemplates(cache, {
      __typename: 'MealTemplate',
      id: template.id,
      category: template.category ?? TemplateCategory.Custom,
    });
  },
};

export const removeTemplate: LocalWrite = {
  apply(cache, { variables }) {
    const id = inputIdOf(variables);
    if (id) hideMealTemplate(cache, id);
  },
  // The answer names the row, which puts it back in the server's data.
  commit(cache, { variables }) {
    const id = inputIdOf(variables);
    if (id) removeFromMealTemplates(cache, id, { evictItem: true });
  },
};

export type CreateTemplateItemInputs = {
  item: CreateMealTemplateItemInput & { id: string };
};

const showTemplateItem: LocalWrite<CreateTemplateItemInputs>['apply'] = (
  cache,
  { inputs: { item } },
) => {
  addTemplateItemToCache(
    cache,
    item.templateId,
    localTemplateItem(cache, item.id, item),
  );
};

export const createTemplateItem: LocalWrite<CreateTemplateItemInputs> = {
  apply: showTemplateItem,
  // The answer states the row, so only its edge is the write's; an answer
  // without one leaves the row as the device wrote it.
  commit(cache, write, data) {
    const payload: unknown = appliedPayload(data);
    const answered = idOf(
      isRecord(payload) ? payload.mealTemplateItem : undefined,
    );
    if (answered) {
      linkTemplateItem(cache, write.inputs.item.templateId, answered);
      return;
    }
    showTemplateItem(cache, write);
  },
};

export type RemoveTemplateItemInputs = { templateId: string };

export const removeTemplateItem: LocalWrite<RemoveTemplateItemInputs> = {
  apply(cache, { variables, inputs: { templateId } }) {
    const id = inputIdOf(variables);
    if (id) hideTemplateItem(cache, templateId, id);
  },
  // The answer names the row, which puts it back in the server's data.
  commit(cache, { variables, inputs: { templateId } }) {
    const id = inputIdOf(variables);
    if (id) removeTemplateItemFromCache(cache, templateId, id);
  },
};

// Each document this feature sends as a local write, bound to its write.
export const createMealPlanWrite = bindLocalWrite(
  CreateMealPlanDocument,
  createPlan,
);
export const updateMealPlanWrite = bindLocalWrite(
  UpdateMealPlanDocument,
  entityFields,
);
export const deleteMealPlanWrite = bindLocalWrite(
  DeleteMealPlanDocument,
  removePlan,
);
export const createMealPlanItemWrite = bindLocalWrite(
  CreateMealPlanItemDocument,
  createPlanItem,
);
export const updateMealPlanItemWrite = bindLocalWrite(
  UpdateMealPlanItemDocument,
  entityFields,
);
export const deleteMealPlanItemWrite = bindLocalWrite(
  DeleteMealPlanItemDocument,
  removePlanItem,
);
export const createMealTemplateWrite = bindLocalWrite(
  CreateMealTemplateDocument,
  createTemplate,
);
export const updateMealTemplateWrite = bindLocalWrite(
  UpdateMealTemplateDocument,
  entityFields,
);
export const deleteMealTemplateWrite = bindLocalWrite(
  DeleteMealTemplateDocument,
  removeTemplate,
);
export const createMealTemplateItemWrite = bindLocalWrite(
  CreateMealTemplateItemDocument,
  createTemplateItem,
);
export const updateMealTemplateItemWrite = bindLocalWrite(
  UpdateMealTemplateItemDocument,
  entityFields,
);
export const deleteMealTemplateItemWrite = bindLocalWrite(
  DeleteMealTemplateItemDocument,
  removeTemplateItem,
);
