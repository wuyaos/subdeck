import type {
  ProxyGroupSpec,
  RelayGroupSpec,
  RuleSetBinding,
  RuleSetCategory,
  TargetRef,
} from '@subdeck/shared';
import type { CatalogCollection, CatalogRuleSetEntry } from '@subdeck/shared/presets';
import { useEffect, useMemo, useState } from 'react';
import { Modal } from '@/components/ui/Primitives';
import { useToast } from '@/components/ui/Toast';
import {
  buildTargetOptions,
  formatTargetName,
  parseTargetRef,
  serializeTargetRef,
} from '../strategy-utils';
import { CatalogCategoryTabs } from './components/CatalogCategoryTabs';
import { CatalogSearchList } from './components/CatalogSearchList';
import { CustomRulesetForm } from './components/CustomRulesetForm';
import { isValidHttpUrl, parseInlineRuleText } from './lib/parse-rules';

export function RuleCatalogModal({
  open,
  onClose,
  catalogEntries,
  boundRuleSets,
  groups,
  relayGroups = [],
  defaultTarget,
  readOnly,
  onAddRuleSet,
  onRetargetRuleSet,
  onRemoveRuleSet,
}: {
  open: boolean;
  onClose: () => void;
  catalogEntries: readonly CatalogRuleSetEntry[];
  boundRuleSets: readonly RuleSetBinding[];
  groups: readonly ProxyGroupSpec[];
  relayGroups?: readonly RelayGroupSpec[];
  defaultTarget: TargetRef;
  readOnly: boolean;
  onAddRuleSet: (binding: RuleSetBinding) => void;
  onRetargetRuleSet: (ruleSetId: string, target: TargetRef) => void;
  onRemoveRuleSet: (ruleSetId: string) => void;
}) {
  const toast = useToast();
  const [modalTab, setModalTab] = useState<'catalog' | 'import'>('catalog');
  const [searchText, setSearchText] = useState('');
  const [collectionFilter, setCollectionFilter] = useState<'all' | CatalogCollection>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | RuleSetCategory>('all');
  const [viewMode, setViewMode] = useState<'list' | 'card'>('list');

  // Manual import state
  const [importMode, setImportMode] = useState<'url' | 'inline'>('url');
  const [customName, setCustomName] = useState('');
  const [customCategory, setCustomCategory] = useState<RuleSetCategory>('custom');
  const [customTargetVal, setCustomTargetVal] = useState(() => serializeTargetRef(defaultTarget));
  const [customNoResolve, setCustomNoResolve] = useState(true);
  const [mihomoUrl, setMihomoUrl] = useState('');
  const [mihomoBehavior, setMihomoBehavior] = useState<'classical' | 'domain' | 'ipcidr'>(
    'classical',
  );
  const [mihomoFormat, setMihomoFormat] = useState<'yaml' | 'text' | 'mrs'>('yaml');
  const [singboxUrl, setSingboxUrl] = useState('');
  const [singboxFormat, setSingboxFormat] = useState<'binary' | 'source'>('binary');
  const [inlineText, setInlineText] = useState('');

  useEffect(() => {
    if (open) {
      setCustomTargetVal(serializeTargetRef(defaultTarget));
    }
  }, [open, defaultTarget]);

  const targetOptions = useMemo(
    () => buildTargetOptions(groups, relayGroups),
    [groups, relayGroups],
  );

  const boundByCatalogId = useMemo(() => {
    const map = new Map<string, RuleSetBinding>();
    for (const rs of boundRuleSets) {
      map.set(rs.catalogId ?? rs.id, rs);
    }
    return map;
  }, [boundRuleSets]);

  const filteredCatalog = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return catalogEntries.filter((entry) => {
      if (collectionFilter !== 'all' && entry.collection !== collectionFilter) return false;
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      if (
        q &&
        !entry.name.toLowerCase().includes(q) &&
        !entry.description.toLowerCase().includes(q) &&
        !entry.id.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [catalogEntries, collectionFilter, categoryFilter, searchText]);

  const parsedInlineRules = useMemo(() => parseInlineRuleText(inlineText), [inlineText]);

  const handleImportManualRuleSet = () => {
    if (readOnly) return;
    const trimmedName = customName.trim();
    if (!trimmedName) {
      toast.error('请填写规则集名称');
      return;
    }

    const id = `custom_rs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const target = parseTargetRef(customTargetVal);

    if (importMode === 'url') {
      const mUrl = mihomoUrl.trim();
      const sUrl = singboxUrl.trim();
      if (!mUrl && !sUrl) {
        toast.error('请至少填写 Mihomo 或 Sing-box 远程规则集 URL');
        return;
      }
      if (mUrl && !isValidHttpUrl(mUrl)) {
        toast.error('Mihomo 规则集 URL 必须以 http:// 或 https:// 开头');
        return;
      }
      if (sUrl && !isValidHttpUrl(sUrl)) {
        toast.error('Sing-box 规则集 URL 必须以 http:// 或 https:// 开头');
        return;
      }

      const binding: RuleSetBinding = {
        id,
        name: trimmedName,
        category: customCategory,
        enabled: true,
        target,
        noResolve: customNoResolve,
        useLiveConverter: false,
        sources: {
          ...(mUrl
            ? {
                mihomo: {
                  url: mUrl,
                  behavior: mihomoBehavior,
                  format: mihomoFormat,
                  intervalSec: 86400,
                },
              }
            : {}),
          ...(sUrl
            ? {
                singbox: {
                  url: sUrl,
                  format: singboxFormat,
                  updateInterval: '24h',
                },
              }
            : {}),
        },
      };

      onAddRuleSet(binding);
      toast.success('已导入远程规则集并置顶', trimmedName);
      setCustomName('');
      setMihomoUrl('');
      setSingboxUrl('');
      onClose();
      return;
    }

    if (parsedInlineRules.length === 0) {
      toast.error('未识别到有效的规则行，请检查粘贴或上传的内容');
      return;
    }

    const binding: RuleSetBinding = {
      id,
      name: trimmedName,
      category: customCategory,
      enabled: true,
      target,
      noResolve: customNoResolve,
      useLiveConverter: false,
      sources: {
        inlineRules: parsedInlineRules,
      },
    };

    onAddRuleSet(binding);
    toast.success(`已导入 ${parsedInlineRules.length} 条内联规则`, trimmedName);
    setCustomName('');
    setInlineText('');
    onClose();
  };

  const targetDisplayName = formatTargetName(defaultTarget, groups, relayGroups);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="规则集管理与添加"
      subtitle={`新添加的规则集将自动置顶，当前默认指向「${targetDisplayName}」`}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        <CatalogCategoryTabs
          modalTab={modalTab}
          setModalTab={setModalTab}
          catalogCount={catalogEntries.length}
        />

        {modalTab === 'catalog' ? (
          <CatalogSearchList
            searchText={searchText}
            setSearchText={setSearchText}
            collectionFilter={collectionFilter}
            setCollectionFilter={setCollectionFilter}
            categoryFilter={categoryFilter}
            setCategoryFilter={setCategoryFilter}
            viewMode={viewMode}
            setViewMode={setViewMode}
            filteredCatalog={filteredCatalog}
            boundByCatalogId={boundByCatalogId}
            defaultTarget={defaultTarget}
            readOnly={readOnly}
            groups={groups}
            relayGroups={relayGroups}
            onAddRuleSet={onAddRuleSet}
            onRetargetRuleSet={onRetargetRuleSet}
            onRemoveRuleSet={onRemoveRuleSet}
          />
        ) : (
          <CustomRulesetForm
            importMode={importMode}
            setImportMode={setImportMode}
            customName={customName}
            setCustomName={setCustomName}
            customCategory={customCategory}
            setCustomCategory={setCustomCategory}
            customTargetVal={customTargetVal}
            setCustomTargetVal={setCustomTargetVal}
            customNoResolve={customNoResolve}
            setCustomNoResolve={setCustomNoResolve}
            mihomoUrl={mihomoUrl}
            setMihomoUrl={setMihomoUrl}
            mihomoBehavior={mihomoBehavior}
            setMihomoBehavior={setMihomoBehavior}
            mihomoFormat={mihomoFormat}
            setMihomoFormat={setMihomoFormat}
            singboxUrl={singboxUrl}
            setSingboxUrl={setSingboxUrl}
            singboxFormat={singboxFormat}
            setSingboxFormat={setSingboxFormat}
            inlineText={inlineText}
            setInlineText={setInlineText}
            parsedInlineRules={parsedInlineRules}
            targetOptions={targetOptions}
            readOnly={readOnly}
            onClose={onClose}
            onImport={handleImportManualRuleSet}
          />
        )}
      </div>
    </Modal>
  );
}
