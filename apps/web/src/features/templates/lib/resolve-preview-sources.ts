import type { SourceSummaryDto } from '@subdeck/shared';

/**
 * 解析模板预览 / JS 覆写导出实际生效的订阅源 ID 列表：
 * `sourceFilter === 'all'` 时返回全部已启用订阅源 ID，否则返回单源 `[sourceFilter]`。
 */
export function resolveEffectiveSourceIds(
  sources: readonly Pick<SourceSummaryDto, 'id' | 'enabled'>[],
  sourceFilter: string,
): string[] {
  if (sourceFilter === 'all') {
    return sources.filter((s) => Boolean(s.enabled)).map((s) => s.id);
  }
  return [sourceFilter];
}
