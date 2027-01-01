# OSA Proof na Twoim komputerze — start jednym kliknięciem

Twoja własna baza OSA Proof stoi na Twoim komputerze. Telefon łączy się
z nią kodem QR. Nie musisz nic wpisywać ręcznie ani znać PowerShella.

## Jak uruchomić

1. Otwórz folder projektu, wejdź w `scripts`.
2. Kliknij dwa razy **`Start-OSAProof.bat`**.
3. Poczekaj. Skrypt sam, krok po kroku:
   - sprawdza, czy Twoja baza już działa — jeśli nie, uruchamia ją,
   - sprawdza bridge NeurOSA (pamięć agentów) — jeśli stoi, uruchamia go,
   - pokazuje **kod QR** w oknie i w przeglądarce oraz **kod parowania**.
4. Zeskanuj kod QR aparatem telefonu albo w aplikacji OSA Proof.
   Skan otwiera aplikację i kończy parowanie sam. Kod jest jednorazowy
   i ważny **10 minut**. Po czasie kliknij `.bat` jeszcze raz.
   Jeśli skrypt powie, że nie może wystawić kodu QR parowania, wpisz
   pokazany kod ręcznie: aplikacja → Ustawienia → MCP → Parowanie z PC.

Zamknięcie okna niczego nie wyłącza — baza działa dalej w tle.

## Czego potrzebujesz na komputerze

Jednej z tych rzeczy (darmowe). Jeśli nie masz żadnej, skrypt powie Ci
wprost, co doinstalować, i poda link:

- **Docker Desktop** — https://www.docker.com/products/docker-desktop/
  (potrzebny też, jeśli chcesz bridge NeurOSA na tym komputerze), albo
- **Bun** — https://bun.sh, albo
- **Node.js** — https://nodejs.org

Do automatycznego dokończenia parowania (bez wpisywania kodu) przyda się
też **PowerShell 7**: https://aka.ms/powershell — bez niego parujesz
kodem z telefonu, też działa.

## Telefon i komputer muszą się widzieć

- **Ta sama sieć Wi-Fi** — najprościej w domu. Skrypt pokaże adres bazy
  w Twojej sieci domowej.
- **Poza domem** — zainstaluj Tailscale na komputerze i telefonie
  (https://tailscale.com), zaloguj oba urządzenia na to samo konto.
  Skrypt sam wykryje adres Tailscale i użyje go w kodzie QR.

Uwaga: baza nasłuchuje w sieci lokalnej, chroni ją klucz dostępu
tworzony automatycznie. Nie wystawiaj portu bazy bezpośrednio
do internetu (bez przekierowania portów na routerze).

## Gdzie są moje dane i klucze

Wszystko w folderze `data\` obok projektu (poza gitem):

| Plik | Co to |
|---|---|
| `data\osa-proof.db` | Twoja baza |
| `data\api-token.txt` | klucz dostępu do bazy — nikomu go nie wysyłaj, skrypt nigdy go nie pokazuje |
| `data\parowanie.html` | strona z kodem QR (otwiera się sama) |
| `data\backend.log` | dziennik bazy, gdyby coś nie działało |

Klucz bridge'a NeurOSA skrypt czyta z konfiguracji kontenera, szyfruje
jednorazowym kluczem i wysyła do bazy. Nigdy nie pojawia się na ekranie
ani w logach. Na ekranie widać tylko jednorazowy kod parowania.

## Gdy coś nie działa

- **„Nie ma niczego, co umie uruchomić bazę"** — doinstaluj Docker
  Desktop albo Bun (linki wyżej), zrestartuj komputer, kliknij jeszcze raz.
- **„Docker jest wyłączony"** — włącz Docker Desktop, poczekaj aż wstanie,
  kliknij jeszcze raz.
- **„Nie znalazłem bridge'a NeurOSA"** — baza i parowanie działają bez
  niego. Jeśli Twój kontener nazywa się inaczej niż `deploy-osa-mcp-1`,
  uruchom z PowerShella:
  `.\scripts\Start-OSAProof.ps1 -BridgeContainer nazwa-twojego-kontenera`
- **„Baza nie zna jeszcze adresu bridge'a"** — podaj adres raz:
  `.\scripts\Start-OSAProof.ps1 -BridgeUrl https://twoj-adres/mcp`
  albo wpisz go w aplikacji: Ustawienia → MCP.
- **Telefon nie widzi bazy** — sprawdź, czy telefon i komputer są w tej
  samej sieci Wi-Fi albo w tym samym Tailscale. Windows może też zapytać
  o zgodę zapory sieciowej przy pierwszym starcie — zezwól dla sieci
  prywatnej.
- **Kod wygasł** — kliknij `.bat` jeszcze raz, dostaniesz nowy.

## Opcje zaawansowane

`Start-OSAProof.bat` przyjmuje te same opcje co skrypt, np.
`Start-OSAProof.bat -Port 9000`:

| Opcja | Znaczenie |
|---|---|
| `-Port 8787` | inny port bazy |
| `-BridgeContainer nazwa` | inny kontener bridge'a NeurOSA |
| `-BridgeUrl https://...` | adres bridge'a, jeśli baza go jeszcze nie zna |
| `-LocalOnly` | baza tylko na tym komputerze (telefon jej nie zobaczy) |
| `-NoBrowser` | nie otwieraj strony z kodem QR |
| `-CheckOnly` | tylko sprawdź stan, nic nie uruchamiaj |

## Dla integratora (kontrakt QR)

Kod QR skryptu PC jest zgodny z APK (tor A) i kreatorem w przestrzeni:
niesie link deep link, który skan aparatem otwiera w aplikacji OSA Proof,
a akcja `pairMcpFromQr` kończy parowanie:

```
osaproof://pair?d=<base64url(JSON)>
{"v":1,"m":"https://twoj-komputer.tailXXXX.ts.net/mcp",
 "c":"https://twoj-komputer.tailXXXX.ts.net:8443/pair/claim","k":"ABCD-EFGH","e":1790000000}
```

- `m` — adres bazy (endpoint MCP bridge'a NeurOSA, https),
- `c` — adres zgłoszenia parowania na komputerze (`/pair/claim`
  backendu standalone, `server/pairing.ts`); **musi być https** —
  apka odrzuca zgłoszenie po http. Skrypt wykrywa Tailscale
  Serve/Funnel dla portu backendu, a gdy go nie ma, próbuje postawić
  Serve (tylko tailnet): `tailscale serve --bg --https=8443
  http://127.0.0.1:8787`. Własny adres https wymusisz env
  `OSA_PAIR_PUBLIC_URL=https://twoj-adres`.
- `k` — jednorazowy kod parowania, ważny 10 minut, w backendzie tylko hash,
- `e` — termin ważności (sekundy od epoki),
- `n` — opcjonalna nazwa komputera (skrypt jej nie ustawia: krótszy
  link = mniejszy kod QR; encoder skryptu mieści maks. 213 bajtów,
  przy dłuższym linku skrypt pokazuje link tekstem zamiast QR).

**Tokenu w kodzie QR nigdy nie ma.** Po skanie telefon zgłasza się na
`c` z własnym kluczem publicznym RSA i jednorazowym kodem `k`; komputer
odsyła token bridge'a zaszyfrowany RSA-OAEP-256. Kod działa raz;
5 błędnych prób go kasuje.

Jak skrypt to spina: przy starcie backendu ustawia mu env
`OSA_PAIR_MCP_URL` (adres bridge'a: `-BridgeUrl`, env komputera albo
ustawienia bazy), `OSA_PAIR_TOKEN` (klucz bridge'a z env albo z
konfiguracji jego kontenera Dockera — tylko pamięć i env backendu,
nigdy ekran/logi/QR) i `OSA_PAIR_PUBLIC_URL` (adres https zgłoszenia osiągalny z telefonu:
Tailscale Serve albo własny `OSA_PAIR_PUBLIC_URL`). Klucz bridge'a
skrypt szuka też pod nazwą `MCP_HTTP_TOKEN` (env i konfiguracja
kontenera). Potem bierze link z `POST /pair/start` (tylko localhost;
gdy backend działa w Dockerze i widzi hosta przez NAT Dockera,
skrypt woła endpoint wewnątrz kontenera przez `docker exec`, więc
`/pair/start` dalej nie jest otwarty na sieć) i rysuje go jako QR lokalnie,
bez usług zewnętrznych. Jeśli adres bazy był znany dopiero z ustawień
działającej bazy, skrypt raz restartuje backend, który sam uruchomił
(dane w `data\` bez zmian).

Osobny przepływ, który skrypt robi równolegle: parowanie samej bazy na
komputerze z bridge'em akcjami `startMcpTokenPairing` +
`completeMcpEncryptedTokenPairing` (RSA-OAEP-256, token szyfrowany
jednorazowym kluczem bazy). To nie jest parowanie telefonu i jego kod
nie trafia do QR.

Fallback (wprost): gdy backend nie może wystawić linku
`osaproof://pair` — brak adresu bridge'a https, brak klucza bridge'a
albo baza działa z wcześniejszego, ręcznego startu bez env
`OSA_PAIR_*` (skrypt cudzych procesów nie restartuje) — QR prowadzi
tylko do adresu bazy, a parowanie kończy kod wpisany ręcznie
w aplikacji. Leczenie: zatrzymać bazę i kliknąć `.bat` jeszcze raz,
ewentualnie z `-BridgeUrl https://twoj-adres/mcp`.

Uwaga bezpieczeństwa: zgłoszenie `c` idzie po https (Tailscale Serve,
tylko tailnet). Token jest szyfrowany kluczem telefonu, więc podsłuch
go nie odszyfruje, ale nie wystawiaj portu bazy do internetu.

## Bridge NeurOSA: CORS dla aplikacji (wymagane)

Apka OSA Proof (Capacitor) działa z originu `https://localhost`.
Jeśli bridge NeurOSA nie ma tego originu na allowliście, preflight
CORS zwraca 403 i telefon kończy parowanie błędem mimo dobrego
tokenu (claim przechodzi, test `initialize + tools/list` pada).
Konfiguracja bridge'a żyje poza tym repo (jego compose), więc dopisz
tam do `MCP_HTTP_ALLOWED_ORIGINS`:

```
https://localhost,http://localhost,capacitor://localhost
```

i odtwórz kontener bridge'a. Skrypt przy parowaniu sam sprawdza
preflight z originu aplikacji i wypisuje tę instrukcję, gdy pada.
