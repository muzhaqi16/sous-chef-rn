import React, { useState } from 'react';
import { View } from 'react-native';
import type { StaticScreenProps } from '@react-navigation/native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { ListWithControls } from '#components/templates/ListWithControls';
import { SubScreen } from '#components/templates/SubScreen';
import { Text } from '#components/atoms/Text';
import { SettingSwitch } from '#components/molecules/SettingSwitch';
import { ItemCard } from '#components/organisms/ItemCard';
import { SettingsSection } from '#components/organisms/SettingsSection';
import { deleteAction } from '#components/organisms/SwipeableItem/commonActions';
import { SwipeRowList } from '#components/organisms/SwipeRowList';
import { TextEditBottomSheet } from '#components/organisms/TextEditBottomSheet/TextEditBottomSheet';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { useBrandLists } from '#features/profile/hooks/useBrandLists';
import type { BrandListBrand } from '#entities/account/domain/brandList';
import { AddBrandSheet } from '#features/profile/components/AddBrandSheet';
import { profileTestIDs } from '#features/profile/testIDs';
import { brandListNameSchema } from '#features/profile/utils/brandListName';

const keyOf = (brand: BrandListBrand) => brand.entryId;

type BrandListScreenProps = StaticScreenProps<{ listId: string }>;

/** One of the user's brand lists: its switch, its brands, and its name. */
const BrandListContent: React.FC<BrandListScreenProps> = ({ route }) => {
  const { listId } = route.params;
  const { t } = useTranslation('profile');
  const { goBack } = useAppNavigation();
  const {
    lists,
    state,
    refetch,
    setEnabled,
    renameList,
    deleteList,
    addBrand,
    removeBrand,
  } = useBrandLists();
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const { refreshing, onRefresh } = usePullToRefresh(refetch);
  const list = lists.find(candidate => candidate.id === listId);

  const confirmDelete = () => {
    if (!list) return;
    alertService.alert(
      t('labels.deleteNamed', { name: list.name }),
      t('brandLists.deleteBody'),
      destructiveConfirm(t('brandLists.deleteList'), () => {
        goBack();
        void deleteList(list.id);
      }),
    );
  };

  return (
    <SubScreen
      title={list?.name ?? t('brandLists.title')}
      testID={profileTestIDs.brandListScreen}
      actions={
        list
          ? [
              {
                icon: 'add',
                accessibilityLabel: t('brandLists.addBrand'),
                onPress: () => setAdding(true),
                testID: profileTestIDs.brandListAddBrand,
              },
            ]
          : []
      }
      scroll="list"
      gutter="none"
      // Its last list deleted, the screen is on its way out.
      state={{ value: state === 'empty' ? 'ready' : state, onRetry: onRefresh }}
    >
      {!!list && (
        <>
          <ListWithControls
            controls={
              <SettingsSection>
                <SettingSwitch
                  title={t('brandLists.applies')}
                  value={list.isEnabled}
                  onValueChange={enabled => {
                    void setEnabled(list.id, enabled);
                  }}
                  testID={profileTestIDs.brandListSwitch(list.id)}
                />
              </SettingsSection>
            }
          >
            <SwipeRowList
              name="BrandList"
              rows={list.brands}
              keyOf={keyOf}
              renderRow={(brand, { onRemove, onSwipeableWillOpen }) => (
                <ItemCard
                  id={brand.entryId}
                  title={brand.name}
                  subtitle={brand.reason ?? undefined}
                  rightActions={[
                    deleteAction(t('labels.remove'), () => {
                      onRemove(() => {
                        void removeBrand(list.id, brand.entryId);
                      });
                    }),
                  ]}
                  onSwipeableWillOpen={onSwipeableWillOpen}
                  testID={profileTestIDs.brandEntryRow(brand.entryId)}
                />
              )}
              refreshing={refreshing}
              onRefresh={onRefresh}
              footer={
                <View style={styles.footer}>
                  {list.brands.length === 0 ? (
                    <Text role="body" tone="secondary">
                      {t('brandLists.noBrands')}
                    </Text>
                  ) : null}
                  <SettingsSection
                    items={[
                      {
                        key: 'rename',
                        type: 'action',
                        label: t('brandLists.rename'),
                        onPress: () => setRenaming(true),
                        testID: profileTestIDs.brandListRename,
                      },
                      {
                        key: 'delete',
                        type: 'action',
                        label: t('brandLists.deleteList'),
                        onPress: confirmDelete,
                        testID: profileTestIDs.brandListDelete,
                      },
                    ]}
                  />
                </View>
              }
            />
          </ListWithControls>
          <AddBrandSheet
            visible={adding}
            listName={list.name}
            heldBrandIds={new Set(list.brands.map(brand => brand.brandId))}
            onDismiss={() => setAdding(false)}
            onPick={(brand, reason) => addBrand(list.id, brand, reason)}
          />
          <TextEditBottomSheet
            visible={renaming}
            title={t('brandLists.rename')}
            label={t('brandLists.nameLabel')}
            initialValue={list.name}
            fieldKey="name"
            validationSchema={brandListNameSchema}
            maxLength={100}
            onClose={() => setRenaming(false)}
            onSave={name => {
              setRenaming(false);
              void renameList(list.id, name.trim());
            }}
          />
        </>
      )}
    </SubScreen>
  );
};

export const BrandListScreen: React.FC<BrandListScreenProps> = props => {
  const { t } = useTranslation('profile');
  const { goBack } = useAppNavigation();
  return (
    <HeldDataGate
      header={{ title: t('brandLists.title'), back: goBack }}
      testID={profileTestIDs.brandListScreen}
    >
      <BrandListContent {...props} />
    </HeldDataGate>
  );
};

const styles = StyleSheet.create(theme => ({
  // The last brand's card carries its own gap, so the footer adds the rest.
  footer: {
    marginTop: theme.layout.stackGap - theme.layout.rowGap,
    gap: theme.layout.stackGap,
  },
}));
