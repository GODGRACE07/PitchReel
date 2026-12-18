param(
    [Parameter(Mandatory = $true, Position = 0)]
    [string]$Executable,
    [Parameter(Mandatory = $true, Position = 1)]
    [string]$ArgumentsJson
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Executable -PathType Leaf)) {
    [Console]::Error.WriteLine("FFmpeg executable not found: $Executable")
    exit 127
}
try {
    $NativeArgs = @((ConvertFrom-Json -InputObject $ArgumentsJson))
    & $Executable @NativeArgs
    if ($null -eq $LASTEXITCODE) { exit 0 }
    exit $LASTEXITCODE
}
catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}