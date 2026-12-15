import { useUndoableTemplate } from '../routing/useUndoableTemplate';

/**
 * TemplatesPage 撤销/重做历史的入口 Hook。
 * 仅对 routing/useUndoableTemplate 做原样透传包装（不改任何逻辑、快捷键监听或选项结构）。
 */
export function useTemplateUndoHistory(options: Parameters<typeof useUndoableTemplate>[0]) {
  return useUndoableTemplate(options);
}
