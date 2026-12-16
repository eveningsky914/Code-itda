param(
    [ValidateSet('start','setup','backend','frontend','check')]
    [string]$Action = 'start',
    [ValidateSet('DB_PASSWORD','GITHUB_CLIENT_ID','GITHUB_CLIENT_SECRET','GITHUB_TOKEN','MYCODE_AI_API_KEY')]
    [string]$Replace
)
$ErrorActionPreference = 'Stop'
$directory = Join-Path $env:LOCALAPPDATA 'CodeItda'
$vault = Join-Path $directory 'personal-secrets.clixml'
$keys = 'GITHUB_CLIENT_ID','GITHUB_CLIENT_SECRET','GITHUB_TOKEN','MYCODE_AI_API_KEY','DB_PASSWORD'
$limits = @{
    MYCODE_GITHUB_MAX_FILES = 200
    MYCODE_GITHUB_MAX_BLOB_REQUESTS = 400
    MYCODE_GITHUB_COLLECTION_TIMEOUT_SECONDS = 300
    MYCODE_ANALYSIS_REAL_MAX_CHUNKS = 300
    MYCODE_ANALYSIS_TIMEOUT_SECONDS = 900
    MYCODE_ANALYSIS_PARALLEL = 2
    MYCODE_AI_DAILY_CALL_LIMIT = 500
}
if ($env:OS -ne 'Windows_NT') { throw 'Windows DPAPI required.' }
if ($Action -eq 'frontend') {
    foreach ($key in ($keys + @('JWT_SECRET','OPENAI_API_KEY'))) {
        [Environment]::SetEnvironmentVariable($key, $null, 'Process')
    }
    $env:CODEITDA_API_TARGET = 'http://127.0.0.1:8080'
    Set-Location -LiteralPath "$PSScriptRoot/../frontend"
    & npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
    exit $LASTEXITCODE
}
if ($Action -eq 'start') {
    if (!(Test-Path $vault)) { & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath setup
        if ($LASTEXITCODE) { throw 'Setup failed.' }
    }
    Start-Process powershell.exe -ArgumentList "-NoProfile -NoExit -ExecutionPolicy Bypass -File `"$PSCommandPath`" backend"
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath frontend
    exit $LASTEXITCODE
}
$secrets = @{}
if (Test-Path $vault) { $secrets = Import-Clixml -LiteralPath $vault }
if ($Action -eq 'setup') {
    New-Item -ItemType Directory -Force -Path $directory | Out-Null
    $legacy = Join-Path $directory 'local-dev-integrations.json'
    if (!(Test-Path $vault) -and (Test-Path $legacy)) {
        Write-Warning 'Importing existing credentials. The original JSON remains plaintext.'
        $old = Get-Content -Raw -Encoding UTF8 -LiteralPath $legacy | ConvertFrom-Json
        foreach ($key in $keys) {
            if ($old.$key) { $secrets[$key] = ConvertTo-SecureString $old.$key -AsPlainText -Force }
        }
        Remove-Variable old
    }
    foreach ($key in $keys) {
        if (!$secrets[$key] -or $Replace -eq $key) {
            $value = Read-Host "Enter $key (hidden)" -AsSecureString
            if (!$value.Length) { throw "Missing $key" }
            $secrets[$key] = $value
        }
    }
    $temp = "$vault.$([guid]::NewGuid()).tmp"
    $secrets | Export-Clixml -LiteralPath $temp
    $secrets = Import-Clixml -LiteralPath $temp
}
foreach ($key in $keys) {
    if ($secrets[$key] -isnot [Security.SecureString] -or !$secrets[$key].Length) {
        throw "Missing $key. Run setup."
    }
}
if ($Action -eq 'setup') {
    if (Test-Path $vault) { [IO.File]::Replace($temp, $vault, "$temp.bak"); Remove-Item -LiteralPath "$temp.bak" }
    else { [IO.File]::Move($temp, $vault) }
    Write-Host 'Saved encrypted credentials for this Windows account.'
    return
}
if ($Action -eq 'check') {
    Write-Host 'All five credentials decrypted. External validity not checked.'
    $limits
    return
}
if ($env:SPRING_PROFILES_ACTIVE -or $env:SPRING_APPLICATION_JSON -or $env:SPRING_DATASOURCE_URL) {
    throw 'Clear Spring profile, JSON and datasource overrides before local launch.'
}
$env:DB_URL = 'jdbc:mysql://localhost:3306/code_itda'
$env:SERVER_ADDRESS = '127.0.0.1'
$env:GITHUB_CALLBACK_URL = 'http://127.0.0.1:5173/api/v1/auth/github/callback'
$env:FRONTEND_ORIGIN = 'http://127.0.0.1:5173'
foreach ($key in $limits.Keys) { Set-Item "Env:$key" $limits[$key] }
try {
    foreach ($key in $keys) {
        [Environment]::SetEnvironmentVariable($key, [Net.NetworkCredential]::new('', $secrets[$key]).Password, 'Process')
    }
    & "$PSScriptRoot/start-backend.ps1"
    if ($LASTEXITCODE) { throw 'Backend exited with an error.' }
} finally {
    foreach ($key in $keys) { [Environment]::SetEnvironmentVariable($key, $null, 'Process') }
}
