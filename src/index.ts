/**
 * Supabase Auth Migration Toolkit - Entry point
 *
 * Exports all migration components for programmatic use.
 */

export {
  MigrationPipeline,
  MigrationPhase,
  MigrationStatus,
  type MigrationConfig,
  type MigrationResult,
  type PhaseResult,
} from "./core";

export { SessionBridge, type BridgeConfig } from "./session-bridge";
