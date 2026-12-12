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

هنگام اجرای نصب، موارد زیر به‌صورت گام‌به‌گام پرسیده می‌شوند (مشابه نصب‌کننده ویندوز):

1. **محل نصب برنامه:** پیش‌فرض `/opt/archoffice` (برای نصب سیستمی با `sudo`) یا `~/.local/share/archoffice/app` (برای نصب کاربری).
2. **پوشه داده‌های دفتر:** پیش‌فرض `/var/lib/archoffice` یا `~/.local/share/archoffice/data` — حتماً جدا از مسیر برنامه است تا هنگام ارتقا یا حذف، داده‌ها از بین نروند.
3. **پورت سرور:** بین `1024` تا `65535` (پیش‌فرض `4174`). پیش از نصب، آزادبودن پورت روی سیستم بررسی می‌شود.
4. **دسترسی شبکه (`loopback` / `lan`):**
   - `loopback` (`127.0.0.1`): امن‌ترین حالت برای دسترسی از همان سیستم، تونل امن SSH یا استفاده پشت Nginx/Caddy.
   - `lan` (`0.0.0.0`): دسترسی مستقیم دستگاه‌های شبکه داخلی یا آی‌پی سرور.
5. **دامنه یا Reverse Proxy (اختیاری):** اگر سرور پشت Nginx/Caddy یا با نام دامنه اجرا می‌شود، Origin معتبر (مثلاً `https://office.example.com`) را وارد کنید.
6. **نمایش کد ۶۴ کاراکتری یک‌بارمصرف (`Setup Token`):**
   - با اعتبار ۳۰ دقیقه تولید و تنها یک‌بار در ترمینال نمایش داده می‌شود و باید آن را تأیید (`y`) کنید.
   - پس از پایان نصب، می‌توانید یا **در همین ترمینال** با پاسخ `y` نام دفتر، مدیر و رمز عبور را تعریف کنید، یا در مرورگر صفحه راه‌اندازی را تکمیل نمایید.

> [!NOTE]
> در سرور بدون محیط گرافیکی، ثبت اولیه از مرورگر سیستم خودتان با یک تونل امن SSH نیز بدون نیاز به بازکردن دسترسی `setup` روی اینترنت انجام می‌شود:
> ```bash
> ssh -N -L 4174:127.0.0.1:4174 <user>@<server-ip>
> ```
> سپس روی سیستم خودتان آدرس `http://127.0.0.1:4174` را باز کنید.

---

## ۴. مدیریت سرویس پس‌زمینه و دستورات CLI

در نصب سیستمی (`sudo` روی توزیع‌های دارای `systemd`)، سرویس `archoffice.service` با کاربر محدود `archoffice` و تنظیمات زیر ساخته و فعال می‌شود:

- **تنظیمات محیطی سرویس:** `/etc/archoffice/env`
- **فایل واحد systemd:** `/etc/systemd/system/archoffice.service`
- **دستور سراسری مدیریت (`archoffice`):**

```bash
sudo archoffice status     # وضعیت سرویس
sudo archoffice start      # شروع سرویس
sudo archoffice stop       # توقف سرویس
sudo archoffice restart    # راه‌اندازی مجدد (پس از ویرایش /etc/archoffice/env)
sudo archoffice logs       # مشاهده ۱۰۰ خط آخر گزارش‌ها (journalctl)
archoffice url             # نمایش نشانی‌های محلی، شبکه و عمومی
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
- **حذف برنامه:** با اجرای `sudo archoffice uninstall`، سرویس `systemd` و فایل‌های تأییدشده برنامه حذف می‌شوند ولی **پوشه داده‌های دفتر (`office.db`، اسناد و پشتیبان‌ها) دست‌نخورده باقی می‌ماند**.
