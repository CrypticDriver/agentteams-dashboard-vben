export function validateEnvRows(rows: [string, string][]): null | string {
  const names = new Set<string>();
  for (const [name, value] of rows) {
    if (!/^[A-Z_]\w*$/i.test(name))
      return '变量名须以字母或下划线开头，只能包含字母、数字、下划线。';
    if (names.has(name)) return '变量名不能重复。';
    if (value.includes('\0')) return '变量值不能包含 NUL 字符。';
    names.add(name);
  }
  return null;
}
