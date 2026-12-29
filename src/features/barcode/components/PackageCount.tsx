import React, { useState } from 'react';
import { AmountInput } from '#components/molecules/AmountInput';
import { parseFractionalInput } from '#utils/fractionUtils';

interface PackageCountProps {
  /** Spoken for the number, which shows no label. */
  label: string;
  count: number;
  onCount: (count: number) => void;
  testID?: string;
}

/**
 * How many packages of a product were scanned, changed in its row. Text that is
 * no count of packages, such as an emptied field, stays only until it is left.
 */
export const PackageCount: React.FC<PackageCountProps> = ({
  label,
  count,
  onCount,
  testID,
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <AmountInput
      numberAlone
      label={label}
      min={1}
      wholeOnly
      notation="decimal"
      value={draft ?? String(count)}
      onChangeText={text => {
        const typed = parseFractionalInput(text);
        const isCount = typed !== null && Number.isInteger(typed) && typed >= 1;
        setDraft(isCount ? null : text);
        if (isCount) onCount(typed);
      }}
      onBlur={() => setDraft(null)}
      testID={testID}
    />
  );
};
