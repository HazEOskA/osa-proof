// Generuje standalone shared/agent-dna.ts z kanonicznego kontraktu
// packages/agent-registry (repo osa-proof). Jedno źródło prawdy DNA.
import { readFileSync, writeFileSync } from "node:fs";
const src = process.env.OSA_AGENT_REGISTRY_DNA ?? `${process.env.HOME}/workspace/work/osa-proof/packages/agent-registry/src/agent-dna.ts`;
const body = readFileSync(src, "utf8");
writeFileSync(new URL("../shared/agent-dna.ts", import.meta.url), `// GENERATED from packages/agent-registry/src/agent-dna.ts — nie edytuj ręcznie.\n${body}`);
console.log("agent-dna generated from", src);
