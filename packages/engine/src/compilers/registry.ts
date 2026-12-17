import type { TargetFormat } from '@subdeck/shared';
import { base64Compiler } from './base64';
import { mihomoCompiler } from './mihomo';
import { mihomoJsCompiler } from './mihomo-js';
import { loonCompiler, quanxCompiler, shadowrocketCompiler, surgeCompiler } from './p1-targets';
import { shadowrocketConfCompiler } from './shadowrocket-conf';
import { singboxCompiler } from './singbox';
import type { CompilerPlugin } from './types';

const COMPILER_LIST: readonly CompilerPlugin[] = [
  mihomoCompiler,
  mihomoJsCompiler,
  singboxCompiler,
  surgeCompiler,
  loonCompiler,
  shadowrocketCompiler,
  shadowrocketConfCompiler,
  quanxCompiler,
  base64Compiler,
];

export const COMPILER_PLUGINS: ReadonlyMap<TargetFormat, CompilerPlugin> = new Map(
  COMPILER_LIST.map((plugin) => [plugin.id, plugin]),
);

export interface CompilerMeta {
  id: TargetFormat;
  displayName: string;
  capabilityLevel: 'full' | 'nodes-and-basic' | 'nodes-only';
  contentType: string;
  fileExtension: string;
}

export const COMPILERS: ReadonlyMap<TargetFormat, CompilerMeta> = new Map(
  COMPILER_LIST.map((plugin) => [
    plugin.id,
    {
      id: plugin.id,
      displayName: plugin.displayName,
      capabilityLevel: plugin.capabilityLevel,
      contentType: plugin.contentType,
      fileExtension: plugin.fileExtension,
    },
  ]),
);
