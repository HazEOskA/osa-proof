@echo off
chcp 65001 >nul
title OSA Proof - start
rem OSA Proof na komputerze: kliknij dwa razy, reszta dzieje sie sama.
rem Woli PowerShell 7 (pwsh) - umie sam dokonczyc parowanie bazy z bridge'em.
rem Kod QR parowania telefonu (osaproof://pair) dziala w obu powlokach.
rem Bez pwsh uzywa wbudowanego Windows PowerShell.
setlocal
cd /d "%~dp0.."
where pwsh >nul 2>nul
if %errorlevel%==0 (
    pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-OSAProof.ps1" %*
) else (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-OSAProof.ps1" %*
)
echo.
echo Nacisnij dowolny klawisz, aby zamknac to okno.
echo (Zamkniecie okna NIE wylacza bazy.)
pause >nul
endlocal
