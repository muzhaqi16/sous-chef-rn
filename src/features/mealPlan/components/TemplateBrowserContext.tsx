import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from 'react';

interface TemplateBrowserContextValue {
  onSelectTemplate: (templateId: string) => void;
}

const TemplateBrowserContext =
  createContext<TemplateBrowserContextValue | null>(null);

export const TemplateBrowserProvider: React.FC<{
  children: ReactNode;
  onSelectTemplate: (templateId: string) => void;
}> = ({ children, onSelectTemplate }) => {
  const ref = useRef(onSelectTemplate);
  useEffect(() => {
    ref.current = onSelectTemplate;
  });

  const stable: TemplateBrowserContextValue = {
    onSelectTemplate: templateId => ref.current(templateId),
  };

  return (
    <TemplateBrowserContext.Provider value={stable}>
      {children}
    </TemplateBrowserContext.Provider>
  );
};

export const useTemplateBrowserActions = (): TemplateBrowserContextValue => {
  const ctx = useContext(TemplateBrowserContext);
  if (!ctx)
    throw new Error(
      'useTemplateBrowserActions must be used within TemplateBrowserProvider',
    );
  return ctx;
};
