@echo off
setlocal EnableExtensions
title Target Acquisition - Instant Online Host (Cloudflare Tunnel)

cd /d "%~dp0.."

:: Ensure Node.js is on PATH
where node >nul 2>&1
if errorlevel 1 (
  if exist "C:\Program Files\nodejs\node.exe" (
    set "PATH=C:\Program Files\nodejs;%PATH%"
  )
)

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js was not found. Install Node.js 20+ from https://nodejs.org
  pause
  exit /b 1
)

:: Locate cloudflared
set "CLOUDFLARED="
where cloudflared >nul 2>&1
if not errorlevel 1 (
  for /f "delims=" %%i in ('where cloudflared') do if not defined CLOUDFLARED set "CLOUDFLARED=%%i"
)
if not defined CLOUDFLARED if exist "C:\Program Files (x86)\cloudflared\cloudflared.exe" set "CLOUDFLARED=C:\Program Files (x86)\cloudflared\cloudflared.exe"
if not defined CLOUDFLARED if exist "C:\Program Files\cloudflared\cloudflared.exe" set "CLOUDFLARED=C:\Program Files\cloudflared\cloudflared.exe"
if not defined CLOUDFLARED if exist "%LOCALAPPDATA%\cloudflared\cloudflared.exe" set "CLOUDFLARED=%LOCALAPPDATA%\cloudflared\cloudflared.exe"

if not defined CLOUDFLARED (
  echo [ERROR] cloudflared was not found!
  echo Install it free with: winget install Cloudflare.cloudflared
  pause
  exit /b 1
)

:: Build dist/ automatically if not built yet
if not exist "dist\index.html" (
  echo [BUILD] Building Target Acquisition production frontend...
  call npm.cmd run build
  if errorlevel 1 (
    echo [ERROR] Build failed. Fix errors above and retry.
    pause
    exit /b 1
  )
)

echo.
echo ========================================================================
echo  TARGET ACQUISITION // INSTANT ONLINE HOST
echo ========================================================================
echo  Starting 60Hz game server on http://127.0.0.1:8080 ...
echo  Opening free Cloudflare Quick Tunnel...
echo  Keep this window open while playing. Press Ctrl+C to stop.
echo ========================================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$port = 8080; " ^
  "$serverProc = $null; " ^
  "$alreadyRunning = $false; " ^
  "try { $r = Invoke-RestMethod -Uri ('http://127.0.0.1:' + $port + '/healthz') -TimeoutSec 2; if ($r.ok) { $alreadyRunning = $true } } catch {}; " ^
  "if (-not $alreadyRunning) { " ^
  "  $serverProc = Start-Process -FilePath 'node' -ArgumentList '.\node_modules\tsx\dist\cli.mjs', 'server/index.ts' -PassThru -NoNewWindow; " ^
  "  for ($i = 0; $i -lt 30; $i++) { " ^
  "    Start-Sleep -Milliseconds 300; " ^
  "    try { $r = Invoke-RestMethod -Uri ('http://127.0.0.1:' + $port + '/healthz') -TimeoutSec 1; if ($r.ok) { break } } catch {} " ^
  "  } " ^
  "} else { Write-Host '[SERVER] Reusing already-running server on http://127.0.0.1:8080' -ForegroundColor Cyan }; " ^
  "try { " ^
  "  $cf = $env:CLOUDFLARED; " ^
  "  $printed = $false; " ^
  "  & $cf tunnel --url ('http://127.0.0.1:' + $port) 2>&1 | ForEach-Object { " ^
  "    $line = $_.ToString(); " ^
  "    if (-not $printed -and $line -match '(https://[a-zA-Z0-9-]+\.trycloudflare\.com)') { " ^
  "      $url = $Matches[1]; " ^
  "      $printed = $true; " ^
  "      Write-Host ''; " ^
  "      Write-Host '  ******************************************************************' -ForegroundColor Green; " ^
  "      Write-Host ('  PUBLIC ONLINE URL:  ' + $url) -ForegroundColor Green; " ^
  "      Write-Host '  Share this link with anyone to play multiplayer online!' -ForegroundColor Yellow; " ^
  "      Write-Host '  ******************************************************************' -ForegroundColor Green; " ^
  "      Write-Host ''; " ^
  "    } " ^
  "    Write-Host $line " ^
  "  } " ^
  "} finally { " ^
  "  if ($serverProc -and -not $serverProc.HasExited) { Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue } " ^
  "}"

pause
exit /b 0
