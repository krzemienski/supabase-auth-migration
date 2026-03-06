/**
 * Core migration pipeline for Supabase Auth switchover.
 *
 * The migration runs in phases:
 * 1. Audit: Discover all auth touchpoints (routes, middleware, callbacks)
 * 2. Bridge: Deploy session bridge for dual-provider support
 * 3. Migrate: Switch routes to Supabase Auth one by one
 * 4. Verify: Validate all routes work with Supabase
 * 5. Cleanup: Remove old provider code and bridge
 */

import { SessionBridge, type BridgeConfig } from "./session-bridge";

// --- Types ---

enum MigrationPhase {
  AUDIT = "audit",
  BRIDGE = "bridge",
  MIGRATE = "migrate",
  VERIFY = "verify",
  CLEANUP = "cleanup",
}

enum MigrationStatus {
  PENDING = "pending",
  IN_PROGRESS = "in_progress",
  COMPLETE = "complete",
  FAILED = "failed",
  ROLLED_BACK = "rolled_back",
}

interface MigrationConfig {
  projectPath: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  oldProviderName: string;
  oldProviderValidateUrl: string;
  protectedRoutes: string[];
  callbackUrls: string[];
  cookieDomain: string;
  dryRun: boolean;
}

interface RouteAuditResult {
  route: string;
  hasAuth: boolean;
  authType: "middleware" | "inline" | "callback" | "none";
  provider: string;
  tokenRefresh: boolean;
  migrationComplexity: "low" | "medium" | "high";
}

interface PhaseResult {
  phase: MigrationPhase;
  status: MigrationStatus;
  durationMs: number;
  details: Record<string, unknown>;
}

interface MigrationResult {
  phases: PhaseResult[];
  totalDurationMs: number;
  status: MigrationStatus;
  routesMigrated: number;
  routesFailed: number;
  rollbackAvailable: boolean;
}

// --- Route Auditor ---

class RouteAuditor {
  /**
   * Analyze protected routes to identify auth touchpoints.
   */
  auditRoutes(routes: string[], projectPath: string): RouteAuditResult[] {
    return routes.map((route) => this.auditRoute(route, projectPath));
  }

  private auditRoute(route: string, _projectPath: string): RouteAuditResult {
    const isCallback = route.includes("callback") || route.includes("oauth");
    const isApi = route.startsWith("/api/");

    let complexity: "low" | "medium" | "high" = "low";
    if (isCallback) complexity = "high";
    else if (isApi) complexity = "medium";

    return {
      route,
      hasAuth: true,
      authType: isCallback ? "callback" : isApi ? "middleware" : "inline",
      provider: "old",
      tokenRefresh: isApi,
      migrationComplexity: complexity,
    };
  }
}

// --- Route Migrator ---

class RouteMigrator {
  private bridge: SessionBridge;

  constructor(bridge: SessionBridge) {
    this.bridge = bridge;
  }

  /**
   * Migrate a single route from old provider to Supabase.
   * Returns the migration result for this route.
   */
  async migrateRoute(
    audit: RouteAuditResult,
    config: MigrationConfig
  ): Promise<{ route: string; success: boolean; error: string | null }> {
    if (config.dryRun) {
      return {
        route: audit.route,
        success: true,
        error: null,
      };
    }

    try {
      switch (audit.authType) {
        case "middleware":
          await this.migrateMiddlewareRoute(audit, config);
          break;
        case "callback":
          await this.migrateCallbackRoute(audit, config);
          break;
        case "inline":
          await this.migrateInlineRoute(audit, config);
          break;
        default:
          break;
      }

      return { route: audit.route, success: true, error: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      return { route: audit.route, success: false, error: message };
    }
  }

  private async migrateMiddlewareRoute(
    audit: RouteAuditResult,
    _config: MigrationConfig
  ): Promise<void> {
    // Replace old auth middleware with Supabase middleware
    // In production: read file, AST transform, write file
    console.log(`  Migrating middleware route: ${audit.route}`);
  }

  private async migrateCallbackRoute(
    audit: RouteAuditResult,
    config: MigrationConfig
  ): Promise<void> {
    // Update OAuth callback to use Supabase PKCE flow
    console.log(`  Migrating callback route: ${audit.route}`);
    console.log(`    New callback: ${config.supabaseUrl}/auth/v1/callback`);
  }

  private async migrateInlineRoute(
    audit: RouteAuditResult,
    _config: MigrationConfig
  ): Promise<void> {
    // Replace inline auth checks with Supabase session validation
    console.log(`  Migrating inline route: ${audit.route}`);
  }
}

// --- Migration Pipeline ---

class MigrationPipeline {
  private config: MigrationConfig;
  private auditor: RouteAuditor;
  private bridge: SessionBridge;
  private migrator: RouteMigrator;
  private phases: PhaseResult[];

  constructor(config: MigrationConfig) {
    this.config = config;
    this.auditor = new RouteAuditor();

    const bridgeConfig: BridgeConfig = {
      supabaseUrl: config.supabaseUrl,
      supabaseAnonKey: config.supabaseAnonKey,
      oldProviderValidateUrl: config.oldProviderValidateUrl,
      cookieDomain: config.cookieDomain,
      sessionCookieName: "session",
      bridgeCookieName: "auth_bridge",
      rollbackEnabled: true,
    };

    this.bridge = new SessionBridge(bridgeConfig);
    this.migrator = new RouteMigrator(this.bridge);
    this.phases = [];
  }

  /**
   * Run the full migration pipeline.
   */
  async run(): Promise<MigrationResult> {
    const start = Date.now();
    let routesMigrated = 0;
    let routesFailed = 0;

    try {
      // Phase 1: Audit
      const auditResult = await this.runPhase(MigrationPhase.AUDIT, async () => {
        const audits = this.auditor.auditRoutes(
          this.config.protectedRoutes,
          this.config.projectPath
        );
        return {
          routesAudited: audits.length,
          highComplexity: audits.filter((a) => a.migrationComplexity === "high").length,
          audits,
        };
      });
      const audits: RouteAuditResult[] =
        (auditResult.details.audits as RouteAuditResult[]) || [];

      // Phase 2: Bridge
      await this.runPhase(MigrationPhase.BRIDGE, async () => {
        // Deploy session bridge
        return { bridgeDeployed: true, phase: this.bridge.getCurrentPhase() };
      });

      // Phase 3: Migrate
      await this.runPhase(MigrationPhase.MIGRATE, async () => {
        const results = [];
        // Sort by complexity: low first, high last
        const sorted = [...audits].sort((a, b) => {
          const order = { low: 0, medium: 1, high: 2 };
          return order[a.migrationComplexity] - order[b.migrationComplexity];
        });

        for (const audit of sorted) {
          const result = await this.migrator.migrateRoute(audit, this.config);
          results.push(result);
          if (result.success) routesMigrated++;
          else routesFailed++;
        }

        return { results, migrated: routesMigrated, failed: routesFailed };
      });

      // Phase 4: Verify
      await this.runPhase(MigrationPhase.VERIFY, async () => {
        this.bridge.advancePhase(); // Move to supabase_primary
        const stats = this.bridge.getStats();
        return { bridgePhase: stats.phase, bridgeStats: stats };
      });

      // Phase 5: Cleanup
      await this.runPhase(MigrationPhase.CLEANUP, async () => {
        if (routesFailed === 0) {
          this.bridge.advancePhase(); // Move to supabase_only
        }
        return { cleanupComplete: routesFailed === 0, finalPhase: this.bridge.getCurrentPhase() };
      });

      return {
        phases: this.phases,
        totalDurationMs: Date.now() - start,
        status: routesFailed === 0 ? MigrationStatus.COMPLETE : MigrationStatus.FAILED,
        routesMigrated,
        routesFailed,
        rollbackAvailable: true,
      };
    } catch (err) {
      return {
        phases: this.phases,
        totalDurationMs: Date.now() - start,
        status: MigrationStatus.FAILED,
        routesMigrated,
        routesFailed,
        rollbackAvailable: true,
      };
    }
  }

  private async runPhase(
    phase: MigrationPhase,
    fn: () => Promise<Record<string, unknown>>
  ): Promise<PhaseResult> {
    const start = Date.now();
    console.log(`\n[${phase.toUpperCase()}] Starting...`);

    try {
      const details = await fn();
      const result: PhaseResult = {
        phase,
        status: MigrationStatus.COMPLETE,
        durationMs: Date.now() - start,
        details,
      };
      this.phases.push(result);
      console.log(`[${phase.toUpperCase()}] Complete (${result.durationMs}ms)`);
      return result;
    } catch (err) {
      const result: PhaseResult = {
        phase,
        status: MigrationStatus.FAILED,
        durationMs: Date.now() - start,
        details: { error: err instanceof Error ? err.message : "Unknown error" },
      };
      this.phases.push(result);
      throw err;
    }
  }
}

export { MigrationPipeline, MigrationPhase, MigrationStatus };
export type { MigrationConfig, MigrationResult, PhaseResult, RouteAuditResult };
