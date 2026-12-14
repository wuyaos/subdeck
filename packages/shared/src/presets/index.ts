import type { TemplateIRv1 } from '../ir/schema';
import { BLANK_TEMPLATE_IR } from './blank';
import { OPENCLASH_APP_PROXY_TEMPLATE_IR } from './openclash-app-proxy';
import { OPENCLASH_GENERAL_TEMPLATE_IR } from './openclash-general';
import {
  OPENCLASH_MULTIPORT_TEMPLATE_IR,
  OPENCLASH_ROUTER_MULTIPORT_TEMPLATE_IR,
} from './openclash-multiport';
import { OPENCLASH_ROUTER_TEMPLATE_IR } from './openclash-router';
import { YOUKO_STANDARD_TEMPLATE_IR } from './youko-standard';

export * from './blank';
export * from './emoji-rules';
export * from './icon-map';
export * from './openclash-app-proxy';
export * from './openclash-general';
export * from './openclash-multiport';
export * from './openclash-router';
export * from './ruleset-catalog';
export * from './youko-standard';

export type BuiltinTemplateKey =
  | 'blank'
  | 'openclash-general'
  | 'openclash-router'
  | 'openclash-app-proxy'
  | 'openclash-multiport'
  | 'openclash-router-multiport'
  | 'youko-standard';

export interface BuiltinTemplateEntry {
  readonly id: string;
  readonly presetKey: BuiltinTemplateKey;
  readonly ir: TemplateIRv1;
}

export const BUILTIN_TEMPLATES: readonly BuiltinTemplateEntry[] = [
  {
    id: 'builtin-openclash-general',
    presetKey: 'openclash-general',
    ir: OPENCLASH_GENERAL_TEMPLATE_IR,
  },
  {
    id: 'builtin-openclash-router',
    presetKey: 'openclash-router',
    ir: OPENCLASH_ROUTER_TEMPLATE_IR,
  },
  {
    id: 'builtin-openclash-app-proxy',
    presetKey: 'openclash-app-proxy',
    ir: OPENCLASH_APP_PROXY_TEMPLATE_IR,
  },
  {
    id: 'builtin-openclash-multiport',
    presetKey: 'openclash-multiport',
    ir: OPENCLASH_MULTIPORT_TEMPLATE_IR,
  },
  {
    id: 'builtin-openclash-router-multiport',
    presetKey: 'openclash-router-multiport',
    ir: OPENCLASH_ROUTER_MULTIPORT_TEMPLATE_IR,
  },
  { id: 'builtin-youko-standard', presetKey: 'youko-standard', ir: YOUKO_STANDARD_TEMPLATE_IR },
  { id: 'builtin-blank', presetKey: 'blank', ir: BLANK_TEMPLATE_IR },
];

export const BUILTIN_TEMPLATES_BY_KEY: ReadonlyMap<BuiltinTemplateKey, BuiltinTemplateEntry> =
  new Map(BUILTIN_TEMPLATES.map((entry) => [entry.presetKey, entry]));
