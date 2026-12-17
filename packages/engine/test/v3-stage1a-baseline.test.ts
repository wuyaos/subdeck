import {
  BUILTIN_TEMPLATES,
  InPlaceCleaningConfigSchema,
  type ProxyNode,
  StoredMcpConfigSchema,
} from '@subdeck/shared';
import { sha256Hex } from '@subdeck/shared/crypto';
import { describe, expect, it } from 'vitest';
import { compileTemplate } from '../src/index';

function fixedNodes(): ProxyNode[] {
  return [
    {
      id: 'n-hk-1',
      name: '香港 01',
      protocol: 'vless',
      server: 'hk1.example.com',
      port: 443,
      uuid: '11111111-1111-1111-1111-111111111111',
      flow: 'xtls-rprx-vision',
      tls: { enabled: true, serverName: 'hk1.example.com', fingerprint: 'chrome' },
      transport: { type: 'tcp' },
      meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
    },
    {
      id: 'n-jp-1',
      name: '日本 01',
      protocol: 'trojan',
      server: 'jp1.example.com',
      port: 443,
      password: 'pw-jp',
      tls: { enabled: true, serverName: 'jp1.example.com' },
      meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
    },
    {
      id: 'n-us-1',
      name: '美国 01',
      protocol: 'ss',
      server: 'us1.example.com',
      port: 8388,
      cipher: 'aes-256-gcm',
      password: 'pw-us',
      meta: { sourceId: 's1', sourceName: 'Airport1', isManual: false },
    },
    {
      id: 'n-manual-1',
      name: '自建家宽 US',
      protocol: 'vless',
      server: 'home.example.com',
      port: 443,
      uuid: '22222222-2222-2222-2222-222222222222',
      tls: { enabled: true, serverName: 'home.example.com' },
      meta: { sourceId: 'manual', sourceName: 'Manual', isManual: true },
    },
  ];
}

describe('V3 Stage 1A: deterministic baseline compilation & schema defaults', () => {
  it('validates default InPlaceCleaningConfig and StoredMcpConfig contracts', () => {
    expect(InPlaceCleaningConfigSchema.parse({})).toEqual({
      stripInfoNodes: true,
      stripDeadNodes: true,
      dedupIp: true,
      maxRate: 0,
      regions: [],
      renameStyle: 'region_quality',
      preserveManualName: true,
    });
    expect(StoredMcpConfigSchema.parse({})).toEqual({
      enabled: false,
      tokenHash: null,
      tokenPrefix: null,
      writeNodesAndPools: false,
      writeStrategies: false,
      writeOutputsAndSys: false,
      autoSnapshotOnWrite: true,
    });
  });

  it('produces byte-identical compilation outputs across built-in presets and core targets', async () => {
    const nodes = fixedNodes();
    const targets = ['mihomo', 'singbox', 'mihomo-js', 'shadowrocket'] as const;

    for (const preset of BUILTIN_TEMPLATES) {
      for (const target of targets) {
        const first = compileTemplate({ ir: preset.ir, nodes, target, mode: 'preview' });
        const second = compileTemplate({ ir: preset.ir, nodes, target, mode: 'preview' });
        expect(first.content.length).toBeGreaterThan(0);
        expect(await sha256Hex(first.content)).toBe(await sha256Hex(second.content));
        if (target === 'shadowrocket') {
          expect(first.content).not.toContain('[General]');
          expect(first.content).toContain('vless://');
        }
      }
    }
  });
});
