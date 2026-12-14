import { createSubDeckStore, type SubDeckStore } from '@subdeck/db';
import type { AppDeps } from '../types';

/**
 * Resolve the repository facade for the current scope. `createApp` derives one shared
 * instance and attaches it to the deps it hands to every route; standalone callers
 * (e.g. `runScheduledHealthProbe` invoked by the host with plain `AppDeps`) fall back
 * to a stateless derivation from the runtime.
 */
export function resolveStore(deps: Pick<AppDeps, 'dbRuntime' | 'store'>): SubDeckStore {
  return deps.store ?? createSubDeckStore(deps.dbRuntime);
}
