import type { ProfileTarget } from '@subdeck/shared';
import type { Dispatch, SetStateAction } from 'react';
import { Button, FieldLabel, Input, Modal, Select, Switch } from '@/components/ui/Primitives';
import { TARGET_FORMAT_META } from '@/lib/format';
import { PlatformRoleSelector } from '../PlatformRoleSelector';
import type { ProfileFormState } from '../profile-form';
import { TARGET_FORMATS } from './SubUrlCopyBox';

/** 新建 / 编辑 / 克隆分发配置的 Modal 表单，JSX 自 ProfilesPage 原样抽离。 */
export function ProfileEditorModal({
  editModalOpen,
  onClose,
  modalMode,
  form,
  setForm,
  templates,
  sources,
  manualNodes,
  isSaving,
  onSubmit,
}: {
  editModalOpen: boolean;
  onClose: () => void;
  modalMode: 'create' | 'edit' | 'clone';
  form: ProfileFormState;
  setForm: Dispatch<SetStateAction<ProfileFormState>>;
  templates: Array<{ id: string; name: string; isBuiltin: boolean }>;
  sources: Array<{ id: string; name: string; enabled: boolean; nodeCount: number }>;
  manualNodes: Array<{ id: string; name: string }>;
  isSaving: boolean;
  onSubmit: () => void;
}) {
  return (
    <Modal
      open={editModalOpen}
      onClose={onClose}
      title={
        modalMode === 'edit'
          ? '编辑分发配置'
          : modalMode === 'clone'
            ? '克隆分发配置'
            : '新建分发配置'
      }
      subtitle={
        modalMode === 'clone'
          ? '基于原配置创建新副本，保存后将生成独立的新订阅 Token'
          : '将策略模板与多个订阅源/自建节点绑定为独立订阅链接'
      }
      maxWidth="max-w-2xl"
    >
      <form
        id="profile-form"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label="配置名称">
            <Input
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="例如: 手机日常 / 家中软路由"
              required
            />
          </FieldLabel>
          <FieldLabel label="默认目标客户端">
            <Select
              value={form.defaultTarget}
              onChange={(e) =>
                setForm((p) => ({ ...p, defaultTarget: e.target.value as ProfileTarget }))
              }
            >
              <option value="auto">自动根据 User-Agent 识别 (推荐)</option>
              {TARGET_FORMATS.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {TARGET_FORMAT_META[fmt].label}
                </option>
              ))}
            </Select>
          </FieldLabel>
        </div>

        <FieldLabel label="默认下发平台" hint="链接未带 platform 参数时按此默认值下发">
          <PlatformRoleSelector
            value={form.defaultPlatform}
            onChange={(v) => setForm((p) => ({ ...p, defaultPlatform: v }))}
          />
        </FieldLabel>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label="绑定策略模板">
            <Select
              value={form.templateId}
              onChange={(e) => setForm((p) => ({ ...p, templateId: e.target.value }))}
              required
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.isBuiltin ? `[内置] ${t.name}` : t.name}
                </option>
              ))}
            </Select>
          </FieldLabel>
          <FieldLabel label="说明 (可选)">
            <Input
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="用途备注"
            />
          </FieldLabel>
        </div>

        {/* Sources multi-select */}
        <FieldLabel label={`绑定订阅源 (${form.sourceIds.length} 个已选)`}>
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/60 sm:grid-cols-2">
            {sources.length === 0 ? (
              <span className="text-xs text-slate-400">
                暂无订阅源，请先前往「订阅与节点池」添加
              </span>
            ) : (
              sources.map((s) => {
                const checked = form.sourceIds.includes(s.id);
                return (
                  <label key={s.id} className="flex cursor-pointer items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          sourceIds: e.target.checked
                            ? [...p.sourceIds, s.id]
                            : p.sourceIds.filter((id) => id !== s.id),
                        }))
                      }
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-slate-600 dark:bg-slate-800"
                    />
                    <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                      {s.name}
                    </span>
                    <span className="text-slate-400">({s.nodeCount})</span>
                  </label>
                );
              })
            )}
          </div>
        </FieldLabel>

        {/* Manual nodes binding */}
        <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <Switch
            checked={form.includeAllManualNodes}
            onChange={(v) => setForm((p) => ({ ...p, includeAllManualNodes: v }))}
            label="包含全部已启用的自建节点"
          />
          {!form.includeAllManualNodes && manualNodes.length > 0 && (
            <div className="grid grid-cols-1 gap-1.5 pt-2 sm:grid-cols-2">
              {manualNodes.map((n) => (
                <label key={n.id} className="flex cursor-pointer items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={form.manualNodeIds.includes(n.id)}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        manualNodeIds: e.target.checked
                          ? [...p.manualNodeIds, n.id]
                          : p.manualNodeIds.filter((id) => id !== n.id),
                      }))
                    }
                    className="rounded border-slate-300 text-indigo-600 dark:border-slate-600 dark:bg-slate-800"
                  />
                  <span className="truncate dark:text-slate-200">{n.name}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        {/* Query overrides */}
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-700 dark:bg-slate-800/50 sm:grid-cols-3">
          <FieldLabel label="IPv6 覆盖">
            <Select
              value={form.ipv6}
              onChange={(e) =>
                setForm((p) => ({ ...p, ipv6: e.target.value as '' | 'true' | 'false' }))
              }
            >
              <option value="">遵循模板</option>
              <option value="true">强制开启</option>
              <option value="false">强制关闭</option>
            </Select>
          </FieldLabel>
          <FieldLabel label="弱地区折叠阈值覆盖">
            <Input
              type="number"
              min={0}
              value={form.threshold}
              onChange={(e) => setForm((p) => ({ ...p, threshold: e.target.value }))}
              placeholder="遵循模板"
            />
          </FieldLabel>
          <FieldLabel label="策略组 Emoji 覆盖">
            <Select
              value={form.groupEmoji}
              onChange={(e) =>
                setForm((p) => ({ ...p, groupEmoji: e.target.value as '' | 'true' | 'false' }))
              }
            >
              <option value="">遵循模板</option>
              <option value="true">保留 Emoji</option>
              <option value="false">纯文字</option>
            </Select>
          </FieldLabel>
        </div>

        <div className="flex flex-wrap gap-5 pt-1">
          <Switch
            checked={form.enabled}
            onChange={(v) => setForm((p) => ({ ...p, enabled: v }))}
            label="启用分发链接"
          />
          <Switch
            checked={form.autoSyncOnFetch}
            onChange={(v) => setForm((p) => ({ ...p, autoSyncOnFetch: v }))}
            label="客户端拉取时若缓存过期则自动同步上游"
          />
        </div>
      </form>
      <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        <Button variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button type="submit" form="profile-form" loading={isSaving}>
          {modalMode === 'clone' ? '创建副本' : '保存配置'}
        </Button>
      </div>
    </Modal>
  );
}
