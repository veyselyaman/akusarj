$env:ESP32_WS = 'ws://192.168.4.1/ws'
Set-Location -LiteralPath 'C:\Users\Yaman\Desktop\akü şarj'
& 'C:\Program Files\nodejs\node.exe' server.js 2>&1 | Out-File -FilePath server.log -Append -Encoding utf8
