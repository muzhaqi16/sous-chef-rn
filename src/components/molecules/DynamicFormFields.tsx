import React, { useRef } from 'react';
import { View } from 'react-native';
import type { FocusableInputRef } from '#components/atoms/inputRef';
import type { Control, FieldErrors, Path } from 'react-hook-form';
import { type FieldValues, Controller } from 'react-hook-form';

import { StyleSheet } from 'react-native-unistyles';

// Import new unified autocomplete components
import { FormInput } from '#components/atoms/FormInput';
import { FormTextArea } from '#components/atoms/FormTextArea';
import { Text } from '#components/atoms/Text';
import { useFieldRenderers } from './fieldRenderers';

const errorMessage = (error: { message?: unknown } | undefined) =>
  typeof error?.message === 'string' ? error.message : undefined;

const inputText = (value: unknown) =>
  typeof value === 'string' ||
  typeof value === 'number' ||
  typeof value === 'boolean'
    ? String(value)
    : '';

const errorTestID = (own: unknown, fallback: string | undefined) => {
  const id = typeof own === 'string' && own ? own : fallback;
  return id ? `${id}-error` : undefined;
};

export type FieldDef<T extends FieldValues> = {
  name: Path<T>;
  label: string;
  placeholder?: string;
  // Dynamic dispatch: the component is rendered with a prop bag assembled at
  // runtime (value/onChangeText/error/...). `React.ElementType` accepts any
  // component while keeping the JSX spread type-checkable without `any`.
  // A component, or the NAME of one registered via `FieldRendererProvider`.
  // A name rather than a closed union: which named field types exist is the
  // app's decision, not this component's.
  component?: React.ElementType | string;
  props?: Record<string, unknown>;
  // For select fields
  options?: Array<{ label: string; value: string }>;
  // For checkbox fields
  onValueChange?: (value: unknown) => void;
  // For custom rendering logic
  renderValue?: (value: unknown) => string;
  // Fields whose rules read THIS one. react-hook-form re-validates only the
  // field that changed, so a rule reporting on a sibling needs naming here.
  deps?: Path<T>[];
  // For custom value transformation before validation
  transformValue?: (value: unknown) => unknown;
  // Transform only on blur, not on every keystroke
  transformOnBlur?: boolean;
  testID?: string;
};

interface DynamicFormFieldsProps<T extends FieldValues> {
  fields: FieldDef<T>[];
  control: Control<T>;
  errors: FieldErrors<T>;
  /**
   * Turn the keyboard's return key into "next", moving focus down the field
   * list and leaving "done" on the last one. Off by default: it only suits
   * forms that are a plain top-to-bottom stack of text inputs, which the
   * pickers, checkboxes and autocompletes in the item/pantry forms are not.
   */
  focusChaining?: boolean;
}

export function DynamicFormFields<T extends FieldValues>({
  fields,
  control,
  errors,
  focusChaining = false,
}: DynamicFormFieldsProps<T>) {
  // Focus is only reachable imperatively in React Native, so moving between
  // fields needs a handle on each one. Populated by callback refs at commit,
  // read only from the return-key handler.
  const inputRefs = useRef<Array<FocusableInputRef | null>>([]);
  const renderers = useFieldRenderers();
  // Memoize the field components to prevent recreation
  const memoizedFields = (() => {
    return fields.map(
      (
        {
          name,
          label,
          placeholder,
          component: Input,
          props,
          options,
          onValueChange,
          renderValue,
          transformValue,
          transformOnBlur,
          testID,
          deps,
        },
        idx,
      ) => ({
        name,
        label,
        placeholder,
        Input,
        props,
        options,
        onValueChange,
        renderValue,
        transformValue,
        transformOnBlur,
        testID,
        deps,
        key: `${String(name)}-${idx}`,
      }),
    );
  })();

  return (
    <View style={styles.container}>
      {memoizedFields.map(
        (
          {
            name,
            label,
            placeholder,
            Input,
            props,
            options,
            renderValue,
            transformValue,
            transformOnBlur,
            testID,
            deps,
            key,
          },
          index,
        ) => (
          <View key={key}>
            <Controller
              control={control}
              name={name}
              rules={deps ? { deps } : undefined}
              render={({
                field: { onChange, onBlur, value, ref: fieldRef },
              }) => {
                // Custom onChange handler that transforms value if needed
                const handleChange = (newValue: unknown) => {
                  const transformedValue =
                    transformValue && !transformOnBlur
                      ? transformValue(newValue)
                      : newValue;
                  onChange(transformedValue);
                };

                // Custom onBlur handler that transforms value if needed
                const handleBlur = () => {
                  if (transformValue && transformOnBlur) {
                    const transformedValue = transformValue(value);
                    onChange(transformedValue);
                  }
                  onBlur();
                };

                // Handle value rendering (e.g., for tags array)
                const displayValue = renderValue ? renderValue(value) : value;

                // A string `component` names a renderer registered by the app
                // (see `FieldRendererProvider`). The form knows nothing about
                // what those renderers are — that is the whole point.
                if (typeof Input === 'string') {
                  const entry = renderers[Input];
                  if (entry) {
                    // Wrapped: `Controller` requires an element, while a
                    // renderer is free to return null.
                    return (
                      <>
                        {entry.render({
                          label,
                          placeholder,
                          value: displayValue || '',
                          onChangeText: handleChange,
                          required: Boolean(props?.required),
                          error: errorMessage(errors[name]),
                          testID,
                          props: props ?? {},
                        })}
                      </>
                    );
                  }
                }

                // Handle regular components
                if (Input && typeof Input !== 'string') {
                  // Check if it's a component that takes no props (render function)
                  const isRenderFunction =
                    typeof Input === 'function' &&
                    Input.length === 0 &&
                    !props?.componentType;

                  if (isRenderFunction) {
                    // Render as a component
                    return <Input />;
                  }

                  // Handle different input types and their specific props.
                  // Chaining goes in before `...props` so a field can still
                  // set its own returnKeyType or handler.
                  const isLastField = index === fields.length - 1;
                  const chainingProps: Record<string, unknown> =
                    focusChaining && !isLastField
                      ? {
                          returnKeyType: 'next',
                          // Hand focus straight over without letting the
                          // keyboard drop and re-open in between.
                          submitBehavior: 'submit',
                          onSubmitEditing: () => {
                            inputRefs.current[index + 1]?.focus();
                          },
                        }
                      : focusChaining
                      ? { returnKeyType: 'done' }
                      : {};

                  const inputProps: Record<string, unknown> = {
                    label,
                    ...(placeholder && { placeholder }),
                    ...(testID && { testID }),
                    // react-hook-form focuses the first field in error through
                    // this ref when a submit fails.
                    ref: (node: FocusableInputRef | null) => {
                      fieldRef(node);
                      if (focusChaining) inputRefs.current[index] = node;
                    },
                    ...chainingProps,
                    ...props,
                  };

                  // Different prop patterns for different component types
                  switch (props?.componentType) {
                    case 'select':
                      return (
                        <Input
                          {...inputProps}
                          value={value || ''}
                          onValueChange={handleChange}
                          options={options ?? []}
                        />
                      );

                    case 'checkbox':
                      return (
                        <Input
                          {...inputProps}
                          checked={value || false}
                          onPress={() => handleChange(!value)}
                        />
                      );

                    case 'number':
                      return (
                        <Input
                          {...inputProps}
                          value={inputText(value)}
                          onChangeText={handleChange}
                          onBlur={onBlur}
                          error={errors[name]?.message}
                        />
                      );

                    default:
                      // Default input/textarea handling
                      return (
                        <Input
                          {...inputProps}
                          value={displayValue || ''}
                          onChangeText={handleChange}
                          onBlur={handleBlur}
                          error={errors[name]?.message}
                        />
                      );
                  }
                }

                // If no component provided, return empty fragment
                return <></>;
              }}
            />
            {!!errors[name] &&
              props?.componentType !== 'checkbox' &&
              Input !== FormInput &&
              Input !== FormTextArea &&
              !(
                typeof Input === 'string' && renderers[Input]?.ownsErrorDisplay
              ) && (
                <Text
                  role="error"
                  tone="error"
                  style={styles.errorText}
                  testID={errorTestID(props?.testID, testID)}
                >
                  {errorMessage(errors[name])}
                </Text>
              )}
          </View>
        ),
      )}
    </View>
  );
}

const styles = StyleSheet.create(theme => ({
  container: {
    width: '100%',
    gap: theme.layout.stackGap,
  },
  errorText: {
    marginTop: theme.spacing.xs,
  },
}));
