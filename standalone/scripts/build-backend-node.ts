// Bundle the Node/Termux backend into one .mjs (S22 has no Bun).
// bun:sqlite imports (drizzle driver) resolve to the node:sqlite shim.
//   bun scripts/build-backend-node.ts [outfile]
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));

const outfile = process.argv[2] ?? resolve(HERE, "../dist-backend-node.mjs");
const shim = resolve(HERE, "../server/node-sqlite-shim.ts");

const result = await Bun.build({
  entrypoints: [resolve(HERE, "../server/index-node.ts")],
  target: "node",
  format: "esm",
  outdir: dirname(outfile),
  naming: outfile.split("/").pop(),
  plugins: [
    {
      name: "bun-sqlite-to-node-shim",
      setup(build) {
        build.onResolve({ filter: /^bun:sqlite$/ }, () => ({ path: shim }));
        // drizzle-orm/bun-sqlite driver imports bun:sqlite directly;
        // Bun keeps bun: builtins external, so rewrite that one import.
        build.onLoad({ filter: /drizzle-orm\/bun-sqlite\/driver\.js$/ }, async (args) => {
          const text = await Bun.file(args.path).text();
          return {
            contents: text.replace(
              'import { Database } from "bun:sqlite";',
              `import { Database } from ${JSON.stringify(shim)};`,
            ),
            loader: "js",
          };
        });
      },
    },
  ],
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
// Bun keeps bun: builtins external even with plugins; the only such
// import is drizzle's Database, which the bundled node:sqlite shim
// already provides under the same class name.
const bundle = await Bun.file(outfile).text();
const fixed = bundle.replace(
  /import \{ Database as (\w+) \} from "bun:sqlite";/,
  "const $1 = Database;",
);
if (fixed.includes("bun:sqlite")) {
  console.error("bundle still references bun:sqlite");
  process.exit(1);
}
await Bun.write(outfile, fixed);
console.log(`backend node bundle: ${outfile}`);
