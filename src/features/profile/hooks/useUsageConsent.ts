import { recordUsageDataConsent } from '#store/accessors';
import {
  useUsageDataConsent,
  useUsageDataUnanswered,
} from '#store/useAppStore';

/**
 * Whether usage data may name this device, and how to answer: in the prompt a
 * device that needs an opt-in shows at launch, or in App Settings.
 */
export function useUsageConsent() {
  return {
    /** The answer given, or the default where none was. */
    usageConsent: useUsageDataConsent(),
    /** This device has to be asked, and was not answered yet. */
    needsAnswer: useUsageDataUnanswered(),
    setUsageConsent: recordUsageDataConsent,
  };
}
