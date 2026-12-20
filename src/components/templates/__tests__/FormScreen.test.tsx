import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import {
  renderOnDevice,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useFormScreenExit } from '#hooks/navigation/useFormScreenExit';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { FormScreen } from '../FormScreen';

beforeEach(() => jest.clearAllMocks());

function EditForm({ hasInput }: { hasInput: boolean }) {
  const { goBack } = useAppNavigation();
  const { unsavedChanges } = useFormScreenExit(hasInput);
  return (
    <FormScreen
      title="Edit"
      onClose={goBack}
      onSave={goBack}
      unsavedChanges={unsavedChanges}
    >
      {null}
    </FormScreen>
  );
}

const closeForm = async (hasInput: boolean) => {
  renderOnDevice(<EditForm hasInput={hasInput} />, {
    from: { name: 'Home' },
  });
  await userEvent.setup().press(closeButton());
};

const closeButton = () =>
  screen.getByRole('button', { name: t('labels.close') });

const answer = (label: string) => {
  const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
  act(() => {
    buttons?.find(button => button.text === label)?.onPress?.();
  });
};

describe('leaving a full-screen form', () => {
  it('asks first while it holds changes not saved: Cancel stays, Discard leaves', async () => {
    await closeForm(true);

    expect(alertService.alert).toHaveBeenCalledWith(
      t('confirmations.discardChangesTitle'),
      t('confirmations.discardChanges'),
      expect.anything(),
    );
    answer(t('labels.cancel'));
    expect(closeButton()).toBeVisible();

    await userEvent.setup().press(closeButton());
    answer(t('labels.discard'));
    expect(screen.getByText(standInText('Home'))).toBeVisible();
  });

  it('leaves at once with nothing to lose', async () => {
    await closeForm(false);

    expect(alertService.alert).not.toHaveBeenCalled();
    expect(screen.getByText(standInText('Home'))).toBeVisible();
  });
});
