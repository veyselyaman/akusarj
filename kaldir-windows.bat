@echo off
schtasks /End /TN AkuPanel >nul 2>&1
schtasks /Delete /TN AkuPanel /F >nul 2>&1
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\AkuPanel.vbs" >nul 2>&1
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*server.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo.
echo Sunucu durduruldu ve otomatik baslatma kaldirildi. Veritabani (data klasoru) silinmedi.
pause
