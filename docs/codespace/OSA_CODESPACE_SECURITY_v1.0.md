# OSA CodeSpace — Bezpieczeństwo v1.0 (etap F, 22.12.2026)

CLAIM ≠ PROOF. Poniżej: co jest udowodnione testami, co jest BLOCKED.

## Model zagrożeń

Agent pisze i wykonuje kod; człowiek zatwierdza. Granice: workspace
(katalog/kontener), capability_scope, Human Gate, dowód (hash-chain +
receipt ref). Telefon nigdy nie wykonuje kodu workera.

## Udowodnione testami lokalnymi

- **Path escape**: `assertSafePath` odrzuca wyjście poza workspace (CS10).
- **Capability**: brak capability = odmowa; izolacja katalogów dwóch
  agentów (CS02). To izolacja logiczna, NIE granica tenantów.
- **Human Gate**: akcje gated wymagają zgody człowieka (CS10); zapis
  pliku w Mini IDE dwustopniowy, sukces tylko po `{ok:true}` workera.
- **Self-approval = FAIL**: agent nie zatwierdza własnego wyniku, także
  podszyty pod human; approver nie-człowiek odrzucony (CS13).
- **Stale verification/approval**: zmiana kodu po testach unieważnia PASS;
  approval na inny snapshot blokuje PR (CS12).
- **FAIL blokuje PR**: FAIL weryfikacji lub komendy (exit ≠ 0) ⇒ decyzja
  FAIL; brak receipt ref/approval/diffu/komend, ryzyko critical ⇒ BLOCKED,
  nigdy ciche PASS.
- **Hash-chain**: tamper/usunięcie/przestawienie zdarzeń wykrywane przez
  `verifyChain`, także po eksporcie JSON w świeżym procesie (CS11/CS16).
- **Redakcja sekretów**: Bearer, JWT, bloki PRIVATE KEY, pary
  password/secret/token/api_key, env `*_KEY/*_TOKEN/*_SECRET` redagowane
  przed zapisem i hashem (CS17).
- **Scrub APK v12**: 0 trafień wzorców sekretów (ghp_, github_pat_, sk-,
  AKIA, xox*, materiał klucza prywatnego) w bundle klienta i assetach.
  Token workera tylko w sessionStorage (nie przeżywa restartu apki),
  adres workera w localStorage; URL walidowany (tylko http/https).
- **Timeout/stop**: proces przekraczający limit jest zabijany (CS08);
  cleanup usuwa katalog workspace (CS15).

## BLOCKED / bez dowodu

- **Izolacja kontenera (Docker)**: BLOCKED — brak docker CLI. Lokalny
  executor nie chroni przed kodem agenta na poziomie kernela; nie wolno
  go wystawiać jako granicy tenantów.
- **Remote worker**: BLOCKED — serwer nie istnieje; auth Bearer jest
  kontraktem klienta, nie przetestowaną granicą. Wystawienie tylko przez
  tunel/VPN, krótkotrwałe credentiale git poza MVP.
- **Persystencja dziennika**: pamięć procesu; restart = utrata zdarzeń
  (receipt wyłącznie jako ref do istniejącego systemu OSA Proof).
- **Preview auth**: poza MVP; preview BLOCKED bez workera.
- **Ryzyko critical**: blokuje bez ścieżki override — celowo, do decyzji Osy.
- **APK debug-signed**: klucz debug, nie release; instalacja ręczna.

## Zasady twarde

1. Brak workera/dowodu = BLOCKED z przyczyną, nigdy fikcyjny PASS.
2. Agent nie zatwierdza własnego wyniku; PR tworzy człowiek.
3. Sekrety nie trafiają do dziennika, logów bramki ani APK.
4. Bez push/merge/deployu bez jawnej zgody Osy.
