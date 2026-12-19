import type {
  ClientViewSnapshot,
  CompileStats,
  Diagnostic,
  ProxyProtocol,
  TargetFormat,
  TopologyGraph,
  TransportConfig,
} from '@subdeck/shared';
import type { ResolvedCompilePlan } from '../graph/types';

export type CapabilityLevel = 'full' | 'nodes-and-basic' | 'nodes-only';

export interface CompileOutput {
  content: string;
  diagnostics: Diagnostic[];
}

export interface CompilerPlugin {
  readonly id: TargetFormat;
  readonly displayName: string;
  readonly capabilityLevel: CapabilityLevel;
  readonly contentType: string;
  readonly fileExtension: string;
  readonly supportedProtocols: ReadonlySet<ProxyProtocol>;
  readonly unsupportedTransports?: ReadonlySet<TransportConfig['type']>;
  compile(plan: ResolvedCompilePlan): CompileOutput;
}

export interface CompileResult {
  target: TargetFormat;
  content: string;
  contentType: string;
  fileExtension: string;
  diagnostics: Diagnostic[];
  topology: TopologyGraph;
  stats: CompileStats;
  clientView: ClientViewSnapshot;
  previewNodes?: Array<{ key: string; name: string; source: string }>;
  cleaningSource: 'global' | 'template';
}
