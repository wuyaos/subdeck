import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLocalDbRuntime } from '../src/adapter-local';
import {
  computeTemplateIrHash,
  hasBuiltinUpstreamChanged,
  MCP_SNAPSHOT_MAX_KEEP,
  resolveEffectiveTemplateIrJson,
} from '../src/repositories';
import { seedBuiltinTemplates } from '../src/seed';
import { createSubDeckStore, type SubDeckStore } from '../src/store';
import type { DbRuntime } from '../src/types';

describe('V3 Stage 1A repositories & SubDeckStore', () => {
  let runtime: DbRuntime;
  let store: SubDeckStore;

  beforeEach(async () => {
    runtime = createLocalDbRuntime({ dbPath: ':memory:', autoMigrate: true });
    store = createSubDeckStore(runtime);
    await seedBuiltinTemplates(runtime, 1_000);
  });

  afterEach(() => {
    runtime.close?.();
  });

  it('reads defaults and persists cleaning_config with updatedAt metadata', async () => {
    const initial = await store.settings.getCleaningConfigWithMeta();
    expect(initial.updatedAt).toBeNull();
    expect(initial.config.stripInfoNodes).toBe(true);
    expect(initial.config.dedupIp).toBe(true);
    expect(initial.config.renameStyle).toBe('region_quality');

    await store.settings.saveCleaningConfig(
      {
        ...initial.config,
        maxRate: 2.0,
        renameStyle: 'minimal',
      },
      2_500,
    );
    const saved = await store.settings.getCleaningConfigWithMeta();
    expect(saved.updatedAt).toBe(2_500);
    expect(saved.config.maxRate).toBe(2.0);
    expect(saved.config.renameStyle).toBe('minimal');
  });

  it('persists mcp_config and preserves secret_enc when omitted on update', async () => {
    const initial = await store.settings.getMcpConfig();
    expect(initial.config.enabled).toBe(false);
    expect(initial.secretEnc).toBeNull();

    await store.settings.saveMcpConfig(
      {
        ...initial.config,
        enabled: true,
        tokenHash: 'hash-1',
        tokenPrefix: 'sdm_abc1',
        writeNodesAndPools: true,
      },
      { secretEnc: 'enc-token-v1', now: 3_000 },
    );

    // Update permissions without passing secretEnc -> secret_enc must stay intact
    await store.settings.saveMcpConfig(
      {
        ...initial.config,
        enabled: true,
        tokenHash: 'hash-1',
        tokenPrefix: 'sdm_abc1',
        writeNodesAndPools: true,
        writeStrategies: true,
      },
      { now: 3_500 },
    );

    const afterPerm = await store.settings.getMcpConfig();
    expect(afterPerm.config.writeStrategies).toBe(true);
    expect(afterPerm.secretEnc).toBe('enc-token-v1');
    expect(afterPerm.updatedAt).toBe(3_500);

    // Rotate secret explicitly
    await store.settings.saveMcpConfig(
      {
        ...afterPerm.config,
        tokenHash: 'hash-2',
        tokenPrefix: 'sdm_xyz2',
      },
      { secretEnc: 'enc-token-v2', now: 4_000 },
    );
    const afterRotate = await store.settings.getMcpConfig();
    expect(afterRotate.secretEnc).toBe('enc-token-v2');
    expect(afterRotate.config.tokenHash).toBe('hash-2');
  });

  it('supports node_pools CRUD and detaches profiles cleanly on clearProfilePoolId', async () => {
    await store.pools.insertNodePool({
      id: 'pool-main',
      name: '主力双机场池',
      description: '日常',
      sourceIdsJson: JSON.stringify(['src-1']),
      includeAllManualNodes: 1,
      manualNodeIdsJson: '[]',
      onlyQuality: 0,
      regionsJson: '[]',
      excludeRegionsJson: '[]',
      sortOrder: 1,
      createdAt: 100,
      updatedAt: 100,
    });
    const list = await store.pools.listNodePools();
    expect(list).toHaveLength(1);
    expect(list[0]?.name).toBe('主力双机场池');

    const [builtin] = await store.templates.listTemplatesBuiltinFirst();
    if (!builtin) throw new Error('expected builtin template');

    await store.profiles.insertProfile({
      id: 'prof-1',
      name: 'Router',
      templateId: builtin.id,
      poolId: 'pool-main',
      tokenHash: 'th-1',
      tokenEnc: 'te-1',
      tokenPrefix: 'sd_1',
      createdAt: 100,
      updatedAt: 100,
    });
    expect(await store.profiles.listProfilesReferencingPool('pool-main')).toEqual([
      { id: 'prof-1', name: 'Router' },
    ]);

    await runtime.runBatch([
      store.profiles.clearProfilePoolId('pool-main', 200),
      store.pools.deleteNodePool('pool-main'),
    ]);
    expect(await store.pools.getNodePoolById('pool-main')).toBeUndefined();
    const detached = await store.profiles.getProfileById('prof-1');
    expect(detached?.poolId).toBeNull();
    expect(detached?.updatedAt).toBe(200);
  });

  it('caps mcp_snapshots at 20 newest entries', async () => {
    for (let i = 1; i <= 25; i++) {
      await store.mcp.createMcpSnapshotAndPrune({
        id: `snap-${String(i).padStart(2, '0')}`,
        toolName: 'subdeck_update_cleaning',
        summary: `change #${i}`,
        payloadJson: JSON.stringify({ version: 1, step: i }),
        createdAt: 1_000 + i,
      });
    }

    const kept = await store.mcp.listMcpSnapshots(50);
    expect(kept).toHaveLength(MCP_SNAPSHOT_MAX_KEEP);
    expect(kept[0]?.id).toBe('snap-25');
    expect(kept.at(-1)?.id).toBe('snap-06');
    expect(await store.mcp.getMcpSnapshotById('snap-05')).toBeUndefined();
  });

  it('preserves built-in overrides across seedBuiltinTemplates, detects upstream drift, and increments revision on override & reset', async () => {
    const [builtin] = await store.templates.listTemplatesBuiltinFirst();
    if (!builtin) throw new Error('expected builtin template');

    const baseHash = await computeTemplateIrHash(builtin.irJson);
    const modifiedIr = JSON.stringify({
      ...JSON.parse(builtin.irJson),
      meta: { name: builtin.name, description: 'User tuned override' },
    });

    await store.templates.saveBuiltinTemplateOverride(builtin.id, {
      overrideIrJson: modifiedIr,
      overrideBaseHash: baseHash,
      revision: builtin.revision,
      now: 5_000,
    });

    const overridden = await store.templates.getTemplateById(builtin.id);
    if (!overridden) throw new Error('missing template');
    expect(overridden.revision).toBe(builtin.revision + 1);
    expect(overridden.updatedAt).toBe(5_000);
    expect(resolveEffectiveTemplateIrJson(overridden)).toBe(modifiedIr);
    expect(await hasBuiltinUpstreamChanged(overridden)).toBe(false);

    // Simulate official baseline update (as seedBuiltinTemplates would write new ir_json)
    const driftedOfficialIr = JSON.stringify({
      ...JSON.parse(builtin.irJson),
      meta: { name: builtin.name, description: 'Upstream v3.1 release' },
    });
    await store.templates.updateTemplate(builtin.id, {
      irJson: driftedOfficialIr,
      updatedAt: 6_000,
    });

    // Running seedBuiltinTemplates must NOT wipe override_ir_json or override_base_hash
    await seedBuiltinTemplates(runtime, 6_500);
    const afterSeed = await store.templates.getTemplateById(builtin.id);
    if (!afterSeed) throw new Error('missing template after seed');
    expect(afterSeed.overrideIrJson).toBe(modifiedIr);
    expect(afterSeed.overrideBaseHash).toBe(baseHash);

    // Simulate drift persisted in irJson compared to recorded overrideBaseHash
    await store.templates.updateTemplate(builtin.id, {
      irJson: driftedOfficialIr,
      updatedAt: 7_000,
    });
    const drifted = await store.templates.getTemplateById(builtin.id);
    if (!drifted) throw new Error('missing drifted template');
    expect(await hasBuiltinUpstreamChanged(drifted)).toBe(true);

    // Reset back to official default must bump revision + 1 and updatedAt
    await store.templates.resetBuiltinTemplateOverride(builtin.id, {
      revision: drifted.revision,
      now: 8_000,
    });
    const reset = await store.templates.getTemplateById(builtin.id);
    if (!reset) throw new Error('missing reset template');
    expect(reset.overrideIrJson).toBeNull();
    expect(reset.overrideBaseHash).toBeNull();
    expect(reset.revision).toBe(drifted.revision + 1);
    expect(reset.updatedAt).toBe(8_000);
    expect(await hasBuiltinUpstreamChanged(reset)).toBe(false);
    expect(resolveEffectiveTemplateIrJson(reset)).toBe(reset.irJson);
  });

  it('filters and deletes audit logs by category array', async () => {
    await store.audit.writeAuditLog({ category: 'mcp', action: 'mcp.call', createdAt: 10 });
    await store.audit.writeAuditLog({ category: 'pull', action: 'sub.pull', createdAt: 20 });
    await store.audit.writeAuditLog({ category: 'template', action: 'tpl.update', createdAt: 30 });

    expect(await store.audit.countAuditLogs()).toBe(3);
    expect(await store.audit.countAuditLogs(['mcp'])).toBe(1);
    expect(await store.audit.countAuditLogs(['template', 'profile', 'system'])).toBe(1);

    const mcpRows = await store.audit.listAuditLogs({ limit: 10, offset: 0, categories: ['mcp'] });
    expect(mcpRows).toHaveLength(1);
    expect(mcpRows[0]?.action).toBe('mcp.call');

    await store.audit.deleteAllAuditLogs();
    expect(await store.audit.countAuditLogs()).toBe(0);
  });
});
