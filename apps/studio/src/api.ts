import type {
  CheckReport,
  ResolvedDeckManifest,
  ResolvedSlideDocument,
  SlideOperation,
  SlideOperationsPreflight,
  slideOperationCapabilities,
} from "@hyperslides/core";
import type { AgentContextV1 } from "./agentContext.js";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const body = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(body.error?.message ?? "Request failed"), {
      status: response.status,
      code: body.error?.code,
      body,
    });
  return body as T;
}

export interface ProjectSlideSummary {
  id: string;
  name: string;
  source: string;
  revision: string;
  sourceRevision: string;
  sourceVersion: 1 | 2;
}

export type PublicProjectManifest = Pick<
  ResolvedDeckManifest,
  "id" | "title" | "layout" | "theme"
>;

export interface ProjectResponse {
  manifest: PublicProjectManifest;
  slides: ProjectSlideSummary[];
  revision: string;
  sourceRevision: string;
  resolutionRevision: string;
  sourceVersions: {
    manifest: 1 | 2;
    slides: Record<string, 1 | 2>;
  };
}

export interface SlideResponse {
  slide: ResolvedSlideDocument;
  revision: string;
  sourceRevision: string;
  sourceVersion: 1 | 2;
  resolutionRevision: string;
  bindingPaths: string[];
}

export interface PatchSlideResponse extends SlideResponse {
  resolvedSlide: ResolvedSlideDocument;
  inverseOperations: SlideOperation[];
  noOp: boolean;
}

export interface SlideOperationsPreflightResponse extends SlideOperationsPreflight {
  revision: string;
  capabilities: typeof slideOperationCapabilities;
}

export const api = {
  project: () => request<ProjectResponse>("/api/v1/project"),
  slide: (id: string) =>
    request<SlideResponse>(`/api/v1/slides/${encodeURIComponent(id)}`),
  patch: (id: string, expectedRevision: string, operations: SlideOperation[]) =>
    request<PatchSlideResponse>(`/api/v1/slides/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ expectedRevision, operations }),
    }),
  preflight: (
    id: string,
    expectedRevision: string,
    operations: SlideOperation[],
  ) =>
    request<SlideOperationsPreflightResponse>(
      `/api/v1/slides/${encodeURIComponent(id)}/preflight`,
      {
        method: "POST",
        body: JSON.stringify({ expectedRevision, operations }),
      },
    ),
  check: () => request<CheckReport>("/api/v1/check", { method: "POST" }),
  export: () =>
    request<{ outputFile: string; slideCount: number }>("/api/v1/export", {
      method: "POST",
    }),
  agentContext: (id: string, elementId: string | null) => {
    const params = new URLSearchParams();
    if (elementId) params.set("elementId", elementId);
    const query = params.toString();
    return request<AgentContextV1>(
      `/api/v1/agent-context/${encodeURIComponent(id)}${query ? `?${query}` : ""}`,
    );
  },
};
