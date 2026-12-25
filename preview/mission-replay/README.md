# OSA Mission Replay — podgląd offline

**To NIE jest pełne OSA Proof.** To instalowalny podgląd offline jednego ekranu:
replay kroków misji, graf dowodów i workflowy, odtwarzane ze snapshotu JSON
wyeksportowanego z OSA Proof. Bez serwera, bez żywych danych, bez zapisów,
bez czatu/fleet/CLI/MCP. Pełne OSA Proof żyje w `app/` tego repo i wymaga
swojego runtime'u.

## Uruchomienie

```bash
npm install
npm run build
npm run preview
```

Po pierwszym otwarciu w przeglądarce aplikacja instaluje się jako PWA
(manifest + service worker) i działa offline, także z wbudowanym snapshotem demo.

## Snapshot

Format `osa-mission-replay-snapshot/v1`: koperta (`format`, `exportedAt`,
`source`, `scrub`, `verifications`) + `data` o kształcie odpowiedzi akcji
`missionReplay`. Import plikiem w UI, walidacja zod — nieznana wersja formatu
jest odrzucana z komunikatem, nie zgadywana.

`public/demo-snapshot.json` to prawdziwe dane z przestrzeni OSA Proof po
scrubie: adresy Tailscale, e-maile, tokeny i userzy zredagowane, treść
czatu/logów przycięta; hashe, statusy i czasy zostają jako dowód.

Weryfikacja receiptów w v1 pokazuje wynik zapisany przy eksporcie snapshotu
i mówi to wprost. Lokalne przeliczenie łańcucha prev_hash/Merkle: v1.1.

## Kryteria PASS v1

1. Czysty klon: `npm install && npm run build` PASS, zero `file:` i zero
   `@hatch/space-sdk` w zależnościach.
2. Offline po załadowaniu: replay/graf/workflowy bez sieci (service worker).
3. Snapshot v1 importuje się i waliduje; zły format = czytelny FAIL.
4. Liczby snapshotu zgodne ze źródłem (kroki, receipti, integralność).
5. Scrub demo: brak adresów Tailscale, tokenów, e-maili, userów.
