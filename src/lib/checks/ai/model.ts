/** What the AI check needs from any model provider. Owned by A2. */
import type { CheckInput } from "../../core/types";

/** One call to one model. A provider is one file that implements this. Returns raw JSON text. */
export type AskModel = (request: { model: string; system: string; ad: string; image?: CheckInput["image"]; schema: object; timeoutMs: number }) => Promise<string>;

/** Thrown when another model may still work: busy, down, retired or too slow. */
export class ModelUnavailable extends Error {}
