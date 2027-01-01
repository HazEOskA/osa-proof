# OSA Proof na komputerze - start jednym kliknieciem.
#
# Co robi ten skrypt (prostymi slowami):
#   1. Sprawdza, czy Twoja baza OSA Proof juz dziala. Jesli nie - uruchamia ja.
#   2. Sprawdza bridge NeurOSA (kontener Docker). Jesli stoi - uruchamia go.
#   3. Generuje jednorazowy kod parowania (wazny 10 minut) i pokazuje
#      kod QR z linkiem osaproof://pair - skan aparatem albo w aplikacji
#      OSA Proof otwiera aplikacje i konczy parowanie telefonu.
#      W kodzie QR NIE MA tokenu: jest tylko adres bazy, adres
#      zgloszenia i jednorazowy kod. Token leci dopiero po skanie,
#      zaszyfrowany kluczem RSA telefonu (RSA-OAEP-256).
#   4. Jesli sie da, sam konczy tez parowanie bazy na komputerze
#      z bridge'em: klucz bridge'a szyfruje jednorazowym kluczem
#      i wysyla do bazy. Klucz nigdy nie pokazuje sie na ekranie
#      ani w logach.
#
# Uzycie: kliknij dwa razy Start-OSAProof.bat obok tego pliku.
# Zaawansowane (opcjonalne):
#   -Port 8787              inny port bazy
#   -BridgeContainer nazwa  inny kontener bridge'a NeurOSA
#   -BridgeUrl https://...  adres bridge'a, jesli baza go jeszcze nie zna
#   -LocalOnly              baza tylko na tym komputerze (telefon jej nie zobaczy)
#   -NoBrowser              nie otwieraj strony z kodem QR w przegladarce
#   -CheckOnly              tylko sprawdz, nic nie uruchamiaj i nie paruj
#
# Wymagania: Windows + jedna z opcji: Bun, Docker Desktop albo Node.js.
# Jesli nic z tego nie ma, skrypt powie wprost, co doinstalowac.

[CmdletBinding()]
param(
    [int]$Port = 8787,
    [string]$BridgeContainer = 'deploy-osa-mcp-1',
    [string]$BridgeUrl = '',
    [switch]$LocalOnly,
    [switch]$NoBrowser,
    [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

$script:Root = Split-Path -Parent $PSScriptRoot
$script:DataDir = Join-Path $script:Root 'data'
$script:BaseUrl = "http://127.0.0.1:$Port"
$script:ApiToken = $null
# Parowanie telefonu (kontrakt APK: osaproof://pair, patrz README-PC.md).
# Token bridge'a trzymamy tylko w pamieci tego procesu - nigdy w QR,
# na ekranie ani w logach. Do backendu trafia wylacznie jako env
# OSA_PAIR_TOKEN przy jego starcie (endpoint /pair/claim szyfruje go
# kluczem RSA telefonu po zeskanowaniu kodu).
$script:PairMcpUrl = ''
$script:PairToken = $null
$script:PhoneUrl = ''
$script:BackendProcess = $null
$script:BackendMethod = ''
$script:BackendStartedByScript = $false
$script:PairStartError = ''

function Say([string]$Text) { Write-Host $Text }
function Ok([string]$Text) { Write-Host "[OK] $Text" -ForegroundColor Green }
function Warn([string]$Text) { Write-Host "[!]  $Text" -ForegroundColor Yellow }
function Bad([string]$Text) { Write-Host "[X]  $Text" -ForegroundColor Red }
function Step([string]$Text) { Write-Host ""; Write-Host "== $Text" -ForegroundColor Cyan }

function Test-Command([string]$Name) {
    return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Test-BackendHealth {
    try {
        $r = Invoke-RestMethod -Uri "$script:BaseUrl/health" -TimeoutSec 2 -Method Get
        return ($r.ok -eq $true)
    } catch {
        return $false
    }
}

function Wait-Backend([int]$Seconds) {
    for ($i = 0; $i -lt $Seconds; $i++) {
        if (Test-BackendHealth) { return $true }
        Start-Sleep -Seconds 1
    }
    return (Test-BackendHealth)
}

function Protect-File([string]$Path) {
    # Tylko biezacy uzytkownik ma czytac plik z kluczem. Jak sie nie uda,
    # nie przerywamy - plik i tak lezy w folderze data (poza gitem).
    try {
        $user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
        & icacls $Path /inheritance:r /grant:r "${user}:(R,W)" 2>$null | Out-Null
    } catch { }
}

function Get-OrCreateApiToken {
    # Klucz dostepu do Twojej bazy. Tworzony raz, trzymany w data\,
    # nigdy nie wypisywany na ekran.
    if (-not (Test-Path $script:DataDir)) {
        New-Item -ItemType Directory -Path $script:DataDir -Force | Out-Null
    }
    $tokenFile = Join-Path $script:DataDir 'api-token.txt'
    if (Test-Path $tokenFile) {
        $existing = (Get-Content $tokenFile -Raw).Trim()
        if ($existing.Length -ge 32) { return $existing }
    }
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $token = -join ($bytes | ForEach-Object { $_.ToString('x2') })
    Set-Content -Path $tokenFile -Value $token -Encoding ASCII -NoNewline
    Protect-File $tokenFile
    Say "Utworzylem klucz dostepu do Twojej bazy (plik data\api-token.txt, nie pokazuje go na ekranie)."
    return $token
}

function Invoke-OsaAction([string]$Action, [hashtable]$ActionArgs) {
    $body = @{ action = $Action; args = $ActionArgs } | ConvertTo-Json -Depth 5 -Compress
    $headers = @{ Authorization = "Bearer $script:ApiToken" }
    return Invoke-RestMethod -Uri "$script:BaseUrl/actions" -Method Post `
        -ContentType 'application/json' -Headers $headers -Body $body -TimeoutSec 60
}

function Get-ActionError($ErrorRecord) {
    # Backend zwraca { error: "..." } - pokazujemy ten komunikat po ludzku.
    try {
        $stream = $ErrorRecord.Exception.Response.GetResponseStream()
        $reader = New-Object System.IO.StreamReader($stream)
        $text = $reader.ReadToEnd()
        $parsed = $text | ConvertFrom-Json
        if ($parsed.error) { return [string]$parsed.error }
    } catch { }
    if ($ErrorRecord.ErrorDetails -and $ErrorRecord.ErrorDetails.Message) {
        try {
            $parsed = $ErrorRecord.ErrorDetails.Message | ConvertFrom-Json
            if ($parsed.error) { return [string]$parsed.error }
        } catch { }
    }
    return $ErrorRecord.Exception.Message
}

# ---------------------------------------------------------------- backend


function Start-HiddenProcess([string]$FilePath, [string[]]$Arguments, [string]$Log, [string]$ErrLog) {
    $params = @{
        FilePath = $FilePath
        ArgumentList = $Arguments
        WorkingDirectory = $script:Root
        RedirectStandardOutput = $Log
        RedirectStandardError = $ErrLog
    }
    # -WindowStyle istnieje tylko na Windows.
    if ($env:OS -eq 'Windows_NT') { $params.WindowStyle = 'Hidden' }
    $params.PassThru = $true
    return (Start-Process @params)
}

function Prepare-PairEnv {
    # Wartosci do env backendu (OSA_PAIR_*), zeby endpoint /pair/claim
    # umial dokonczyc parowanie telefonu po zeskanowaniu kodu QR.
    # Adres bazy: opcja -BridgeUrl albo env komputera. Token: env albo
    # konfiguracja kontenera bridge'a (Get-BridgeToken, tylko pamiec).
    if (-not $script:PairMcpUrl) {
        if ($BridgeUrl) { $script:PairMcpUrl = $BridgeUrl }
        elseif ($env:OSA_PAIR_MCP_URL) { $script:PairMcpUrl = $env:OSA_PAIR_MCP_URL.Trim() }
        elseif ($env:OSA_MCP_URL) { $script:PairMcpUrl = $env:OSA_MCP_URL.Trim() }
    }
    if (-not $script:PairToken) {
        try { $script:PairToken = Get-BridgeToken } catch { }
    }
    if (-not $script:PhoneUrl) {
        if ($env:OSA_PAIR_PUBLIC_URL) { $script:PhoneUrl = $env:OSA_PAIR_PUBLIC_URL.Trim().TrimEnd('/') }
        else { try { $script:PhoneUrl = (Get-PhoneAddress).Url } catch { } }
    }
}

function Set-PairEnvForChild {
    # Env dziedziczy proces backendu startowany z tego skryptu.
    # Nazwy komputera celowo nie ustawiamy: krotszy link = mniejszy QR.
    if ($script:PairMcpUrl) { $env:OSA_PAIR_MCP_URL = $script:PairMcpUrl }
    if ($script:PairToken) { $env:OSA_PAIR_TOKEN = $script:PairToken }
    if ($script:PhoneUrl) { $env:OSA_PAIR_PUBLIC_URL = $script:PhoneUrl }
}

function Start-BackendWithBun {
    $env:OSA_API_TOKEN = $script:ApiToken
    $env:PORT = [string]$Port
    if ($LocalOnly) { $env:HOST = '127.0.0.1' } else { $env:HOST = '0.0.0.0' }
    Set-PairEnvForChild
    $log = Join-Path $script:DataDir 'backend.log'
    $errLog = Join-Path $script:DataDir 'backend-error.log'
    try { $script:BackendProcess = Start-HiddenProcess 'bun' @('run', 'server/index.ts') $log $errLog }
    catch { return $false }
    $script:BackendMethod = 'Bun'
    return (Wait-Backend 30)
}

function Start-BackendWithNode {
    $dist = Join-Path $script:Root 'dist-backend-node.mjs'
    if (-not (Test-Path $dist)) { return $false }
    $env:OSA_API_TOKEN = $script:ApiToken
    $env:PORT = [string]$Port
    if ($LocalOnly) { $env:HOST = '127.0.0.1' } else { $env:HOST = '0.0.0.0' }
    $env:OSA_ROOT = $script:Root
    Set-PairEnvForChild
    $log = Join-Path $script:DataDir 'backend.log'
    $errLog = Join-Path $script:DataDir 'backend-error.log'
    try { $script:BackendProcess = Start-HiddenProcess 'node' @($dist) $log $errLog }
    catch { return $false }
    $script:BackendMethod = 'Node'
    return (Wait-Backend 30)
}

function Start-BackendWithDocker {
    $name = 'osa-proof-backend'
    $exists = (& docker ps -a --filter "name=^/$name$" --format '{{.Names}}' 2>$null)
    if ($exists) {
        & docker start $name 2>$null | Out-Null
        if (Wait-Backend 30) { return $true }
        Warn "Kontener bazy istnieje, ale nie odpowiada. Probuje postawic go od nowa."
        & docker rm -f $name 2>$null | Out-Null
    }
    $envFile = Join-Path $script:DataDir 'backend.env'
    $envLines = @(
        "OSA_API_TOKEN=$script:ApiToken",
        "PORT=$Port",
        'HOST=0.0.0.0',
        'OSA_ROOT=/app'
    )
    if ($script:PairMcpUrl) { $envLines += "OSA_PAIR_MCP_URL=$script:PairMcpUrl" }
    if ($script:PairToken) { $envLines += "OSA_PAIR_TOKEN=$script:PairToken" }
    if ($script:PhoneUrl) { $envLines += "OSA_PAIR_PUBLIC_URL=$script:PhoneUrl" }
    Set-Content -Path $envFile -Value $envLines -Encoding ASCII
    Protect-File $envFile
    if ($LocalOnly) { $publish = "127.0.0.1:${Port}:$Port" } else { $publish = "${Port}:$Port" }
    $mount = "${script:Root}:/app"
    Say "Pierwszy start w Dockerze moze potrwac minute (pobieranie i instalacja)."
    & docker run -d --name $name --restart unless-stopped `
        -p $publish --env-file $envFile -v $mount -w /app `
        oven/bun:1 sh -c 'bun install && bun run server/index.ts' | Out-Null
    if ($LASTEXITCODE -ne 0) { return $false }
    $script:BackendMethod = 'Docker'
    return (Wait-Backend 120)
}

function Restart-BackendForPairing {
    # Backend wystartowal bez kompletu OSA_PAIR_* (np. adres bazy byl
    # znany dopiero z jego ustawien). Restartujemy tylko backend,
    # ktory sami uruchomilismy w tym przebiegu - cudzych procesow
    # nie ruszamy. Dane w data\ zostaja bez zmian.
    if (-not $script:BackendStartedByScript) { return $false }
    Say "Restartuje baze z ustawieniami parowania telefonu (dane bez zmian)..."
    if ($script:BackendMethod -eq 'Docker') {
        & docker rm -f osa-proof-backend 2>$null | Out-Null
        return (Start-BackendWithDocker)
    }
    if ($script:BackendProcess) {
        try { Stop-Process -Id $script:BackendProcess.Id -Force -ErrorAction Stop } catch { }
        for ($i = 0; $i -lt 10; $i++) {
            if (-not (Test-BackendHealth)) { break }
            Start-Sleep -Seconds 1
        }
        if (Test-BackendHealth) { return $false }
    }
    if ($script:BackendMethod -eq 'Bun') { return (Start-BackendWithBun) }
    if ($script:BackendMethod -eq 'Node') { return (Start-BackendWithNode) }
    return $false
}

function Start-Backend {
    Step "Krok 1 z 3: Twoja baza OSA Proof"
    if (Test-BackendHealth) {
        Ok "Baza juz dziala (port $Port). Nic nie musze uruchamiac."
        return $true
    }
    if ($CheckOnly) {
        Warn "Baza nie dziala. (Tryb tylko-sprawdz: nic nie uruchamiam.)"
        return $false
    }
    Say "Baza nie dziala - uruchamiam ja."
    Prepare-PairEnv
    $tried = @()
    if (Test-Command 'bun') {
        $tried += 'Bun'
        $started = $false; try { $started = Start-BackendWithBun } catch { }
        if ($started) { $script:BackendStartedByScript = $true; Ok "Baza dziala (Bun, port $Port)."; return $true }
        Warn "Start przez Bun sie nie udal (log: data\backend-error.log). Probuje dalej."
    }
    if ((Get-DockerState) -eq 'dziala') {
        $tried += 'Docker'
        $started = $false; try { $started = Start-BackendWithDocker } catch { }
        if ($started) { $script:BackendStartedByScript = $true; Ok "Baza dziala (Docker, port $Port)."; return $true }
        Warn "Start przez Docker sie nie udal. Probuje dalej."
    }
    if (Test-Command 'node') {
        $tried += 'Node.js'
        $started = $false; try { $started = Start-BackendWithNode } catch { }
        if ($started) { $script:BackendStartedByScript = $true; Ok "Baza dziala (Node.js, port $Port)."; return $true }
        Warn "Start przez Node.js sie nie udal (log: data\backend-error.log)."
    }
    Bad "Nie udalo sie uruchomic bazy."
    if ($tried.Count -eq 0) {
        Say ""
        Say "Na tym komputerze nie ma niczego, co umie uruchomic baze."
        Say "Doinstaluj JEDNA z tych rzeczy (darmowe, kilka minut) i kliknij jeszcze raz:"
        Say "  - Docker Desktop:  https://www.docker.com/products/docker-desktop/"
        Say "  - albo Bun:        https://bun.sh"
        Say "Po instalacji zrestartuj komputer, jesli instalator o to poprosi."
    } else {
        Say "Probowalem: $($tried -join ', '). Zajrzyj do data\backend-error.log"
        Say "albo uruchom: docker logs osa-proof-backend"
    }
    return $false
}

# ----------------------------------------------------------------- bridge

function Get-DockerState {
    if (-not (Test-Command 'docker')) { return 'brak' }
    & docker info 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) { return 'wylaczony' }
    return 'dziala'
}

function Start-Bridge {
    Step "Krok 2 z 3: bridge NeurOSA (pamiec agentow)"
    $state = Get-DockerState
    if ($state -eq 'brak') {
        Warn "Nie ma Dockera, wiec nie moge sprawdzic bridge'a NeurOSA."
        Say "  Jesli chcesz bridge na tym komputerze, doinstaluj Docker Desktop:"
        Say "  https://www.docker.com/products/docker-desktop/"
        Say "  Baza i kod parowania dzialaja bez tego - idziemy dalej."
        return $false
    }
    if ($state -eq 'wylaczony') {
        Warn "Docker jest zainstalowany, ale wylaczony. Wlacz Docker Desktop i kliknij jeszcze raz."
        Say "  Baza i kod parowania dzialaja bez tego - idziemy dalej."
        return $false
    }
    $exists = (& docker ps -a --filter "name=^/$BridgeContainer$" --format '{{.Names}}' 2>$null)
    if (-not $exists) {
        Warn "Nie znalazlem bridge'a NeurOSA (kontener: $BridgeContainer)."
        Say "  Jesli Twoj bridge nazywa sie inaczej, uruchom skrypt z opcja:"
        Say "  -BridgeContainer nazwa-twojego-kontenera"
        Say "  Jesli jeszcze nie masz bridge'a - baza i kod parowania dzialaja bez niego."
        return $false
    }
    $running = (& docker ps --filter "name=^/$BridgeContainer$" --format '{{.Names}}' 2>$null)
    if ($running) {
        Ok "Bridge NeurOSA juz dziala."
        return $true
    }
    if ($CheckOnly) {
        Warn "Bridge NeurOSA jest zatrzymany. (Tryb tylko-sprawdz: nic nie uruchamiam.)"
        return $false
    }
    Say "Bridge jest zatrzymany - uruchamiam go."
    & docker start $BridgeContainer 2>$null | Out-Null
    Start-Sleep -Seconds 3
    $running = (& docker ps --filter "name=^/$BridgeContainer$" --format '{{.Names}}' 2>$null)
    if ($running) {
        Ok "Bridge NeurOSA dziala."
        return $true
    }
    Warn "Nie udalo sie uruchomic bridge'a. Sprawdz: docker logs $BridgeContainer"
    return $false
}

function Get-BridgeToken {
    # Czyta klucz bridge'a z jego konfiguracji. Wartosc NIGDY nie trafia
    # na ekran ani do logu - zwracamy ja tylko do szyfrowania w pamieci.
    foreach ($name in @('OSA_BRIDGE_TOKEN', 'MCP_HTTP_TOKEN', 'MCP_TOKEN', 'NEUROSA_MCP_TOKEN')) {
        $val = [Environment]::GetEnvironmentVariable($name)
        if ($val -and $val.Trim().Length -ge 8) { return $val.Trim() }
    }
    if ((Get-DockerState) -ne 'dziala') { return $null }
    $envLines = & docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' $BridgeContainer 2>$null
    if ($LASTEXITCODE -ne 0 -or -not $envLines) { return $null }
    $candidates = @('MCP_HTTP_TOKEN', 'MCP_TOKEN', 'NEUROSA_MCP_TOKEN', 'OSA_MCP_TOKEN', 'BRIDGE_TOKEN',
                    'AUTH_TOKEN', 'API_TOKEN', 'BEARER_TOKEN', 'TOKEN')
    $found = @{}
    foreach ($line in $envLines) {
        $idx = $line.IndexOf('=')
        if ($idx -lt 1) { continue }
        $key = $line.Substring(0, $idx)
        $value = $line.Substring($idx + 1).Trim()
        if ($candidates -contains $key -and $value.Length -ge 8) {
            $found[$key] = $value
        }
    }
    foreach ($key in $candidates) {
        if ($found.ContainsKey($key)) { return $found[$key] }
    }
    return $null
}

function Protect-TokenForPairing([string]$Token, [string]$PublicKeyPem) {
    # RSA-OAEP z SHA-256. Wymaga PowerShell 7 (nowy .NET).
    # Zwraca zaszyfrowany klucz jako base64 albo $null, gdy sie nie da.
    try {
        $rsa = [System.Security.Cryptography.RSA]::Create()
        try {
            $rsa.ImportFromPem($PublicKeyPem)
            $plain = [System.Text.Encoding]::UTF8.GetBytes($Token)
            $cipher = $rsa.Encrypt($plain, [System.Security.Cryptography.RSAEncryptionPadding]::OaepSHA256)
            return [Convert]::ToBase64String($cipher)
        } finally {
            $rsa.Dispose()
        }
    } catch {
        return $null
    }
}

# --------------------------------------------------------------------- QR
# Kod QR generowany lokalnie, bez internetu i bez wysylania kodu parowania
# do zadnej zewnetrznej uslugi. Poziom korekcji M, maska 0, tryb bajtowy,
# wersje 1-10 (do 213 bajtow). Algorytm zweryfikowany z biblioteka
# referencyjna (zgodne macierze dla wersji 1, 5, 6, 9, 10).

# Format: "korekcjaNaBlok;liczbaBlokow x daneNaBlok,..." (tablice w PS
# splaszczaja zagniezdzenia, wiec tabela jest tekstowa i parsowana nizej).
$script:QrTable = @{
    1 = '10;1x16'
    2 = '16;1x28'
    3 = '26;1x44'
    4 = '18;2x32'
    5 = '24;2x43'
    6 = '16;4x27'
    7 = '18;4x31'
    8 = '22;2x38,2x39'
    9 = '22;3x36,2x37'
    10 = '26;4x43,1x44'
}
$script:QrAlign = @{
    1 = @(); 2 = @(6, 18); 3 = @(6, 22); 4 = @(6, 26); 5 = @(6, 30)
    6 = @(6, 34); 7 = @(6, 22, 38); 8 = @(6, 24, 42); 9 = @(6, 26, 46)
    10 = @(6, 28, 50)
}
$script:QrRemainder = @{ 1 = 0; 2 = 7; 3 = 7; 4 = 7; 5 = 7; 6 = 7; 7 = 0; 8 = 0; 9 = 0; 10 = 0 }

function New-QrMatrix([string]$Payload) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($Payload)
    $version = 0; $ecLen = 0; $groups = $null; $dataCw = 0
    foreach ($v in 1..10) {
        $parts = $script:QrTable[$v].Split(';')
        $parsedGroups = @()
        $total = 0
        foreach ($g in $parts[1].Split(',')) {
            $pair = $g.Split('x')
            $parsedGroups += [pscustomobject]@{ Num = [int]$pair[0]; Dcw = [int]$pair[1] }
            $total += [int]$pair[0] * [int]$pair[1]
        }
        $countBits = 8
        if ($v -eq 10) { $countBits = 16 }
        if (4 + $countBits + 8 * $bytes.Length -le $total * 8) {
            $version = $v; $ecLen = [int]$parts[0]; $groups = $parsedGroups; $dataCw = $total
            break
        }
    }
    if ($version -eq 0) { throw "Tekst za dlugi na kod QR ($($bytes.Length) bajtow, maks. 213)." }

    # Galois field GF(256), wielomian 0x11d
    $exp = New-Object int[] 512
    $log = New-Object int[] 256
    $x = 1
    for ($i = 0; $i -lt 255; $i++) {
        $exp[$i] = $x; $log[$x] = $i
        $x = $x -shl 1
        if ($x -band 0x100) { $x = $x -bxor 0x11d }
    }
    for ($i = 255; $i -lt 512; $i++) { $exp[$i] = $exp[$i - 255] }
    $gmul = {
        param($a, $b)
        if ($a -eq 0 -or $b -eq 0) { return 0 }
        return $exp[$log[$a] + $log[$b]]
    }

    # strumien bitow: tryb bajtowy + dlugosc + dane + wypelnienie
    $bits = New-Object System.Collections.Generic.List[int]
    $put = {
        param($val, $n)
        for ($i = $n - 1; $i -ge 0; $i--) { $bits.Add(($val -shr $i) -band 1) }
    }
    & $put 4 4
    if ($version -eq 10) { & $put $bytes.Length 16 } else { & $put $bytes.Length 8 }
    foreach ($b in $bytes) { & $put $b 8 }
    $cap = $dataCw * 8
    $term = [Math]::Min(4, $cap - $bits.Count)
    & $put 0 $term
    while ($bits.Count % 8 -ne 0) { $bits.Add(0) }
    $pads = @(0xEC, 0x11); $pi = 0
    while ($bits.Count -lt $cap) { & $put $pads[$pi % 2] 8; $pi++ }
    $cw = New-Object int[] $dataCw
    for ($i = 0; $i -lt $dataCw; $i++) {
        $byte = 0
        for ($j = 0; $j -lt 8; $j++) { $byte = ($byte -shl 1) -bor $bits[$i * 8 + $j] }
        $cw[$i] = $byte
    }

    # bloki + Reed-Solomon
    $gen = @(1)
    for ($i = 0; $i -lt $ecLen; $i++) {
        $new = New-Object int[] ($gen.Count + 1)
        for ($j = 0; $j -lt $gen.Count; $j++) {
            $new[$j] = $new[$j] -bxor $gen[$j]
            $new[$j + 1] = $new[$j + 1] -bxor (& $gmul $gen[$j] $exp[$i])
        }
        $gen = $new
    }
    $blocks = @()
    $pos = 0
    foreach ($g in $groups) {
        for ($n = 0; $n -lt $g.Num; $n++) {
            $blk = $cw[$pos..($pos + $g.Dcw - 1)]
            $pos += $g.Dcw
            $res = New-Object int[] $ecLen
            foreach ($b in $blk) {
                $factor = $b -bxor $res[0]
                for ($i = 0; $i -lt $ecLen - 1; $i++) { $res[$i] = $res[$i + 1] }
                $res[$ecLen - 1] = 0
                for ($i = 0; $i -lt $ecLen; $i++) {
                    $res[$i] = $res[$i] -bxor (& $gmul $gen[$i + 1] $factor)
                }
            }
            $blocks += [pscustomobject]@{ Data = $blk; Ec = $res }
        }
    }
    $finalBits = New-Object System.Collections.Generic.List[int]
    $maxBlk = 0
    foreach ($b in $blocks) { if ($b.Data.Count -gt $maxBlk) { $maxBlk = $b.Data.Count } }
    for ($i = 0; $i -lt $maxBlk; $i++) {
        foreach ($b in $blocks) {
            if ($i -lt $b.Data.Count) { & $put $b.Data[$i] 8 }
        }
    }
    for ($i = 0; $i -lt $ecLen; $i++) {
        foreach ($b in $blocks) { & $put $b.Ec[$i] 8 }
    }
    # $put dopisuje do $bits za wypelnieniem; koncowka to bity koncowe QR.
    for ($i = $cap; $i -lt $bits.Count; $i++) { $finalBits.Add($bits[$i]) }
    for ($i = 0; $i -lt $script:QrRemainder[$version]; $i++) { $finalBits.Add(0) }

    # macierz: -1 = puste, 0 = jasne, 1 = ciemne
    $size = 17 + 4 * $version
    $m = New-Object 'int[,]' $size, $size
    for ($r = 0; $r -lt $size; $r++) {
        for ($c = 0; $c -lt $size; $c++) { $m[$r, $c] = -1 }
    }
    $corners = @(
        [pscustomobject]@{ R = 0; C = 0 },
        [pscustomobject]@{ R = 0; C = $size - 7 },
        [pscustomobject]@{ R = $size - 7; C = 0 }
    )
    foreach ($corner in $corners) {
        for ($dr = -1; $dr -le 7; $dr++) {
            for ($dc = -1; $dc -le 7; $dc++) {
                $r = $corner.R + $dr; $c = $corner.C + $dc
                if ($r -lt 0 -or $r -ge $size -or $c -lt 0 -or $c -ge $size) { continue }
                if ($dr -eq -1 -or $dr -eq 7 -or $dc -eq -1 -or $dc -eq 7) { $m[$r, $c] = 0 }
                elseif ($dr -eq 0 -or $dr -eq 6 -or $dc -eq 0 -or $dc -eq 6) { $m[$r, $c] = 1 }
                elseif ($dr -ge 2 -and $dr -le 4 -and $dc -ge 2 -and $dc -le 4) { $m[$r, $c] = 1 }
                else { $m[$r, $c] = 0 }
            }
        }
    }
    for ($i = 8; $i -lt $size - 8; $i++) {
        $v = 0
        if ($i % 2 -eq 0) { $v = 1 }
        $m[6, $i] = $v; $m[$i, 6] = $v
    }
    foreach ($r in $script:QrAlign[$version]) {
        foreach ($c in $script:QrAlign[$version]) {
            if (($r -eq 6 -and $c -eq 6) -or ($r -eq 6 -and $c -eq $size - 7) -or
                ($r -eq $size - 7 -and $c -eq 6)) { continue }
            for ($dr = -2; $dr -le 2; $dr++) {
                for ($dc = -2; $dc -le 2; $dc++) {
                    $ring = [Math]::Max([Math]::Abs($dr), [Math]::Abs($dc))
                    if ($ring -eq 1) { $m[($r + $dr), ($c + $dc)] = 0 }
                    else { $m[($r + $dr), ($c + $dc)] = 1 }
                }
            }
        }
    }
    for ($i = 0; $i -lt 9; $i++) {
        if ($m[8, $i] -eq -1) { $m[8, $i] = 0 }
        if ($m[$i, 8] -eq -1) { $m[$i, 8] = 0 }
    }
    for ($i = 0; $i -lt 8; $i++) {
        if ($m[8, ($size - 1 - $i)] -eq -1) { $m[8, ($size - 1 - $i)] = 0 }
        if ($m[($size - 1 - $i), 8] -eq -1) { $m[($size - 1 - $i), 8] = 0 }
    }
    $m[($size - 8), 8] = 1
    if ($version -ge 7) {
        for ($i = 0; $i -lt 6; $i++) {
            for ($j = 0; $j -lt 3; $j++) {
                $m[$i, ($size - 11 + $j)] = 0
                $m[($size - 11 + $j), $i] = 0
            }
        }
    }
    # dane zygzakiem, maska 0: odwroc gdy (wiersz+kolumna) parzyste
    $idx = 0
    $upward = $true
    $col = $size - 1
    while ($col -gt 0) {
        if ($col -eq 6) { $col-- }
        if ($upward) { $rows = ($size - 1)..0 } else { $rows = 0..($size - 1) }
        foreach ($r in $rows) {
            foreach ($c in @($col, ($col - 1))) {
                if ($m[$r, $c] -eq -1) {
                    $bit = 0
                    if ($idx -lt $finalBits.Count) { $bit = $finalBits[$idx] }
                    $idx++
                    if (($r + $c) % 2 -eq 0) { $bit = $bit -bxor 1 }
                    $m[$r, $c] = $bit
                }
            }
        }
        $col -= 2
        $upward = -not $upward
    }
    # format: poziom M (00) + maska 000, BCH + maska 0x5412
    $fmtData = 0
    $rem = $fmtData
    for ($i = 0; $i -lt 10; $i++) {
        $rem = $rem -shl 1
        if ($rem -band 0x400) { $rem = $rem -bxor 0x537 }
    }
    $fmt = (($fmtData -shl 10) -bor ($rem -band 0x3FF)) -bxor 0x5412
    $fmtBits = @()
    for ($i = 14; $i -ge 0; $i--) { $fmtBits += (($fmt -shr $i) -band 1) }
    $posR = @(8, 8, 8, 8, 8, 8, 8, 8, 7, 5, 4, 3, 2, 1, 0)
    $posC = @(0, 1, 2, 3, 4, 5, 7, 8, 8, 8, 8, 8, 8, 8, 8)
    for ($i = 0; $i -lt 15; $i++) { $m[$posR[$i], $posC[$i]] = $fmtBits[$i] }
    for ($i = 0; $i -lt 7; $i++) { $m[($size - 1 - $i), 8] = $fmtBits[$i] }
    for ($i = 0; $i -lt 8; $i++) { $m[8, ($size - 8 + $i)] = $fmtBits[7 + $i] }
    $m[($size - 8), 8] = 1
    if ($version -ge 7) {
        $rem = $version
        for ($i = 0; $i -lt 12; $i++) {
            $rem = $rem -shl 1
            if ($rem -band 0x1000) { $rem = $rem -bxor 0x1F25 }
        }
        $ver = ($version -shl 12) -bor ($rem -band 0xFFF)
        for ($i = 0; $i -lt 18; $i++) {
            $bit = ($ver -shr $i) -band 1
            $m[[int][Math]::Floor($i / 3), ($size - 11 + ($i % 3))] = $bit
            $m[($size - 11 + ($i % 3)), [int][Math]::Floor($i / 3)] = $bit
        }
    }
    return @{ Version = $version; Size = $size; Matrix = $m }
}

function Show-QrTerminal($Qr) {
    $size = $Qr.Size
    $m = $Qr.Matrix
    $quiet = 2
    for ($r = -$quiet; $r -lt $size + $quiet; $r += 2) {
        $line = '  '
        for ($c = -$quiet; $c -lt $size + $quiet; $c++) {
            $top = 0; $bottom = 0
            if ($r -ge 0 -and $r -lt $size -and $c -ge 0 -and $c -lt $size) { $top = $m[$r, $c] }
            if (($r + 1) -ge 0 -and ($r + 1) -lt $size -and $c -ge 0 -and $c -lt $size) { $bottom = $m[($r + 1), $c] }
            if ($top -eq 1 -and $bottom -eq 1) { $line += [char]0x2588 }
            elseif ($top -eq 1) { $line += [char]0x2580 }
            elseif ($bottom -eq 1) { $line += [char]0x2584 }
            else { $line += ' ' }
        }
        Write-Host $line
    }
}

function Write-PairingHtml($Qr, [string]$Code, [string]$PairLink, [string]$BaseLink, [string]$ExpiresText, [bool]$PhoneQr) {
    $svg = ''
    if ($Qr) {
        $size = $Qr.Size
        $m = $Qr.Matrix
        $quiet = 2
        $total = $size + 2 * $quiet
        $rects = New-Object System.Text.StringBuilder
        for ($r = 0; $r -lt $size; $r++) {
            for ($c = 0; $c -lt $size; $c++) {
                if ($m[$r, $c] -eq 1) {
                    [void]$rects.Append("<rect x='$($c + $quiet)' y='$($r + $quiet)' width='1' height='1'/>")
                }
            }
        }
        $svg = "<svg viewBox='0 0 $total $total' fill='#000'>$($rects.ToString())</svg>"
    }
    if ($PhoneQr) {
        $title = 'Zeskanuj telefonem, aby polaczyc'
        $codeBlock = "<p>Kod parowania (wazny $ExpiresText):</p><p class='code'>$Code</p>" +
            '<p>Skan aparatem telefonu otwiera aplikacje OSA Proof i konczy parowanie. ' +
            'Tokenu w kodzie QR nie ma - leci dopiero po skanie, zaszyfrowany kluczem telefonu.</p>'
    } else {
        $title = 'Kod parowania recznego'
        $codeBlock = "<p>Kod parowania (wazny $ExpiresText):</p><p class='code'>$Code</p>" +
            '<p>Wpisz ten kod recznie w aplikacji: Ustawienia -&gt; MCP -&gt; Parowanie z PC.</p>'
    }
    $pairBlock = ''
    if ($PairLink) {
        $pairBlock = "<p>Link parowania (ten sam, co w kodzie QR):<br><a href='$PairLink'>$PairLink</a></p>"
    }
    $html = @"
<!DOCTYPE html>
<html lang="pl"><head><meta charset="utf-8">
<title>OSA Proof - parowanie</title>
<style>
body{font-family:system-ui,sans-serif;background:#111;color:#eee;text-align:center;padding:24px}
svg{background:#fff;width:min(80vw,420px);height:auto;border-radius:12px}
.code{font-size:42px;letter-spacing:4px;font-weight:700}
a{color:#7cc4ff;word-break:break-all}
</style></head><body>
<h1>$title</h1>
$svg
$codeBlock
$pairBlock
<p>Adres Twojej bazy:<br><a href="$BaseLink">$BaseLink</a></p>
<p>Ta strona lezy tylko na Twoim komputerze (data\parowanie.html).
Kod parowania jest jednorazowy i wygasa po 10 minutach.</p>
</body></html>
"@
    $path = Join-Path $script:DataDir 'parowanie.html'
    Set-Content -Path $path -Value $html -Encoding UTF8
    return $path
}

function Start-PhonePairingQr {
    # Kontrakt APK: backend (server/pairing.ts) generuje jednorazowy kod
    # i link osaproof://pair?d=... (adres bazy + adres zgloszenia + kod,
    # bez tokenu). Start tylko z tego komputera (localhost).
    # Zwraca obiekt {code, link, expiresAt} albo $null, gdy backend nie
    # ma kompletu OSA_PAIR_* albo adres bazy nie jest https.
    # Backend w Dockerze widzi ruch z hosta Windows przez NAT Dockera
    # (adres gateway, nie 127.0.0.1) i odrzuca /pair/start kodem 403 -
    # wtedy wolamy endpoint WEWNATRZ kontenera (docker exec, localhost
    # kontenera). /pair/start dalej nie jest otwarty na siec.
    $script:PairStartError = ''
    try {
        $r = Invoke-RestMethod -Uri "$script:BaseUrl/pair/start" -Method Post -TimeoutSec 10
        if ($r.link -and ([string]$r.link).StartsWith('osaproof://pair')) { return $r }
        $script:PairStartError = 'backend odpowiedzial bez linku osaproof://pair'
    } catch {
        $script:PairStartError = Get-ActionError $_
    }
    if ((Get-DockerState) -eq 'dziala') {
        $running = (& docker ps --filter "name=^/osa-proof-backend$" --format '{{.Names}}' 2>$null)
        if ($running) {
            $js = "const r=await fetch('http://127.0.0.1:$Port/pair/start',{method:'POST'});console.log(await r.text())"
            try {
                $raw = & docker exec osa-proof-backend bun -e $js 2>$null
                if ($LASTEXITCODE -eq 0 -and $raw) {
                    $r = ($raw -join "`n") | ConvertFrom-Json
                    if ($r.link -and ([string]$r.link).StartsWith('osaproof://pair')) { return $r }
                    if ($r.error) { $script:PairStartError = [string]$r.error }
                }
            } catch {
                $script:PairStartError = Get-ActionError $_
            }
        }
    }
    return $null
}

function Test-BridgeCors {
    # Apka (Capacitor) dziala z originu https://localhost. Jesli bridge
    # NeurOSA nie ma tego originu w MCP_HTTP_ALLOWED_ORIGINS, preflight
    # CORS pada (403) i telefon konczy parowanie bledem mimo dobrego
    # tokenu. Sprawdzamy sam preflight (bez tokenu) i mowimy wprost,
    # co dopisac w konfiguracji bridge'a (zyje poza tym repo).
    if (-not $script:PairMcpUrl) { return }
    try {
        $resp = Invoke-WebRequest -Uri $script:PairMcpUrl -Method Options -TimeoutSec 10 -UseBasicParsing -Headers @{
            Origin = 'https://localhost'
            'Access-Control-Request-Method' = 'POST'
            'Access-Control-Request-Headers' = 'authorization,content-type,mcp-protocol-version'
        }
        $acao = [string]$resp.Headers['Access-Control-Allow-Origin']
        if ($acao -eq 'https://localhost' -or $acao -eq '*') { return }
        Warn "Bridge nie potwierdza originu aplikacji (CORS). Telefon moze odrzucic polaczenie."
    } catch {
        Warn "Bridge odrzuca preflight CORS z aplikacji (origin https://localhost)."
    }
    Say "  Dopisz do MCP_HTTP_ALLOWED_ORIGINS bridge'a NeurOSA:"
    Say "  https://localhost,http://localhost,capacitor://localhost"
    Say "  i odtworz kontener bridge'a. Szczegoly: scripts\README-PC.md."
}

# ------------------------------------------------------------------ adresy

function Get-TailscaleHttpsAddress {
    # Adres https backendu z Tailscale Serve/Funnel (np.
    # https://komputer.tailXXXX.ts.net:8443 -> 127.0.0.1:8787).
    # Apka wymaga https dla adresu zgloszenia (/pair/claim), wiec sam
    # adres http://<tailscale-ip>:8787 nie wystarczy. Jesli Serve dla
    # portu backendu nie istnieje, probujemy postawic go na 8443
    # (tylko tailnet, nie publiczny Funnel). Zwraca $null, gdy sie nie da.
    if (-not (Test-Command 'tailscale')) { return $null }
    foreach ($attempt in 1..2) {
        try {
            $status = (& tailscale serve status 2>$null) -join "`n"
            $pattern = '(https://[^\s]+)\s*\(Funnel on\)|https://[^\s]+'
            $current = ''
            foreach ($line in ($status -split "`n")) {
                if ($line -match '^(https://\S+)') { $current = $Matches[1] }
                if ($current -and $line -match "proxy http://127\.0\.0\.1:$Port(\s|$)") {
                    return @{ Url = $current.TrimEnd('/'); Kind = 'Tailscale https' }
                }
            }
        } catch { }
        if ($attempt -eq 1) {
            try {
                & tailscale serve --bg --https=8443 "http://127.0.0.1:$Port" 2>$null | Out-Null
                if ($LASTEXITCODE -ne 0) { return $null }
            } catch { return $null }
        }
    }
    return $null
}

function Get-PhoneAddress {
    # Adres, pod ktorym telefon zobaczy baze: najpierw https przez
    # Tailscale Serve (wymagany przez apke), potem Tailscale http
    # (dziala tez poza domem, ale parowanie QR moze wymagac https),
    # na koncu siec domowa.
    $https = Get-TailscaleHttpsAddress
    if ($https) { return $https }
    if (Test-Command 'tailscale') {
        try {
            $ip = (& tailscale ip -4 2>$null | Select-Object -First 1)
            if ($ip -and $ip.Trim() -match '^\d+\.\d+\.\d+\.\d+$') {
                return @{ Url = "http://$($ip.Trim()):$Port"; Kind = 'Tailscale' }
            }
        } catch { }
    }
    try {
        $addrs = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
            Where-Object {
                $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and
                $_.IPAddress -notlike '100.*'
            } |
            Sort-Object @{ Expression = {
                if ($_.IPAddress -like '192.168.*') { 0 }
                elseif ($_.IPAddress -like '10.*') { 1 }
                else { 2 }
            } }
        if ($addrs) {
            $ip = ($addrs | Select-Object -First 1).IPAddress
            return @{ Url = "http://${ip}:$Port"; Kind = 'siec domowa' }
        }
    } catch { }
    return @{ Url = $script:BaseUrl; Kind = 'tylko ten komputer' }
}

# ---------------------------------------------------------------- parowanie

function Start-Pairing([bool]$BridgeRunning) {
    Step "Krok 3 z 3: parowanie z telefonem"
    if ($CheckOnly) {
        Say "Tryb tylko-sprawdz: nie generuje kodu parowania."
        return
    }
    if ($BridgeUrl) {
        try {
            Invoke-OsaAction 'updateMcpSettings' @{ url = $BridgeUrl } | Out-Null
            Ok "Zapisalem adres bridge'a w bazie."
        } catch {
            Warn "Nie udalo sie zapisac adresu bridge'a: $(Get-ActionError $_)"
        }
    }
    $pairing = $null
    try {
        $pairing = Invoke-OsaAction 'startMcpTokenPairing' @{ gateApproved = $true }
    } catch {
        $msg = Get-ActionError $_
        Bad "Nie udalo sie wygenerowac kodu parowania: $msg"
        if ($msg -match 'Zaloguj|401|Unauthorized') {
            Say "Wyglada na to, ze baza dziala z innym kluczem niz data\api-token.txt"
            Say "(np. uruchomiona recznie). Zatrzymaj baze i kliknij skrypt jeszcze raz -"
            Say "postawi ja z wlasciwym kluczem."
        } else {
            Say "Baza dziala, ale parowanie trzeba powtorzyc. Kliknij skrypt jeszcze raz."
        }
        return
    }
    $code = [string]$pairing.pairingCode
    $expires = [DateTime]::Parse([string]$pairing.expiresAt).ToLocalTime()
    $expiresText = "do $($expires.ToString('HH:mm'))"
    $mcpUrl = ''
    if ($pairing.mcp -and $pairing.mcp.url) { $mcpUrl = [string]$pairing.mcp.url }

    if ($mcpUrl) { $script:PairMcpUrl = $mcpUrl }
    $autoPaired = $false
    $bridgeToken = $null
    if ($BridgeRunning -or (Get-DockerState) -eq 'dziala') {
        $bridgeToken = Get-BridgeToken
    }
    if ($bridgeToken) { $script:PairToken = $bridgeToken }
    if ($bridgeToken -and $mcpUrl) {
        Say "Znalazlem klucz bridge'a w jego konfiguracji (nie pokazuje go)."
        Say "Szyfruje go jednorazowym kluczem i koncze parowanie sam..."
        $cipher = Protect-TokenForPairing $bridgeToken ([string]$pairing.publicKeyPem)
        $bridgeToken = $null
        if ($cipher) {
            try {
                $result = Invoke-OsaAction 'completeMcpEncryptedTokenPairing' @{
                    pairingCode = $code
                    encryptedToken = $cipher
                }
                if ($result.ok -and $result.status -eq 'working') {
                    $autoPaired = $true
                    Ok "Sparowano. Bridge NeurOSA dziala z Twoja baza (narzedzi: $($result.tools.Count))."
                } else {
                    Warn "Baza odrzucila klucz bridge'a: $($result.detail)"
                    Say "Kod ponizej jest nowy - sparuj recznie z telefonu albo kliknij jeszcze raz."
                    $pairing = Invoke-OsaAction 'startMcpTokenPairing' @{ gateApproved = $true }
                    $code = [string]$pairing.pairingCode
                    $expires = [DateTime]::Parse([string]$pairing.expiresAt).ToLocalTime()
                    $expiresText = "do $($expires.ToString('HH:mm'))"
                }
            } catch {
                Warn "Automatyczne parowanie sie nie udalo: $(Get-ActionError $_)"
                Say "Generuje nowy kod do parowania recznego."
                try {
                    $pairing = Invoke-OsaAction 'startMcpTokenPairing' @{ gateApproved = $true }
                    $code = [string]$pairing.pairingCode
                    $expires = [DateTime]::Parse([string]$pairing.expiresAt).ToLocalTime()
                    $expiresText = "do $($expires.ToString('HH:mm'))"
                } catch {
                    Bad "Nie udalo sie wygenerowac nowego kodu: $(Get-ActionError $_)"
                    return
                }
            }
        } else {
            Warn "Ten PowerShell jest za stary, zeby sam zaszyfrowac klucz (potrzebny PowerShell 7)."
            Say "Sparuj kodem z telefonu - instrukcja pod kodem QR."
        }
    } elseif ($bridgeToken -and -not $mcpUrl) {
        Warn "Baza nie zna jeszcze adresu bridge'a, wiec nie moge dokonczyc parowania sam."
        Say "Uruchom skrypt z adresem bridge'a, np.:"
        Say "  .\scripts\Start-OSAProof.ps1 -BridgeUrl https://twoj-adres/mcp"
        Say "albo wpisz adres w aplikacji: Ustawienia -> MCP. Kod ponizej dziala od razu po wpisaniu adresu."
    } elseif ($BridgeRunning) {
        Warn "Nie znalazlem klucza bridge'a w jego konfiguracji, wiec nie dokoncze parowania sam."
        Say "Sparuj kodem z telefonu - instrukcja pod kodem QR."
    }

    if ($env:OSA_PAIR_PUBLIC_URL) {
        $phone = @{ Url = $env:OSA_PAIR_PUBLIC_URL.Trim().TrimEnd('/'); Kind = 'OSA_PAIR_PUBLIC_URL' }
    } else {
        $phone = Get-PhoneAddress
    }
    $script:PhoneUrl = $phone.Url
    Test-BridgeCors

    # Kod QR dla telefonu: link osaproof://pair z backendu (kontrakt APK).
    # Jesli backend wystartowal bez OSA_PAIR_*, a znamy juz adres bazy
    # i token, restartujemy baze uruchomiona przez ten skrypt i probujemy
    # jeszcze raz. Backend uruchomiony recznie zostawiamy w spokoju -
    # wtedy zostaje kod reczny i wskazowka ponizej.
    $phonePairing = Start-PhonePairingQr
    if (-not $phonePairing -and $script:PairToken -and $script:PairMcpUrl -and
        $script:BackendStartedByScript -and -not $LocalOnly) {
        if (Restart-BackendForPairing) {
            $phonePairing = Start-PhonePairingQr
            if (-not $autoPaired) {
                # Restart uniewaznil kod reczny - generujemy swiezy.
                try {
                    $pairing = Invoke-OsaAction 'startMcpTokenPairing' @{ gateApproved = $true }
                    $code = [string]$pairing.pairingCode
                    $expires = [DateTime]::Parse([string]$pairing.expiresAt).ToLocalTime()
                    $expiresText = "do $($expires.ToString('HH:mm'))"
                } catch { }
            }
        }
    }

    $qr = $null
    $pairLink = ''
    if ($phonePairing) {
        $pairLink = [string]$phonePairing.link
        $code = [string]$phonePairing.code
        $expires = [DateTime]::Parse([string]$phonePairing.expiresAt).ToLocalTime()
        $expiresText = "do $($expires.ToString('HH:mm'))"
        Say ""
        Say "Zeskanuj telefonem - skan otwiera aplikacje OSA Proof i konczy parowanie"
        Say "(kod jednorazowy, wazny $expiresText; tokenu w kodzie QR nie ma):"
        try { $qr = New-QrMatrix $pairLink } catch {
            Warn "Link parowania jest za dlugi na kod QR w tym skrypcie."
            Say "Otworz ten link na telefonie albo wpisz kod recznie w aplikacji:"
            Say "  $pairLink"
        }
        if ($qr) { Show-QrTerminal $qr }
        Say "Kod parowania: $code   (jednorazowy, wazny $expiresText)"
    } else {
        # Fallback: backend nie moze wystawic linku osaproof://pair
        # (brak adresu bazy https / tokenu bridge'a w jego env, albo baza
        # dziala z recznego startu). QR prowadzi wtedy tylko do adresu
        # bazy, a parowanie konczy kod wpisany recznie w aplikacji.
        Warn "Nie moge wystawic kodu QR parowania telefonu (osaproof://pair)."
        if (-not $script:PairMcpUrl) {
            Say "Baza nie zna adresu bridge'a. Podaj go raz: -BridgeUrl https://twoj-adres/mcp"
        } elseif (-not $script:PairToken) {
            Say "Nie znalazlem klucza bridge'a, wiec telefon nie dostanie go po skanie."
        } elseif (-not $script:BackendStartedByScript) {
            Say "Baza dziala z wczesniejszego startu, bez ustawien parowania telefonu."
            Say "Zatrzymaj baze i kliknij skrypt jeszcze raz - postawi ja z parowaniem QR."
        } elseif ($script:PhoneUrl -notlike 'https://*') {
            Say "Adres zgloszenia musi zaczynac sie od https://, zeby telefon polaczyl sie bezpiecznie."
            Say "Postaw Tailscale Serve: tailscale serve --bg --https=8443 http://127.0.0.1:$Port"
            Say "albo ustaw OSA_PAIR_PUBLIC_URL=https://twoj-adres i kliknij skrypt jeszcze raz."
        } elseif ($script:PairStartError) {
            Say "Backend odrzucil start parowania: $script:PairStartError"
        } else {
            Say "Adres bazy musi zaczynac sie od https://, zeby telefon polaczyl sie bezpiecznie."
        }
        Say ""
        Say "Zeskanuj, aby otworzyc adres bazy na telefonie, i wpisz kod recznie"
        Say "w aplikacji: Ustawienia -> MCP -> Parowanie z PC (kod wazny $expiresText):"
        try { $qr = New-QrMatrix $phone.Url } catch { $qr = $null }
        if ($qr) { Show-QrTerminal $qr }
        Say "Kod parowania: $code   (jednorazowy, wazny $expiresText)"
    }
    Say "Adres Twojej bazy dla telefonu ($($phone.Kind)): $($phone.Url)"
    if ($phone.Kind -eq 'siec domowa') {
        Warn "Telefon musi byc w tej samej sieci Wi-Fi co komputer."
        Say "Poza domem uzyj Tailscale (telefon i komputer w tej samej sieci Tailscale)."
    }
    if ($LocalOnly) {
        Warn "Tryb -LocalOnly: baza slucha tylko na tym komputerze, telefon jej nie zobaczy."
    }
    $htmlPath = Write-PairingHtml $qr $code $pairLink $phone.Url $expiresText ([bool]$phonePairing)
    Say "Wiekszy kod QR w przegladarce: $htmlPath"
    if (-not $NoBrowser) {
        try { Start-Process $htmlPath | Out-Null } catch { }
    }
}

# --------------------------------------------------------------------- main

function Main {
    Say "OSA Proof na Twoim komputerze - start jednym kliknieciem"
    Say "----------------------------------------------------------"
    if (-not (Test-Path (Join-Path $script:Root 'server'))) {
        Bad "Nie widze folderu bazy obok skryptu. Uruchom skrypt z folderu projektu OSA Proof (scripts\Start-OSAProof.ps1)."
        exit 1
    }
    $script:ApiToken = Get-OrCreateApiToken
    $backendOk = Start-Backend
    if (-not $backendOk) {
        if ($CheckOnly) { exit 2 }
        exit 1
    }
    $bridgeOk = Start-Bridge
    Start-Pairing $bridgeOk
    Say ""
    Ok "Gotowe. Baza dziala na porcie $Port. Zamkniecie tego okna niczego nie wylacza."
    Say "Aby zatrzymac baze: zamknij proces Bun/Node albo: docker stop osa-proof-backend"
}

if ($MyInvocation.InvocationName -ne '.') {
    Main
}
