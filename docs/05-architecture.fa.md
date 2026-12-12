# سامانه مدیریت دفتر معماری — معماری اجرایی و استقرار ترکیبی

نسخه 1.0 | 2026-12-06 | مطابق SRS نسخه اول

## 1. انتخاب معماری

وب responsive با TypeScript و React/Next.js، BFF هم‌origin برای OIDC/session و backend ماژولار NestJS انتخاب طراحی است. منطق کسب‌وکار فقط در application serviceهای backend قرار می‌گیرد؛ Next server action مسیر دوم برای دورزدن آن نمی‌سازد. Prisma 7 و PostgreSQL مدل تراکنشی را نگه می‌دارند. در این بسته فقط ابزار Prisma با نسخه دقیق آزموده‌شده pin می‌شود؛ frontend/backend frameworkها هنوز نصب یا bootstrap نشده‌اند.

نسخه اول modular monolith است: یک API قابل انتشار و یک worker از همان کد domain؛ تفکیک ماژول با interface و policy، نه microservice برای هر جدول. jobهای سنگین scan، CSV، اعلان و ایمیل دعوت در worker، خارج request تعاملی اجرا می‌شوند. OutboxEvent پایگاه صف پایدار است؛ worker با `FOR UPDATE SKIP LOCKED` و lease پردازش می‌کند. Redis در V1 وابستگی اجباری نیست و فقط در صورت نیاز کارایی افزوده می‌شود.

```mermaid
flowchart LR
  Browser[مرورگر fa/en] --> Proxy[TLS reverse proxy]
  Proxy --> Web[Next.js + BFF]
  Web --> API[NestJS modular API]
  Web --> IdP[OIDC IdP]
  API --> PG[(PostgreSQL + RLS)]
  API --> Files[(S3-compatible object store)]
  Worker[Worker + Outbox] --> PG
  Worker --> Files
  Worker --> Scan[اسکن محلی فایل]
  Worker --> SMTP[SMTP دعوت]
  API --> Metrics[Metrics + logs]
```

مشتری مرورگر مستقیم به DB یا worker دسترسی ندارد. upload ticket فقط برای object موقت قرنطینه است؛ download از gateway مجوزدار عبور می‌کند. IdP سازگار OIDC در نصب خصوصی داخل LAN قرار می‌گیرد؛ حساب و MFA در همان مرجع قابل استفاده است. provisioning مالک اولیه با فرمان مدیریتی یک‌بارمصرف، با audit و بدون ثبت‌نام عمومی.

## 2. مرز ماژول‌ها و ساختار پیشنهادی پیاده‌سازی

```text
apps/web/                 # shell, BFF session, fa/en, route guards, pages
apps/api/src/modules/
  identity/ tenancy/ clients/ projects/ tasks/ documents/
  approvals/ finance/ time/ meetings/ notifications/ reports/ operations/
apps/worker/              # outbox dispatcher, scan, CSV, invitation delivery, GC
packages/domain/          # state machines, authorization, money/date rules
packages/database/        # generated Prisma, transaction context, repositories
packages/contracts/       # generated types from api/openapi.json
packages/i18n/            # fa/en catalogs + direction + validation keys
packages/ui/              # typed reusable components and design tokens
```

این tree نقشه ساخت برنامه است؛ پوشه‌های apps در این تحویل وجود ندارند. فایل‌های واقعی این بسته را README معرفی می‌کند. شناسه operationId و schema قرارداد منبع code generation خواهند بود؛ Prisma types مستقیم DTO عمومی نیستند. server فقط فیلدهای allowlist را serialize می‌کند، مخصوصاً پرتال و مالی.

## 3. profileهای استقرار

| جزء | CLOUD | PRIVATE | HYBRID |
|---|---|---|---|
| Web/BFF/API/Worker | ابر | شبکه دفتر | شبکه دفتر |
| PostgreSQL مرجع | ابر | دفتر | دفتر |
| Object storage + scanner | ابر مجاز مشتری | دفتر | دفتر |
| OIDC/SMTP | provider مجاز | سرویس LAN | سرویس LAN |
| کنترل انتشار | registry/CI | bundle امضاشده واردشده | خروجی محدود به registry/کنترل ابر |
| heartbeat | اختیاری | خاموش | فقط با allowCloudHeartbeat |
| پشتیبان خارج محل | رمزگذاری‌شده | مقصد انتخاب دفتر | مقصد انتخاب دفتر با انتقال رمزگذاری‌شده |

`hybrid` به معنی دو نویسنده محلی/ابری نیست. ابر در hybrid هیچ داده عملیاتی مشتری را نگه نمی‌دارد مگر backup رمزگذاری‌شده‌ای که مالک صریحاً فعال کرده باشد. backup، replica عملیاتی و اختیار نوشتن ایجاد نمی‌کند. heartbeat حداکثر installationId/version/health است و هیچ PII یا نام tenant در آن نیست.

پیکربندی لازم data plane: deploymentId و authorityEpoch مورد انتظار؛ app origin و مسیر OIDC allowlist؛ runtime/migration/worker DB URLs با نقش‌های جدا؛ object endpoint/bucketها و credential محدود؛ کلیدهای session/CSRF/invitation/capability و version آن‌ها؛ scanner socket؛ SMTP؛ backup target و encryption key؛ locale/timezone defaults. مقدار secret واقعی در Git یا این اسناد ذخیره نمی‌شود.

## 4. جداسازی داده و اتصال DB

role مهاجرت صاحب schema؛ role API بدون SUPERUSER/BYPASSRLS و بدون DDL؛ role worker نیز بدون BYPASSRLS و با مجوز فقط عملیات لازم. FORCE RLS همه جدول‌های tenant را پوشش می‌دهد. در هر واحد کار، حتی read، transaction و `set_config('app.tenant_id',tenantId,true)` از context معتبر اجرا می‌شود. متغیر سطح connection بدون local=true در pool ممنوع است.

RLS در این طرح جداسازی سازمان است، نه کنترل نقش/پروژه. service policy شرط نقش، عضویت پروژه، صاحب رکورد و clientId پرتال را اضافه می‌کند. دسترسی audit فقط OWNER/ADMIN متناسب سیاست؛ runtime اجازه UPDATE/DELETE audit ندارد. محتوای secret و فایل در audit درج نمی‌شود.

پیش از auth، lookup سازمان/نشست از مسیر داخلی محدود انجام می‌شود: route دامنه/tenantSlug از allowlist نصب به tenant UUID نگاشت می‌شود، سپس همان tenant context پیش از Session lookup برقرار می‌شود. session cookie به data plane و tenant همان origin مقید است. browser نمی‌تواند tenantId آزاد به endpointهای کسب‌وکار بدهد. worker فهرست tenantهای خودش را از manifest نصب می‌گیرد و context هر tenant را جدا می‌گذارد؛ برای scan صف را بدون context کلی نمی‌خواند.

## 5. fencing و انتقال مرجع

Guard روی هر mutation، از جمله worker، تطابق deploymentId، epoch و maintenanceReadOnly را بررسی می‌کند. این مقایسه به‌تنهایی جلوی نوشتن روی یک clone قدیمی با تنظیمات قدیمی را نمی‌گیرد. بنابراین اختیار نوشتن باید با **fencing عملیاتی** کامل شود: پیش از cutover، credential نویسنده مرجع قدیم revoke/rotate شود و DB آن در سطح role و مسیر شبکه فقط‌خواندنی گردد؛ سپس نصب جدید اختیار بگیرد. در hybrid آفلاین، lease اجباری cloud ممنوع است؛ مرجع محلی تا زمان fencing صریح خودکفاست.

ترتیب cutover: maintenance → drain/stop worker → backup DB+object manifest+کلیدهای لازم → restore محیط جدید و checksum verify → قطع اختیار writer و بستن ورودی مرجع قدیم → افزایش epoch در نصب جدید → صدور credential جدید و routing جدید → invalidate sessions → smoke tests → بازکردن write. اجازه همزمان نوشتن دو طرف در هیچ مرحله‌ای داده نمی‌شود. rollback بعد از write جدید مستلزم انتقال معکوس داده است، نه تغییر ساده DNS.

## 6. outbox، retry و عملیات فایل

تراکنش domain، audit و outbox را با هم commit می‌کند. worker: claim کوتاه با lease/lockedUntil → انجام اثر خارجی با idempotent eventId → علامت موفق. crash بعد از اثر و قبل mark ممکن است تکرار ایجاد کند؛ receiver/Notification.eventKey باید تکرار را حذف کند. تأخیر پایه تلاش‌ها 1/5/30/120/600 ثانیه و ادامه با سقف600 ثانیه و jitter؛ حداکثر10 تلاش، سپس dead-letter با lastErrorCode طبقه‌بندی‌شده. OWNER وضعیت شکست را می‌بیند و retry دستی با audit دارد. اطلاعات تماس و token خام در log نیستند؛ envelope دعوت رمزگذاری‌شده و پس از ارسال پاک می‌شود.

Upload: رزرو 15 دقیقه با quota → PUT quarantine با checksum → کپی مشروط به key نهایی متفاوت و immutable → تراکنش نسخه+outbox scan → CLEAN → انتشار/تأیید. GC رزرو منقضی و objectهای orphan را با grace period 24h و کنترل عدم ارجاع DB پاک می‌کند. upload incomplete هرگز DocumentVersion قابل دانلود نمی‌سازد. خطای scanner وضعیت FAILED دارد، هرگز CLEAN فرض نمی‌شود.

## 7. پشتیبان، بازیابی و پایش

PITR هدف 15 دقیقه، RTO هدف 4 ساعت؛ snapshot روزانه، نگهداری پیش‌فرض 30 روز، drill ماهانه محیط جدا. objectها versioned/immutable و manifest با cutoff سازگار DB باشند. پیش از GC هر object، پنجره restore backup بررسی شود تا نسخه‌ای که backup قدیمی به آن اشاره می‌کند نابود نشود. کلید رمزگذاری جدا از محل backup و با مسیر بازیابی آزمایش‌شده نگهداری شود.

restore نباید ایمیل دعوت، notification خارجی یا اثر worker قدیمی را دوباره بفرستد: worker ابتدا paused، fence source تأیید، وضعیت leaseها بازبینی، outbox replay با dedupe و policy بازیابی؛ سپس باز شود. backup success فقط انتقال موفق نیست؛ timestamp آخرین restore موفق جداگانه گزارش می‌شود.

metrics: availability/latency/error، connection pool، lock/deadlock، outbox pending/dead-letter، scan lag، storage quota، backup lag و session failure. requestId از edge تا audit/outbox حمل شود. liveness فقط process؛ readiness شامل DB/فایل و scanner-dependent قابلیت‌ها، جزئیات داخلی در endpoint عمومی فاش نشود.

## 8. CI و مسیر انتشار

1. lint/typecheck، اعتبارسنجی Prisma و OpenAPI، ممنوعیت drift DTOها؛ تولید client/types از قرارداد.
2. database integration روی PostgreSQL production-major انتخاب‌شده؛ اعمال migration از صفر و upgrade از نسخه قبلی؛ RLS با نقش غیرمالک.
3. تست policy برای هر operation، مالی Decimal+concurrency، upload/approval+scan، export/portal isolation.
4. UI fa/en، viewport360/768/1440، keyboard/accessibility و تست انتهابه‌انتها.
5. image scan و lockfile، SBOM، build امضاشده، staging restore rehearsal و پذیرش مالک.
6. انتشار expand/contract با migration runner یکتا، backup پیش از تغییر، health gate؛ rollback تصویر فقط وقتی schema سازگار است.

این بسته محیط cloud/private واقعی را ایجاد نمی‌کند. profileها طرح اجرایی‌اند و SLA، امنیت تولید و backup drill باید پس از پیاده‌سازی در زیرساخت انتخاب‌شده اثبات شوند.
