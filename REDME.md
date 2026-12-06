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

## Arka planda çalıştırma (Windows)
`kur-windows.bat` dosyasına çift tıklayın, ESP32 adresini yazın. Sunucu pencere açmadan arka planda çalışır
ve oturum açtığınızda kendiliğinden başlar. Kaldırmak için `kaldir-windows.bat`. Günlük: `server.log`.

## İstediğiniz adla açmak (Windows)
`isim-ayarla-windows.bat` dosyasına çift tıklayın (yönetici izni ister), örneğin `aku.panel` yazın.
Ad yalnızca bu bilgisayarda geçerlidir. Anında çalışan, kurulumsuz alternatif: `http://akupanel.localhost:3000`
(`akupanel` yerine istediğiniz kelimeyi yazabilirsiniz; Chrome, Edge ve Firefox'ta çalışır).
Not: Tarayıcı ayarları adres başına ayrı saklanır, yeni adreste Ayarlar'ı bir kez yeniden girmeniz gerekebilir.
