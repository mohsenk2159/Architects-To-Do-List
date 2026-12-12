# نتیجه بررسی بسته ArchOffice V1

تاریخ بررسی: **2026-12-06**. این گزارش مربوط به فایل‌های طراحی و نمونه تعاملی همین بسته است.

| بررسی | نتیجه و شاهد |
|---|---|
| Prisma 7.10.1 | `prisma validate` موفق؛ مدل شامل **32 مدل و 16 enum** |
| تولید Prisma Client | `prisma generate` موفق؛ خروجی قابل بازتولید `generated/prisma`، در ZIP قرار نمی‌گیرد |
| قرارداد OpenAPI 3.1 | validator کامل Swagger Parser13.1.0 موفق؛ **90 مسیر، 115 عملیات، 127 schema، 1764 ارجاع داخلی** |
| mutationها | هر65 mutation دارای idempotency و CSRF؛ policy و شناسه FR در تمام operationها |
| ردیابی نیازمندی | هر30 FR به مدل و operationId معتبر متصل؛ 18 گروه صفحه و25 سناریوی پذیرش مرجع |
| اجرای SQL | DDL تولیدشده و SQL مکمل RLS/trigger/constraints روی **PostgreSQL19 تعبیه‌شده PGlite0.6.1** بدون خطای SQL اعمال شدند |
| قیود داده | **45 بررسی** موفق: RLS نقش غیرمالک، FK سازمان/پروژه، صدور و immutability، سقف دریافت/reversal، زمان، فایل sealed، کلاس اسناد و audit |
| نمونه UI | **42 بررسی مرورگر** موفق در Edge مستقل headless؛ desktop1440، tablet768 و mobile360؛ fa/en، منو، search/filter، فرم، tab، stateها و kanban |
| خطا و درخواست UI | pageErrors=0، consoleErrors=0، externalRequests=0 در اجرای آزمون |
| بررسی بصری | تصاویر فارسی، انگلیسی و موبایل باز و بررسی شدند؛ سرریز موبایل و بریدگی مبلغ اصلاح شد |
| اجرای تجمیعی | `npm run check` با exit code صفر پایان یافت؛ [log](checks.log) |

## شواهد قابل بازخوانی

- [گزارش قرارداد](api.json) شامل hash فایل OpenAPI و آمار validator.
- [گزارش دیتابیس](database.json) شامل نام تک‌تک45 بررسی، engine و hash schema/DDL/invariants.
- [گزارش مرورگر](ui-browser.json) شامل42 بررسی، viewportها و فهرست خطاها.
- تصاویر: [دسکتاپ فارسی](desktop-fa.png)، [دسکتاپ انگلیسی](desktop-en.png)، [موبایل فارسی](mobile-fa.png).
- [گزارش کلی ماشین‌خوان](report.json) وضعیت تحویل و محدودیت‌ها را یکجا ثبت می‌کند.

## محدودیت روشن این نتیجه

Prisma validate صحت مدل را بررسی می‌کند و به‌تنهایی امنیت/کارکرد سرویس را اثبات نمی‌کند. آزمون SQL این بسته روی موتور PostgreSQL تعبیه‌شده و به‌صورت ترتیبی انجام شده؛ **تراکنش‌های همزمان چنداتصالی روی سرور شبکه‌ای آزموده نشده‌اند**. migration روی دیتابیس واقعی مشتری یا تولید اجرا نشده است.

backend HTTP، RBAC اجرایی، اتصال OIDC/MFA، object storage/scan، workerهای خارجی، SMTP، گزارش واقعی، load، backup و restore drill هنوز پیاده‌سازی/آزمون عملیاتی نشده‌اند. 42 بررسی UI نیز آزمون کامل WCAG یا امنیت backend نیستند. داده prototype ساختگی، موقت و بدون اتصال سرور است.

برنامه تکمیل و معیارهای پذیرش عملیاتی در `docs/06-delivery-and-tests.fa.md` است. پوشش طراحی30 FR به معنای گذر30 آزمون backend نیست؛ ماتریس ردیابی این وضعیت را `not_implemented/not_run` ثبت می‌کند.
