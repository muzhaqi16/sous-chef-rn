import React, { useRef, useState } from 'react';
import { errorService } from '#services/errorService';
import { alertService } from '#services/alertService';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { UnitPicker } from '#features/pantry/components/UnitPicker';
import { PackageSizeSheet } from '#features/pantry/ui/PackageSizeSheet';
import type { PantryOperation } from '#features/pantry/hooks/useOperationUnits';
import { usePantryActionState } from '#features/pantry/hooks/usePantryActionState';
import { useOpening } from '#hooks/ui/useOpening';
import { commonStyles } from '#styles/commonStyles';
import { Text } from '#components/atoms/Text';
import { DataStateView } from '#components/organisms/DataStateView';
import type { StackWithUnit } from '#entities/pantryItem/domain/pantryItem';
import { formatAmountLeft } from '#features/pantry/hooks/usePantryItemTransformation';
import { shownParts } from '#features/pantry/utils/judgeDeduction';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import type {
  PantryActionSharedState,
  UsedBatch,
} from '#features/pantry/types';

interface PantryActionModalProps {
  visible: boolean;
  /** Read as the sheet opens; the caller may clear it as the sheet closes. */
  pantryItemId: string | null;
  onClose: () => void;
  currentQuantityLabel?: string;
  /** Selects which unit-eligibility query runs. */
  operation: PantryOperation;
  /**
   * An action on this batch alone: what it holds is what is available, to the
   * form as to the line above it.
   */
  batch?: UsedBatch | null;
  /**
   * The action's form: its bar (`PantryActionHeader`) and its fields, mounted
   * fresh for each opening. `pantryItem` is null until the stack is read.
   */
  renderForm: (
    shared: PantryActionSharedState,
    pantryItem: StackWithUnit | null,
  ) => React.ReactNode;
}

/**
 * The sheet the pantry actions (consume, waste, restock) open in. Each opening
 * mounts the stack's frame and the action's form afresh.
 */
export const PantryActionModal: React.FC<PantryActionModalProps> = ({
  visible,
  pantryItemId,
  onClose,
  ...frame
}) => {
  const presented = visible && !!pantryItemId;
  const opening = useOpening(presented, pantryItemId);

  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={presented}
      onDismiss={onClose}
      style={commonStyles.bottomSheetScrollView}
      contentContainerStyle={commonStyles.bottomSheetContent}
    >
      {opening?.payload ? (
        <PantryActionFrame
          key={opening.id}
          pantryItemId={opening.payload}
          {...frame}
        />
      ) : null}
    </Sheet>
  );
};

type PantryActionFrameProps = Omit<
  PantryActionModalProps,
  'visible' | 'pantryItemId' | 'onClose'
> & { pantryItemId: string };

/** One opening: the stack and the unit it is measured in, around the action's form. */
const PantryActionFrame: React.FC<PantryActionFrameProps> = ({
  pantryItemId,
  currentQuantityLabel,
  operation,
  batch = null,
  renderForm,
}) => {
  const { t } = useTranslation('pantry');
  const readingSystem = useReadingSystem();
  const [isSizing, setIsSizing] = useState(false);
  const { pantryItem, shared, units, state, retry } = usePantryActionState({
    pantryItemId,
    batch,
    operation,
    onEnterSize: () => setIsSizing(true),
  });

  return (
    <>
      {!!pantryItem && (
        <>
          {/* Item Info */}
          <View style={commonStyles.bottomSheetItemInfo}>
            <Text role="heading" style={commonStyles.bottomSheetItemName}>
              {pantryItem.name}
            </Text>
            <View style={commonStyles.bottomSheetItemRow}>
              <Text role="body" tone="secondary">
                {currentQuantityLabel ?? t('pantryAction.availableDefault')}{' '}
              </Text>
              <Text role="bodyStrong">
                {batch
                  ? t(
                      'pantryAction.availableAmount',
                      shownParts(shared.leftAfter(0)),
                    )
                  : formatAmountLeft(pantryItem, readingSystem)}
              </Text>
            </View>
          </View>

          {/* Unit Picker */}
          <UnitPicker
            label={t('pantryAction.countIn')}
            ranked={units.ranked}
            groups={units.groups}
            selectedUnitId={shared.selectedUnitInfo?.unitId}
            onSelect={shared.setSelectedUnitInfo}
            loading={units.loading}
          />
        </>
      )}

      {renderForm(shared, pantryItem)}
      <PackageSizeSheet
        stack={isSizing ? pantryItem : null}
        onClose={() => setIsSizing(false)}
      />

      {state === 'error' || state === 'offline' ? (
        <DataStateView state={state} onRetry={retry} />
      ) : null}
    </>
  );
};

interface PantryActionHeaderProps {
  title: string;
  /** Names the confirm for a screen reader: the action it takes. */
  confirmLabel: string;
  onClose: () => void;
  /**
   * Null while there is no stack to act on. Resolves once the action settles;
   * a throw is a failure no field can hold, said in an alert.
   */
  onConfirm: (() => Promise<unknown>) | null;
}

/** An action form's bar: close, its title, and a confirm that saves once at a time. */
export const PantryActionHeader: React.FC<PantryActionHeaderProps> = ({
  title,
  confirmLabel,
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation('pantry');
  const submitting = useRef(false);
  const [saving, setSaving] = useState(false);

  const confirm = async (send: () => Promise<unknown>) => {
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    try {
      await send();
    } catch (error) {
      errorService.reportError(error, {
        operation: 'Confirm pantry action',
      });
      alertService.alert(t('labels.error'), t('errors.codes.genericRetry'));
    }
    submitting.current = false;
    setSaving(false);
  };

  return (
    <SheetHeaderSlot>
      <SheetHeader
        title={title}
        onClose={onClose}
        confirm={
          onConfirm
            ? {
                onPress: () => {
                  void confirm(onConfirm);
                },
                accessibilityLabel: confirmLabel,
                loading: saving,
                testID: pantryTestIDs.actionConfirm,
              }
            : undefined
        }
      />
    </SheetHeaderSlot>
  );
};
