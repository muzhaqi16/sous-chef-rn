import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { Chip } from '#components/molecules/Chip';
import { PeopleStepper } from '#components/molecules/PeopleStepper';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { COOKS_FOR_MAX, FAMILY_DEFAULT } from '#domain/servings';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { useOpening } from '#hooks/ui/useOpening';
import { useTranslation } from '#i18n';

interface MatchServingsProps {
  /** For how many the recipes are judged; null at each one's own servings. */
  servings: number | null;
  onPick: (servings: number | null) => void;
  onClose: () => void;
}

/** One opening: nothing is judged again until the choice is confirmed. */
const MatchServings: React.FC<MatchServingsProps> = ({
  servings,
  onPick,
  onClose,
}) => {
  const { t } = useTranslation('recipes');
  const [own, setOwn] = useState(servings === null);
  const [people, setPeople] = useState(servings ?? FAMILY_DEFAULT);
  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('recipes.servingsToCheck')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              onPick(own ? null : people);
              onClose();
            },
          }}
        />
      </SheetHeaderSlot>
      <View style={styles.own}>
        <Chip
          label={t('recipes.ownServings')}
          selected={own}
          onPress={() => setOwn(!own)}
          testID={recipesTestIDs.savedMatchOwnServings}
        />
      </View>
      <View>
        <SectionHeader>{t('recipes.peopleToCookFor')}</SectionHeader>
        <PeopleStepper
          value={people}
          min={1}
          max={COOKS_FOR_MAX}
          onChange={next => {
            setOwn(false);
            setPeople(next);
          }}
          label={t('recipes.peopleToCookFor')}
        />
      </View>
    </>
  );
};

/** For how many Saved Recipes is judged against the pantry. */
export const MatchServingsSheet: React.FC<
  MatchServingsProps & { visible: boolean }
> = ({ visible, ...choice }) => {
  const opening = useOpening(visible);
  return (
    <Sheet
      mode="form"
      visible={visible}
      onDismiss={choice.onClose}
      headerFromContent
      contentContainerStyle={styles.content}
    >
      {opening ? <MatchServings key={opening.id} {...choice} /> : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    gap: theme.layout.stackGap,
  },
  own: {
    flexDirection: 'row',
  },
}));
