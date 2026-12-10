Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "   AIoTLibTQB - PHAT WEB RA INTERNET QUA CLOUDFLARE   " -ForegroundColor Yellow
Write-Host "========================================================" -ForegroundColor Cyan

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectRoot = Resolve-Path "$scriptDir\..\.."
Set-Location $projectRoot

Write-Host "`n[1/3] Kiem tra cac dich vu he thong..." -ForegroundColor White
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    Write-Error "Khong tim thay 'node' trong PATH. Hay cai Node.js >= 20 truoc khi chay gateway."
    exit 1
}

$port3000 = Get-NetTCPConnection -State Listen -LocalPort 3000 -ErrorAction SilentlyContinue
$port8080 = Get-NetTCPConnection -State Listen -LocalPort 8080 -ErrorAction SilentlyContinue

if (-not $port3000) {
    Write-Host "  [CANH BAO] Frontend (port 3000) chua bat!" -ForegroundColor Yellow
    Write-Host "  -> Hay chay: cd frontend; npm run dev" -ForegroundColor Gray
} else {
    Write-Host "  [OK] Frontend dang lang nghe tren port 3000" -ForegroundColor Green
}

if (-not $port8080) {
    Write-Host "  [CANH BAO] Backend (port 8080) chua bat!" -ForegroundColor Yellow
    Write-Host "  -> Hay bat Docker Desktop va chay: docker compose up -d" -ForegroundColor Gray
} else {
    Write-Host "  [OK] Backend dang lang nghe tren port 8080" -ForegroundColor Green
}

Write-Host "`n[2/3] Khoi dong AIoT Gateway (Port 4000)..." -ForegroundColor White
$existingGateway = Get-NetTCPConnection -State Listen -LocalPort 4000 -ErrorAction SilentlyContinue
$gatewayProc = $null
if (-not $existingGateway) {
    $prevTrustCf = $env:TRUST_CF_HEADERS
    $env:TRUST_CF_HEADERS = "true"
    $gatewayScript = Join-Path $scriptDir "gateway.js"
    $gatewayProc = Start-Process -FilePath $nodeCmd.Source -ArgumentList @("`"$gatewayScript`"") -PassThru -WindowStyle Hidden
    if ($null -eq $prevTrustCf) {
        Remove-Item Env:TRUST_CF_HEADERS -ErrorAction SilentlyContinue
    } else {
        $env:TRUST_CF_HEADERS = $prevTrustCf
    }
    Start-Sleep -Seconds 2
    $gatewayListening = Get-NetTCPConnection -State Listen -LocalPort 4000 -ErrorAction SilentlyContinue
    if (-not $gatewayListening -or $gatewayProc.HasExited) {
        Write-Error "AIoT Gateway khong lang nghe tren port 4000 sau khi khoi dong."
        exit 1
    }
    Write-Host "  [OK] Gateway da khoi dong thanh cong (PID: $($gatewayProc.Id))" -ForegroundColor Green
} else {
    Write-Host "  [OK] Gateway da dang chay san tren port 4000" -ForegroundColor Green
}

$cloudflaredCmd = Get-Command cloudflared -ErrorAction SilentlyContinue
$cloudflaredBin = if ($cloudflaredCmd) { $cloudflaredCmd.Source } elseif (Test-Path "$scriptDir\cloudflared.exe") { "$scriptDir\cloudflared.exe" } else { $null }
if (-not $cloudflaredBin) {
    if ($gatewayProc -and -not $gatewayProc.HasExited) {
        Stop-Process -Id $gatewayProc.Id -Force -ErrorAction SilentlyContinue
    }
    Write-Error "Khong tim thay 'cloudflared' trong PATH hoac tools/cloudflared/cloudflared.exe"
    exit 1
}

Write-Host "`n[LUU Y CAU HINH]" -ForegroundColor Yellow
Write-Host "  -> Neu Backend chay trong Docker, hay cap nhat CORS_ALLOWED_ORIGINS theo domain trycloudflare.com" -ForegroundColor Gray
Write-Host "     va cau hinh SECURITY_RATE_LIMIT_TRUSTED_PROXIES phu hop (vd 127.0.0.1/32,172.16.0.0/12)." -ForegroundColor Gray

Write-Host "`n[3/3] Dang tao duong ham HTTPS bao mat qua Cloudflare..." -ForegroundColor White
Write-Host "  -> Duong link truy cap tu xa se xuat hien ben duoi (dang https://*.trycloudflare.com)" -ForegroundColor Cyan
Write-Host "  -> Nhan Ctrl+C de dung duong ham bat cu luc nao.`n" -ForegroundColor Gray

try {
    & $cloudflaredBin tunnel --url http://127.0.0.1:4000
} finally {
    if ($gatewayProc -and -not $gatewayProc.HasExited) {
        Stop-Process -Id $gatewayProc.Id -Force -ErrorAction SilentlyContinue
    }
}
