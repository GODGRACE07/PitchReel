# PitchReel one-time setup and verification for Windows PowerShell 5.1+
# - Installs project dependencies and Chromium for local real-site capture.
# - Authenticates Wrangler with Cloudflare (browser sign-in if needed).
# - Prompts securely for a Speechify API key and stores it in ignored .dev.vars.
# - Runs type, build, unit, API-proxy, browser and local media checks.
# - Exercises the real Cloudflare AI and Speechify APIs only after explicit prompts.
# - Optionally deploys the Worker and static site, including the Speechify secret.

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$ProjectRoot = $PSScriptRoot
Set-Location $ProjectRoot
$LogDir = Join-Path $ProjectRoot 'test-output'
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$livePassed = $false

function Write-Step([string]$Text) { Write-Host "`n=== $Text ===" -ForegroundColor Cyan }
function Invoke-Checked([string]$Label, [scriptblock]$Command) {
    Write-Host "`n$Label" -ForegroundColor Yellow
    & $Command
    if ($LASTEXITCODE -ne 0) { throw "$Label failed with exit code $LASTEXITCODE." }
}
function ConvertTo-PlainText([Security.SecureString]$SecureValue) {
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecureValue)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

try {
    Write-Host 'PITCHREEL SETUP + VERIFICATION' -ForegroundColor Green
    Write-Host 'This script keeps provider keys out of chat and out of frontend code.'

    if (!(Test-Path (Join-Path $ProjectRoot 'package.json')) -or !(Test-Path (Join-Path $ProjectRoot 'wrangler.toml'))) {
        throw 'Run this script from the root of the supplied PitchReel project folder.'
    }

    Write-Step 'Check Node.js and npm'
    $nodeVersionText = (& node --version 2>$null)
    if ($LASTEXITCODE -ne 0 -or $nodeVersionText -notmatch '^v(\d+)\.(\d+)\.(\d+)') {
        throw 'Node.js 22.12 or newer is required. Install the current Node.js LTS release, then run this script again.'
    }
    $major = [int]$Matches[1]; $minor = [int]$Matches[2]
    if ($major -lt 22 -or ($major -eq 22 -and $minor -lt 12)) { throw "Node.js 22.12 or newer is required. Detected $nodeVersionText." }
    Write-Host "Node $nodeVersionText detected."
    & npm --version
    if ($LASTEXITCODE -ne 0) { throw 'npm is not available. Reinstall Node.js with npm included.' }

    Write-Step 'Install project dependencies'
    if (Test-Path (Join-Path $ProjectRoot 'package-lock.json')) {
        Invoke-Checked 'npm ci' { npm ci }
    } else {
        Invoke-Checked 'npm install' { npm install }
    }

    Write-Step 'Configure the installed Microsoft Edge browser for Playwright'
    $EdgeCandidates = @(
        "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
        "$([Environment]::GetEnvironmentVariable('ProgramFiles(x86)'))\Microsoft\Edge\Application\msedge.exe",
        "$env:LOCALAPPDATA\Microsoft\Edge\Application\msedge.exe"
    )
    $EdgePath = $EdgeCandidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

    if ($EdgePath) {
        $env:PLAYWRIGHT_CHANNEL = 'msedge'
        $EnvPath = Join-Path $ProjectRoot '.env'
        $EnvLines = @()
        if (Test-Path $EnvPath) { $EnvLines = @(Get-Content $EnvPath) }
        $EnvLines = @($EnvLines | Where-Object { $_ -notmatch '^\s*PLAYWRIGHT_CHANNEL\s*=' })
        $EnvLines += 'PLAYWRIGHT_CHANNEL=msedge'
        [IO.File]::WriteAllText($EnvPath, (($EnvLines -join "`r`n") + "`r`n"), (New-Object System.Text.UTF8Encoding($false)))
        Write-Host "PASS: Using installed Edge: $EdgePath" -ForegroundColor Green
    } else {
        $env:PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT = '120000'
        Invoke-Checked 'Playwright Chromium installation with extended download timeout' { npx playwright install chromium }
    }

    Write-Step 'Connect this project to your Cloudflare account'
    $whoamiOutput = @(& npx wrangler whoami 2>&1)
    $whoamiCode = $LASTEXITCODE
    if ($whoamiCode -ne 0) {
        Write-Host 'Wrangler is not authenticated yet. A Cloudflare browser sign-in will open.' -ForegroundColor Yellow
        Invoke-Checked 'Cloudflare Wrangler login' { npx wrangler login }
        Invoke-Checked 'Verify Cloudflare login' { npx wrangler whoami }
    } else {
        $whoamiOutput | ForEach-Object { Write-Host $_ }
    }

    Write-Step 'Configure the Speechify key for local development'
    $DevVarsPath = Join-Path $ProjectRoot '.dev.vars'
    $keepExisting = $false
    if (Test-Path $DevVarsPath) {
        $choice = Read-Host 'A local .dev.vars file already exists. Keep its current Speechify key? (Y/N)'
        $keepExisting = ($choice -match '^(Y|YES)$')
    }
    if (-not $keepExisting) {
        Write-Host 'Paste the Speechify API key into the hidden secure prompt. It will not be displayed.' -ForegroundColor Yellow
        $secureKey = Read-Host 'Speechify API key' -AsSecureString
        if ($secureKey.Length -lt 12) { throw 'The Speechify key looks too short. Check that you copied the API key, not the dashboard URL.' }
        $plainKey = ConvertTo-PlainText $secureKey
        if ($plainKey -match '[\r\n]') { throw 'The API key contains a line break. Copy only the key value.' }
        $escapedKey = $plainKey.Replace('\','\\').Replace('"','\"')
        # Preserve any other existing local Worker variables; replace only Speechify's entry.
        $otherLines = @()
        if (Test-Path $DevVarsPath) {
            $otherLines = @(Get-Content $DevVarsPath | Where-Object { $_ -notmatch '^\s*SPEECHIFY_API_KEY\s*=' })
        }
        $allLines = @($otherLines) + ('SPEECHIFY_API_KEY="' + $escapedKey + '"')
        $contents = ($allLines -join "`r`n") + "`r`n"
        [System.IO.File]::WriteAllText($DevVarsPath, $contents, (New-Object System.Text.UTF8Encoding($false)))
        $plainKey = $null; $escapedKey = $null; $contents = $null; $allLines = $null; $otherLines = $null; $secureKey = $null
        Write-Host 'Speechify key stored in the ignored local .dev.vars file. Other existing Worker variables were preserved.' -ForegroundColor Green
        try {
            $identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
            & icacls $DevVarsPath /inheritance:r /grant:r "${identity}:(R,W)" | Out-Null
            if ($LASTEXITCODE -ne 0) { Write-Warning 'Could not tighten .dev.vars file permissions. It is still excluded by .gitignore; check your Windows file permissions.' }
        } catch { Write-Warning 'Could not apply an extra Windows ACL to .dev.vars.' }
    } else {
        $existingContent = Get-Content $DevVarsPath -Raw
        if ($existingContent -notmatch '(?m)^\s*SPEECHIFY_API_KEY\s*=\s*.+') { throw 'The existing .dev.vars file does not contain SPEECHIFY_API_KEY. Rerun and replace it.' }
    }

    Write-Step 'Validate Wrangler configuration and generated Worker types'
    Invoke-Checked 'wrangler types' { npx wrangler types }

    Write-Step 'Run static type checks'
    Invoke-Checked 'TypeScript application + Cloudflare Worker checks' { npm run typecheck }

    Write-Step 'Build the production web application'
    Invoke-Checked 'Vite production build' { npm run build }

    Write-Step 'Run automated regression tests'
    Invoke-Checked 'API and security smoke tests' { npm run test:smoke }
    Invoke-Checked 'Legacy Groq utility regression tests' { npm run test:groq }
    Invoke-Checked 'Cloudflare Worker runtime and shared-quota tests' { npm run test:worker }
    Invoke-Checked 'Local Node-to-Worker integration contract tests' { npm run test:integrations }
    Invoke-Checked 'Local FFmpeg media conversion test' { npm run test:media }
    Invoke-Checked 'Desktop and mobile browser UI smoke tests' { npm run test:browser }

    Write-Step 'Live Cloudflare AI and Speechify connection check'
    $runLive = Read-Host 'Run live service checks now? This calls Cloudflare Workers AI once and retrieves Speechify voices. (Y/N)'
    if ($runLive -match '^(Y|YES)$') {
        $wranglerJs = Join-Path $ProjectRoot 'node_modules\wrangler\bin\wrangler.js'
        $workerLog = Join-Path $LogDir 'wrangler-live-check.log'
        $workerErr = Join-Path $LogDir 'wrangler-live-check-error.log'
        $persistPath = Join-Path $LogDir ('wrangler-live-check-state-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
        $workerProcess = $null
        try {
            $arguments = '"' + $wranglerJs + '" dev --ip 127.0.0.1 --port 8787 --persist-to "' + $persistPath + '"'
            $workerProcess = Start-Process -FilePath 'node.exe' -ArgumentList $arguments -WorkingDirectory $ProjectRoot -PassThru -WindowStyle Hidden -RedirectStandardOutput $workerLog -RedirectStandardError $workerErr
            $ready = $false
            for ($i=0; $i -lt 120; $i++) {
                if ($workerProcess.HasExited) { throw "Local Cloudflare Worker stopped during startup. See $workerLog and $workerErr." }
                try { $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8787/api/health' -TimeoutSec 3; if ($health.ok) { $ready = $true; break } } catch {}
                Start-Sleep -Milliseconds 750
            }
            if (-not $ready) { throw "Local Cloudflare Worker did not become ready. See $workerLog and $workerErr." }
            if (-not $health.workersAiConfigured) { throw 'The Cloudflare AI binding is missing. Confirm [ai] binding="AI" is present in wrangler.toml.' }
            if (-not $health.speechifyConfigured) { throw 'The Worker cannot read SPEECHIFY_API_KEY from .dev.vars.' }
            Write-Host 'PASS: Cloudflare AI binding and Speechify secret are present.' -ForegroundColor Green

            $scriptBody = @{
                name = 'PitchReel Integration Check'
                summary = 'A demo application for checking reliable product narration and website capture.'
                problem = 'Product builders need a clear way to explain the actual features of their applications.'
                solution = 'The app turns verified product evidence into a concise narrated demonstration.'
                audience = 'hackathon judges and product teams'
                features = @('Evidence-based project summary','Real website screenshots','Narration and timed captions')
                description = 'Use these facts only. This is a live integration check, not a real customer project.'
                screenshots = @()
            } | ConvertTo-Json -Depth 6
            $scriptResult = Invoke-RestMethod -Uri 'http://127.0.0.1:8787/api/script' -Method Post -ContentType 'application/json' -Body $scriptBody -TimeoutSec 90
            if (-not $scriptResult.aiGenerated -or $scriptResult.aiProvider -notmatch 'Cloudflare Workers AI') {
                throw "Cloudflare AI did not return a generated script. Provider: $($scriptResult.aiProvider). Check $workerLog."
            }
            if ([string]::IsNullOrWhiteSpace($scriptResult.script)) { throw 'Cloudflare AI returned an empty script.' }
            if ($scriptResult.script.Length -lt 1300) { throw "Cloudflare AI returned a short draft ($($scriptResult.script.Length) characters), below PitchReel's 1,300-character acceptance minimum. Try the live check again." }
            if ($scriptResult.script.Length -gt 1700) { throw "Live AI script exceeded 1,700 characters ($($scriptResult.script.Length))." }
            Write-Host "PASS: Workers AI generated a $($scriptResult.script.Length)-character project narration." -ForegroundColor Green

            $voices = Invoke-RestMethod -Uri 'http://127.0.0.1:8787/api/voices' -TimeoutSec 30
            if (-not $voices.voices -or $voices.voices.Count -lt 1) { throw 'Speechify authenticated but returned no English shared voices for Simba 3.5.' }
            Write-Host "PASS: Speechify returned $($voices.voices.Count) available voice(s)." -ForegroundColor Green

            $runTts = Read-Host 'Generate a short 1-time Speechify audio sample to verify actual MP3 output? It consumes roughly 95 Speechify characters. (Y/N)'
            if ($runTts -match '^(Y|YES)$') {
                $sampleBody = @{ script = 'This is a short PitchReel voice check. The product story is clear, natural, and easy to follow.'; voice = $voices.voices[0].id; language = $voices.voices[0].locale } | ConvertTo-Json -Compress
                $tts = Invoke-RestMethod -Uri 'http://127.0.0.1:8787/api/tts' -Method Post -ContentType 'application/json' -Body $sampleBody -TimeoutSec 120
                if ($tts.provider -ne 'Speechify' -or $tts.mimeType -ne 'audio/mpeg' -or [string]::IsNullOrWhiteSpace($tts.audio)) { throw 'Speechify did not return valid MP3 audio through the PitchReel Worker.' }
                $audioBytes = [Convert]::FromBase64String($tts.audio)
                $samplePath = Join-Path $LogDir 'speechify-live-sample.mp3'
                [System.IO.File]::WriteAllBytes($samplePath, $audioBytes)
                Write-Host "PASS: Speechify generated an MP3 sample ($($audioBytes.Length) bytes) with $($tts.billableCharacters) billable characters." -ForegroundColor Green
                $livePassed = $true
            } else {
                Write-Warning 'Speechify voice catalogue passed; actual synthesis was skipped by choice.'
            }
        } finally {
            if ($workerProcess -and -not $workerProcess.HasExited) { Stop-Process -Id $workerProcess.Id -Force -ErrorAction SilentlyContinue }
        }
    } else {
        Write-Warning 'Live provider tests were skipped. The automated mock tests do not verify your Cloudflare account or Speechify key.'
    }

    Write-Step 'Optional Cloudflare deployment'
    if ($livePassed) {
        $deploy = Read-Host 'Deploy PitchReel Worker + built website to Cloudflare now? This publishes the app. (Y/N)'
        if ($deploy -match '^(Y|YES)$') {
            Invoke-Checked 'Deploy Worker, assets, Durable Object migration and encrypted Speechify secret' { npx wrangler deploy --secrets-file .dev.vars }
            Write-Host 'Cloudflare deployment command succeeded. Check the deployed URL and run the public acceptance test before sharing it.' -ForegroundColor Green
        } else {
            Write-Host 'Deployment skipped. You can run START_PITCHREEL.ps1 to use the local development environment.' -ForegroundColor Yellow
        }
    } else {
        Write-Warning 'Deployment was not offered because the live Cloudflare AI + Speechify MP3 test did not pass. Run setup again and complete the live checks before publishing.'
    }

    Write-Step 'Setup summary'
    Write-Host 'PASS: Dependencies, local Chromium, Cloudflare account auth, Speechify local secret, type checks, production build and automated tests completed.' -ForegroundColor Green
    if ($livePassed) { Write-Host 'PASS: Live Cloudflare AI and Speechify MP3 checks completed.' -ForegroundColor Green }
    else { Write-Warning 'Live provider checks were skipped or did not complete. Local mock tests do not prove live credentials or account access.' }
    Write-Host "Logs and test outputs: $LogDir"
    Write-Host 'For local development, double-click START_PITCHREEL.cmd.'
} catch {
    Write-Host "`nSETUP STOPPED: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'No secrets are printed by this script. Review the error above and test-output logs.' -ForegroundColor Yellow
    exit 1
}
