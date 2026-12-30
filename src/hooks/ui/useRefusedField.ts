import { useEffect } from 'react';
import type { FieldPath, FieldValues, UseFormReturn } from 'react-hook-form';

/**
 * An earlier refusal, shown on the field it names as a form opens and gone once
 * that field changes: before a Save, react-hook-form checks nothing typed.
 */
export function useRefusedField<TValues extends FieldValues, TContext>(
  {
    setError,
    clearErrors,
    getValues,
    subscribe,
  }: Pick<
    UseFormReturn<TValues, TContext>,
    'setError' | 'clearErrors' | 'getValues' | 'subscribe'
  >,
  field: FieldPath<TValues> | null,
  message: string | undefined,
): void {
  useEffect(() => {
    if (!field || !message) return;
    setError(field, { type: 'server', message });
    const refused: unknown = getValues(field);
    const stop = subscribe({
      name: field,
      formState: { values: true },
      callback: () => {
        if (getValues(field) === refused) return;
        stop();
        clearErrors(field);
      },
    });
    return stop;
  }, [field, message, setError, clearErrors, getValues, subscribe]);
}
