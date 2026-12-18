# OSA Architecture — mapa ekosystemu

Status: Faza 0 konsolidacji (2026-12-18). Dokument opisuje stan i granice,
nie zmienia kodu. CLAIM ≠ PROOF: głębokość repo poza rdzeniem proof
pozostaje UNKNOWN do pogłębienia w kolejnych fazach.

## Kanon

`HazEOskA/osa-proof` jest kanonicznym repozytorium OSA: monorepo
z pakietami w `packages/`, aplikacjami w `apps/` (api/web/worker),
testami i workflowami CI. Konsolidacja mapuje pakiety i symbole do tego
monorepo — nie przenosi repozytoriów w całości.

Warstwy kanonu:

| Warstwa | Rola |
|---|---|
| proof-core | canonical JSON, Merkle, pieczętowanie receiptów (fail-closed) |
| runtime | kernel misji, store, trust |
| evidence | cienka warstwa dowodowa nad receiptami |
| durable-execution | trwałe wykonanie (monolit, rozbicie dopiero przy pokryciu szwów testami) |
| apps | api / web / worker jako powierzchnie runtime |

Kandydaci na kolejne warstwy (każda osobna faza i osobny PR):
memory (NeurOSA + MCP), authority, model-mesh, fleet, workflow
(dopiero po secret scanie i rotacji kluczy), skills.

## Satelity

Poza kanonem, komunikacja przez API, bez importu do monorepo:
Truman Show AI / world, crypto/trading, content/portfolio, Company OS.

## Archiwum

Duplikaty i zalążki archiwizujemy tylko odwracalnie i tylko za zgodą
właściciela. Nic nie kasujemy. Decyzja „audyt, potem werdykt" nie jest
zgodą na archiwum.

## Diagram przepływu

```mermaid
flowchart TD
    A[Agent / intent] --> B{Gate: człowiek zatwierdza mutację}
    B -->|odrzucone| X[Stop, brak wykonania]
    B -->|zatwierdzone| C[Runtime: wykonanie w sandboxie]
    C --> D[Receipt: hash wejścia i wyjścia, podpis Ed25519]
    D --> E[Merkle root łańcucha receiptów]
    E --> F[Anchor: Solana Devnet]
    F --> G[Verifier: sprawdzenie bez payloadu]
```

## Sekcja dla agenta

- Domyślnie READ_ONLY. Przed mutacją: TARGET / SCOPE / ACTION
  i zatwierdzenie właściciela.
- Praca na branchach, jeden PR na fazę, merge wyłącznie człowiek.
  Bot nie zatwierdza własnych PR-ów.
- Żaden import bez secret scanu historii i testów.
- Main zamrożony pod wniosek NLnet do 2027-01-03, chyba że właściciel
  wyraźnie zdecyduje inaczej.
- Brak dowodu = UNKNOWN. Nie zgaduj stanu repo po README.
