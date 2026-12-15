import type { SelectHTMLAttributes } from 'react';
import { GOVERNORATES } from '@/domain/governorates';
import { Select } from '@/shared/components/ui';

/** One choice of the selector: the value sent, the Arabic label shown. */
export interface GovernorateChoice {
  id: string;
  name: string;
}

/**
 * «المحافظة» selector. Values are governorate identifiers, never display names. The demo uses the static list
 * (`GOVERNORATES` codes); a live page passes the server's governorates as `options` (D-A125), same markup.
 */
export function GovernorateSelect({
  placeholder = 'اختر المحافظة',
  options = GOVERNORATES,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { placeholder?: string; options?: readonly GovernorateChoice[] }) {
  return (
    <Select {...rest}>
      <option value="">{placeholder}</option>
      {options.map((g) => (
        <option key={g.id} value={g.id}>
          {g.name}
        </option>
      ))}
    </Select>
  );
}
