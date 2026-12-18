$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (!(Test-Path '.dev.vars')) { throw 'Speechify key is not configured. Run SETUP_PITCHREEL.ps1 first.' }
if (!(Test-Path 'node_modules')) { throw 'Dependencies are missing. Run SETUP_PITCHREEL.ps1 first.' }
Write-Host 'Starting PitchReel. Open http://localhost:5173 when the app is ready.' -ForegroundColor Green
npm run dev
