<div align="center">

# سامانه مدیریت دفتر معماری (`Architect’s To-Do List`)

**پلتفرم دوزبانه، آفلاین‌محور و خودمیزبان مدیریت پروژه‌های معماری، امور مالی و همکاری تیمی روی Node.js 24 و SQLite WAL**

[![نسخه ۱.۸.۵](https://img.shields.io/badge/Release-v1.8.5--updated-0f766e?style=for-the-badge&logo=github)](https://github.com/mohsenk2159/Architects-To-Do-List/releases/tag/v1.8.5-updated)
[![Node.js 24](https://img.shields.io/badge/Node.js-v24.20.0_Zero--Deps-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](package.json)
[![SQLite WAL](https://img.shields.io/badge/Database-node%3Asqlite_WAL-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](storage.cjs)
[![پلتفرم‌ها](https://img.shields.io/badge/Platforms-Windows_x64_%7C_Linux_x64-1e293b?style=for-the-badge)](#دریافت-و-نصب-سریع)
[![زبان و تقویم](https://img.shields.io/badge/UI-فارسی_شمسی_%7C_English-4f46e5?style=for-the-badge)](ui/workspace.html)

**[فارسی](README.fa.md)** · **[English](README.md)** · **[راهنمای سرور لینوکس](docs/27-linux-server-install.fa.md)** · **[راهنمای نصب ویندوز](docs/22-windows-install.fa.md)** · **[صفحه انتشار در گیت‌هاب](https://github.com/mohsenk2159/Architects-To-Do-List/releases/tag/v1.8.5-updated)**

</div>

---

سامانه **Architect’s To-Do List (`ArchOffice`)** تمام چرخه کاری یک دفتر معماری — از تعریف قرارداد و کاتالوگ وظایف معماری تا حسابداری بدهی و دریافت‌های کارفرما، کنترل پروژه، بازبینی نقشه، گفت‌وگوی زنده داخلی (`SSE`)، دستور کار همکاران و پشتیبان رمزنگاری‌شده آفلاین — را در یک سرویس محلی یکپارچه و **بدون نیاز به هیچ کتابخانه خارجی در زمان اجرا** ارائه می‌دهد.

> [!NOTE]
> هر نصب برای **یک دفتر مجزا** روی پایگاه داده `office.db` (`node:sqlite` WAL) و ارتباط HTTP پیش‌فرض (`loopback` روی `127.0.0.1` یا شبکه محلی با `lan`) طراحی شده است. پیاده‌سازی داخلی HTTPS/TLS فعال نیست؛ بنابراین برای استفاده چندکاربره در شبکه از بستر خصوصی مطمئن یا یک TLS Proxy (مانند Nginx یا Caddy با `ARCHOFFICE_TRUST_PROXY=1`) استفاده کنید.

---

## دریافت و نصب سریع

هر دو بسته ویندوز و لینوکس دارای موتور داخلی تأییدشده **Node.js `v24.20.0`** هستند؛ روی کامپیوتر مقصد یا سرور لینوکس نیازی به نصب جداگانه Node یا `npm` نیست.

| پلتفرم | بسته نصبی | حجم | هش بررسی صحت (`SHA-256`) | لینک مستقیم |
|---|---|---|---|---|
| **ویندوز ۶۴ بیتی** | نصب‌کننده گرافیکی تک‌فایلی (`.exe`) | `35.9 MB` (`37,650,944 B`) | `ad87934d6cd7c9c25f4d9f6e2dc04860616bfb6d2138e06db5cd2796880a2f3b` | [دانلود `.exe`](https://github.com/mohsenk2159/Architects-To-Do-List/releases/download/v1.8.5-updated/Architects-To-Do-List-Setup-1.8.5-updated-x64.exe) |
| **سرور لینوکس ۶۴ بیتی** | نصب‌کننده ترمینالی خوداستخراج (`.run`) | `45.1 MB` (`47,283,854 B`) | `7196d504b8e59bf7ea321b0df35a38e9cb9fd0d68cc29c8a9a75bb85a737df30` | [دانلود `.run`](https://github.com/mohsenk2159/Architects-To-Do-List/releases/download/v1.8.5-updated/Architects-To-Do-List-Setup-1.8.5-linux-x64.run) |
| **آرشیو لینوکس ۶۴ بیتی** | آرشیو استاندارد قابل بررسی (`.tar.gz`) | `45.1 MB` (`47,282,957 B`) | `b37e40ac87f2765411c84c9d1450a9c9e8b0b85244e5417d2c691e16c4907da0` | [دانلود `.tar.gz`](https://github.com/mohsenk2159/Architects-To-Do-List/releases/download/v1.8.5-updated/Architects-To-Do-List-1.8.5-linux-x64.tar.gz) |
| **چک‌سام فایل‌ها** | امضای هش کل فایل‌ها | `341 B` | — | [SHA256SUMS.txt](https://github.com/mohsenk2159/Architects-To-Do-List/releases/download/v1.8.5-updated/SHA256SUMS.txt) |

### نصب سریع روی سرور لینوکس (ترمینال)

```bash
curl -fsSLO https://github.com/mohsenk2159/Architects-To-Do-List/releases/download/v1.8.5-updated/Architects-To-Do-List-Setup-1.8.5-linux-x64.run
chmod +x Architects-To-Do-List-Setup-1.8.5-linux-x64.run
sudo ./Architects-To-Do-List-Setup-1.8.5-linux-x64.run
```

- تمام پیام‌های ویزارد ترمینالی به **انگلیسی استاندارد** هستند تا در هر محیط SSH بدون مشکل نمایش داده شوند (انتخاب مسیر `/opt/archoffice` جدا از `/var/lib/archoffice`، پورت، `loopback`/`lan` و Reverse Proxy).
- پس از نمایش **Setup Token** ۶۴ کاراکتری (معتبر ۳۰ دقیقه)، می‌توانید با پاسخ `y` در سؤال `Complete initial office & owner setup in terminal now?` ساخت دفتر و حساب مدیر را **همین داخل ترمینال** انجام دهید (صفحه راه‌اندازی مرورگر برای امنیت فقط روی `loopback` / تونل SSH باز است).
- نصب خودکار سرویس `systemd` (`archoffice.service`) با کاربر محدود `archoffice` و کنسول اختصاصی مدیریت سرور **`atd`** (`sudo atd` منوی تعاملی ترمینال را برای توقف/شروع سرویس، تغییر پورت، ریست نام کاربری/رمز مدیر، تهیه بکاپ فوری، **ارتقای خودکار از گیت‌هاب با گزینه `[8]`** و حذف برنامه باز می‌کند).

### نصب روی ویندوز

فایل `Architects-To-Do-List-Setup-1.8.5-updated-x64.exe` را اجرا کنید، مسیر نصب و پورت و دسترسی شبکه محلی را برگزینید، کد ۶۴ کاراکتری راه‌اندازی (معتبر تا ۳۰ دقیقه) را یادداشت کنید و برنامه را از آیکون کنار ساعت مدیریت نمایید.

```powershell
# بررسی صحت فایل دانلودشده در PowerShell
Get-FileHash .\Architects-To-Do-List-Setup-1.8.5-updated-x64.exe -Algorithm SHA256
```

---

## نمای محیط برنامه

![داشبورد نمای کلی دفتر معماری](docs/screenshots/02-dashboard.png)

| صفحه ورود پویا با پویانمایی معماری | خلاصه پروژه، برنامه زمان‌بندی و حساب‌های کارفرما |
|---|---|
| ![صفحه ورود](docs/screenshots/01-login.png) | ![جزئیات پروژه](docs/screenshots/03-project-details.png) |

| گفت‌وگوی زنده (`SSE`)، ارسال فایل و پیام صوتی | مدیریت و پاکسازی فایل‌های گفت‌وگو (ویژه مدیر) |
|---|---|
| ![محیط گفت‌وگوی همکاران](docs/screenshots/04-chat-workspace.png) | ![پنل مدیریت فایل‌های گفت‌وگو در تنظیمات](docs/screenshots/05-chat-files-settings.png) |

---

## معماری کلی سیستم

```mermaid
flowchart LR
    UI["رابط کاربری مرورگر (فارسی RTL / انگلیسی LTR)\nتقویم هجری شمسی و میلادی · صفحه ورود سفارشی"] -->|HTTP / SSE / Range 206| Proxy["اجرای محلی یا شبکه (LAN)\nیا پروکسی HTTPS (Nginx / Caddy)"]
    Proxy -->|Host · Origin · CSRF · نشست‌های scrypt| Core["هسته سرور Node.js 24 (server.cjs)"]
    Core --> DB["پایگاه داده چندجدولی SQLite WAL (office.db)\n+ setup-status.json + writer.lock"]
    Core --> Files["مخزن فایل‌های خصوصی (files/)\nاعتبارسنجی Magic Bytes · پیش‌نمایش ایزوله CSP"]
    Core --> Backups["پشتیبان‌های رمزنگاری‌شده (backups/)\nAES-256-GCM + بررسی سلامت قبل از بازیابی"]
```

---

## قابلیت‌های کلیدی

| بخش | امکانات اصلی |
|---|---|
| **پروژه‌ها و زمان‌بندی** | **کاتالوگ ۴۳ فعالیت استاندارد معماری**، مبالغ رشته‌ای دقیق بدون خطای ممیز شناور، تقویم شمسی و میلادی، تنظیم روزها و ساعات کاری، پیش‌نیازهای وظایف، تحلیل حاشیه زمانی و هشدار تداخل نفر-ساعت. |
| **نقش‌ها و دسترسی دامنه‌بندی‌شده (v1.7)** | **۹ نقش مجزا** (`OWNER`, `PM`, `ARCHITECT`, `DRAFTER`, `ENGINEER`, `SUPERVISOR`, `FINANCE`, `ADMIN`, `MEMBER`)؛ محدودیت نمایش پروژه‌ها، جلسات و اسناد خصوصی به افراد مرتبط و جداسازی مجوز مالی (`financeAccess`). |
| **مشتریان، مالی و دوره‌های بسته** | ثبت تا ۵ حساب بانکی مبدأ برای هر کارفرما، حفظ سوابق پس از حذف، ثبت هزینه به‌عنوان **افزاینده بدهی واقعی مشتری**، سقف کنترل‌شده برای دریافت‌ها و مراحل پرداخت، دفتر حسابرسی و قفل‌کردن دوره مالی با ثبت دلیل. |
| **کنترل پروژه و بازبینی نقشه (v1.8)** | الحاقیه تغییر قرارداد نیازمند مدرک و تأیید مدیر، ثبت برنامه مبنا و مقایسه انحراف زمانی روی نمودار، نرخ هزینه ساعتی داخلی و محاسبه سود محرمانه مدیر، زمان‌سنج زنده (`۰٫۰۱` ساعت)، تبدیل مصوبات جلسه به وظیفه و ثبت ایرادهای نسخه دقیق نقشه همراه با جستجوی محلی متن. |
| **گفت‌وگوی زنده (`SSE`) و دستور کار** | ارسال و دریافت آنی پیام و وضعیت خوانده‌شدن روی `/api/chat/events` (سازگار با HTTP شبکه محلی LAN و HTTPS)، آپلود فایل و صدا با اعتبارسنجی Magic Bytes، ویرایش (`۱۵` دقیقه) و حذف (`۱` دقیقه)، **پنل اختصاصی مدیر برای مشاهده و پاکسازی فایل‌های ذخیره‌شده گفت‌وگو** و سامانه چک‌لیست‌های دستور کار. |
| **تنظیمات ۶ سربرگی و ظاهر ورود** | دسته‌بندی کامل تنظیمات در ۶ سربرگ مجزا (`مشخصات دفتر و سربرگ`، `زمان، زبان و تقویم`، `ظاهر صفحه ورود`، `گفت‌وگو`، `شبکه و میانبر همکاران`، `حساب‌های بانکی دفتر`)، جابه‌جایی متون و بارگذاری تصویر/ویدئو (تا ۲۰ مگابایت با استریم `Range 206`). |
| **امنیت، تاب‌آوری و بازیابی** | رمزنگاری ناهمگام `crypto.scrypt` (پشتیبانی از رمز عبور ۱۰ تا ۲۵۶ کاراکتر) با زمان‌پاسخ همسان در ورود، جلوگیری از DoS نام کاربری جعلی، مدیریت سقف نشست‌ها، ۸ کد بازیابی شخصی و کلید اضطراری مدیر، پشتیبان خودکار `AES-256-GCM`، سطل بازیافت با **حذف دائمی مشروط به باز بودن دوره مالی** و تأیید امضای Ed25519 بخش درباره توسعه‌دهنده ([`about.signature.json`](about.signature.json)). |

---

<details>
<summary><strong>کنسول مدیریت ترمینال (<code>atd</code>) و تنظیمات Nginx (HTTPS)</strong></summary>

### منوی تعاملی `atd` و دستورات سریع سرور لینوکس

```bash
sudo atd                           # باز کردن پنل مدیریتی تعاملی سرور
sudo atd status                    # بررسی وضعیت سرویس و ذخیره داده‌ها
sudo atd stop | start | restart    # توقف، شروع یا راه‌اندازی مجدد سرویس
sudo atd set-port 8080 --bind lan  # تغییر پورت و حالت دسترسی شبکه
sudo atd reset-admin               # تغییر نام کاربری و رمز عبور مدیر دفتر
sudo atd backup                    # تهیه بکاپ یکپارچه با SHA256
sudo atd upgrade                   # بررسی، تأیید SHA-256 و ارتقای خودکار از گیت‌هاب
sudo atd logs                      # مشاهده آخرین گزارش‌های systemd
sudo atd uninstall                 # حذف برنامه (با حفظ داده‌ها و بکاپ‌ها)
sudo atd purge                     # پاک‌سازی کامل برنامه + کل دیتابیس
```

### نمونه اتصال امن پشت Nginx (SSL/TLS)

در `/etc/archoffice/env`:
```dotenv
ARCHOFFICE_BIND=loopback
ARCHOFFICE_TRUST_PROXY=1
ARCHOFFICE_PUBLIC_ORIGINS=https://office.example.com
```

در تنظیمات سایت Nginx (غیرفعال‌سازی بافر برای کارکرد زنده `SSE`):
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

</details>

<details>
<summary><strong>اجرا از سورس و متغیرهای محیطی</strong></summary>

پیش‌نیاز اجرا: **Node.js `>=24.0.0 <25`** (سرور اصلی بدون نیاز به `npm install` اجرا می‌شود).

```powershell
npm start
```

| متغیر | پیش‌فرض | توضیح |
|---|---|---|
| `PORT` | `4174` | پورت HTTP سرور (`0` برای پورت پویا) |
| `ARCHOFFICE_BIND` | `loopback` | `loopback` (`127.0.0.1`) یا `lan` (`0.0.0.0`) |
| `ARCHOFFICE_DATA_DIR` | `../../work/archoffice-runtime` | پوشه نگهداری `office.db`، `setup-status.json`، `files/` و `backups/` |
| `ARCHOFFICE_PUBLIC_ORIGINS` | *(خالی)* | دامنه‌های مجاز برای Reverse Proxy (مانند `https://office.example.com`) |
| `ARCHOFFICE_TRUST_PROXY` | `0` | در صورت اجرا پشت پروکسی محلی HTTPS مقدار `1` قرار داده شود |

</details>

<details>
<summary><strong>قراردادهای فنی، مستندات و اجرای آزمون‌ها</strong></summary>

- **مستندات طراحی:** [OpenAPI 3.1](api/openapi.json) (`175` مسیر و `236` عملیات) · [Prisma Schema](prisma/schema.prisma) (`53` مدل PostgreSQL و قواعد RLS) · [جدول ردیابی FR-01 تا FR-30](docs/07-traceability.json)
- **بررسی امضای بخش About (Ed25519):**
  ```powershell
  npm run about:verify
  npm run check:about-integrity
  ```
- **اجرای مجموعه آزمون‌های اصلی:**
  ```powershell
  npm install
  npm run check
  ```
  شامل `check:prisma`، `check:api`، `check:database` (PGlite PostgreSQL 19.0)، `check:ui`، `check:setup-token`، `check:login-rate`، `check:security-auth`، `check:linux-proxy`، `check:chat`، `check:chat-retention`، `check:chat-actions`، `check:chat-signatures`، `check:trash-permanent` و `check:work-orders`.
- **راهنماهای جامع فارسی:** ۲۷ سند کامل فنی و راهنمای کاربری در پوشه [`docs/`](docs) شامل [راهنمای نصب ویندوز](docs/22-windows-install.fa.md) و [راهنمای سرور لینوکس](docs/27-linux-server-install.fa.md).

</details>
