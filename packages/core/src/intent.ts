import { z } from "zod";
import { idSchema } from "./schema-shared.js";

export const intentStatusV1Schema = z.enum([
  "planned",
  "drafting",
  "review",
  "ready",
  "blocked",
]);

export const deckIntentV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    deckId: idSchema,
    brief: z
      .object({
        audience: z.string().nullable(),
        objective: z.string().nullable(),
        tone: z.string().nullable(),
      })
      .strict(),
    progress: z
      .object({
        status: intentStatusV1Schema,
        percent: z.number().finite().min(0).max(100),
        notes: z.string().nullable(),
      })
      .strict(),
    slides: z.array(
      z
        .object({
          id: idSchema,
          status: intentStatusV1Schema,
          notes: z.string().nullable(),
        })
        .strict(),
    ),
  })
  .strict();

export type DeckIntentV1 = z.infer<typeof deckIntentV1Schema>;
