import { createServer as createHttpServer, type Server } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import chokidar from "chokidar";
import express from "express";
import {
  applyOperations,
  assertProjectIdentity,
  loadProject,
  projectFileExists,
  resolveExistingInside,
  resolveInside,
  RevisionConflictError,
} from "@hyperslides/core/node";
import { checkProject, slidePatchRequestSchema } from "@hyperslides/core";
import { exportProject } from "@hyperslides/pptx";

export interface PreviewServer {
  url: string;
  server: Server;
  close(): Promise<void>;
}

export async function startPreviewServer(
  root: string,
  host: string,
  port: number,
): Promise<PreviewServer> {
  const projectRoot = resolve(root);
  assertProjectIdentity(await loadProject(projectRoot));
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/v1/project", async (_req, res, next) => {
    try {
      const project = await loadProject(projectRoot);
      assertProjectIdentity(project);
      res.setHeader("ETag", `\"${project.revision}\"`);
      res.json({
        manifest: project.manifest,
        slides: project.slideEntries.map((entry) => ({
          id: entry.referenceId,
          name: entry.slide.name,
          revision: entry.revision,
        })),
        revision: project.revision,
      });
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/v1/slides/:id", async (req, res, next) => {
    try {
      const project = await loadProject(projectRoot);
      assertProjectIdentity(project);
      const entry = project.slideEntries.find(
        (item) => item.referenceId === req.params.id,
      );
      if (!entry)
        return res.status(404).json({
          error: { code: "slide.not-found", message: "Slide not found" },
        });
      res.json({ slide: entry.slide, revision: entry.revision });
    } catch (error) {
      next(error);
    }
  });
  app.patch("/api/v1/slides/:id", async (req, res, next) => {
    try {
      const body = slidePatchRequestSchema.parse(req.body);
      res.json(
        await applyOperations(
          projectRoot,
          req.params.id,
          body.operations,
          body.expectedRevision,
        ),
      );
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/v1/check", async (_req, res, next) => {
    try {
      const project = await loadProject(projectRoot);
      res.json(
        await checkProject(project, {
          assetExists: (path) => projectFileExists(projectRoot, path),
        }),
      );
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/v1/export", async (_req, res, next) => {
    try {
      const project = await loadProject(projectRoot);
      const report = await checkProject(project, {
        assetExists: (path) => projectFileExists(projectRoot, path),
      });
      if (report.errors) return res.status(422).json(report);
      const safe = project.manifest.id.replace(/[^a-zA-Z0-9_-]/g, "-");
      res.json(
        await exportProject(
          project,
          resolveInside(projectRoot, `renders/${safe}.pptx`),
        ),
      );
    } catch (error) {
      next(error);
    }
  });
  app.use("/api/v1/assets", async (req, res, next) => {
    try {
      const relative = `assets/${decodeURIComponent(req.path).replace(/^\/+/, "")}`;
      const asset = await resolveExistingInside(projectRoot, relative);
      res.sendFile(asset, (error) => (error ? next(error) : undefined));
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
      if (error instanceof RevisionConflictError)
        return res.status(409).json({
          error: {
            code: "revision.conflict",
            message: error.message,
            actualRevision: error.actual,
          },
        });
      const message = error instanceof Error ? error.message : String(error);
      res.status(400).json({ error: { code: "request.failed", message } });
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
