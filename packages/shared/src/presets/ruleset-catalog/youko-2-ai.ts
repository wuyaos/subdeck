import { ACC_RAW, BM7_RAW, MCX_SING } from './sources';
import type { CatalogRuleSetEntry } from './types';

/** Youko 规则集目录分片 2/6（原 YOUKO_RULESET_CATALOG 第 8–13 项）。分片保持原顺序，由 index.ts 按序拼接，禁止重排。 */
export const YOUKO_RULESET_PART_2: readonly CatalogRuleSetEntry[] = [
  {
    id: 'youko-gemini-domain',
    name: 'GEMINI_DOMAIN',
    description: 'Accademia Gemini 域名',
    origin: 'accademia',
    collection: 'youko',
    category: 'ai',
    defaultTargetGroupId: 'my-ai',
    noResolve: false,
    useLiveConverter: true,
    sources: {
      mihomo: {
        url: `${ACC_RAW}/Gemini/Gemini_Domain.yaml`,
        behavior: 'domain',
        format: 'yaml',
        intervalSec: 86400,
      },
    },
  },
  {
    id: 'youko-grok-domain',
    name: 'GROK_DOMAIN',
    description: 'Accademia Grok 域名',
    origin: 'accademia',
    collection: 'youko',
    category: 'ai',
    defaultTargetGroupId: 'my-ai',
    noResolve: false,
    useLiveConverter: true,
    sources: {
      mihomo: {
        url: `${ACC_RAW}/Grok/Grok_Domain.yaml`,
        behavior: 'domain',
        format: 'yaml',
        intervalSec: 86400,
      },
    },
  },
  {
    id: 'youko-copilot-domain',
    name: 'COPILOT_DOMAIN',
    description: 'Accademia Copilot 域名',
    origin: 'accademia',
    collection: 'youko',
    category: 'ai',
    defaultTargetGroupId: 'my-ai',
    noResolve: false,
    useLiveConverter: true,
    sources: {
      mihomo: {
        url: `${ACC_RAW}/Copilot/Copilot_Domain.yaml`,
        behavior: 'domain',
        format: 'yaml',
        intervalSec: 86400,
      },
    },
  },
  {
    id: 'youko-apple-ai-domain',
    name: 'APPLE_AI_DOMAIN',
    description: 'Accademia Apple Intelligence 域名',
    origin: 'accademia',
    collection: 'youko',
    category: 'ai',
    defaultTargetGroupId: 'my-ai',
    noResolve: false,
    useLiveConverter: true,
    sources: {
      mihomo: {
        url: `${ACC_RAW}/AppleAI/AppleAI_Domain.yaml`,
        behavior: 'domain',
        format: 'yaml',
        intervalSec: 86400,
      },
    },
  },
  {
    id: 'youko-bm-openai',
    name: 'BM_OPENAI',
    description: 'blackmatrix7 OpenAI 规则',
    origin: 'blackmatrix7',
    collection: 'youko',
    category: 'ai',
    defaultTargetGroupId: 'my-ai',
    noResolve: false,
    useLiveConverter: false,
    sources: {
      mihomo: {
        url: `${BM7_RAW}/OpenAI/OpenAI.yaml`,
        behavior: 'classical',
        format: 'yaml',
        intervalSec: 86400,
      },
      singbox: { url: `${MCX_SING}/geosite/openai.srs`, format: 'binary', updateInterval: '24h' },
    },
  },
  {
    id: 'youko-bm-claude',
    name: 'BM_CLAUDE',
    description: 'blackmatrix7 Claude 规则',
    origin: 'blackmatrix7',
    collection: 'youko',
    category: 'ai',
    defaultTargetGroupId: 'my-ai',
    noResolve: false,
    useLiveConverter: false,
    sources: {
      mihomo: {
        url: `${BM7_RAW}/Claude/Claude.yaml`,
        behavior: 'classical',
        format: 'yaml',
        intervalSec: 86400,
      },
      singbox: {
        url: `${MCX_SING}/geosite/anthropic.srs`,
        format: 'binary',
        updateInterval: '24h',
      },
    },
  },
];
