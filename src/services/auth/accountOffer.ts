import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { enterAppStage } from '#store/navigationAccessors';

/**
 * The way from the phone's own data to an account: says first that a new
 * account takes it along and an existing one asks. Nothing moves until a
 * sign-in has succeeded.
 */
export function goToAccount(): void {
  alertService.alert(
    t('withoutAccount.leaveTitle'),
    t('withoutAccount.leaveBody'),
    [
      { text: t('withoutAccount.stay'), style: 'cancel' },
      { text: t('labels.continue'), onPress: () => enterAppStage('auth') },
    ],
  );
}

interface AccountOffer {
  /** What needs the account, where the caller can say more than "this". */
  title?: string;
  /** What the person can do without one. */
  instead?: { label: string; onPress: () => void };
}

/** Says that only an account allows this, and offers to create one. */
export function offerAccount({ title, instead }: AccountOffer = {}): void {
  alertService.alert(
    title ?? t('withoutAccount.neededTitle'),
    t('withoutAccount.neededBody'),
    [
      { text: t('labels.notNow'), style: 'cancel' },
      ...(instead ? [{ text: instead.label, onPress: instead.onPress }] : []),
      { text: t('withoutAccount.create'), onPress: goToAccount },
    ],
  );
}
