import { Hono } from 'hono';
import { createAuthMiddleware } from './middleware/auth';
import { handleError } from './middleware/error';
import { createAuthRoutes } from './routes/auth.routes';
import { createBackupRoutes } from './routes/backup.routes';
import { createCatalogRoutes } from './routes/catalog.routes';
import { createManualNodesRoutes } from './routes/manual-nodes.routes';
import { createMcpRoutes } from './routes/mcp.routes';
import { createPoolsRoutes } from './routes/pools.routes';
import { createProbesRoutes } from './routes/probes.routes';
import { createProfilesRoutes } from './routes/profiles.routes';
import { createRulesetRoutes } from './routes/ruleset.routes';
import { createSettingsRoutes } from './routes/settings.routes';
import { createSourcesRoutes } from './routes/sources.routes';
import { createSubRoutes } from './routes/sub.routes';
import { createSystemRoutes } from './routes/system.routes';
import { createTemplatesRoutes } from './routes/templates.routes';
import type { AppDeps, AppHonoEnv } from './types';

export function createApp(deps: AppDeps): Hono<AppHonoEnv> {
  const app = new Hono<AppHonoEnv>();
  const requireAuth = createAuthMiddleware(deps);

  app.onError(handleError);

  // Public subscription & ruleset converter endpoints
  app.route('/sub', createSubRoutes(deps));
  app.route('/ruleset', createRulesetRoutes(deps));

  // Public auth & health endpoints (password endpoint protects itself)
  app.route('/api/auth', createAuthRoutes(deps));
  app.route('/api/system', createSystemRoutes(deps));

  app.use('/api/settings', requireAuth);
  app.use('/api/settings/*', requireAuth);
  app.route('/api/settings', createSettingsRoutes(deps));

  // Protected admin API routes
  app.use('/api/sources', requireAuth);
  app.use('/api/sources/*', requireAuth);
  app.route('/api/sources', createSourcesRoutes(deps));

  app.use('/api/manual-nodes', requireAuth);
  app.use('/api/manual-nodes/*', requireAuth);
  app.route('/api/manual-nodes', createManualNodesRoutes(deps));

  app.use('/api/pools', requireAuth);
  app.use('/api/pools/*', requireAuth);
  app.route('/api/pools', createPoolsRoutes(deps));

  app.use('/api/templates', requireAuth);
  app.use('/api/templates/*', requireAuth);
  app.route('/api/templates', createTemplatesRoutes(deps));

  app.use('/api/profiles', requireAuth);
  app.use('/api/profiles/*', requireAuth);
  app.route('/api/profiles', createProfilesRoutes(deps));

  app.use('/api/catalog/*', requireAuth);
  app.route('/api/catalog', createCatalogRoutes());

  app.use('/api/backup/*', requireAuth);
  app.route('/api/backup', createBackupRoutes(deps));

  app.use('/api/probes/plugins', requireAuth);
  app.use('/api/probes/health', requireAuth);
  app.use('/api/probes/run', requireAuth);
  app.use('/api/probes/abort', requireAuth);
  app.route('/api/probes', createProbesRoutes(deps));

  // Global MCP endpoint (POST /api/mcp uses independent Bearer auth; admin sub-routes use requireAuth)
  app.route('/api/mcp', createMcpRoutes(deps));

  return app;
}
