import type { ClassProp } from '../_shared/types';

export interface ComboboxProps {
  /** false = 只能从候选里选（键入仅过滤）；默认 true = 允许自由输入。 */
  allowCustom?: boolean;
  ariaLabel?: string;
  class?: ClassProp;
  disabled?: boolean;
  /** 无候选时的提示（allowCustom=false 才需要，true 时直接收起列表）。 */
  emptyText?: string;
  id?: string;
  inputClass?: ClassProp;
  options: readonly string[];
  placeholder?: string;
  /** `v-model:value`（原版的 `value` + `onChange`）。 */
  value: string;
}
