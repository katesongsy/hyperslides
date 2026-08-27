import type {
  CheckReport,
  DeckManifest,
  SlideDocument,
  SlideOperation,
} from "@hyperslides/core";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const body = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(body.error?.message ?? "Request failed"), {
      status: response.status,
      body,
    });
  return body as T;
}

export interface ProjectResponse {
  manifest: DeckManifest;
  slides: Array<{ id: string; name: string; revision: string }>;
  revision: string;
}

export const api = {
  project: () => request<ProjectResponse>("/api/v1/project"),
  slide: (id: string) =>
    request<{ slide: SlideDocument; revision: string }>(
      `/api/v1/slides/${encodeURIComponent(id)}`,
    ),
  patch: (id: string, expectedRevision: string, operations: SlideOperation[]) =>
    request<{ slide: SlideDocument; revision: string }>(
      `/api/v1/slides/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ expectedRevision, operations }),
      },
    ),
  check: () => request<CheckReport>("/api/v1/check", { method: "POST" }),
  export: () =>
    request<{ outputFile: string; slideCount: number }>("/api/v1/export", {
      method: "POST",
    }),
};
