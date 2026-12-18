export function move<T>(rows: T[], from: number, to: number) {
  const result = rows.slice();
  if (from >= 0 && to >= 0 && from < rows.length && to < rows.length)
    result.splice(to, 0, ...result.splice(from, 1));
  return result;
}
