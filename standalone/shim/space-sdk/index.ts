// OSA standalone shim for @hatch/space-sdk (server surface).
// Replicates only the API the OSA Proof code uses, so the exported
// client/server sources build and run outside the Muse runtime
// without UI changes. No Muse runtime code is included.
import { z } from "zod";

export { z };

export interface PrivilegedContract<Req = unknown, Res = unknown> {
  __osaPrivilegedName?: string;
  request: z.ZodType<Req>;
  response: z.ZodType<Res>;
  timeoutMs?: number;
}

export interface Ctx {
  db<T = unknown>(): any;
  viewer?: { isOwner?: boolean; id?: string } | null;
  invalidateQueries(): void;
  executePrivileged<Req, Res>(
    contract: PrivilegedContract<Req, Res>,
    args: Req,
  ): Promise<Res>;
  inference: {
    complete(
      prompt: string,
      opts?: {
        system?: string;
        timeout_secs?: number;
        schema?: z.ZodType<any>;
      },
    ): Promise<any>;
  };
  tool: {
    generate_media(
      prompt: string,
      opts?: { orientation?: string },
    ): Promise<{ blobKey: string }>;
  };
  blobs: {
    put(
      key: string,
      bytes: Uint8Array,
      opts?: { contentType?: string },
    ): Promise<void>;
    getUrl(key: string): Promise<string>;
    delete(key: string): Promise<void>;
  };
}

export interface ActionDef<Req = any, Res = any> {
  description?: string;
  request: z.ZodType<Req>;
  response: z.ZodType<Res>;
  privileged?: PrivilegedContract<any, any>[];
  handler(ctx: Ctx, args: Req): Promise<Res> | Res;
}

export type ActionsModule = Record<string, ActionDef<any, any>>;

export function defineAction<Req, Res>(def: ActionDef<Req, Res>): ActionDef<Req, Res> {
  return def;
}

export function definePrivilegedContracts<
  T extends Record<string, PrivilegedContract<any, any>>,
>(contracts: T): T {
  for (const [name, contract] of Object.entries(contracts)) {
    (contract as PrivilegedContract).__osaPrivilegedName = name;
  }
  return contracts;
}

export function definePrivilegedHandlers<
  T extends Record<string, PrivilegedContract<any, any>>,
>(
  _contracts: T,
  handlers: { [K in keyof T]: (args: any) => Promise<any> },
): { [K in keyof T]: (args: any) => Promise<any> } {
  return handlers;
}
