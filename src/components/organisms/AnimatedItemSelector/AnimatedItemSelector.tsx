import { ActionTray } from '#components/templates/ActionTray/ActionTray';
import { SelectorContent } from './SelectorContent';
import { ActionButtons } from './ActionButtons';
import type { AnimatedItemSelectorProps, SelectableItem } from './types';

export const AnimatedItemSelector = <T extends SelectableItem>({
  config,
  isVisible,
  onClose,
  onOpen,
}: AnimatedItemSelectorProps<T>) => {
  return (
    <ActionTray
      visible={isVisible}
      title={config.title}
      headerActions={config.headerActions}
      onDismiss={() => onClose?.()}
      onOpen={onOpen}
      showCloseButton={true}
      enableBackdrop={true}
      // Only mount the footer when there are actions: ActionButtons renders
      // null for an empty list, but passing it anyway would still make
      // ActionTray draw the bordered footer band and reserve its space.
      footer={
        config.actions.length ? (
          <ActionButtons actions={config.actions} />
        ) : undefined
      }
    >
      <SelectorContent config={config} />
    </ActionTray>
  );
};
