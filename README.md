# Supabase Auth Migration

Zero-downtime auth provider migration toolkit with session bridging for switching to Supabase Auth.

## Overview

A migration pipeline that switches auth providers without forced logouts by running a session bridge that maintains dual-provider compatibility during the transition.

## Architecture

```mermaid
graph TD
    A[Migration Pipeline] --> B[Phase 1: Audit Routes]
    B --> C[Phase 2: Deploy Bridge]
    C --> D[Phase 3: Migrate Routes]
    D --> E[Phase 4: Verify]
    E --> F[Phase 5: Cleanup]

    subgraph "Session Bridge"
        G[Old Provider Primary] -->|"Phase 1"| H[Supabase Primary]
        H -->|"Phase 2"| I[Supabase Only]
    end

    C --> G
    E --> H
    F --> I
```

## Quick Start

```bash
npm install
npm run build

# Run with TypeScript
npx ts-node examples/migrate-auth0.ts
```

## Usage

```typescript
import { MigrationPipeline } from "supabase-auth-migration";

const pipeline = new MigrationPipeline({
  projectPath: "/path/to/project",
  supabaseUrl: "https://your-project.supabase.co",
  supabaseAnonKey: "your-anon-key",
  oldProviderName: "auth0",
  oldProviderValidateUrl: "https://tenant.auth0.com/userinfo",
  protectedRoutes: ["/api/auth/login", "/api/users", "/dashboard"],
  callbackUrls: ["https://app.example.com/auth/callback"],
  cookieDomain: ".example.com",
  dryRun: false,
});

const result = await pipeline.run();
console.log(`Migrated ${result.routesMigrated} routes`);
```

## Session Bridge

The bridge maintains sessions across both providers:

1. **Old Primary** - Validates against old provider, creates Supabase sessions
2. **Supabase Primary** - Validates against Supabase, falls back to old
3. **Supabase Only** - Old provider fully removed

Rollback is available at every phase.

## Part of the Agentic Development Series

Post #46 of "Agentic Development: 61 Lessons from 8,481 AI Coding Sessions" by Nick Krzemienski.

## License

MIT
