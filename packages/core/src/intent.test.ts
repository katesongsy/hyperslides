import { describe, expect, it } from "vitest";
import { deckIntentV1Schema } from "./intent.js";

const validIntent = {
  schemaVersion: 1 as const,
  deckId: "starter-deck",
  brief: {
    audience: null,
    objective: "Explain HyperSlides",
    tone: null,
  },
  progress: { status: "drafting", percent: 25, notes: null },
  slides: [
    { id: "title", status: "ready", notes: "Opening slide" },
    { id: "principles", status: "review", notes: null },
  ],
};

describe("deck intent v1 schema", () => {
  it("accepts strict workflow-only intent documents", () => {
    expect(deckIntentV1Schema.parse(validIntent)).toEqual(validIntent);
  });

  it("rejects malformed versions, unknown fields, bad ids, and invalid progress", () => {
    expect(() =>
      deckIntentV1Schema.parse({ ...validIntent, schemaVersion: 2 }),
    ).toThrow();
    expect(() =>
      deckIntentV1Schema.parse({ ...validIntent, canonical: true }),
    ).toThrow();
    expect(() =>
      deckIntentV1Schema.parse({ ...validIntent, deckId: "bad id" }),
    ).toThrow();
    expect(() =>
      deckIntentV1Schema.parse({
        ...validIntent,
        progress: { ...validIntent.progress, percent: 101 },
      }),
    ).toThrow();
  });
});
