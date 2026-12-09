/** Shared-context detector. Exact after minimal normalization.
 *  strip + collapse whitespace only. No fuzzy matching.
 */
import { sha256Hex } from "./canonical";

export interface ContextDetection {
  hunter_hash: string;
  verifier_hash: string;
  same_model: boolean;
  same_context_hash: boolean;
  independent: boolean;
  recommendation: "OK" | "UNKNOWN_SHARED_CONTEXT";
}

function normalize(s: string): string {
  return s.trim().replace(/\s+/g, " ");
}

export function hashContext(prompt: string, modelId: string, extra = ""): string {
  const payload = `${modelId}|${normalize(prompt)}|${normalize(extra)}`;
  return sha256Hex(payload);
}

export function detectSharedContext(
  hunterPrompt: string,
  hunterModel: string,
  verifierPrompt: string,
  verifierModel: string,
  hunterExtra = "",
  verifierExtra = "",
): ContextDetection {
  const h = hashContext(hunterPrompt, hunterModel, hunterExtra);
  const v = hashContext(verifierPrompt, verifierModel, verifierExtra);
  const sameModel = hunterModel === verifierModel;
  const sameHash = h === v;
  const independent = !(sameModel && sameHash);
  return {
    hunter_hash: h,
    verifier_hash: v,
    same_model: sameModel,
    same_context_hash: sameHash,
    independent,
    recommendation: independent ? "OK" : "UNKNOWN_SHARED_CONTEXT",
  };
}
