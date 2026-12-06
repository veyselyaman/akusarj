# 12 V Akü Şarj Paneli: SQLite kurulumu

Dört dosya (`server.js`, `index.html`, `package.json`, `README.md`) aynı klasörde olmalı.

## Kurulum
1. Node.js 22.13 veya üstünü kurun (https://nodejs.org). Başka paket gerekmez.
2. Klasörde çalıştırın:
   - Windows (PowerShell): `$env:ESP32_WS="ws://192.168.1.50/ws"; node server.js`
   - Linux / Raspberry Pi: `ESP32_WS=ws://192.168.1.50/ws node server.js`
3. Tarayıcıda `http://localhost:3000` (ağdaki diğer cihazlardan `http://SUNUCU_IP:3000`) adresini açın.

`ESP32_WS` ESP32'nizin WebSocket adresidir. Vermezseniz panelde Ayarlar'dan girebilirsiniz.
USB seri modunda `http://localhost:3000` üzerinden Chrome/Edge ile açın.

## Veritabanı
- Dosya: `data/aku.db` (SQLite). Yedeklemek için `data` klasörünü kopyalamanız yeterli.
- Tablolar: `sessions` (şarj oturumları), `alarms` (alarm kayıtları).
- Panel yeni oturum ve alarmları otomatik kaydeder. Sunucuya ulaşılamazsa kayıtlar tarayıcıda tutulur,
  bağlantı gelince aktarılır. Aynı kayıt iki kez eklenmez.
- İsteğe bağlı değişkenler: `PORT` (3000), `HOST` (0.0.0.0), `DB_PATH`.

## Not
Sunucuya ağdaki herkes erişebilir ve kayıt ekleyebilir. Yalnızca güvendiğiniz ağda kullanın.
