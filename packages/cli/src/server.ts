import { createReadStream } from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import { lstat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import chokidar from "chokidar";
import express from "express";
import { ZodError } from "zod";
import {
  applyOperations,
  assertProjectIdentity,
  loadProject,
  loadVariableOverrides,
  preflightOperations,
  ProjectValidationError,
  projectFileExists,
  resolveInside,
  RevisionConflictError,
  type ProjectSnapshot,
} from "@hyperslides/core/node";
import {
  checkProject,
  ProjectIdentityError,
  ProjectResolutionError,
  resolveProject,
  SchemaMigrationRequiredError,
  slideOperationCapabilities,
  slidePatchRequestSchema,
  SlideOperationsError,
  type CheckReport,
  type ResolvedDeckManifest,
  type ResolvedProjectSnapshot,
  type ResolvedSlideDocument,
  type SlideDocumentV2,
} from "@hyperslides/core";
import { CheckedExportError, runCheckedExport } from "./export-flow.js";

export interface PreviewServer {
  url: string;
  server: Server;
  close(): Promise<void>;
}

export interface PreviewServerOptions {
  variablesFile?: string;
}

const preflightRequestSchema = slidePatchRequestSchema;

type BindingPath = string;

type PublicManifest = Pick<
  ResolvedDeckManifest,
  "id" | "title" | "layout" | "theme"
>;

function isVariableBinding(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).length === 1 &&
    typeof (value as { variable?: unknown }).variable === "string"
  );
}

function appendPath(base: string, key: string | number): string {
  if (typeof key === "number") return `${base}[${key}]`;
  return base ? `${base}.${key}` : key;
}

export function bindingPathsForSlide(slide: SlideDocumentV2): BindingPath[] {
  const paths: string[] = [];
  const visit = (value: unknown, path: string) => {
    if (isVariableBinding(value)) {
      paths.push(path);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, appendPath(path, index)));
      return;
    }
    if (typeof value !== "object" || value === null) return;
    for (const key of Object.keys(value).sort())
      visit((value as Record<string, unknown>)[key], appendPath(path, key));
  };
  visit(slide, "");
  return paths.filter(Boolean);
}

function errorEnvelope(
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
) {
  return { error: { code, message, ...extra } };
}

export function patchReloadConflict(
  savedRevision: string,
  actualRevision: string,
): { status: 409; body: ReturnType<typeof errorEnvelope> } | undefined {
  if (savedRevision === actualRevision) return undefined;
  return {
    status: 409,
    body: errorEnvelope(
      "revision.reload-required",
      "Project changed while saving. Reload before applying inverses.",
      { savedRevision, actualRevision },
    ),
  };
}

function notFound(message: string): Error & { code: "ENOENT" } {
  return Object.assign(new Error(message), { code: "ENOENT" as const });
}

function escapes(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel.startsWith(".." + sep) || rel === ".." || isAbsolute(rel);
}

async function projectAssetFile(projectRoot: string, requestPath: string) {
  const relativePath = decodeURIComponent(requestPath).replace(/^\/+/, "");
  if (!relativePath.startsWith("assets/")) throw notFound("Asset not found");

  const assetRoot = resolveInside(projectRoot, "assets");
  const asset = resolveInside(projectRoot, relativePath);
  if (escapes(assetRoot, asset)) throw notFound("Asset not found");

  const rootInfo = await lstat(assetRoot).catch(() => undefined);
  if (!rootInfo?.isDirectory() || rootInfo.isSymbolicLink())
    throw notFound("Asset not found");

  const parts = relative(assetRoot, asset).split(/[\\/]/).filter(Boolean);
  if (!parts.length) throw notFound("Asset not found");

  let current = assetRoot;
  for (const [index, part] of parts.entries()) {
    current = resolve(current, part);
    const info = await lstat(current);
    if (info.isSymbolicLink()) throw notFound("Asset not found");
    if (index < parts.length - 1) {
      if (!info.isDirectory()) throw notFound("Asset not found");
      continue;
    }
    if (!info.isFile()) throw notFound("Asset not found");
    return { path: current, size: info.size };
  }

  throw notFound("Asset not found");
}

function streamAssetFile(
  asset: Awaited<ReturnType<typeof projectAssetFile>>,
  res: express.Response,
  next: express.NextFunction,
) {
  res.type(asset.path);
  res.setHeader("Content-Length", String(asset.size));
  const stream = createReadStream(asset.path);
  stream.on("error", (error) => {
    if (res.headersSent) res.destroy(error);
    else next(error);
  });
  stream.pipe(res);
}

function isUnknownSlide(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith("Unknown slide:");
}

function httpStatusAndEnvelope(error: unknown): {
  status: number;
  body: ReturnType<typeof errorEnvelope>;
} {
  if (error instanceof RevisionConflictError)
    return {
      status: 409,
      body: errorEnvelope("revision.conflict", error.message, {
        actualRevision: error.actual,
      }),
    };
  if (error instanceof SlideOperationsError) {
    const first = error.issues[0];
    return {
      status: first?.code === "binding.read-only" ? 409 : 400,
      body: errorEnvelope(first?.code ?? "operation.invalid", error.message, {
        issues: error.issues,
      }),
    };
  }
  if (error instanceof SchemaMigrationRequiredError)
    return {
      status: 409,
      body: errorEnvelope(error.code, error.message, { hint: error.hint }),
    };
  if (error instanceof CheckedExportError)
    return {
      status: 422,
      body: errorEnvelope(error.code, error.message, {
        diagnostics: error.report.diagnostics,
      }),
    };
  if (error instanceof ProjectResolutionError)
    return {
      status: 400,
      body: errorEnvelope(error.code, error.message, {
        context: error.context,
      }),
    };
  if (error instanceof ProjectValidationError)
    return {
      status: 400,
      body: errorEnvelope("project.validation", error.message, {
        source: error.source,
        issues: error.issues,
      }),
    };
  if (error instanceof ProjectIdentityError)
    return {
      status: 422,
      body: errorEnvelope("project.identity-invalid", error.message, {
        issues: error.issues,
      }),
    };
  if (error instanceof ZodError)
    return {
      status: 400,
      body: errorEnvelope("request.validation", "Invalid request body", {
        issues: error.issues,
      }),
    };
  if (isUnknownSlide(error))
    return {
      status: 404,
      body: errorEnvelope("slide.not-found", "Slide not found"),
    };
  const maybeNode = error as { code?: unknown };
  const message = error instanceof Error ? error.message : String(error);
  if (maybeNode.code === "ENOENT")
    return { status: 404, body: errorEnvelope("asset.not-found", message) };
  return { status: 400, body: errorEnvelope("request.failed", message) };
}

async function loadResolvedProject(
  projectRoot: string,
  options: PreviewServerOptions,
): Promise<{ project: ProjectSnapshot; resolved: ResolvedProjectSnapshot }> {
  const project = await loadProject(projectRoot);
  assertProjectIdentity(project);
  const overrides = options.variablesFile
    ? await loadVariableOverrides(
        resolve(options.variablesFile),
        project.manifest.variables,
      )
    : undefined;
  return {
    project,
    resolved: resolveProject(project, overrides, {
      ...(options.variablesFile
        ? { requestedFeature: "variables-file" as const }
        : {}),
    }),
  };
}

function publicManifest(
  manifest: ResolvedProjectSnapshot["manifest"],
): PublicManifest {
  return {
    id: manifest.id,
    title: manifest.title,
    layout: structuredClone(manifest.layout),
    theme: structuredClone(manifest.theme),
  };
}

function slideDto(
  project: ProjectSnapshot,
  resolved: ResolvedProjectSnapshot,
  id: string,
) {
  const entryIndex = project.slideEntries.findIndex(
    (item) => item.referenceId === id,
  );
  const entry = entryIndex >= 0 ? project.slideEntries[entryIndex] : undefined;
  const slide = resolved.slides[entryIndex];
  const sourceVersion = entry
    ? project.sourceVersions.slides[entry.referenceId]
    : undefined;
  if (!entry || !slide || !sourceVersion) return undefined;
  return {
    slide: structuredClone(slide) as ResolvedSlideDocument,
    revision: entry.revision,
    sourceRevision: entry.revision,
    sourceVersion,
    resolutionRevision: resolved.resolutionRevision,
    bindingPaths: bindingPathsForSlide(entry.slide),
  };
}

async function assetExists(projectRoot: string, path: string) {
  return projectFileExists(projectRoot, path);
}

function agentContext(
  manifest: PublicManifest,
  slide: ResolvedSlideDocument,
  projectRevision: string,
  slideRevision: string,
  sourceVersion: 1 | 2,
  resolutionRevision: string,
  bindingPaths: string[],
  diagnostics: CheckReport,
  selectedElementId: string | null,
) {
  const selectedElement = selectedElementId
    ? (slide.elements.find((item) => item.id === selectedElementId) ?? null)
    : null;
  const items = diagnostics.diagnostics.filter(
    (item) => item.slideId === slide.id,
  );
  return {
    kind: "hyperslides.agent-context" as const,
    schemaVersion: 1,
    project: {
      id: manifest.id,
      title: manifest.title,
      projectRevision,
    },
    selection: {
      slideId: slide.id,
      elementId: selectedElement?.id ?? null,
    },
    source: {
      slideRevision,
      sourceVersion,
      resolutionRevision,
      bindingPaths,
      slide,
      element: selectedElement ? structuredClone(selectedElement) : null,
    },
    design: {
      layout: manifest.layout,
      theme: manifest.theme,
    },
    capabilities: {
      apiVersion: "v1" as const,
      patch: {
        method: "PATCH" as const,
        path: `/api/v1/slides/${encodeURIComponent(slide.id)}`,
        expectedRevision: slideRevision,
      },
      preflight: {
        method: "POST" as const,
        path: `/api/v1/slides/${encodeURIComponent(slide.id)}/preflight`,
      },
      migrate: { command: "hyperslides migrate <directory>" as const },
      operations: slideOperationCapabilities,
    },
    diagnostics: {
      items: structuredClone(items),
      errors: items.filter((item) => item.severity === "error").length,
      warnings: items.filter((item) => item.severity === "warning").length,
    },
    assetPolicy: {
      contentsIncluded: false,
      referencesAreProjectRelativePaths: true,
    },
  };
}

export async function startPreviewServer(
  root: string,
  host: string,
  port: number,
  options: PreviewServerOptions = {},
): Promise<PreviewServer> {
  const projectRoot = resolve(root);
  assertProjectIdentity(await loadProject(projectRoot));
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/v1/project", async (_req, res, next) => {
    try {
      const { project, resolved } = await loadResolvedProject(
        projectRoot,
        options,
      );
      res.setHeader("ETag", `\"${project.revision}\"`);
      res.json({
        manifest: publicManifest(resolved.manifest),
        slides: project.slideEntries.map((entry, index) => ({
          id: entry.referenceId,
          name: resolved.slides[index]!.name,
          source: entry.source,
          revision: entry.revision,
          sourceRevision: entry.revision,
          sourceVersion: project.sourceVersions.slides[entry.referenceId],
        })),
        revision: project.revision,
        sourceRevision: resolved.sourceRevision,
        resolutionRevision: resolved.resolutionRevision,
        sourceVersions: project.sourceVersions,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/v1/slides/:id", async (req, res, next) => {
    try {
      const { project, resolved } = await loadResolvedProject(
        projectRoot,
        options,
      );
      const dto = slideDto(project, resolved, req.params.id);
      if (!dto)
        return res
          .status(404)
          .json(errorEnvelope("slide.not-found", "Slide not found"));
      res.json(dto);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/v1/slides/:id/preflight", async (req, res, next) => {
    try {
      const body = preflightRequestSchema.parse(req.body);
      const result = await preflightOperations(
        projectRoot,
        req.params.id,
        body.operations,
        body.expectedRevision,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/v1/slides/:id", async (req, res, next) => {
    try {
      const body = slidePatchRequestSchema.parse(req.body);
      const result = await applyOperations(
        projectRoot,
        req.params.id,
        body.operations,
        body.expectedRevision,
      );
      const { project, resolved } = await loadResolvedProject(
        projectRoot,
        options,
      );
      const dto = slideDto(project, resolved, req.params.id);
      if (!dto)
        return res
          .status(404)
          .json(errorEnvelope("slide.not-found", "Slide not found"));
      const reloadConflict = patchReloadConflict(
        result.revision,
        dto.sourceRevision,
      );
      if (reloadConflict)
        return res.status(reloadConflict.status).json(reloadConflict.body);
      res.json({
        slide: dto.slide,
        resolvedSlide: dto.slide,
        revision: dto.sourceRevision,
        sourceRevision: dto.sourceRevision,
        sourceVersion: dto.sourceVersion,
        resolutionRevision: dto.resolutionRevision,
        bindingPaths: dto.bindingPaths,
        inverseOperations: result.inverseOperations,
        noOp: result.noOp,
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/v1/check", async (_req, res, next) => {
    try {
      const { project, resolved } = await loadResolvedProject(
        projectRoot,
        options,
      );
      res.json(
        await checkProject(resolved, {
          assetExists: (path) => assetExists(project.root, path),
        }),
      );
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/v1/export", async (_req, res, next) => {
    try {
      const { project, resolved } = await loadResolvedProject(
        projectRoot,
        options,
      );
      const safe = project.manifest.id.replace(/[^a-zA-Z0-9_-]/g, "-");
      const result = await runCheckedExport(
        resolved,
        resolveInside(projectRoot, `renders/${safe}.html`),
        {
          assetExists: (path) => assetExists(project.root, path),
        },
      );
      res.json({ ...result.export, diagnostics: result.report.diagnostics });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/v1/agent-context/:id", async (req, res, next) => {
    try {
      const { project, resolved } = await loadResolvedProject(
        projectRoot,
        options,
      );
      const dto = slideDto(project, resolved, req.params.id);
      if (!dto)
        return res
          .status(404)
          .json(errorEnvelope("slide.not-found", "Slide not found"));
      const report = await checkProject(resolved, {
        assetExists: (path) => assetExists(project.root, path),
      });
      res.json(
        agentContext(
          publicManifest(resolved.manifest),
          dto.slide,
          resolved.sourceRevision,
          dto.sourceRevision,
          dto.sourceVersion,
          dto.resolutionRevision,
          dto.bindingPaths,
          report,
          typeof req.query.elementId === "string" ? req.query.elementId : null,
        ),
      );
    } catch (error) {
      next(error);
    }
  });

  app.use("/api/v1/assets", async (req, res, next) => {
    try {
      const asset = await projectAssetFile(projectRoot, req.path);
      streamAssetFile(asset, res, next);
    } catch (error) {
      next(error);
    }
  });

  const streams = new Set<express.Response>();
  app.get("/api/v1/events", (_req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.flushHeaders();
    streams.add(res);
    res.on("close", () => streams.delete(res));
  });
  const watcher = chokidar.watch(
    [
      resolve(projectRoot, "hyperslides.json"),
      resolve(projectRoot, "slides"),
      resolve(projectRoot, "assets"),
    ],
    { ignoreInitial: true },
  );
  watcher.on("all", (event, path) => {
    const payload = `event: source-change\ndata: ${JSON.stringify({ event, path })}\n\n`;
    for (const stream of streams) stream.write(payload);
  });

  const studioDist = fileURLToPath(new URL("./studio", import.meta.url));
  app.use(express.static(studioDist));
  app.use((req, res, next) => {
    if (req.path.startsWith("/api/")) return next();
    res.sendFile(resolve(studioDist, "index.html"));
  });
  app.use(
    (
      error: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const mapped = httpStatusAndEnvelope(error);
      res.status(mapped.status).json(mapped.body);
    },
  );

  const server = createHttpServer(app);
  await new Promise<void>((done, reject) => {
    server.once("error", reject);
    server.listen(port, host, done);
  });
  const address = server.address();
  const actualPort =
    typeof address === "object" && address ? address.port : port;
  return {
    url: `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${actualPort}`,
    server,
    async close() {
      for (const stream of streams) stream.end();
      await watcher.close();
      await new Promise<void>((done, reject) =>
        server.close((error) => (error ? reject(error) : done())),
      );
    },
  };
}
