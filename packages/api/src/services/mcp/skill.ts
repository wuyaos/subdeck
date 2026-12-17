export interface SkillMdOptions {
  endpointUrl: string;
  modules?: readonly string[];
  customRules?: string;
}

const ALL_MODULES = [
  'read_before_write',
  'orthogonal_boundaries',
  'dns_and_multiport',
  'compile_verification',
  'snapshot_rollback',
] as const;

export function generateMcpSkillMarkdown(options: SkillMdOptions): string {
  const active = new Set(
    options.modules && options.modules.length > 0 ? options.modules : ALL_MODULES,
  );

  const lines: string[] = [
    '---',
    'name: subdeck-v3-operator',
    'description: Safely inspect, tune, verify, and distribute SubDeck V3 proxy subscriptions through the global MCP server.',
    '---',
    '',
    '# SubDeck V3 Global MCP Operator Guide',
    '',
    `- **MCP Endpoint**: \`${options.endpointUrl}\` (Streamable HTTP JSON-RPC 2.0, \`Authorization: Bearer <token>\`)`,
    '- **Tool Surface**: 18 tools across 3 domains (`nodes`: 2R+4W, `strategies`: 2R+4W, `outputs`: 3R+3W)',
    '',
    '## Mandatory Operating Guardrails',
    '',
  ];

  if (active.has('read_before_write')) {
    lines.push(
      '1. **Read Before Write**: Always call `subdeck_get_overview`, `subdeck_list_sources`, `subdeck_inspect_nodes`, or `subdeck_list_strategies` before invoking any `WRITE` tool.',
    );
  }
  if (active.has('orthogonal_boundaries')) {
    lines.push(
      '2. **Respect 4-Layer Orthogonal Boundaries**:',
      '   - Layer 1 (`cleaning_config`) handles global info-node stripping, dead-node isolation, exit-IP dedup, and clean naming (never put fluctuating `ms` or `MB/s` into node names).',
      '   - Layer 2 (`node_pools`) groups cleaned nodes by source/manual/quality/region.',
      '   - Layer 3 (`strategies`) owns multi-port bindings, proxy/relay groups, and rule order (built-ins save to `override_ir_json` and can always be reset).',
      '   - Layer 4 (`outputs`) pairs `[poolId × schemeId]` per client device.',
    );
  }
  if (active.has('dns_and_multiport')) {
    lines.push(
      '3. **Verify DNS `no-resolve` & Multi-Port Routing**: After modifying rules, excluded items, or `17890`/`27890` ports, run `subdeck_simulate_route` across both `main` (7890) and secondary ports to verify hits and bypasses.',
    );
  }
  if (active.has('compile_verification')) {
    lines.push(
      '4. **Compile Preview Before Completion**: Call `subdeck_compile_preview` (for `mihomo`, `singbox`, `shadowrocket-conf`, or `rules-flat`) and inspect `diagnostics` for empty-group pruning or `POOL_QUALITY_MISSING_HEALTH` warnings.',
    );
  }
  if (active.has('snapshot_rollback')) {
    lines.push(
      '5. **Safe Rollback & Secret Hygiene**: Every mutating MCP call creates a lightweight pre-write snapshot (`snapshotId`). If an unexpected regression occurs, immediately restore via `subdeck_rollback_snapshot`. MCP never exposes or rolls back plaintext tokens, upstream subscription URLs, or admin accounts.',
    );
  }

  if (options.customRules && options.customRules.trim()) {
    lines.push('', '## Custom Operator Instructions', '', options.customRules.trim());
  }

  lines.push('');
  return lines.join('\n');
}
