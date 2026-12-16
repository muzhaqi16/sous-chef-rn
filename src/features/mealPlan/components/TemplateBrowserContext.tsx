import { createActionsContext } from '#hooks/utils/createActionsContext';

interface TemplateBrowserActions {
  onSelectTemplate: (templateId: string) => void;
}

const templateBrowserContext = createActionsContext<TemplateBrowserActions>(
  'TemplateBrowserProvider',
);

export const TemplateBrowserProvider = templateBrowserContext.Provider;
export const useTemplateBrowserActions = templateBrowserContext.useActions;
