import type { Config } from "../config/config.ts";
import {
	FunctionTool,
	InMemoryArtifactService,
	type ArtifactVersion,
	type BaseArtifactService,
	type BaseTool,
	type DeleteArtifactRequest,
	type ListArtifactKeysRequest,
	type ListVersionsRequest,
	type LoadArtifactRequest,
	type SaveArtifactRequest,
	type ToolContext,
} from "@google/adk";
import crypto from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * Part as ADK sees it. @google/adk depends on its own @google/genai major, whose
 * enums are nominally distinct from the top-level @google/genai import.
 */
type Part = SaveArtifactRequest["artifact"];

/**
 * ArtifactStore implements ADK BaseArtifactService by wrapping ADK's
 * InMemoryArtifactService (enabling direct download via REST API / UI)
 * while mirroring artifacts to local disk (/data/artifacts) and optionally
 * uploading them to a Cloudflare R2 / S3-compatible "Space" bucket.
 */
export class ArtifactStore implements BaseArtifactService {
	private readonly inner: InMemoryArtifactService;
	private readonly cfg: Config;

	constructor(cfg: Config) {
		this.cfg = cfg;
		this.inner = new InMemoryArtifactService();
		if (cfg.artifactsDir) {
			try {
				mkdirSync(cfg.artifactsDir, { recursive: true });
			} catch {
				// ignore if read-only; save will retry
			}
		}
		if (this.spaceConfigured()) {
			console.log(
				`[artifacts] Local store (${cfg.artifactsDir}) + Cloudflare R2 Space enabled (bucket=${cfg.spaceBucket}, auto_upload=${cfg.spaceAutoUpload})`,
			);
		} else {
			console.log(
				`[artifacts] Local store (${cfg.artifactsDir}) enabled (set SPACE_ENDPOINT/SPACE_BUCKET/SPACE_ACCESS_KEY_ID/SPACE_SECRET_ACCESS_KEY for R2 Space)`,
			);
		}
	}

	spaceConfigured(): boolean {
		return Boolean(
			this.cfg.spaceEndpoint &&
			this.cfg.spaceBucket &&
			this.cfg.spaceAccessKeyId &&
			this.cfg.spaceSecretAccessKey,
		);
	}

	async saveArtifact(req: SaveArtifactRequest): Promise<number> {
		const version = await this.inner.saveArtifact(req);

		const { data, mimeType } = partBytes(req.artifact);
		if (data && data.length > 0 && this.cfg.artifactsDir) {
			const localPath = this.localArtifactPath(
				req.appName,
				req.userId,
				req.sessionId,
				req.filename,
			);
			try {
				mkdirSync(path.dirname(localPath), { recursive: true });
				writeFileSync(localPath, data);
			} catch (err) {
				console.warn(
					`[artifacts] WARN: failed to mirror artifact ${localPath}: ${err instanceof Error ? err.message : String(err)}`,
				);
			}
		}

		if (this.cfg.spaceAutoUpload && this.spaceConfigured() && data && data.length > 0) {
			const key = this.spaceKey(req.appName, req.sessionId, req.filename);
			try {
				await this.uploadToSpace(key, data, mimeType);
			} catch (err) {
				console.warn(
					`[artifacts] WARN: auto-upload to Space failed for ${key}: ${err instanceof Error ? err.message : String(err)}`,
				);
			}
		}

		return version;
	}

	loadArtifact(req: LoadArtifactRequest): Promise<Part | undefined> {
		return this.inner.loadArtifact(req);
	}

	listArtifactKeys(req: ListArtifactKeysRequest): Promise<string[]> {
		return this.inner.listArtifactKeys(req);
	}

	deleteArtifact(req: DeleteArtifactRequest): Promise<void> {
		return this.inner.deleteArtifact(req);
	}

	listVersions(req: ListVersionsRequest): Promise<number[]> {
		return this.inner.listVersions(req);
	}

	listArtifactVersions(req: ListVersionsRequest): Promise<ArtifactVersion[]> {
		return this.inner.listArtifactVersions(req);
	}

	getArtifactVersion(req: LoadArtifactRequest): Promise<ArtifactVersion | undefined> {
		return this.inner.getArtifactVersion(req);
	}

	/**
	 * Uploads bytes directly to Cloudflare R2 / S3-compatible storage using
	 * AWS Signature Version 4 (zero external SDK dependencies).
	 */
	async uploadToSpace(
		objectKey: string,
		data: Uint8Array,
		contentType: string,
	): Promise<string> {
		if (!this.spaceConfigured()) {
			throw new Error(
				"Space storage is not configured (set SPACE_ENDPOINT, SPACE_BUCKET, SPACE_ACCESS_KEY_ID, SPACE_SECRET_ACCESS_KEY)",
			);
		}
		const effectiveType = contentType || "application/octet-stream";
		const cleanKey = path.posix.normalize(`/${objectKey}`).replace(/^\/+/, "");
		const targetUrl = `${this.cfg.spaceEndpoint}/${this.cfg.spaceBucket}/${encodeS3Path(cleanKey)}`;

		const headers = signAwsV4({
			method: "PUT",
			url: new URL(targetUrl),
			payload: data,
			contentType: effectiveType,
			accessKey: this.cfg.spaceAccessKeyId,
			secretKey: this.cfg.spaceSecretAccessKey,
			region: this.cfg.spaceRegion,
			service: "s3",
			now: new Date(),
		});

		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), this.cfg.httpTimeoutMs);
		try {
			const resp = await fetch(targetUrl, {
				method: "PUT",
				headers,
				body: Buffer.from(data),
				signal: controller.signal,
			});
			if (!resp.ok) {
				const errBody = (await resp.text()).slice(0, 2048).trim();
				throw new Error(`Space PUT returned HTTP ${resp.status}: ${errBody}`);
			}
		} finally {
			clearTimeout(timer);
		}

		if (this.cfg.spacePublicUrl) {
			return `${this.cfg.spacePublicUrl}/${cleanKey}`;
		}
		return `r2://${this.cfg.spaceBucket}/${cleanKey}`;
	}

	/** Returns built-in ADK artifact tools based on permission level ("read-only" or "read-write"). */
	tools(level: string): BaseTool[] {
		const normalized = level.trim().toLowerCase();
		if (!normalized || normalized === "none") {
			return [];
		}

		const listTool = new FunctionTool({
			name: "list_artifacts",
			description:
				"List artifacts saved in the current ADK session and check whether Cloudflare R2 Space bucket storage is configured.",
			parameters: z.object({}),
			execute: async (_args, toolContext?: ToolContext) => {
				const files = toolContext ? await toolContext.listArtifacts() : [];
				return {
					session_artifacts: files,
					space_configured: this.spaceConfigured(),
					space_bucket: this.cfg.spaceBucket || undefined,
				};
			},
		});

		const result: BaseTool[] = [listTool];
		if (normalized !== "read-write" && normalized !== "write" && normalized !== "*") {
			return result;
		}

		const saveTool = new FunctionTool({
			name: "save_artifact",
			description:
				"Save a file artifact (Markdown report, JSON, CSV, code) so the user can download it directly in the ADK Web UI, and optionally upload it to Cloudflare R2 Space bucket storage (save_to_space=true).",
			parameters: z.object({
				filename: z.string().describe("Filename for the artifact, e.g. report.md"),
				content: z.string().describe("Text content of the artifact"),
				mime_type: z.string().optional().describe("Optional MIME type override"),
				save_to_space: z
					.boolean()
					.optional()
					.describe("Upload to Cloudflare R2 Space bucket"),
				space_prefix: z
					.string()
					.optional()
					.describe("Optional path prefix inside the Space bucket"),
			}),
			execute: async (
				{ filename, content, mime_type, save_to_space, space_prefix },
				toolContext?: ToolContext,
			) => {
				const fname = path.basename(filename.trim());
				if (!fname || fname === "." || fname === "/") {
					throw new Error("valid filename is required");
				}
				const mime = mime_type?.trim() || guessMimeType(fname);
				const bytes = new TextEncoder().encode(content);
				const part: Part = {
					inlineData: {
						mimeType: mime,
						data: Buffer.from(bytes).toString("base64"),
					},
				};

				const appName = toolContext?.invocationContext?.appName ?? "default";
				const userId = toolContext?.userId ?? "default";
				const sessionId = toolContext?.sessionId ?? "default";

				const version = toolContext
					? await toolContext.saveArtifact(fname, part)
					: await this.saveArtifact({
							appName,
							userId,
							sessionId,
							filename: fname,
							artifact: part,
						});

				const res: Record<string, unknown> = {
					filename: fname,
					version,
					download_api: `/api/apps/${encodeURIComponent(appName)}/users/${encodeURIComponent(userId)}/sessions/${encodeURIComponent(sessionId)}/artifacts/${encodeURIComponent(fname)}`,
				};

				if (save_to_space) {
					if (!this.spaceConfigured()) {
						res.space_note =
							"Saved locally for direct download; Space bucket not configured yet (set SPACE_ENDPOINT, SPACE_BUCKET, SPACE_ACCESS_KEY_ID, SPACE_SECRET_ACCESS_KEY in .env).";
					} else {
						const prefix = (space_prefix ?? "").replace(/^\/+|\/+$/g, "");
						const key = prefix
							? `${prefix}/${fname}`
							: this.spaceKey(appName, sessionId, fname);
						res.space_url = await this.uploadToSpace(key, bytes, mime);
					}
				}
				return res;
			},
		});

		result.push(saveTool);
		return result;
	}

	private localArtifactPath(
		appName: string,
		userId: string,
		sessionId: string,
		fileName: string,
	): string {
		return path.join(
			this.cfg.artifactsDir,
			sanitizeSegment(appName),
			sanitizeSegment(userId),
			sanitizeSegment(sessionId),
			path.basename(fileName),
		);
	}

	private spaceKey(appName: string, sessionId: string, fileName: string): string {
		return path.posix.join(
			"artifacts",
			sanitizeSegment(appName),
			sanitizeSegment(sessionId),
			path.basename(fileName),
		);
	}
}

function sanitizeSegment(s: string): string {
	const trimmed = s.trim();
	if (!trimmed) return "default";
	return trimmed.replace(/[/\\]/g, "_").replace(/\.\./g, "_");
}

export function partBytes(p?: Part): { data: Uint8Array | null; mimeType: string } {
	if (!p) return { data: null, mimeType: "" };
	if (p.inlineData?.data) {
		return {
			data: Buffer.from(p.inlineData.data, "base64"),
			mimeType: p.inlineData.mimeType ?? "application/octet-stream",
		};
	}
	if (p.text) {
		return {
			data: new TextEncoder().encode(p.text),
			mimeType: "text/plain; charset=utf-8",
		};
	}
	return { data: null, mimeType: "" };
}

export function guessMimeType(fname: string): string {
	switch (path.extname(fname).toLowerCase()) {
		case ".md":
			return "text/markdown; charset=utf-8";
		case ".json":
			return "application/json";
		case ".csv":
			return "text/csv; charset=utf-8";
		case ".html":
			return "text/html; charset=utf-8";
		case ".yaml":
		case ".yml":
			return "application/yaml";
		default:
			return "text/plain; charset=utf-8";
	}
}

// --- Minimal AWS Signature Version 4 signer for Cloudflare R2 / S3 ---

export interface AwsV4SignInput {
	method: string;
	url: URL;
	payload: Uint8Array;
	contentType: string;
	accessKey: string;
	secretKey: string;
	region: string;
	service: string;
	now: Date;
}

export function signAwsV4(input: AwsV4SignInput): Record<string, string> {
	const iso = input.now.toISOString();
	const dateStamp = iso.slice(0, 10).replace(/-/g, "");
	const amzDate = `${dateStamp}T${iso.slice(11, 19).replace(/:/g, "")}Z`;
	const payloadHash = sha256Hex(input.payload);

	const headerMap: Record<string, string> = {
		"content-type": input.contentType,
		host: input.url.host,
		"x-amz-content-sha256": payloadHash,
		"x-amz-date": amzDate,
	};

	const signedHeaderKeys = Object.keys(headerMap).toSorted();
	const canonHeaders = signedHeaderKeys
		.map((k) => `${k}:${headerMap[k].trim()}\n`)
		.join("");
	const signedHeaders = signedHeaderKeys.join(";");

	const canonicalUri = input.url.pathname || "/";
	const canonicalQuery = input.url.search ? input.url.search.slice(1) : "";
	const canonicalReq = [
		input.method,
		canonicalUri,
		canonicalQuery,
		canonHeaders,
		signedHeaders,
		payloadHash,
	].join("\n");

	const credentialScope = `${dateStamp}/${input.region}/${input.service}/aws4_request`;
	const stringToSign = [
		"AWS4-HMAC-SHA256",
		amzDate,
		credentialScope,
		sha256Hex(new TextEncoder().encode(canonicalReq)),
	].join("\n");

	const kDate = hmacSha256(Buffer.from(`AWS4${input.secretKey}`, "utf8"), dateStamp);
	const kRegion = hmacSha256(kDate, input.region);
	const kService = hmacSha256(kRegion, input.service);
	const kSigning = hmacSha256(kService, "aws4_request");
	const signature = hmacSha256(kSigning, stringToSign).toString("hex");

	return {
		"Content-Type": input.contentType,
		"x-amz-date": amzDate,
		"x-amz-content-sha256": payloadHash,
		Authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
	};
}

function encodeS3Path(p: string): string {
	return p
		.split("/")
		.map((seg) => encodeURIComponent(seg))
		.join("/");
}

function sha256Hex(data: Uint8Array): string {
	return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer, data: string): Buffer {
	return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}
