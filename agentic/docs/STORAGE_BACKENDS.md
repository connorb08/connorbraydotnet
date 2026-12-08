# Pluggable Workspace Storage Backends (Awilix DI)

Workspace definitions (`agents`, `skills`, `workflows`, `SOUL.md`, `MEMORY.md`) are decoupled from persistence using three pieces in `@agent-stack/resources`:

1. **`WorkspaceDocumentCodec`** (`packages/resources/src/document-schema.ts`)
   - Converts losslessly between portable `.md` files (YAML frontmatter + Markdown body) and strongly-typed JSON documents (`AgentDocument`, `SkillDocument`, `WorkflowDocument`).
2. **`WorkspaceStorageBackend`** (`packages/resources/src/storage-backend.ts`)
   - Async CRUD + export contract (`listDocuments`, `getDocument`, `saveDocument`, `deleteDocument`, `readTopLevel`, `writeTopLevel`, `exportMarkdown`, `exportAllMarkdown`, `exportJsonSnapshot`, `healthCheck`).
3. **`createStorageContainer` / `StorageBackendRegistry`** (`packages/resources/src/storage-container.ts`)
   - **Awilix** dependency-injection container that resolves the active `workspaceBackend` from registered driver resolvers (`asClass`, `asFunction`, `asValue`), `storageConfig`, `codec`, and any custom dependencies (DB pools, S3 clients, etc.).

## Selecting a Driver via Environment

Set `WORKSPACE_STORAGE_DRIVER` (defaults to `filesystem`):

| Driver       | Status           | Key Env Vars                                                                                                        |
| ------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| `filesystem` | Built-in         | `WORKSPACE_DIR`, `WORKSPACE_JSON_MIRROR_DIR`, `WORKSPACE_READ_ONLY`                                                 |
| `memory`     | Built-in         | `WORKSPACE_BACKEND_ID`                                                                                              |
| `database`   | Pluggable via DI | `WORKSPACE_DB_URL`, `WORKSPACE_DB_TABLE_PREFIX`                                                                     |
| `s3`         | Pluggable via DI | `WORKSPACE_S3_BUCKET`, `WORKSPACE_S3_ENDPOINT`, `WORKSPACE_S3_REGION`, `WORKSPACE_S3_PREFIX`, `WORKSPACE_S3_FORMAT` |
| `git`        | Pluggable via DI | `WORKSPACE_GIT_REPO`, `WORKSPACE_GIT_BRANCH`, `WORKSPACE_GIT_CACHE_DIR`                                             |

## Registering a Custom Backend via Awilix DI

```ts
import {
	createStorageContainer,
	type StorageContainerCradle,
	type WorkspaceStorageBackend,
} from "@agent-stack/resources";
import { asClass, asValue } from "awilix";

class PostgresWorkspaceBackend implements WorkspaceStorageBackend {
	constructor({
		storageConfig,
		codec,
		pgPool,
	}: StorageContainerCradle & { pgPool: Pool }) {
		// ...
	}
}

const storage = createStorageContainer({
	env: process.env, // WORKSPACE_STORAGE_DRIVER=database
	drivers: {
		database: asClass(PostgresWorkspaceBackend),
	},
	extraRegistrations: {
		pgPool: asValue(pool),
	},
});

const backend = storage.resolveBackend();

// Scoped child containers for per-tenant or test isolation:
const tenantScope = storage.createScope({
	config: { driver: "memory", id: "tenant-preview" },
});
```
