import React, { useEffect, useState } from 'react';
import { usePreventRemoveContext, useRoute } from '@react-navigation/native';
import { screen, userEvent } from '@testing-library/react-native';
import {
  renderOnDevice,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { ThemedTextInput } from '#components/atoms/themedComponents';
import { FormScreen } from '#components/templates/FormScreen';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { useAppNavigation } from '../useAppNavigation';
import { useFormScreenExit } from '../useFormScreenExit';

beforeEach(() => jest.clearAllMocks());

/** Hears whether the form is guarded, each time that changes. */
const guarded = jest.fn();

function GuardProbe() {
  const { key } = useRoute();
  const { preventedRoutes } = usePreventRemoveContext();
  const held = preventedRoutes[key]?.preventRemove === true;
  useEffect(() => guarded(held), [held]);
  return null;
}

/** A form whose note is its input, saved by pressing Save. */
function NoteForm() {
  const { goBack } = useAppNavigation();
  const [note, setNote] = useState('');
  const { unsavedChanges, leave } = useFormScreenExit(note !== '');
  return (
    <FormScreen
      title="Note"
      onClose={goBack}
      onSave={leave}
      unsavedChanges={unsavedChanges}
    >
      <ThemedTextInput
        accessibilityLabel="Note"
        value={note}
        onChangeText={setNote}
      />
      <GuardProbe />
    </FormScreen>
  );
}

const typeNote = async () => {
  renderOnDevice(<NoteForm />, { from: { name: 'Home' } });
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Note'), 'rye');
  return user;
};

describe("a full-screen form's way out", () => {
  it('asks before leaving what was typed', async () => {
    const user = await typeNote();

    await user.press(screen.getByRole('button', { name: t('labels.close') }));

    expect(alertService.alert).toHaveBeenCalledWith(
      t('confirmations.discardChangesTitle'),
      t('confirmations.discardChanges'),
      expect.anything(),
    );
  });

  it('leaves without asking once the save lands', async () => {
    const user = await typeNote();

    await user.press(screen.getByRole('button', { name: t('labels.save') }));

    expect(alertService.alert).not.toHaveBeenCalled();
    expect(screen.getByText(standInText('Home'))).toBeVisible();
  });

  it('stays guarded until a saved form is gone, so its header never changes as it leaves', async () => {
    const user = await typeNote();
    expect(guarded).toHaveBeenLastCalledWith(true);
    guarded.mockClear();

    await user.press(screen.getByRole('button', { name: t('labels.save') }));

    expect(screen.getByText(standInText('Home'))).toBeVisible();
    expect(guarded).not.toHaveBeenCalled();
  });
});
