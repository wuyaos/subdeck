import type { Dispatch, SetStateAction } from 'react';
import { Badge, FieldLabel, Input, Select, Textarea } from '@/components/ui/Primitives';

export function guessMihomoFormat(url: string): 'yaml' | 'text' | 'mrs' {
  const lower = url.trim().toLowerCase().split('?')[0] ?? '';
  if (lower.endsWith('.mrs')) return 'mrs';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
  return 'text';
}

export function guessSingboxFormat(url: string): 'binary' | 'source' {
  const lower = url.trim().toLowerCase().split('?')[0] ?? '';
  return lower.endsWith('.srs') ? 'binary' : 'source';
}

interface UrlImportFieldsProps {
  readOnly: boolean;
  mihomoUrl: string;
  setMihomoUrl: Dispatch<SetStateAction<string>>;
  mihomoBehavior: 'classical' | 'domain' | 'ipcidr';
  setMihomoBehavior: Dispatch<SetStateAction<'classical' | 'domain' | 'ipcidr'>>;
  mihomoFormat: 'yaml' | 'text' | 'mrs';
  setMihomoFormat: Dispatch<SetStateAction<'yaml' | 'text' | 'mrs'>>;
  singboxUrl: string;
  setSingboxUrl: Dispatch<SetStateAction<string>>;
  singboxFormat: 'binary' | 'source';
  setSingboxFormat: Dispatch<SetStateAction<'binary' | 'source'>>;
}

/** 远程 URL 导入表单（Mihomo / Sing-box），JSX 自 RuleCatalogModal 原样抽离。 */
export function UrlImportFields({
  readOnly,
  mihomoUrl,
  setMihomoUrl,
  mihomoBehavior,
  setMihomoBehavior,
  mihomoFormat,
  setMihomoFormat,
  singboxUrl,
  setSingboxUrl,
  singboxFormat,
  setSingboxFormat,
}: UrlImportFieldsProps) {
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/35">
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        支持导入外部 `.yaml` / `.list` / `.mrs`（Mihomo）或 `.srs` /
        `.json`（Sing-box）规则集地址；GitHub 链接将自动套用全局国内镜像加速设置。
      </p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
        <div className="sm:col-span-6">
          <FieldLabel label="Mihomo / Clash 规则集 URL (可选)">
            <Input
              disabled={readOnly}
              value={mihomoUrl}
              onChange={(e) => {
                const val = e.target.value;
                setMihomoUrl(val);
                setMihomoFormat(guessMihomoFormat(val));
              }}
              placeholder="https://raw.githubusercontent.com/.../rule.yaml"
              className="font-mono text-xs"
            />
          </FieldLabel>
        </div>
        <div className="sm:col-span-3">
          <FieldLabel label="Behavior">
            <Select
              disabled={readOnly}
              value={mihomoBehavior}
              onChange={(e) =>
                setMihomoBehavior(e.target.value as 'classical' | 'domain' | 'ipcidr')
              }
            >
              <option value="classical">classical</option>
              <option value="domain">domain</option>
              <option value="ipcidr">ipcidr</option>
            </Select>
          </FieldLabel>
        </div>
        <div className="sm:col-span-3">
          <FieldLabel label="文件格式">
            <Select
              disabled={readOnly}
              value={mihomoFormat}
              onChange={(e) => setMihomoFormat(e.target.value as 'yaml' | 'text' | 'mrs')}
            >
              <option value="yaml">yaml</option>
              <option value="text">text (.list)</option>
              <option value="mrs">mrs (二进制)</option>
            </Select>
          </FieldLabel>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
        <div className="sm:col-span-9">
          <FieldLabel label="Sing-box 1.12+ 规则集 URL (可选)">
            <Input
              disabled={readOnly}
              value={singboxUrl}
              onChange={(e) => {
                const val = e.target.value;
                setSingboxUrl(val);
                setSingboxFormat(guessSingboxFormat(val));
              }}
              placeholder="https://raw.githubusercontent.com/.../rule.srs"
              className="font-mono text-xs"
            />
          </FieldLabel>
        </div>
        <div className="sm:col-span-3">
          <FieldLabel label="格式">
            <Select
              disabled={readOnly}
              value={singboxFormat}
              onChange={(e) => setSingboxFormat(e.target.value as 'binary' | 'source')}
            >
              <option value="binary">binary (.srs)</option>
              <option value="source">source (.json)</option>
            </Select>
          </FieldLabel>
        </div>
      </div>
    </div>
  );
}

interface InlineImportFieldsProps {
  readOnly: boolean;
  inlineText: string;
  setInlineText: Dispatch<SetStateAction<string>>;
  parsedInlineRules: string[];
  customName: string;
  setCustomName: Dispatch<SetStateAction<string>>;
}

/** 上传 / 粘贴规则文本的导入表单，JSX 与文件解析回调自 RuleCatalogModal 原样抽离。 */
export function InlineImportFields({
  readOnly,
  inlineText,
  setInlineText,
  parsedInlineRules,
  customName,
  setCustomName,
}: InlineImportFieldsProps) {
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/35">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <input
          type="file"
          accept=".list,.txt,.yaml,.yml"
          disabled={readOnly}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const text = await file.text();
            setInlineText(text);
            if (!customName.trim()) {
              setCustomName(file.name.replace(/\.(list|txt|ya?ml)$/i, ''));
            }
          }}
          className="block text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100 dark:text-slate-400 dark:file:border-slate-700 dark:file:bg-slate-900 dark:file:text-slate-200 dark:hover:file:bg-slate-800"
        />
        <Badge tone={parsedInlineRules.length > 0 ? 'emerald' : 'neutral'}>
          已识别 {parsedInlineRules.length} 条有效规则
        </Badge>
      </div>

      <FieldLabel label="粘贴 Clash .list / YAML payload / 纯域名或 IP-CIDR (自动兼容 Mihomo 与 Sing-box)">
        <Textarea
          rows={8}
          disabled={readOnly}
          value={inlineText}
          onChange={(e) => setInlineText(e.target.value)}
          placeholder={`DOMAIN-SUFFIX,openai.com\nDOMAIN,api.example.com\nIP-CIDR,192.168.10.0/24,no-resolve\n# 也支持直接粘贴 Clash payload:\n# - '+.example.org'`}
          className="font-mono text-xs"
        />
      </FieldLabel>
    </div>
  );
}
