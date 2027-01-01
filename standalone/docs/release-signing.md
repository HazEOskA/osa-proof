# Podpis release Android (P0-01) — instrukcja dla Osy

Klucz podpisujący generujesz i trzymasz **wyłącznie Ty**. Agent go nie
generuje, nie przechowuje i nie widzi hasła. Bez tego klucza nie ma
publicznego wydania Android (debug APK = tylko testy wewnętrzne).

## 1. Wygeneruj keystore (raz, na swoim PC)

```bash
keytool -genkeypair -v -keystore osa-proof-release.jks -alias osa-proof \
  -keyalg RSA -keysize 4096 -validity 10000
```

Hasło keystore i hasło klucza wpisz do swojego schowka kluczy
(ten sam, co inne sekrety). Plik `.jks` trzymaj poza repozytorium,
z kopią zapasową offline — utrata klucza = brak aktualizacji apki
pod tym samym podpisem.

## 2. Wskaż klucz buildowi (env albo plik poza repo)

Wariant A — zmienne środowiskowe przy buildzie:

```bash
export OSA_KEYSTORE_PATH=/sciezka/poza/repo/osa-proof-release.jks
export OSA_KEYSTORE_PASSWORD='...'
export OSA_KEY_ALIAS=osa-proof
export OSA_KEY_PASSWORD='...'
./scripts/build-apk.sh   # debug; release: cd android && ./gradlew assembleRelease
```

Wariant B — `android/keystore.properties` (jest w `.gitignore`, nigdy
nie commituj):

```properties
storeFile=/sciezka/poza/repo/osa-proof-release.jks
storePassword=...
keyAlias=osa-proof
keyPassword=...
```

Brak konfiguracji = `app-release-unsigned.apk` (świadomie bez podpisu,
nie da się zainstalować jako release). Build nigdy nie podpisuje
release kluczem debug po cichu.

## 3. Migracja debug → release (uczciwie)

Zmiana podpisu = Android traktuje to jako inną apkę: **nie da się
zaktualizować debug APK release APK w miejscu** (INSTALL_FAILED_UPDATE_INCOMPATIBLE).
Dane przenosisz ręcznie:

1. W debug APK: Ustawienia → Self-Hosted / eksport → eksport stanu
   (bez sekretów) + eksport konfiguracji.
2. Odinstaluj debug (dane apki znikają — dlatego eksport najpierw).
3. Zainstaluj release APK, importuj stan, sparuj QR / wpisz tokeny
   ponownie (sekrety celowo nie jadą w eksporcie).

Kolejne aktualizacje release → release tym samym kluczem zachowują
dane normalnie (versionCode rośnie monotonicznie: v51 = 51 > v50 = 50,
applicationId `dev.osatechgpt.osaproof` bez zmian).

## 4. Weryfikacja

```bash
apksigner verify --print-certs app-release.apk
aapt2 dump xmltree app-release.apk AndroidManifest.xml | grep -i debuggable
# debuggable ma być nieobecne/false; allowBackup=false
```
