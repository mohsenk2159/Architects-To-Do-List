# راهنمای نصب و مدیریت سرور لینوکس (ترمینال)

نسخه سرور لینوکس ۶۴ بیتی (`linux-x64`) با باینری داخلی Node.js `v24.20.0` ارائه می‌شود؛ بنابراین روی سرور لینوکس (Ubuntu، Debian، RHEL/Rocky/Alma، Arch و ...) نیازی به نصب جداگانه Node یا `npm` نیست و تمام قابلیت‌های نسخه ویندوز (ذخیره‌سازی `office.db` با SQLite WAL، گفت‌وگوی زنده `SSE`، دستور کار، پشتیبان‌گیری رمزنگاری‌شده و تنظیمات ۶ سربرگی) را عیناً در اختیار دارد.

---

## ۱. نصب سریع در ترمینال (تک‌فایلی)

فایل `Architects-To-Do-List-Setup-1.8.5-linux-x64.run` را از صفحه **GitHub Releases** روی سرور دانلود و اجرا کنید:

```bash
curl -fsSLO https://github.com/mohsenk2159/Architects-To-Do-List/releases/download/v1.8.5-updated/Architects-To-Do-List-Setup-1.8.5-linux-x64.run
chmod +x Architects-To-Do-List-Setup-1.8.5-linux-x64.run
sudo ./Architects-To-Do-List-Setup-1.8.5-linux-x64.run
```

*(اگر قصد دارید بدون دسترسی `root` و فقط برای کاربر جاری نصب کنید، دستور آخر را بدون `sudo` اجرا کنید؛ مسیر پیش‌فرض برنامه و داده در `~/.local/share/archoffice/` قرار می‌گیرد.)*

---

## ۲. نصب از آرشیو فشرده (`.tar.gz`)

در محیط‌های آفلاین یا سرورهایی که پیش از نصب می‌خواهید محتویات را بررسی کنید:

```bash
curl -fsSLO https://github.com/mohsenk2159/Architects-To-Do-List/releases/download/v1.8.5-updated/Architects-To-Do-List-1.8.5-linux-x64.tar.gz
mkdir archoffice-pkg
tar -xzf Architects-To-Do-List-1.8.5-linux-x64.tar.gz -C archoffice-pkg
cd archoffice-pkg
sudo ./install.sh
```

---

## ۳. گام‌های ویزارد ترمینالی

هنگام اجرای نصب، پرسش‌ها به زبان **انگلیسی** (سازگار با همه ترمینال‌های SSH) به‌صورت گام‌به‌گام نمایش داده می‌شوند (مشابه نصب‌کننده ویندوز):

1. **Application install folder:** پیش‌فرض `/opt/archoffice` (برای نصب سیستمی با `sudo`) یا `~/.local/share/archoffice/app` (برای نصب کاربری).
2. **Office data folder:** پیش‌فرض `/var/lib/archoffice` یا `~/.local/share/archoffice/data` — حتماً جدا از مسیر برنامه است تا هنگام ارتقا یا حذف، داده‌ها از بین نروند.
3. **Server port:** بین `1024` تا `65535` (پیش‌فرض `4174`). پیش از نصب، آزادبودن پورت روی سیستم بررسی می‌شود.
4. **LAN / server IP access (`loopback` / `lan`):**
   - `n` (`loopback` / `127.0.0.1`): امن‌ترین حالت برای دسترسی محلی، تونل SSH یا استفاده پشت Nginx/Caddy.
   - `y` (`lan` / `0.0.0.0`): دسترسی مستقیم همکاران از طریق IP شبکه یا سرور پس از ساخت دفتر.
5. **Public domain / Reverse Proxy (اختیاری):** اگر سرور پشت Nginx/Caddy یا با دامنه اجرا می‌شود، Origin معتبر (مثلاً `https://office.example.com`) را وارد کنید.
6. **نمایش کد ۶۴ کاراکتری یک‌بارمصرف (`Setup Token`) و ساخت حساب مدیر:**
   - کد راه‌اندازی با اعتبار ۳۰ دقیقه تولید و تنها یک‌بار در ترمینال نمایش داده می‌شود و باید کپی آن را با `y` تأیید کنید.
   - بلافاصله در پرسش `Complete initial office & owner setup in terminal now?` با زدن `y`، نام دفتر، نام مدیر، نام کاربری و رمز عبور (به‌صورت مخفی `*`) را **مستقیماً در ترمینال** وارد کنید تا دفتر آماده شود و بعد از آن با IP یا دامنه وارد صفحه ورود شوید. *(از نظر امنیتی، فرم راه‌اندازی اولیه در مرورگر فقط از طریق `127.0.0.1` یا تونل SSH باز است.)*

> [!NOTE]
> در سرور بدون محیط گرافیکی، ثبت اولیه از مرورگر سیستم خودتان با یک تونل امن SSH نیز بدون نیاز به بازکردن دسترسی `setup` روی اینترنت انجام می‌شود:
> ```bash
> ssh -N -L 4174:127.0.0.1:4174 <user>@<server-ip>
> ```
> سپس روی سیستم خودتان آدرس `http://127.0.0.1:4174` را باز کنید.

---

## ۴. پنل مدیریتی ترمینال (`atd`) و مدیریت سرویس

پس از نصب روی سرور لینوکس، دستور اختصاصی **`atd`** به‌عنوان کنسول مدیریتی سرور در ترمینال فعال می‌شود (`sudo atd` برای نصب سیستمی، یا `atd` در نصب کاربری):

```bash
sudo atd
```

اجرای `sudo atd` منوی تعاملی تمام‌انگلیسی زیر را باز می‌کند:

- **داشبورد زنده وضعیت در بالای منو:** وضعیت سرویس (`ACTIVE` / `STOPPED`)، نسخه، پورت و حالت شبکه (`loopback`/`lan`)، مسیرها، حجم `office.db`، تعداد فایل‌ها/بکاپ‌ها، فضای آزاد دیسک و وضعیت حساب مدیر (`Owner`).
- **`[1]` Start / Stop / Restart service:** شروع، توقف یا راه‌اندازی مجدد سرویس همراه با بررسی سلامت `/api/health`.
- **`[2]` Reconfigure port, LAN access & reverse proxy:** تغییر پورت سرور (`1024–65535`) با بررسی آزادبودن پورت، تغییر اتصال `loopback`/`lan` و تنظیم دامنه یا Proxy بدون پاک‌شدن داده‌ها.
- **`[3]` Reset Owner (admin) username & password:** توقف ایمن سرویس، تغییر نام کاربری و رمز عبور مدیر دفتر در پایگاه داده `office.db` و بازراه‌اندازی مجدد (همراه با ابطال نشست‌های قبلی).
- **`[4]` Initial office setup / reissue 30-min Setup Token:** تکمیل راه‌اندازی اولیه در ترمینال یا صدور کد یک‌بارمصرف جدید ۳۰ دقیقه‌ای پیش از ثبت مدیر.
- **`[5]` View reachable URLs, SSH tunnel & recent logs:** نمایش نشانی‌های محلی/شبکه، دستور تونل SSH و ۴۰ خط آخر لاگ‌های سرویس.
- **`[6]` Create backup snapshot & view storage info:** تهیه فایل پشتیبان یکپارچه (`tar.gz` به همراه `.sha256`) درون `backups/` در حالت همگام با SQLite WAL.
- **`[7]` Firewall (UFW) & Nginx HTTPS config snippets:** نمایش دستور آماده فایروال و نمونه پیکربندی Nginx متناسب با پورت و دامنه فعلی.
- **`[8]` Upgrade from GitHub:** بررسی آخرین نسخه در گیت‌هاب، دریافت بسته با بررسی کامل چک‌سام `SHA-256`، تهیه بکاپ پیش از ارتقا و به‌روزرسانی درجا با **حفظ کامل `office.db`، فایل‌ها و تنظیمات شبکه**.
- **`[9]` Uninstall application ONLY / COMPLETE PURGE:** انتخاب بین حذف فایل‌های برنامه (با حفظ کامل پوشه داده‌ها) یا پاک‌سازی کامل و دائمی برنامه، سرویس و کل داده‌ها پس از تایپ عبارت `DELETE ALL DATA`.

### دستورات مستقیم خط فرمان (`atd` / `archoffice`)

```bash
sudo atd                           # باز کردن منوی تعاملی سرور
sudo atd status                    # وضعیت سرویس و پورت
sudo atd stop | start | restart    # کنترل سریع سرویس
sudo atd set-port 8080 --bind lan  # تغییر مستقیم پورت و حالت شبکه
sudo atd reset-admin               # ریست سریع نام کاربری و رمز مدیر
sudo atd upgrade [--yes]           # ارتقای خودکار از آخرین نسخه گیت‌هاب
sudo atd backup                    # تهیه بکاپ فوری با چک‌سام
sudo atd logs                      # مشاهده لاگ‌ها (journalctl)
atd url                            # نمایش نشانی‌های دسترسی
sudo atd uninstall                 # حذف برنامه (با حفظ داده‌ها)
sudo atd purge                     # حذف کامل برنامه + داده‌ها (با تأیید)
```

---

## ۵. استفاده پشت Nginx / Caddy (HTTPS)

برای انتشار اینترنتی روی دامنه با گواهی TLS، سرور برنامه را روی `loopback` نگه دارید (`127.0.0.1:4174`)، در ویزارد (یا `/etc/archoffice/env`) مقادیر زیر را تنظیم کنید:

```dotenv
ARCHOFFICE_BIND=loopback
ARCHOFFICE_TRUST_PROXY=1
ARCHOFFICE_PUBLIC_ORIGINS=https://office.example.com
```

و در Nginx سرآیندهای استاندارد Proxy و پشتیبانی از SSE (`proxy_buffering off`) را فعال کنید:

```nginx
location / {
    proxy_pass http://127.0.0.1:4174;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_buffering off;
    proxy_read_timeout 3600s;
}
```

---

## ۶. ارتقا و حذف بدون آسیب به داده‌ها

- **ارتقا:** اجرای دوباره نسخه جدید فایل `.run` (یا `sudo ./install.sh`) همان محل نصب قبلی را شناسایی کرده، سرویس را موقتاً متوقف می‌کند، فایل‌های جدید را بررسی و جایگزین کرده و تمام اطلاعات `/var/lib/archoffice` را حفظ می‌کند.
- **حذف برنامه:** با اجرای `sudo atd` (گزینه `8` برای حفظ داده‌ها یا `9` برای پاک‌سازی کامل) یا `sudo atd uninstall` می‌توانید برنامه را ایمن حذف کنید؛ در حالت پیش‌فرض (`uninstall`) **پوشه داده‌های دفتر (`office.db`، اسناد و پشتیبان‌ها) دست‌نخورده باقی می‌ماند**.
