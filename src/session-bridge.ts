/**
 * Session Bridge: Dual-provider session management during migration.
 *
 * The bridge maintains sessions across both the old auth provider and
 * Supabase, allowing users to seamlessly transition without forced
 * logouts. It reads from the old provider and writes to both, then
 * flips to read from Supabase once migration is verified.
 */

// --- Types ---

interface BridgeConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  oldProviderValidateUrl: string;
  cookieDomain: string;
  sessionCookieName: string;
  bridgeCookieName: string;
  rollbackEnabled: boolean;
}

interface SessionData {
  userId: string;
  email: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  provider: "old" | "supabase";
  bridged: boolean;
}

interface BridgeResult {
  success: boolean;
  session: SessionData | null;
  source: "old" | "supabase" | "bridge";
  error: string | null;
}

type ReadStrategy = "old_primary" | "supabase_primary" | "supabase_only";

// --- Session Bridge ---

class SessionBridge {
  private config: BridgeConfig;
  private readStrategy: ReadStrategy;
  private bridgedSessions: Map<string, SessionData>;
  private migrationStats: {
    bridged: number;
    failed: number;
    rolledBack: number;
  };

  constructor(config: BridgeConfig) {
    this.config = config;
    this.readStrategy = "old_primary";
    this.bridgedSessions = new Map();
    this.migrationStats = { bridged: 0, failed: 0, rolledBack: 0 };
  }

  /**
   * Validate a session using the current read strategy.
   * During migration, this checks both providers and bridges if needed.
   */
  async validateSession(accessToken: string): Promise<BridgeResult> {
    switch (this.readStrategy) {
      case "old_primary":
        return this.validateOldThenBridge(accessToken);
      case "supabase_primary":
        return this.validateSupabaseThenFallback(accessToken);
      case "supabase_only":
        return this.validateSupabaseOnly(accessToken);
    }
  }

  /**
   * Phase 1: Validate against old provider, create Supabase session if valid.
   */
  private async validateOldThenBridge(accessToken: string): Promise<BridgeResult> {
    const oldSession = await this.validateWithOldProvider(accessToken);

    if (!oldSession) {
      return { success: false, session: null, source: "old", error: "Old provider validation failed" };
    }

    // Check if already bridged
    const existing = this.bridgedSessions.get(oldSession.userId);
    if (existing && existing.expiresAt > Date.now() / 1000) {
      return { success: true, session: existing, source: "bridge", error: null };
    }

    // Create Supabase session
    const supabaseSession = await this.createSupabaseSession(oldSession);
    if (supabaseSession) {
      const bridged: SessionData = {
        ...supabaseSession,
        bridged: true,
      };
      this.bridgedSessions.set(oldSession.userId, bridged);
      this.migrationStats.bridged++;
      return { success: true, session: bridged, source: "bridge", error: null };
    }

    // Fallback to old session if Supabase creation fails
    return { success: true, session: oldSession, source: "old", error: null };
  }

  /**
   * Phase 2: Validate against Supabase first, fall back to old provider.
   */
  private async validateSupabaseThenFallback(accessToken: string): Promise<BridgeResult> {
    const supabaseSession = await this.validateWithSupabase(accessToken);
    if (supabaseSession) {
      return { success: true, session: supabaseSession, source: "supabase", error: null };
    }

    // Fallback: try old provider and bridge
    return this.validateOldThenBridge(accessToken);
  }

  /**
   * Phase 3: Supabase only, no fallback.
   */
  private async validateSupabaseOnly(accessToken: string): Promise<BridgeResult> {
    const session = await this.validateWithSupabase(accessToken);
    if (session) {
      return { success: true, session, source: "supabase", error: null };
    }
    return { success: false, session: null, source: "supabase", error: "Supabase validation failed" };
  }

  /**
   * Advance the read strategy to the next phase.
   */
  advancePhase(): ReadStrategy {
    const transitions: Record<ReadStrategy, ReadStrategy> = {
      old_primary: "supabase_primary",
      supabase_primary: "supabase_only",
      supabase_only: "supabase_only",
    };
    this.readStrategy = transitions[this.readStrategy];
    return this.readStrategy;
  }

  /**
   * Rollback to previous phase if issues detected.
   */
  rollback(): ReadStrategy {
    if (!this.config.rollbackEnabled) {
      throw new Error("Rollback is disabled in configuration");
    }

    const rollbacks: Record<ReadStrategy, ReadStrategy> = {
      supabase_only: "supabase_primary",
      supabase_primary: "old_primary",
      old_primary: "old_primary",
    };
    this.readStrategy = rollbacks[this.readStrategy];
    this.migrationStats.rolledBack++;
    return this.readStrategy;
  }

  getCurrentPhase(): ReadStrategy {
    return this.readStrategy;
  }

  getStats(): typeof this.migrationStats & { phase: ReadStrategy; activeBridges: number } {
    return {
      ...this.migrationStats,
      phase: this.readStrategy,
      activeBridges: this.bridgedSessions.size,
    };
  }

  // --- Provider implementations ---

  private async validateWithOldProvider(token: string): Promise<SessionData | null> {
    try {
      const response = await fetch(this.config.oldProviderValidateUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) return null;

      const data = (await response.json()) as {
        sub: string;
        email: string;
        exp: number;
      };

      return {
        userId: data.sub,
        email: data.email,
        accessToken: token,
        refreshToken: "",
        expiresAt: data.exp,
        provider: "old",
        bridged: false,
      };
    } catch {
      return null;
    }
  }

  private async validateWithSupabase(token: string): Promise<SessionData | null> {
    try {
      const response = await fetch(`${this.config.supabaseUrl}/auth/v1/user`, {
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: this.config.supabaseAnonKey,
        },
      });

      if (!response.ok) return null;

      const data = (await response.json()) as {
        id: string;
        email: string;
      };

      return {
        userId: data.id,
        email: data.email,
        accessToken: token,
        refreshToken: "",
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        provider: "supabase",
        bridged: false,
      };
    } catch {
      return null;
    }
  }

  private async createSupabaseSession(oldSession: SessionData): Promise<SessionData | null> {
    // In production, this would use Supabase Admin API to create
    // a user and session. Here we simulate the bridge operation.
    try {
      return {
        userId: oldSession.userId,
        email: oldSession.email,
        accessToken: `sb_${oldSession.accessToken.substring(0, 20)}`,
        refreshToken: `sbr_${Date.now()}`,
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        provider: "supabase",
        bridged: true,
      };
    } catch {
      this.migrationStats.failed++;
      return null;
    }
  }
}

export { SessionBridge };
export type { BridgeConfig, SessionData, BridgeResult, ReadStrategy };
