import type { DbRuntime } from '@subdeck/db';
import type { RuntimeKind } from '@subdeck/shared/models';

export interface RulesetCacheEntry {
  body: string;
  totalRules: number;
  droppedByType: Record<string, number>;
  warnings: string[];
  expiresAt: number;
}

export interface RulesetCache {
  get(key: string): Promise<RulesetCacheEntry | null> | RulesetCacheEntry | null;
  set(key: string, entry: RulesetCacheEntry, ttlSec: number): Promise<void> | void;
}

export interface AppDeps {
  dbRuntime: DbRuntime;
  appSecret: string;
  runtime: RuntimeKind;
  version?: string;
  fetchFn?: typeof fetch;
  createProxyFetch?: (proxyUrl: string) => typeof fetch;
  rulesetCache?: RulesetCache;
  publicBaseUrl?: string;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export interface AuthenticatedUser {
  id: string;
  username: string;
  role: string;
  sessionVersion: number;
}

export interface AppHonoEnv {
  Variables: {
    user?: AuthenticatedUser;
  };
}
