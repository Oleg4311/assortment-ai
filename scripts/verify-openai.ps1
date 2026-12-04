# Real OpenAI check (PAID requests). The key is typed into a hidden prompt, kept only in this
# process environment and removed afterwards. It is never written to disk.
# Usage (from the repository folder):  powershell -ExecutionPolicy Bypass -File scripts\verify-openai.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

if (-not (Test-Path 'node_modules')) { npm install; if ($LASTEXITCODE -ne 0) { exit 1 } }
npm run build -w apps/api
if ($LASTEXITCODE -ne 0) { exit 1 }

$secure = Read-Host 'Paste your OpenAI API key (input is hidden)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $env:OPENAI_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
}
if (-not $env:OPENAI_API_KEY) { Write-Host 'No key entered.'; exit 2 }

$answer = Read-Host 'This sends up to 8 paid requests to OpenAI. Type YES to continue'
if ($answer -ne 'YES') { Remove-Item Env:OPENAI_API_KEY; Write-Host 'Cancelled.'; exit 2 }
try {
    $env:OPENAI_SMOKE_CONFIRM = '1'
    npm run smoke:openai
    $code = $LASTEXITCODE
} finally {
    Remove-Item Env:OPENAI_API_KEY -ErrorAction SilentlyContinue
    Remove-Item Env:OPENAI_SMOKE_CONFIRM -ErrorAction SilentlyContinue
}
exit $code
