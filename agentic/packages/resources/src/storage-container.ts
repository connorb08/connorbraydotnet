import { defaultMarkdownCodec, type WorkspaceDocumentCodec } from "./document-schema";
import {
	FilesystemWorkspaceBackend,
	InMemoryWorkspaceBackend,
	type WorkspaceBackendConfig,
	type WorkspaceStorageBackend,
	type WorkspaceStorageDriver,
} from "./storage-backend";
import {
	InjectionMode,
	Lifetime,
	asFunction,
	asValue,
	createContainer,
	type AwilixContainer,
	type NameAndRegistrationPair,
	type Resolver,
} from "awilix";
import path from "node:path";

export type StorageDriverName = WorkspaceStorageDriver | (string & {});

export interface StorageContainerCradle {
	storageConfig: WorkspaceBackendConfig;
	codec: WorkspaceDocumentCodec;
	storageRegistry: StorageBackendRegistry;
	workspaceBackend: WorkspaceStorageBackend;
}

/**
 * Registry mapping storage driver names (`filesystem`, `memory`, `database`, `s3`, `git`,
 * or custom drivers) to Awilix resolvers that construct `WorkspaceStorageBackend` instances.
 */
export class StorageBackendRegistry {
	private readonly drivers = new Map<string, Resolver<WorkspaceStorageBackend>>();

	register(driver: StorageDriverName, resolver: Resolver<WorkspaceStorageBackend>): this {
		this.drivers.set(driver, resolver);
		return this;
	}

	get(driver: StorageDriverName): Resolver<WorkspaceStorageBackend> | undefined {
		return this.drivers.get(driver);
	}

	has(driver: StorageDriverName): boolean {
		return this.drivers.has(driver);
	}

	listDrivers(): string[] {
		return [...this.drivers.keys()].toSorted();
	}

	clone(): StorageBackendRegistry {
		const copy = new StorageBackendRegistry();
		for (const [k, v] of this.drivers.entries()) {
			copy.drivers.set(k, v);
		}
		return copy;
	}
}

/**
 * Creates a registry pre-populated with built-in Awilix resolvers for `filesystem` and `memory`,
 * plus descriptive placeholders for `database`, `s3`, and `git` that can be overridden via DI.
 */
export function createDefaultStorageRegistry(): StorageBackendRegistry {
	const registry = new StorageBackendRegistry();

	registry.register(
		"filesystem",
		asFunction(({ storageConfig, codec }: StorageContainerCradle) => {
			if (storageConfig.driver !== "filesystem") {
				throw new Error(`Expected filesystem config, received "${storageConfig.driver}"`);
			}
			return new FilesystemWorkspaceBackend(storageConfig, codec);
		}),
	);

	registry.register(
		"memory",
		asFunction(({ storageConfig, codec }: StorageContainerCradle) => {
			if (storageConfig.driver !== "memory") {
				throw new Error(`Expected memory config, received "${storageConfig.driver}"`);
			}
			return new InMemoryWorkspaceBackend(storageConfig, codec);
		}),
	);

	registry.register(
		"database",
		asFunction(({ storageConfig }: StorageContainerCradle) => {
			const target =
				storageConfig.driver === "database" ? storageConfig.connectionUrl : "";
			throw new Error(
				`No Awilix resolver registered for "database" storage driver (${target}). Register one via storageContainer.registerDriver("database", asClass(...)) or createStorageContainer({ drivers: { database: ... } }).`,
			);
		}),
	);

	registry.register(
		"s3",
		asFunction(({ storageConfig }: StorageContainerCradle) => {
			const bucket = storageConfig.driver === "s3" ? storageConfig.bucket : "";
			throw new Error(
				`No Awilix resolver registered for "s3" storage driver (s3://${bucket}). Register one via storageContainer.registerDriver("s3", asClass(...)) or createStorageContainer({ drivers: { s3: ... } }).`,
			);
		}),
	);

	registry.register(
		"git",
		asFunction(({ storageConfig }: StorageContainerCradle) => {
			const repo = storageConfig.driver === "git" ? storageConfig.repoUrl : "";
			throw new Error(
				`No Awilix resolver registered for "git" storage driver (${repo}). Register one via storageContainer.registerDriver("git", asClass(...)) or createStorageContainer({ drivers: { git: ... } }).`,
			);
		}),
	);

	return registry;
}

/**
 * Builds a typed `WorkspaceBackendConfig` from environment variables.
 * Controlled primarily by `WORKSPACE_STORAGE_DRIVER` (default: `filesystem`).
 */
export function resolveStorageConfigFromEnv(
	env: Record<string, string | undefined> = process.env,
	fallbackWorkspaceDir = path.resolve(process.cwd(), "../workspace"),
): WorkspaceBackendConfig {
	const driver = (env.WORKSPACE_STORAGE_DRIVER || "filesystem").trim().toLowerCase();

	switch (driver) {
		case "memory":
			return {
				driver: "memory",
				id: env.WORKSPACE_BACKEND_ID || "workspace-memory",
			};
		case "database":
			return {
				driver: "database",
				id: env.WORKSPACE_BACKEND_ID || "workspace-db",
				connectionUrl: env.WORKSPACE_DB_URL || "",
				tablePrefix: env.WORKSPACE_DB_TABLE_PREFIX || undefined,
			};
		case "s3":
			return {
				driver: "s3",
				id: env.WORKSPACE_BACKEND_ID || "workspace-s3",
				bucket: env.WORKSPACE_S3_BUCKET || "",
				endpoint: env.WORKSPACE_S3_ENDPOINT || undefined,
				region: env.WORKSPACE_S3_REGION || "auto",
				prefix: env.WORKSPACE_S3_PREFIX || undefined,
				objectFormat: env.WORKSPACE_S3_FORMAT === "json" ? "json" : "md",
			};
		case "git":
			return {
				driver: "git",
				id: env.WORKSPACE_BACKEND_ID || "workspace-git",
				repoUrl: env.WORKSPACE_GIT_REPO || "",
				branch: env.WORKSPACE_GIT_BRANCH || "main",
				localCacheDir: env.WORKSPACE_GIT_CACHE_DIR || "/tmp/workspace-git",
				authorName: env.GIT_SYNC_AUTHOR_NAME || undefined,
				authorEmail: env.GIT_SYNC_AUTHOR_EMAIL || undefined,
			};
		case "filesystem":
		default:
			return {
				driver: "filesystem",
				id: env.WORKSPACE_BACKEND_ID || "workspace-fs",
				rootDir: env.WORKSPACE_DIR || fallbackWorkspaceDir,
				jsonMirrorDir: env.WORKSPACE_JSON_MIRROR_DIR || undefined,
				readOnly: env.WORKSPACE_READ_ONLY === "true",
			};
	}
}

export interface StorageContainerOptions {
	/** Explicit backend configuration; when omitted, resolved from `env`. */
	config?: WorkspaceBackendConfig;
	/** Environment map used when `config` is omitted (defaults to `process.env`). */
	env?: Record<string, string | undefined>;
	/** Fallback directory when resolving `filesystem` driver from env. */
	fallbackWorkspaceDir?: string;
	/** Optional custom Markdown/JSON codec injected into backends. */
	codec?: WorkspaceDocumentCodec;
	/** Optional custom registry; defaults to `createDefaultStorageRegistry()`. */
	registry?: StorageBackendRegistry;
	/** Additional or overriding driver resolvers to register on the container. */
	drivers?: Record<string, Resolver<WorkspaceStorageBackend>>;
	/** Extra Awilix registrations available in the cradle for custom storage drivers (e.g. DB pool, S3 client). */
	extraRegistrations?: NameAndRegistrationPair<Record<string, unknown>>;
}

export interface StorageScopeOverrides {
	config?: WorkspaceBackendConfig;
	codec?: WorkspaceDocumentCodec;
	drivers?: Record<string, Resolver<WorkspaceStorageBackend>>;
	extraRegistrations?: NameAndRegistrationPair<Record<string, unknown>>;
}

export interface StorageContainer {
	readonly container: AwilixContainer<StorageContainerCradle>;
	resolveBackend(): WorkspaceStorageBackend;
	registerDriver(
		driver: StorageDriverName,
		resolver: Resolver<WorkspaceStorageBackend>,
	): void;
	createScope(overrides?: StorageScopeOverrides): StorageContainer;
	dispose(): Promise<void>;
}

function buildStorageContainerWrapper(
	container: AwilixContainer<StorageContainerCradle>,
): StorageContainer {
	return {
		container,
		resolveBackend(): WorkspaceStorageBackend {
			return container.resolve("workspaceBackend");
		},
		registerDriver(
			driver: StorageDriverName,
			resolver: Resolver<WorkspaceStorageBackend>,
		): void {
			const reg = container.resolve("storageRegistry");
			reg.register(driver, resolver);
			// Clear cached singleton backend so the next resolve picks up the new driver resolver
			container.register({
				workspaceBackend: createBackendResolver(container),
			});
		},
		createScope(overrides?: StorageScopeOverrides): StorageContainer {
			const child = container.createScope<StorageContainerCradle>();
			if (overrides?.config) {
				child.register({ storageConfig: asValue(overrides.config) });
			}
			if (overrides?.codec) {
				child.register({ codec: asValue(overrides.codec) });
			}
			if (overrides?.drivers) {
				const cloned = container.resolve("storageRegistry").clone();
				for (const [driver, resolver] of Object.entries(overrides.drivers)) {
					cloned.register(driver, resolver);
				}
				child.register({ storageRegistry: asValue(cloned) });
			}
			if (overrides?.extraRegistrations) {
				child.register(
					overrides.extraRegistrations as NameAndRegistrationPair<StorageContainerCradle>,
				);
			}
			child.register({
				workspaceBackend: createBackendResolver(child),
			});
			return buildStorageContainerWrapper(child);
		},
		async dispose(): Promise<void> {
			await container.dispose();
		},
	};
}

function createBackendResolver(
	container: AwilixContainer<StorageContainerCradle>,
): Resolver<WorkspaceStorageBackend> {
	return asFunction(
		({
			storageConfig,
			storageRegistry,
		}: StorageContainerCradle): WorkspaceStorageBackend => {
			const driverResolver = storageRegistry.get(storageConfig.driver);
			if (!driverResolver) {
				throw new Error(
					`Unknown workspace storage driver "${storageConfig.driver}". Registered drivers: ${storageRegistry.listDrivers().join(", ") || "(none)"}.`,
				);
			}
			return container.build(driverResolver);
		},
		{ lifetime: Lifetime.SCOPED },
	);
}

/**
 * Creates an Awilix dependency-injection container that resolves the active
 * `WorkspaceStorageBackend` from registered drivers, config, and codec.
 */
export function createStorageContainer(
	options: StorageContainerOptions = {},
): StorageContainer {
	const container = createContainer<StorageContainerCradle>({
		injectionMode: InjectionMode.PROXY,
		strict: true,
	});

	const storageConfig =
		options.config ??
		resolveStorageConfigFromEnv(options.env, options.fallbackWorkspaceDir);
	const registry = options.registry
		? options.registry.clone()
		: createDefaultStorageRegistry();

	if (options.drivers) {
		for (const [driver, resolver] of Object.entries(options.drivers)) {
			registry.register(driver, resolver);
		}
	}

	container.register({
		storageConfig: asValue(storageConfig),
		codec: asValue(options.codec ?? defaultMarkdownCodec),
		storageRegistry: asValue(registry),
		workspaceBackend: createBackendResolver(container),
	});

	if (options.extraRegistrations) {
		container.register(
			options.extraRegistrations as NameAndRegistrationPair<StorageContainerCradle>,
		);
	}

	return buildStorageContainerWrapper(container);
}
