// Wspólny dostęp do tabeli settings (v49: konsolidacja 8 kopii
// getSetting / 7 kopii setSetting z modułów server/src).
// Dwa warianty odczytu zachowane wprost: null (brak klucza) vs ""
// (brak klucza jako pusty string) — wywołujący nie zmieniają semantyki.
import { eq } from "drizzle-orm";
import type { Ctx } from "@hatch/space-sdk";
import * as schema from "./schema";

export async function getSettingOrNull(ctx: Ctx, key: string): Promise<string | null> {
  const rows = await ctx.db<typeof schema>().select().from(schema.settings)
    .where(eq(schema.settings.key, key));
  return rows[0]?.value ?? null;
}

export async function getSettingOrEmpty(ctx: Ctx, key: string): Promise<string> {
  return (await getSettingOrNull(ctx, key)) ?? "";
}

export async function setSetting(ctx: Ctx, key: string, value: string): Promise<void> {
  await ctx.db<typeof schema>().insert(schema.settings).values({ key, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}
