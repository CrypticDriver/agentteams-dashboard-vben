export interface MemberPickerOption {
  value: string;
  label: string;
}

/**
 * Worker 选项标签（对齐插件 workerOptionLabel：名字 + 现况；
 *  dashboard WorkerResponse 无 team 字段，只拼模型）。
 */
export function workerPickerLabel(name: string, model?: null | string): string {
  return model?.trim() ? `${name}（${model.trim()}）` : name;
}
