// 「先 Provider，再 Model」的唯一模型选择实现（对齐工作台插件 ModelPicker）。
//
// 不变量：
//   1. 控件顺序恒为 Provider → Model；
//   2. Model 候选 = 所选 Provider 承载的 alias；Provider 为空/哨兵 = 全量；
//   3. 换 Provider 后，旧 Model 不属于新 Provider → 清空（不悄悄保留）；
//   4. 当前 Model 不在候选里仍原样显示并保留在列表中（未知值不丢）。
//
// 两个框都复用项目已有的 Combobox（可搜索 + 可自由输入），不另造选择器。

/** 「无 Provider（在服 + 在用）」哨兵：UI 展示为无 provider（= 跟随默认/全量）。 */
export const LOCAL_PROVIDER = '无 Provider（在服 + 在用）';

/** 原版的 `onChange(provider, model)` 在这里是 `change` 事件，不在 props 里。 */
export interface ModelPickerProps {
  /** 网关 provider 名（来自 buildModelCandidateCatalog(...).providers）。 */
  providers: string[];
  /** 真实 provider；空串 = 不绑定 provider。 */
  provider: string;
  model: string;
  modelsByProvider: Record<string, string[]>;
  allModels: string[];
  localProviderLabel?: string;
  disabled?: boolean;
  providerLabel?: string;
  modelLabel?: string;
  providerPlaceholder?: string;
  modelPlaceholder?: string;
  providerAriaLabel?: string;
  modelAriaLabel?: string;
}

/** 所选 provider 的模型候选；空 provider / 未声明模型表 → 全量。 */
export function modelOptionsForProvider(
  modelsByProvider: Record<string, string[]>,
  allModels: string[],
  provider: string,
): string[] {
  const key = provider.trim();
  if (!key) return allModels;
  const mapped = modelsByProvider[key];
  return mapped && mapped.length > 0 ? mapped : allModels;
}

/** 换 provider 后应保留的 model：不属于新候选 → 清空。 */
export function keepModelForProvider(
  modelsByProvider: Record<string, string[]>,
  allModels: string[],
  provider: string,
  model: string,
): string {
  if (!model) return '';
  return modelOptionsForProvider(
    modelsByProvider,
    allModels,
    provider,
  ).includes(model)
    ? model
    : '';
}
