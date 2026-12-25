import { z } from "zod";

// Kontrakt snapshotu offline v1 — kształty przeniesione ze schematów serwera
// OSA Proof (missionStepOut / missionNodeOut / workflowOut).
export const stepSchema = z.object({
  id: z.string(), at: z.string(),
  kind: z.enum(["intent", "thinking", "tool", "command", "seal", "verify", "anchor", "plugin", "notification", "task", "mascot"]),
  agent: z.string(), tool: z.string(), title: z.string(),
  input: z.string(), output: z.string(), hash: z.string(),
  status: z.enum(["PASS", "FAIL", "BLOCKED", "UNKNOWN"]),
  receiptId: z.number().nullable(), durationMs: z.number().nullable(),
});
export const nodeSchema = z.object({
  id: z.string(),
  kind: z.enum(["task", "evidence", "receipt", "anchor", "verify"]),
  label: z.string(), sub: z.string(), hash: z.string(),
  status: z.string(), receiptId: z.number().nullable(), at: z.string(), detail: z.string(),
});
export const workflowSchema = z.object({
  id: z.string(), name: z.string(), status: z.string(), detail: z.string(),
  gate: z.string(), dependsOn: z.array(z.string()),
  steps: z.array(z.object({ label: z.string(), status: z.string() })),
  lastAt: z.string().nullable(),
});
export const replayDataSchema = z.object({
  generatedAt: z.string(), steps: z.array(stepSchema), totalSteps: z.number(),
  commands: z.number(), toolCalls: z.number(), pass: z.number(), fail: z.number(), blocked: z.number(),
  chain: z.object({
    count: z.number(), integrity: z.boolean(), brokenAt: z.number().nullable(),
    headHash: z.string(), merkleRoot: z.string(),
  }),
  nodes: z.array(nodeSchema),
  edges: z.array(z.object({ from: z.string(), to: z.string(), label: z.string() })),
  workflows: z.array(workflowSchema),
});
export const verificationSchema = z.object({
  receiptId: z.number().nullable(), status: z.string(), at: z.string(), detail: z.string(),
});
export const snapshotSchema = z.object({
  format: z.literal("osa-mission-replay-snapshot/v1"),
  exportedAt: z.string(), source: z.string(),
  scrub: z.object({ applied: z.boolean(), rules: z.array(z.string()) }),
  verificationNote: z.string().optional(),
  verifications: z.array(verificationSchema).default([]),
  data: replayDataSchema,
});
export type ReplayData = z.infer<typeof replayDataSchema>;
export type Verification = z.infer<typeof verificationSchema>;
export type Snapshot = z.infer<typeof snapshotSchema>;

export function parseSnapshot(json: unknown): Snapshot {
  const r = snapshotSchema.safeParse(json);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new Error(
      `Snapshot odrzucony: oczekiwany format osa-mission-replay-snapshot/v1` +
        (first ? ` (${first.path.join(".")}: ${first.message})` : ""),
    );
  }
  return r.data;
}
