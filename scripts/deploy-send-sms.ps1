# Deploy send-sms Edge Function to Supabase
# One-time: npx supabase login   (opens browser)
# Then:     .\scripts\deploy-send-sms.ps1

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root

# Set your Supabase project ref here, or via env: $env:SUPABASE_PROJECT_REF
$ref = if ($env:SUPABASE_PROJECT_REF) { $env:SUPABASE_PROJECT_REF } else { "YOUR_PROJECT_REF" }

if ($ref -eq "YOUR_PROJECT_REF") {
  Write-Host "Set your project ref: edit this script or set `$env:SUPABASE_PROJECT_REF" -ForegroundColor Yellow
  exit 1
}

Write-Host "Deploying send-sms to project $ref ..." -ForegroundColor Cyan
npx.cmd supabase functions deploy send-sms --project-ref $ref

if ($LASTEXITCODE -ne 0) {
  Write-Host ""
  Write-Host "Deploy failed. If you see 'Access token not provided', run first:" -ForegroundColor Yellow
  Write-Host "  npx supabase login" -ForegroundColor White
  exit 1
}

Write-Host ""
Write-Host "Deployed. Set secrets in Supabase Dashboard -> Edge Functions -> send-sms -> Secrets:" -ForegroundColor Green
Write-Host "  SMS_PROVIDER = twilio | msg91 | fast2sms" -ForegroundColor Gray
Write-Host "  Plus provider API keys (see supabase/functions/send-sms/index.ts)" -ForegroundColor Gray
