/** Deterministic PoC receipt producer.
 *  Runs a check function, hashes target before/after, seals osa.poc_receipt.v1.
 *  exit_code outside {0,1} is recorded but will fail verifyRequiredReceipts with POC_RECEIPT_EXECUTION_ERROR.
 */
import { createHash } from "node:crypto";
import { digest } from "./canonical";

export interface PocReceiptV1 {
  schema: "osa.poc_receipt.v1";
  mission_id: string;
  organization_id: string;
  project_id: string;
  mode: string;
  exit_code: number;
  target_sha256_before: string;
  target_sha256_after: string;
  hashes_match: boolean;
  required_for_confirmed?: boolean;
  receipt_sha256: string;
}

export interface PocRunInput {
  mission_id: string;
  organization_id: string;
  project_id: string;
  mode: string;
  targetBytes: Buffer | Uint8Array | string;
  run: () => number | Promise<number>;
  required_for_confirmed?: boolean;
}

function sha256(data: Buffer | Uint8Array | string): string {
  const buf = typeof data === "string" ? Buffer.from(data) : Buffer.from(data);
  return createHash("sha256").update(buf).digest("hex");
}

export async function producePocReceipt(input: PocRunInput): Promise<PocReceiptV1> {
  const before = sha256(input.targetBytes);
  let exit_code: number;
  try {
    exit_code = await input.run();
  } catch {
    exit_code = 137; // treat thrown as execution error
  }
  const after = sha256(input.targetBytes);
  const body = {
    schema: "osa.poc_receipt.v1" as const,
    mission_id: input.mission_id,
    organization_id: input.organization_id,
    project_id: input.project_id,
    mode: input.mode,
    exit_code,
    target_sha256_before: before,
    target_sha256_after: after,
    hashes_match: before === after,
    required_for_confirmed: input.required_for_confirmed ?? false,
  };
  const receipt_sha256 = digest(body);
  return { ...body, receipt_sha256 };
}
