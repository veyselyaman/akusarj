# Aku Paneli sunucusunu arka planda calisan, oturum acilinca kendiliginden baslayan sekilde kurar.
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$taskName = 'AkuPanel'

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) { Write-Host 'Node.js bulunamadi. https://nodejs.org adresinden kurun, sonra bu dosyayi tekrar calistirin.'; exit 1 }
$node = $nodeCmd.Source
if (-not (Test-Path (Join-Path $dir 'server.js'))) { Write-Host 'server.js bu klasorde yok. Dosyalarin hepsi ayni klasorde olmali.'; exit 1 }

$esp = Read-Host 'ESP32 adresi (ornek: ws://192.168.1.50/ws). Bos birakirsaniz panelde Ayarlar uzerinden girersiniz'

# Gorevin calistiracagi dosyayi olustur
$runFile = Join-Path $dir 'calistir.ps1'
$run = @"
`$env:ESP32_WS = '$esp'
Set-Location -LiteralPath '$dir'
& '$node' server.js 2>&1 | Out-File -FilePath server.log -Append -Encoding utf8
"@
Set-Content -LiteralPath $runFile -Value $run -Encoding UTF8

# Calisan eski sunucu varsa kapat (port cakismasin)
Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*server.js*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

$me = [Security.Principal.WindowsIdentity]::GetCurrent().Name   # BILGISAYAR\Kullanici
$yontem = ''
try {
  $arg = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $runFile + '"'
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg -WorkingDirectory $dir
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $me
  $principal = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  Start-ScheduledTask -TaskName $taskName
  $yontem = 'Gorev Zamanlayici'
} catch {
  # Yedek yol: Baslangic klasorune gizli baslatici koy
  Write-Host 'Gorev Zamanlayici olusturulamadi, yedek yontem kullaniliyor...'
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  $vbs = Join-Path ([Environment]::GetFolderPath('Startup')) 'AkuPanel.vbs'
  $line = 'CreateObject("Wscript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""' + $runFile + '""", 0, False'
  Set-Content -LiteralPath $vbs -Value $line -Encoding Default
  Start-Process wscript.exe -ArgumentList ('"' + $vbs + '"')
  $yontem = 'Baslangic klasoru'
}

Write-Host ''
Write-Host "Kurulum tamam ($yontem). Sunucu arka planda calisiyor."
Write-Host 'Panel: http://localhost:3000'
Write-Host 'Bilgisayar yeniden basladiginda, oturum actiginizda kendiliginden baslar.'
