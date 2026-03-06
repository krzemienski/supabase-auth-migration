/**
 * Example: Migrate from Auth0 to Supabase Auth.
 */

import { MigrationPipeline, type MigrationConfig } from "../src/core";

async function main(): Promise<void> {
  const config: MigrationConfig = {
    projectPath: "/path/to/nextjs-project",
    supabaseUrl: "https://your-project.supabase.co",
    supabaseAnonKey: "your-anon-key",
    oldProviderName: "auth0",
    oldProviderValidateUrl: "https://your-tenant.auth0.com/userinfo",
    protectedRoutes: [
      "/api/auth/login",
      "/api/auth/logout",
      "/api/auth/callback",
      "/api/auth/me",
      "/api/users",
      "/api/settings",
      "/dashboard",
      "/profile",
      "/billing",
    ],
    callbackUrls: [
      "http://localhost:3000/api/auth/callback",
      "https://app.example.com/api/auth/callback",
    ],
    cookieDomain: ".example.com",
    dryRun: true,
  };

  const pipeline = new MigrationPipeline(config);
  const result = await pipeline.run();

  console.log("\n=== Migration Result ===");
  console.log(`Status: ${result.status}`);
  console.log(`Routes migrated: ${result.routesMigrated}`);
  console.log(`Routes failed: ${result.routesFailed}`);
  console.log(`Duration: ${result.totalDurationMs}ms`);
  console.log(`Rollback available: ${result.rollbackAvailable}`);

  for (const phase of result.phases) {
    console.log(`  ${phase.phase}: ${phase.status} (${phase.durationMs}ms)`);
  }
}

main().catch(console.error);
