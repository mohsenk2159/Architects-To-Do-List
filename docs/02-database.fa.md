# سامانه مدیریت دفتر معماری — طراحی دیتابیس و تراکنش‌ها

نسخه: 1.0 | مبنا: `01-SRS.fa.md` | تاریخ: 2026-12-06

ساختار نهایی این طراحی شامل 32 مدل و 16 enum است.

## مرجع فایل‌ها

- `prisma/schema.prisma`: مدل قابل اعتبارسنجی PostgreSQL؛ generator با provider `prisma-client` و خروجی صریح `generated/prisma`.
- `prisma.config.ts`: URL اتصال از `DATABASE_URL`؛ داده اتصال داخل schema یا مخزن نیست.
- `prisma/sql/invariants.sql`: SQL تکمیلی برای append به migration اولیه تولیدشده؛ migration مستقل یا از قبل اعمال‌شده نیست.
- `prisma/migrations/202612060001_initial/migration.sql`: migration اولیه آماده این بسته، شامل DDL تولیدشده و SQL تکمیلی فوق. روی سرور مشتری/تولید اجرا نشده؛ آزمون این بسته روی PostgreSQL تعبیه‌شده است. SQL مکمل دوباره به این migration اضافه نشود.
- `prisma/initial.generated.sql`: فقط DDL تولیدشده از Prisma برای مقایسه و بازتولید؛ به‌تنهایی شامل RLS/triggerهای مکمل نیست.

شناسه‌ها UUID هستند. همه مدل‌های داده یک سازمان `tenantId` دارند؛ خود Tenant با id محدود می‌شود. تمام رابطه‌های محتوایی با tenantId و رابطه‌های وابسته به پروژه با projectId در FK ترکیبی محافظت می‌شوند. یک user به یک سازمان تعلق دارد؛ یک شخص می‌تواند در نصب دیگر یا سازمان دیگر User مستقل داشته باشد. ایمیل در سطح سازمان یکتا است. ارتباط OIDC با issuer و subject همان نصب نگهداری می‌شود؛ رمز عبور و access/refresh token خام ذخیره نمی‌شود.

## مدل‌ها و نیازمندی‌های پوشش‌داده‌شده

| مدل | کلید/رابطه و نقش | نیازمندی |
|---|---|---|
| Tenant | slug یکتا، primaryDeploymentId، authorityEpoch، maintenanceReadOnly و allowCloudHeartbeat پیش‌فرض false | FR-03,04,26,30 |
| User / UserRole | هویت OIDC، وضعیت، clientId اختیاری، نقش‌های چندگانه با کلید مرکب | FR-01,04,05,25 |
| Session | hash نشست و CSRF، authEpoch برای fencing، انقضا/ابطال | FR-01,04 |
| Invitation | hash یک‌بارمصرف، ایمیل، یک نقش، clientId، انقضا/مصرف و version برای لغو همزمان | FR-02,05 |
| Client / Contact | مشتری، مخاطب و آرشیو منطقی، بدون cascade مالی | FR-06,28 |
| Project / ProjectMember | کد یکتا، مشتری، managerId، ارز/بودجه و اعضای PM/MEMBER | FR-07,09,28 |
| Phase | position یکتا در پروژه، تحویل‌دادنی و تاریخ | FR-08 |
| Task / TaskComment | phaseId، مسئول عضو همان پروژه، وضعیت و دیدگاه plain text | FR-10,11 |
| Document / DocumentVersion | متادیتا، accessClass، شماره نسخه یکتا، objectKey، sha256، scan، انتشار مستقل نسخه | FR-12,13 |
| UploadSession | رزرو پایدار سهمیه با اندازه/هش، انقضای upload و اتصال یک‌به‌یک به نسخه نهایی | FR-12 |
| Approval | ارجاع به نسخه و سند همان پروژه، بازبین، نتیجه و version | FR-14,25 |
| Contract | snapshot متنی، شماره یکتا، زنجیره supersedes، پیوست نسخه‌شده | FR-15 |
| Invoice / InvoiceItem | شماره زمان صدور، تاریخ، snapshot صادره، اقلام و جمع decimal | FR-16 |
| Payment | append-only، RECEIPT/REVERSAL، reversal کامل یک دریافت | FR-17 |
| Expense | مبلغ، دسته، تاریخ، رسید با FK همان پروژه | FR-18 |
| TimeEntry | ثبت دستی دقیقه/روز؛ نویسنده و بازبین متمایز | FR-19 |
| Meeting / MeetingAttendee / MeetingAction | برنامه/صورتجلسه، حاضرین، اقدام با assigneeId عضو پروژه و dueDate و یک task یکتا برای تبدیل | FR-20 |
| Notification | messageKey+args ترجمه‌پذیر، dedupe گیرنده+eventKey | FR-21,26 |
| AuditEvent | رویداد append-only با actor/requestId/entity و نام فیلدهای تغییر | FR-27 |
| OutboxEvent | رویداد پایدار با lease، attempt، backoff و کلید dedupe | FR-21 |
| IdempotencyRecord | یکتایی tenant+user+route+key و hash درخواست | FR-29 |
| ExportJob | فیلتر و snapshot مجوز، شیء خروجی و انقضا | FR-24 |
| DeploymentStatus | وضعیت آخرین backup/restore drill؛ بدون credential یا مسیر داخلی | FR-30 |
| NumberCounter | کلید tenant+series+year، تخصیص اتمی شماره در تراکنش صدور | FR-16 |

FR-22/23 گزارش و داشبورد projectionهای query هستند، نه جداول aggregate جدید. به‌صورت اولیه از indexهای مدل‌های عملیاتی و queryهای scopeدار استفاده شود. materialized view فقط پس از اندازه‌گیری با refresh و امنیت مشخص اضافه شود. ستون‌های اختیاری Prisma در JSON API به‌صورت null صریح projection می‌شوند؛ DTO خود مدل Prisma نیست.

## قرارداد نوع و نام‌گذاری

`phaseId` نام واحد مرحله در schema و API است. `locale` رشته BCP47 با whitelist اولیه fa/en و قابلیت توسعه است. timezone رشته IANA و اعتبارسنجی سرویس؛ `DateTime @db.Date` برای تاریخ کسب‌وکار و `Timestamptz(3)` برای لحظه زمانی. مقدار Date ورودی Prisma در سرور به UTC midnight canonical تبدیل شود و هنگام خروج فقط YYYY-MM-DD تولید شود؛ timezone نمایش نباید روز را جابه‌جا کند.

مبلغ/qty/taxRate در API رشته decimal، `sizeBytes` و quota نیز رشته صحیح هستند؛ BigInt خام JSON.stringify نمی‌شود. ارز با Char(3)، برابری با ارز پروژه از FK محافظت می‌شود. Invoice.clientId باید همان clientId پروژه باشد؛ این رابطه اضافی در SQL تکمیلی تعریف شده است. تغییر ارز پروژه بعد از ایجاد اولین رکورد مالی با FK محدود می‌شود.

`version` از 1 شروع می‌شود. UPDATE از الگوی `where: {id, tenantId, version: expected}` و `version: {increment:1}` پیروی می‌کند؛ affectedRows=0 پس از کنترل وجود مجاز به `409 VERSION_CONFLICT` تبدیل شود. وضعیت‌های محاسبه‌ای paid/partial/overdue در DB ذخیره نمی‌شوند. حذف اصلی مالی/اسناد ممنوع است؛ آرشیو ویژگی داده مرجع است.

## تفکیک تضمین دیتابیس و سرویس

| invariant | تضمین داده | کنترل سرویس اجباری |
|---|---|---|
| جداسازی سازمان | composite FK، RLS در SQL تکمیلی | session→tenant معتبر، RBAC/project/client scope برای تمام queries و files |
| مرحله/مسئول task | مرحله و ProjectMember همان پروژه در FK | فعال‌بودن شخص، نقش داخلی، اختیار assign و transition |
| manager پروژه | User همان سازمان در FK | ساخت ProjectMember با role PM و کنترل حفظ آن در تراکنش |
| نقش CLIENT | Invitation CHECK و User.client FK | عدم ترکیب CLIENT/داخلی، clientId لازم و حساب فعال؛ قفل Tenant برای تغییر OWNER |
| آخرین OWNER | در این SQL trigger ندارد | قفل Tenant، شمارش مالک فعال پس از تغییر، رد صفر؛ انتقال مالکیت در همان transaction |
| نسخه فایل | checksum/size CHECK؛ محافظت identity و عدم DELETE؛ مقایسه با upload معتبر و الزام final key متفاوت؛ منع انتشار FINANCE | quota reservation، copy شرطی به final key immutable، sniff type، scan worker، جلوگیری دانلود قبل CLEAN، کنترل accessClass و مجوز |
| تأیید | partial unique یک PENDING در سند؛ reason/timestamp CHECK | بازبین مجاز، CLEAN+published برای مشتری، transition اتمی با version؛ نیازمندی هم‌مشتری |
| فاکتور صادره | اقلام فقط DRAFT؛ مجموع اقلام هنگام صدور؛ عدم حذف و عدم ویرایش snapshot | محاسبات minor unit، snapshot مشتری/عنوان/سیاست گردکردن، شماره و مجوز، issueDate≤dueDate |
| پیوست مالی | Contract فقط نسخه CLEAN با کلاس CONTRACT و Expense فقط نسخه CLEAN با کلاس FINANCE همان سازمان/پروژه | فیلتر PROJECT/CONTRACT/FINANCE در تمام فهرست‌ها، جزئیات، جستجو، upload و download؛ کلاس پس از اولین upload تغییر نکند |
| دریافت | قفل Invoice در trigger، net در [0,total]، reversal همان دریافت، append-only | مجوز مالی، دقت ارز، idempotency، ثبت audit و outbox در همان transaction |
| زمان | دقیقه روز <=1440 با lock User؛ بازبین != نویسنده؛ approved values قفل؛ DELETE فقط DRAFT/REJECTED | مجوز نویسنده/پروژه/بازبین، state machine، دلیل بازگشایی؛ تغییر روز/نویسنده با recreate draft |
| آرشیو | FKهای Restrict از cascade جلوگیری می‌کنند | ممنوعیت mutation فرزندان پروژه آرشیوشده، شروط تکمیل و بازگشایی |
| audit | trigger append-only | رویداد همراه mutation و منع log secrets؛ runtime grant بدون UPDATE/DELETE |
| مرجع استقرار | Tenant.primaryDeploymentId+epoch | middleware در همه mutations و jobs؛ SQL به‌تنهایی مرجع نصب را تشخیص نمی‌دهد |

کامل‌بودن مدل Prisma به معنای پیاده‌سازی policy یا همه قواعد کسب‌وکار نیست. triggerها بخشی از دفاع داده‌اند؛ توابع runtime عمومی نباید SQL خام از کاربر بپذیرند.

## جداسازی اسناد پروژه و پیوست‌های مالی

Document.accessClass از enum `DocumentAccess` با مقادیر PROJECT/CONTRACT/FINANCE و پیش‌فرض PROJECT است. PROJECT برای نقشه و تحویل‌دادنی عمومی پروژه، CONTRACT برای پیوست قرارداد و FINANCE برای رسید هزینه داخلی است. «عضو پروژه بودن» مجوز مشاهده رسید مالی ایجاد نمی‌کند؛ اسناد FINANCE فقط با OWNER/FINANCE در همان tenant قابل دسترس‌اند. ADMIN یا PM صرفاً با نقش اداری/پروژه‌ای به FINANCE دسترسی ندارند. CONTRACT از policy قرارداد و پروژه پیروی می‌کند؛ پرتال مشتری فقط قرارداد فعال/تکمیل‌شده مجاز خودش و پیوست CLEAN مرتبط را از مسیر قرارداد دریافت می‌کند. فهرست عمومی اسناد/جستجو/پرتال صرفاً PROJECT را نشان می‌دهد و هیچ پاسخ عمومی نام، اندازه، نسخه یا objectKey پیوست مالی را افشا نمی‌کند.

ساخت سند FINANCE فقط با مجوز مالی؛ ایجاد/تغییر CONTRACT با مجوز قرارداد؛ تغییر accessClass فقط قبل از اولین UploadSession یا DocumentVersion و زیر lock سند در **سرویس** مجاز است. پس از هر upload، حتی EXPIRED/FAILED، کلاس ثابت می‌ماند تا فایل قبلاً طبقه‌بندی‌شده با relabel نشت نکند؛ برای اصلاح اشتباه باید سند جدید در کلاس درست ایجاد شود. endpoint عمومی PATCH کلاس را بدون این policy عوض نمی‌کند. این freeze به‌صورت service invariant است، نه تضمین trigger فعلی.

SQL تکمیلی، پیوست Contract را به نسخه CLEAN+CONTRACT و رسید Expense را به CLEAN+FINANCE در همان tenant/project محدود و انتشار FINANCE را رد می‌کند. این کنترل، جانشین policy پاسخ و دانلود نیست: حتی دانستن UUID یا داشتن ticket قدیمی به عضو پروژه اجازه دانلود FINANCE نمی‌دهد. کنترل دسترسی در gateway دانلود و finalize آپلود هم دوباره از Document.accessClass و نقش جاری بررسی شود؛ RLS فقط tenant را محدود می‌کند و درون همان tenant مانع نشت نقش مالی نمی‌شود.

## الگوهای تراکنش اجرایی

### Tenant scope و RLS

برای هر درخواست و هر job یک transaction کوتاه با runtime role بدون SUPERUSER/BYPASSRLS و غیرمالک جدول ایجاد شود. ابتدا `SELECT set_config('app.tenant_id', $1, true)` پارامتری و فقط از session/lease معتبر؛ سپس عملیات Prisma با همین transaction client. استفاده از SET سراسری روی connection pool یا query بیرون transaction ممنوع است. scope گمشده هیچ رکوردی برنمی‌گرداند. RLS در سطح tenant است و جای RBAC یا project/client policy را نمی‌گیرد.

login/session lookup قبل از دانستن tenant: slug نصب در allowlist router مشخص، bootstrap identity محدود و فقط Session hash/tenant/User فعال؛ پس از resolver دوباره scope tenant روی runtime transaction اعمال شود. از role دارای دسترسی آزاد برای queryهای عادی استفاده نشود. migration/backup worker مجوز جدا و خارج از API دارند.

### ساخت پروژه

قفل Tenant/Client در تراکنش؛ کنترل مدیر فعال داخلی و ارز؛ INSERT Project و ProjectMember مدیر با PM؛ audit+outbox؛ commit. Project.managerId FK تنها وجود شخص را تضمین می‌کند؛ وجود عضویت PM باید اتمی در سرویس بررسی شود. جابه‌جایی position مراحل با offset موقت در transaction انجام شود تا unique position نقض نشود.

### صدور فاکتور

1. idempotency row را با INSERT دارای unique scope رزرو کنید؛ concurrent duplicate در همان unique منتظر commit می‌ماند.
2. Invoice را SELECT FOR UPDATE کنید؛ DRAFT/version/tenant/project policy را بررسی کنید.
3. اقلام را با decimal محاسبه کنید. نمونه EUR: qty=3، unitPrice=19.9950 → subtotal=59.99، taxRate=9.00 → tax=5.40، total=65.39. HALF_UP روی subtotal و مالیات هر ردیف؛ سپس جمع ردیف‌ها. نمونه IRR: 2×1250.5000=2501 و مالیات 9%=225 → total=2726 IRR.
4. NumberCounter با سری INV و سال میلادی issueDate، `INSERT ... ON CONFLICT ... DO UPDATE SET value=value+1 RETURNING value`، شماره `INV-2026-000001`. rollback شماره commit‌نشده را مصرف نمی‌کند؛ پس از صدور هیچ‌گاه شماره بازیافت نشود.
5. snapshot شامل نام/آدرس مشتری و اقلام و currency/minorUnit/roundingPolicyVersion، status ISSUED، جمع‌ها و شماره را در یک update بنویسید؛ audit/outbox/idempotency response همان تراکنش.

دریافت نیز روی همان invoice row قفل می‌گیرد؛ trigger جمع خالص را دوباره کنترل می‌کند. reversal V1 کامل یک receipt است؛ اصلاح مبلغ با reversal کامل و receipt جدید. نرخ ارز/بازپرداخت واقعی از درگاه در دامنه نیست. HTTP پاسخ پس از commit ارسال شود؛ timeout پس از commit با همان Idempotency-Key قابل بازیابی است.

### بارگذاری نسخه فایل

ابتدا قفل Tenant quota و ثبت UploadSession با اندازه/هش مورد انتظار، objectKey تصادفی و expiresAt برابر 15 دقیقه؛ سهمیه مصرفی = جمع نسخه‌های ذخیره‌شده + uploadهای INITIATED منقضی‌نشده + خروجی‌های موجود. URL قرنطینه فقط برای همان key و Content-Length و حداکثر 15 دقیقه معتبر باشد؛ token خام در DB/log نباشد. metadata فایل در UploadSession ذخیره می‌شود و نام/objectKey از client در finalize پذیرفته نمی‌شود. finalize، HEAD/size/checksum واقعی را با reservation مقایسه، سپس Tenant و Document را به همین ترتیب lock، و `number=max(number)+1` را زیر lock و unique index تولید می‌کند. همان تراکنش DocumentVersion PENDING با uploadId یکتا، وضعیت UploadSession FINALIZED و outbox scan می‌سازد؛ retry finalize با uploadId همان نسخه را برمی‌گرداند. کاربر فقط upload خودش و همان سند را finalize می‌کند. reservation منقضی/FAILED سهمیه را آزاد می‌کند؛ object بی‌مرجع/ناتمام با GC حداکثر 24 ساعت پاک می‌شود؛ نشست منقضی نسخه جدید نمی‌سازد. quota و lockها در سرویس الزامی‌اند و خود وجود مدل به معنی پیاده‌سازی رزرو نیست.

URL PUT قرنطینه پس از finalize ممکن است تا انقضا معتبر بماند؛ بنابراین UploadSession.objectKey فقط key موقت است. پس از تطبیق bytes، فایل با copy شرطی checksum/ETag به **key نهایی متفاوت، غیرقابل overwrite و با write مجزا** منتقل شود. DocumentVersion.objectKey فقط key نهایی را نگه می‌دارد؛ trigger برابری key موقت/نهایی یا اختلاف اندازه/هش/نام/سازنده را رد می‌کند، ولی خود storage immutability را اجرا نمی‌کند. ترتیب نهایی lockها Tenant → Document → UploadSession است؛ وضعیت upload پیش از INSERT نسخه INITIATED و پس از آن در همان transaction FINALIZED می‌شود. copy موفق و تراکنش ناموفق، object بی‌مرجع با GC محافظت‌شده می‌سازد؛ GC هرگز شیء مرجع‌دار را حذف نمی‌کند.

scan worker فقط وضعیت و زمان scan را تغییر می‌دهد؛ worker object را درجا بازنویسی نمی‌کند. فایل اصلی immutable و preview فایل جدا مشتق‌شده است؛ نسخه منتشره فقط CLEAN. شمارنده number تحت lock تولید می‌شود؛ checksum یکسان را می‌توان هشدار داد ولی نسخه را بدون تصمیم کاربر حذف نکنید. Contact و Phase و MeetingAction دارای createdAt/updatedAt برای صفحه‌بندی‌اند؛ Invoice.notes فقط در DRAFT قابل تغییر است و در snapshot صدور لحاظ می‌شود.

### Outbox و idempotency

worker در scope هر tenant با `FOR UPDATE SKIP LOCKED` lease کوتاه می‌گیرد؛ processing پس از commit lease و با handlerهای idempotent. retries برابر 1/5/30/120/600 ثانیه و سقف 10، سپس lastErrorCode و نیاز به replay اپراتور؛ notifications unique eventKey+receiver. payload فقط شناسه‌ها، نه token یا نسخه کامل سند. authorization در زمان مصرف job و در دانلود export دوباره بررسی شود. IdempotencyRecord.responseBody شامل URL یا secret نباشد؛ پاسخ دانلود از cache idempotency برگردانده نشود. رکورد ناقص lease/request timeout باید با transaction rollback آزاد شود؛ worker صدا زدن سرویس بیرونی داخل تراکنش مالی ممنوع.

## migration و عملیاتی‌کردن

برای **همین نسخه تحویلی**، migration اولیه ترکیب‌شده و migration_lock.toml موجودند؛ پس از تأمین PostgreSQL آزمایشی و credential migration، `prisma migrate deploy` تمام فایل را یک‌بار اعمال می‌کند. دستور بررسی بسته، برابری migration با DDL تولیدشده + SQL مکمل را نیز می‌سنجد. هیچ credential محیط واقعی در بسته نیست. مراحل create-only زیر فقط روش **بازتولید پیش از اولین استقرار** هستند؛ پس از اعمال migration، فایل اعمال‌شده بازنویسی نمی‌شود و تغییرات در migration جدید می‌آیند.

1. ابزار Prisma هم‌نسخه package/lock پروژه، PostgreSQL جدا مخصوص توسعه و DATABASE_URL برای migration role فراهم شود.
2. `prisma format` و `prisma validate`؛ سپس `prisma migrate dev --name initial --create-only` روی DB توسعه. دستور نباید به دیتابیس تولید اشاره کند.
3. محتوای `prisma/sql/invariants.sql` را بعد از DDL در migration.sql همان initial اضافه و آن را commit کنید؛ بار دوم فایل جدا اجرا نشود. shadow DB نیز باید migration و SQL را کامل اجرا کند.
4. migration را روی DB خالی test با `prisma migrate deploy` اعمال و تست constraints/RLS/trigger اجرا کنید؛ `prisma db push` جای این مسیر را نمی‌گیرد و SQL سفارشی را نصب نمی‌کند.
5. operator نقش‌های migration، runtime، scan،backup و retention را جدا بسازد. runtime فقط USAGE schema و SELECT/INSERT/UPDATE/DELETE جداول لازم؛ برای AuditEvent فقط SELECT/INSERT و Payment فقط SELECT/INSERT. role مالک برای API استفاده نشود. grant به functionهای حساس/DDL و TRUNCATE داده نشود.
6. `prisma generate` خروجی را می‌سازد. adapter اتصال PostgreSQL در composition root backend اضافه شود؛ این schema و config خودشان backend اجرا نمی‌کنند.
7. bootstrap Tenant/User OWNER توسط مسیر مدیریتی آفلاین و role migration با داده OIDC verified، پیش از بازکردن ترافیک؛ seed تولید خودکار با رمز پیش‌فرض وجود ندارد.

تنظیم RLS شامل Tenant و همه جداول tenantدار است. export/scan/retention هرکدام tenant lease دارند؛ backup روال اپراتور با مجوز مستقل است. پاک‌سازی audit پس از retention یک عملیات offline ثبت‌شده با table owner و غیرفعال‌سازی محدود trigger/restore بعدی است؛ API runtime توان دورزدن append-only ندارد. پشتیبان باید object version manifest و checksum را همراه PostgreSQL PITR نگه دارد.

## آزمون‌های ضروری پیش از تولید

- FK منفی tenant/project/phase/assignee/invoice/client/currency؛ سشن RLS خالی و scope A برای B.
- دو receipt همزمان بیش از مانده؛ receipt همزمان VOID؛ دو reversal یک receipt؛ payment UPDATE/DELETE رد.
- issue فاکتور با اقلام خالی/جمع غلط؛ تغییر item پس از صدور؛ حذف invoice/contract/version رد.
- دو approval PENDING برای یک سند؛ تغییر identity فایل؛ publish نسخه ناپاک رد.
- دو TimeEntry همزمان عبور از 1440؛ approved value edit و self approval رد.
- query runtime role نتواند ALTER/TRUNCATE/disable trigger یا تغییر audit انجام دهد.
- integration سیاست‌های صرفاً سرویس: آخرین OWNER، CLIENT mixed role، آرشیو، active user، single writer/epoch و replay jobs.

این فایل SQL و معماری تراکنش باید روی PostgreSQL واقعی آزموده شود؛ نتیجه `prisma validate` فقط صحت ساختار Prisma را ثابت می‌کند و اجرای RLS/trigger یا هدف کارایی را ثابت نمی‌کند.
