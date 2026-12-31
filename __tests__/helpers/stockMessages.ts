import { act } from '@testing-library/react-native';
import { toastService } from '#services/toastService';

const messages = () => jest.mocked(toastService.success).mock.calls;

/**
 * What the app said it recorded, oldest first, as it reads: what the item holds
 * now, then what changed.
 */
export const saidRecorded = (): string[] =>
  messages().map(([message, options]) =>
    [message, options?.detail]
      .filter(Boolean)
      .join(' | ')
      .replaceAll('\u00a0', ' '),
  );

/** Resolves when the app next says it recorded something. */
export const nextSaid = () =>
  new Promise<void>(resolve => {
    jest.mocked(toastService.success).mockImplementationOnce(() => resolve());
  });

/** Taps Fix on the last message, which offers it. */
export const tapFix = () => {
  const action = messages().at(-1)?.[1]?.action;
  if (!action) throw new Error('the last message offers no Fix');
  act(() => action.onPress());
};

/** What a server's answer says a stack holds, read the same in both systems. */
export const holds = (value: number, unitId: string) => ({
  heldQuantity: { value, unitId },
  amountLeft: {
    value,
    unitId,
    metric: { value, unitId },
    imperial: { value, unitId },
  },
});
