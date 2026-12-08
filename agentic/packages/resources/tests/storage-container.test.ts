import {
	FilesystemWorkspaceBackend,
	InMemoryWorkspaceBackend,
	createEmptyDocument,
	createStorageContainer,
	resolveStorageConfigFromEnv,
	type StorageContainerCradle,
	type WorkspaceBackendConfig,
	type WorkspaceDocumentCodec,
} from "../src/index";
import { asClass, asFunction, asValue } from "awilix";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
	const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
	tempDirs.push(dir);
	return dir;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		rmSync(tempDirs.pop()!, { recursive: true, force: true });
	}
});

describe("Awilix storage DI container", () => {
	test("resolves filesystem backend by default from env and caches within scope", async () => {
		const dir = makeTempDir("storage-di-fs-");
		const sc = createStorageContainer({
			env: { WORKSPACE_DIR: dir },
		});

		const b1 = sc.resolveBackend();
		const b2 = sc.resolveBackend();

		expect(b1).toBeInstanceOf(FilesystemWorkspaceBackend);
		expect(b1).toBe(b2);
		expect(b1.describe().location).toBe(path.resolve(dir));

		const doc = createEmptyDocument("agents");
		doc.metadata.name = "di_agent";
		doc.body = "Resolved via Awilix.";
		const saved = await b1.saveDocument(doc);
		expect(saved.id).toBe("di_agent");

		const loaded = await b1.getDocument("agents", "di_agent");
		expect(loaded?.body).toBe("Resolved via Awilix.");
		await sc.dispose();
	});

	test("resolves memory backend when WORKSPACE_STORAGE_DRIVER=memory", async () => {
		const sc = createStorageContainer({
			env: { WORKSPACE_STORAGE_DRIVER: "memory" },
		});

		const backend = sc.resolveBackend();
		expect(backend).toBeInstanceOf(InMemoryWorkspaceBackend);
		expect(backend.driver).toBe("memory");

		await backend.writeTopLevel("SOUL.md", "# Ephemeral Persona");
		const soul = await backend.readTopLevel("SOUL.md");
		expect(soul.content).toBe("# Ephemeral Persona");
		await sc.dispose();
	});

	test("supports registering custom drivers via asClass with extra DI dependencies", async () => {
		class FakeDbBackend extends InMemoryWorkspaceBackend {
			readonly connectionUrl: string;
			readonly poolLabel: string;

			constructor({
				storageConfig,
				codec,
				dbPoolLabel,
			}: StorageContainerCradle & { dbPoolLabel: string }) {
				super({ id: "fake-db" }, codec);
				this.connectionUrl =
					storageConfig.driver === "database" ? storageConfig.connectionUrl : "";
				this.poolLabel = dbPoolLabel;
			}
		}

		const sc = createStorageContainer({
			config: {
				driver: "database",
				connectionUrl: "postgres://localhost:5432/agents",
			},
			drivers: {
				database: asClass(FakeDbBackend),
			},
			extraRegistrations: {
				dbPoolLabel: asValue("primary-pool"),
			},
		});

		const backend = sc.resolveBackend();
		expect(backend).toBeInstanceOf(FakeDbBackend);
		if (!(backend instanceof FakeDbBackend)) throw new Error("expected FakeDbBackend");
		expect(backend.connectionUrl).toBe("postgres://localhost:5432/agents");
		expect(backend.poolLabel).toBe("primary-pool");
		await sc.dispose();
	});

	test("supports dynamic registerDriver override and scoped child containers", async () => {
		const sc = createStorageContainer({
			config: { driver: "memory", id: "root-mem" },
		});
		const rootBackend = sc.resolveBackend();
		expect(rootBackend.id).toBe("root-mem");

		const scoped = sc.createScope({
			config: { driver: "memory", id: "tenant-a" },
		});
		const tenantBackend = scoped.resolveBackend();
		expect(tenantBackend.id).toBe("tenant-a");
		expect(tenantBackend).not.toBe(rootBackend);

		// Register a custom driver dynamically on the child scope
		scoped.registerDriver(
			"s3",
			asFunction(({ codec }: { codec: WorkspaceDocumentCodec }) => {
				return new InMemoryWorkspaceBackend({ id: "mock-s3" }, codec);
			}),
		);
		const s3Scope = scoped.createScope({
			config: { driver: "s3", bucket: "my-agents" } as WorkspaceBackendConfig,
		});
		expect(s3Scope.resolveBackend().id).toBe("mock-s3");

		await s3Scope.dispose();
		await scoped.dispose();
		await sc.dispose();
	});

	test("parses all driver configurations from env vars", () => {
		expect(
			resolveStorageConfigFromEnv({
				WORKSPACE_STORAGE_DRIVER: "s3",
				WORKSPACE_S3_BUCKET: "b",
			}),
		).toMatchObject({ driver: "s3", bucket: "b", region: "auto", objectFormat: "md" });
		expect(
			resolveStorageConfigFromEnv({
				WORKSPACE_STORAGE_DRIVER: "database",
				WORKSPACE_DB_URL: "sqlite:///tmp/ws.db",
			}),
		).toMatchObject({ driver: "database", connectionUrl: "sqlite:///tmp/ws.db" });
		expect(
			resolveStorageConfigFromEnv({
				WORKSPACE_STORAGE_DRIVER: "git",
				WORKSPACE_GIT_REPO: "https://github.com/example/ws.git",
				WORKSPACE_GIT_BRANCH: "develop",
			}),
		).toMatchObject({
			driver: "git",
			repoUrl: "https://github.com/example/ws.git",
			branch: "develop",
		});
	});
});
