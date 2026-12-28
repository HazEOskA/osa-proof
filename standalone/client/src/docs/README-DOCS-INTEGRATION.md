# Docs — snippet integracji do `client/src/App.tsx` (dla koordynatora)

Sekcja Docs jest kompletna i offline w `client/src/docs/`
(`Docs.tsx`, `content.ts`, `docs.css`, `index.ts`). Poniżej dokładny diff
do wpięcia w `App.tsx` — 5 miejsc, zero nowych zależności npm.

## 1. Import (obok importów ekranów, np. po `TavernScreen`)

```diff
 import { TavernScreen } from "./tavern/Tavern";
+import { DocsScreen } from "./docs";
```

Ikona `BookOpen` jest już importowana z `lucide-react` w `App.tsx`.

## 2. Typ `View` (dodać `"docs"`)

```diff
   | "guardianTab"
+  | "docs"
   | "soon";
```

## 3. Deep-link przy starcie (`#docs/quickstart` otwiera apkę na Docs)

W miejscu `const [view, setView] = useState<View>("home");`:

```diff
-  const [view, setView] = useState<View>("home");
+  const [view, setView] = useState<View>(() =>
+    typeof window !== "undefined" && window.location.hash.startsWith("#docs/") ? "docs" : "home",
+  );
```

Samą kotwicę sekcji (`#docs/quickstart`, `#quickstart`) czyta i aktualizuje
`DocsScreen` (`history.replaceState`), więc więcej routingu nie trzeba.

## 4. Kategoria dolnej nawigacji (Docs należy do „Code")

```diff
-        : view === "framework" || view === "code" || view === "codespace" || view === "repo" || view === "runtime" || view === "layers" || view === "gate" || view === "pro" || view === "soon"
+        : view === "framework" || view === "docs" || view === "code" || view === "codespace" || view === "repo" || view === "runtime" || view === "layers" || view === "gate" || view === "pro" || view === "soon"
```

## 5. Wiersz nawigacji na Home (po wierszu „Framework", przed „Bramka funkcji")

```diff
+            <Row
+              icon={<BookOpen size={24} />}
+              label="Docs · OSA Framework"
+              value="offline"
+              sub="Quickstart · Proof receipt · Intelligence · HTTP API (93) · Guides — dokumentacja w apce, statusy GATED/BLOCKED uczciwie"
+              wrapSub
+              onClick={() => setView("docs")}
+            />
             <Row
               icon={<GitBranch size={24} />}
               label="Bramka funkcji"
```

## 6. Render (obok innych `if (view === …)`, np. przed `if (view === "receipts")`)

```diff
+  if (view === "docs") {
+    return shell(<DocsScreen onBack={() => setView("home")} />, true);
+  }
+
   if (view === "receipts") {
```

`wide=true` daje sidebar + artykuł na szerokim ekranie; na mobile sidebar
zwija się do drawera (hamburger), cele dotykowe ≥48px.

## Weryfikacja po integracji

```shell
bun scripts/test-docs.ts   # treść, kotwice, search, 93 wiersze API
bun run typecheck
bun run build:client
```
