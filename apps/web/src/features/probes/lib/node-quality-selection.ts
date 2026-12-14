/**
 * 节点选择纯逻辑：「全选」只作用于当前筛选结果（与既有选中项取并集），
 * 「清空」返回空集合；均不修改入参。
 */
export function selectAllFiltered(
  current: ReadonlySet<string>,
  filteredIds: readonly string[],
): Set<string> {
  const next = new Set(current);
  for (const id of filteredIds) next.add(id);
  return next;
}

export function clearNodeSelection(): Set<string> {
  return new Set();
}
