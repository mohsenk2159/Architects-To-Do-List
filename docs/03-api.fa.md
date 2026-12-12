# سامانه مدیریت دفتر معماری V1 — قرارداد API و راهنمای پیاده‌سازی

نسخه: 1.0 | تاریخ: 2026-12-06 | مبنا: `01-SRS.fa.md` و `prisma/schema.prisma`

فایل مرجع ماشین‌خوان `api/openapi.json` با OpenAPI 3.1 است. این فایل قرارداد ورودی/خروجی است؛ وجود آن به معنای پیاده‌سازی سرور یا گذر آزمون‌های HTTP نیست. هر operation دارای `operationId` ثابت، `x-policy` و `x-requirements` است. تمام مسیرهای زیر نسبت به `/api/v1` و همان origin رابط وب هستند.

## 1. معماری درخواست و مرز اعتماد

مسیر معمول: browser → reverse proxy → BFF/session+CSRF → tenant/authority guard → policy → validation → application service → transaction+Prisma → serializer. Worker از همان policy سطح سازمان، transaction و outbox استفاده می‌کند و از مرورگر قابل فراخوانی مستقیم نیست. Prisma Client هرگز به frontend bundle وارد نمی‌شود.

در هیچ body/query کسب‌وکار `tenantId` پذیرفته نمی‌شود؛ حتی یک فیلد ناشناخته باعث `422 VALIDATION_ERROR` است. سازمان از نشست و route معتبر پیش از ورود مشخص می‌شود. `tenantSlug` فقط در شروع OIDC انتخاب سازمان را انجام می‌دهد، نه در endpointهای کسب‌وکار. هر `id` ورودی باید با tenant فعال lookup شود؛ عدم تطابق یا رکورد پنهان `404`، نه پیام افشاکننده دفتر دیگر. نقش در UI امنیت ایجاد نمی‌کند؛ policy سمت سرور همیشه اجرا می‌شود.

هر mutation قبل از اجرای تراکنش، `Tenant.primaryDeploymentId` و `authorityEpoch` را با نصب و epoch معتبر پیکربندی مقایسه می‌کند؛ mismatch یا maintenance → `503 AUTHORITY_MISMATCH/MAINTENANCE`. fallback به دیتابیس دیگری انجام نمی‌شود.

## 2. ورود OIDC و نشست

1. `GET /auth/login?tenantSlug=...&returnTo=/fa/projects`: issuer از allowlist همان نصب؛ `returnTo` فقط مسیر نسبی همان origin، بدون `//`، `\\`، scheme یا encoded redirect؛ state/nonce/PKCE S256 در cookie گذرای امضاشده و HttpOnly.
2. `GET /auth/callback`: code یک‌بارمصرف در backend exchange می‌شود؛ state، nonce، issuer، audience، `email_verified` و شرط MFA نقش‌های حساس بررسی می‌شوند. کد/token/query هرگز log نمی‌شود.
3. کاربر عضو فعال، cookie به نام `__Host-archoffice-session` با token تصادفی 256بیتی می‌گیرد؛ DB فقط hash را نگه می‌دارد؛ `Secure; HttpOnly; SameSite=Lax; Path=/` و بدون Domain. عمر مطلق اولیه 8 ساعت، خروج/تعلیق/تغییر اختیار موجب ابطال می‌شود. در هر درخواست وضعیت ACTIVE و epoch بررسی می‌شود.
4. هویت معتبر بدون عضویت فقط cookie رمز‌شده و امضاشده `__Host-archoffice-preauth` ده‌دقیقه‌ای دریافت می‌کند؛ شامل issuer/subject/email verified و nonce است، در این مرحله هیچ مجوز داده‌ای ندارد. از آن فقط برای پذیرش دعوت استفاده می‌شود.
5. `/auth/context` فقط در همان origin و بدون CORS عمومی، وضعیت و CSRF متصل به همان نشست/preauth را می‌دهد. بدون هویت، `csrfToken:null`. `/me` در نشست کامل، مجوزها و preferenceها را برمی‌گرداند. CSRF از HMAC متصل به session و کلید نصب تولید می‌شود تا نیاز به ذخیره token خام وجود نداشته باشد؛ hash آن با Session تطبیق داده می‌شود.
6. تمام POST/PATCHها علاوه بر cookie به `X-CSRF-Token` و Origin معتبر نیاز دارند؛ redirect/callback OIDC استثنای پروتکلی است و state/nonce جایگزین کنترل CSRF آن است. CORS پیش‌فرض بسته؛ CSP و frame-ancestors روی BFF.

مالک اولیه با فرمان bootstrap داخل data plane، identitySubject/issuer معتبر و MFA provision می‌شود؛ endpoint ثبت‌نام عمومی یا نقش OWNER در ورودی مرورگر وجود ندارد.

## 3. دعوت و چندنقشی

`createInvitation` یک نقش اولیه دریافت می‌کند؛ `roles` در DTO برای یکپارچگی UI آرایه است اما در ایجاد دعوت `maxItems:1` و به `Invitation.role` نگاشت می‌شود. نقش‌های بعدی از `updateUserRoles` اعطا می‌شوند. CLIENT به `clientId` معتبر نیاز دارد و با هیچ نقش داخلی ترکیب نمی‌شود.

**فرض اجرایی جدید A-05:** SRS اولیه روش انتقال دعوت را تعیین نکرده بود؛ SMTP محلی/پیکربندی‌شده برای ایمیل دعوت، انتخاب این طراحی اجرایی است و از تصمیم‌های چهارگانه کاربر نتیجه نمی‌شود. token دعوت فقط hash در Invitation دارد؛ envelope حاوی token در outbox باید با کلید secret manager رمز شود، worker پس از ارسال آن را پاک کند؛ log و پاسخ API هیچ token خامی ندارد. در نبود کانال معتبر، ساخت دعوت با خطای مشخص `503 INVITATION_CHANNEL_UNAVAILABLE` شکست می‌خورد؛ نباید موفقیت کاذب نمایش داده شود. این کانال فقط دعوت/ورود است؛ اعلان‌های عمومی V1 درون‌برنامه‌اند.

`acceptInvitation` با preauth+CSRF، token معتبر و ایمیل verified منطبق اجرا می‌شود. تراکنش ابتدا Invitation را قفل و consumed/revoked/expired را کنترل می‌کند، سپس User+UserRole و Session می‌سازد؛ idempotency نهایی بعد از ایجاد User همان تراکنش ثبت می‌شود. برای replay، عضویت ایجادشده باید با issuer/subject همان preauth یا session جدید تطبیق داشته باشد؛ token مصرف‌شده توسط هویت دیگر هرگز replay موفق ندارد. پاسخ ذخیره‌شده idempotency فقط business data است؛ cookie نشست و CSRF تازه از هویت معتبر مجدداً صادر می‌شوند.

ADMIN نمی‌تواند خودش را ارتقا دهد، OWNER را تغییر دهد، یا از طریق دعوت محدودیت نقش را دور بزند. حذف آخرین OWNER و انتقال مالکیت با lock سازمان و کاربران مرتبط اتمی است.

## 4. قواعد مشترک قرارداد

| موضوع | قاعده |
|---|---|
| UUID | همه شناسه‌ها UUID؛ شناسه نامعتبر `422`؛ شناسه tenant دیگر/پنهان `404` |
| عدد مالی | مبلغ JSON رشته، بدون exponent یا comma؛ محاسبه Decimal سمت سرور و کنترل سقف Decimal(20,4) |
| حجم فایل | `sizeBytes` رشته ده‌دهی برای تطابق BigInt؛ سرویس بازه 1 تا 262144000 را بررسی می‌کند |
| تاریخ | business date = ISO `YYYY-MM-DD`؛ timestamp = RFC3339 با offset؛ DB UTC |
| متن | plain text؛ normalize برای جستجو جدا از متن اصلی؛ render با escape، هرگز HTML خام |
| null | فیلد nullable برای پاک‌کردن مقدار؛ omission در PATCH یعنی بدون تغییر؛ فیلدهای nonnullable با null خطا می‌دهند |
| نسخه | version از 1؛ PATCH و transition باید نسخه فعلی یا نسخه parent مشخص‌شده را بدهند |
| وضعیت | status در PATCH عمومی وجود ندارد؛ از مسیر transition/issue/void/review/decision استفاده شود |
| فهرست | `limit=25` پیش‌فرض، حداکثر100؛ `data[] + pageInfo{nextCursor,hasNextPage,limit}` |
| cursor | opaque+signed، وابسته به tenant/actor/filter؛ `(createdAt,id)`، برای Phase `(position,id)` و برای ProjectMember صرفاً `userId`؛ تغییر فیلتر cursor را باطل می‌کند |
| بدنه | JSON حداکثر1MiB؛ فایل مستقیم از مسیر upload ticket، نه body JSON |
| نرخ | پایه:120 read و30 mutation در دقیقه به ازای کاربر؛5 upload و2 export همزمان؛ `429` با Retry-After |
| بازه گزارش | from/to شامل هر دو روز، حداکثر366 روز؛ ساعت دفتر روی مرز روز اعمال می‌شود |
| گزارش مالی | هر ارز مستقل؛ مجموع IRR و EUR ساخته نمی‌شود؛ نرخ تبدیل در V1 نداریم |

پارامترهایی مانند title که حداکثر API آنها از DB کمتر است، عمداً محدودترند. مقدار nullable متنی DB در DTO رشته‌ای غیرnullable، به `""` تبدیل می‌شود. فیلد نسخه و نقش تنها از DB برمی‌گردند؛ mass-assignment از body ممنوع است.

## 5. idempotency، همزمانی و خطا

همه mutationها `Idempotency-Key` با 16–128 کاراکتر امن می‌گیرند؛ پیشنهاد client UUID/ULID تصادفی برای هر اقدام کاربر. scope = tenant+actor+method+canonical-path+key؛ hash بدنه normalized ذخیره می‌شود. replay همان request تا24 ساعت، همان status/business result را برمی‌گرداند و `Idempotency-Replayed:true` دارد. بدنه متفاوت `409 IDEMPOTENCY_CONFLICT`؛ درخواست در حال اجرا `409 REQUEST_IN_PROGRESS` با Retry-After. token/secret و URL امضاشده در replay body ذخیره نشوند؛ ticket دانلود/آپلود از claimهای امن شامل asset/uploadId، زمان صدور اولیه، expiry اولیه و signing-key-version به‌صورت قطعی بازسازی شود؛ کلید امضا حداقل24 ساعت قابل بازیابی باشد. replay هرگز expiry را تمدید نمی‌کند و پس از انقضا همان ticket منقضی برمی‌گردد؛ تمدید نیازمند اقدام جدید با key جدید و بررسی مجوز دوباره است. صدور cookie/CSRF در مسیر auth از پاسخ تجاری idempotency جداست.

ترتیب mutation: احراز هویت/مجوز → authority check → اعتبارسنجی → transaction + `set_config('app.tenant_id', tenantId, true)` → claim idempotency → lock/CAS → mutation → audit+outbox → finalize business response → commit. rollback، تغییر نیمه‌کاره یا رویداد بدون داده ایجاد نمی‌کند. ترتیب lock مشترک: Tenant برای quota/owner، سپس Project/Document/Invoice به ترتیب UUID، سپس child؛ retry محدود با jitter فقط برای deadlock/serialization failure و همان key.

برای update معمولی `UPDATE ... WHERE tenantId AND id AND version=expected SET ...,version=version+1`؛ صفر ردیف پس از lookup مجاز = `409 VERSION_CONFLICT`. کلاینت باید داده جدید را reload و اختلاف را نشان دهد؛ overwrite خودکار ممنوع. عضویت پروژه از `projectVersion` و انتشار/شروع upload از `documentVersion` استفاده می‌کند. ثبت/برگشت دریافت از `invoiceVersion` و lock فاکتور استفاده می‌کند. نسخه‌های immutable، خوانده‌شدن اعلان، خروج و مصرف دعوت به‌جای counter از state predicate قفل‌شده و uniqueness استفاده می‌کنند.

| HTTP | codeهای اصلی |
|---|---|
|400| `BAD_REQUEST`، cursor خراب |
|401| `UNAUTHENTICATED`، نشست منقضی |
|403| `FORBIDDEN`، `CSRF_INVALID`، `MEMBERSHIP_REQUIRED` |
|404| `NOT_FOUND` برای رکورد مفقود یا پنهان |
|409| `VERSION_CONFLICT`، `IDEMPOTENCY_CONFLICT`، `INVALID_TRANSITION`، `LAST_OWNER`، `OVERPAYMENT`، `REQUEST_IN_PROGRESS` |
|413/415| حجم فایل/نوع فایل مردود |
|422| `VALIDATION_ERROR`، تاریخ/ارز/FK نامعتبر در محدوده مجاز |
|429| `RATE_LIMITED` با Retry-After |
|503| `MAINTENANCE`، `AUTHORITY_MISMATCH`، `INVITATION_CHANNEL_UNAVAILABLE` |

بدنه استاندارد: `{code,messageKey,requestId,details:[{field,messageKey}]}`؛ messageKey برای ترجمه fa/en است و تصمیم برنامه‌ای بر code انجام می‌شود. جزئیات schema/SQL/مسیر ذخیره‌سازی وارد پاسخ خطا نشود.

## 6. upload، اسکن، انتشار و دانلود

1. `createDocument` metadata می‌سازد. `initiateDocumentUpload` روی `/documents/{documentId}/versions` با نام، MIME، sizeBytes، SHA256 و documentVersion، یک UploadSession پانزده‌دقیقه‌ای می‌سازد. quota دفتر با lock Tenant، مجموع فایل‌های نهایی+رزروهای INITIATED معتبر را کنترل می‌کند؛ quota پایه100GiB قابل تنظیم است.
2. پاسخ `UploadTicket{uploadId,expiresAt,upload:{url,method,contentType,checksumHeader,checksumBase64,expiresAt}}` فقط اجازه PUT به key تصادفی موقت در quarantine می‌دهد. نام فایل هرگز بخشی از مسیر قابل‌کنترل کاربر نیست؛ extension/path traversal، MIME sniff و allowlist بررسی شوند. SVG/HTML اجرایی برای پیش‌نمایش پذیرفته نمی‌شوند؛ CAD/BIM فایل بسته بدون اجرای parser ناشناس است.
3. browser PUT را با `Content-Type` و checksum خواسته‌شده انجام می‌دهد، سپس `POST /uploads/{uploadId}/complete {}`. body هرگز objectKey نمی‌گیرد. فقط سازنده همان upload حق finalize دارد. سرور object واقعی را با HEAD/read checksum و نوع/حجم تطبیق می‌دهد.
4. **key آپلود پس از finalize هنوز ممکن است با ticket قبلی قابل PUT باشد.** بنابراین سرویس باید آن را به **key نهایی متفاوت و غیرقابل overwrite** با شرط checksum/ETag کپی کند یا object version immutable را pin کند؛ مدل حاضر از key نهایی متفاوت استفاده می‌کند. DocumentVersion به key موقت اشاره نمی‌کند. شکست بین copy و DB با orphan GC محافظت‌شده پاک می‌شود؛ پاک‌کننده هرگز object مرجع‌دار DB را حذف نمی‌کند.
5. در تراکنش با ترتیب قفل قطعی `Tenant → Document → UploadSession`، INITIATED/unexpired و مجوز فعلی class کنترل؛ شماره نسخه یکتای بعدی تخصیص؛ DocumentVersion با `uploadId` یکتا و scanStatus=PENDING ثبت؛ Document.version افزایش؛ upload FINALIZED؛ outbox اسکن. replay finalize همان نسخه را می‌دهد؛ دو finalize دو نسخه نمی‌سازند.
6. worker محلی آنتی‌ویروس، scanStatus را CLEAN/INFECTED/FAILED می‌کند؛ version identity/checksum/content تغییر نمی‌کند. scan backlog بیش از5 دقیقه هشدار. CLEAN بودن بدون finalize کافی نیست؛ نسخه DB تنها پس از seal ایجاد می‌شود.
7. `publishDocumentVersion` فقط PM/OWNER/ADMIN روی نسخه CLEAN، با documentVersion فعلی. publication فقط آن نسخه را در پرتال نمایان می‌کند. انتشار جدید تأیید قدیمی را منتقل نمی‌کند.
8. download ticket ده‌دقیقه‌ای به gateway همان origin اشاره می‌کند، نه لینک مستقیم عمومی S3؛ gateway هم امضای capability و هم نشست فعال، نقش، tenant، client و CLEAN/published را مجدداً کنترل می‌کند. تعلیق یا لغو مجوز، لینک قبلی را هم بی‌اثر می‌کند. Content-Disposition attachment، nosniff و filename امن الزامی است.

### 6.1. طبقه دسترسی و جلوگیری از نشت پیوست مالی

`Document.accessClass` در Prisma از enum `DocumentAccess` و در API از مقادیر `PROJECT/CONTRACT/FINANCE` استفاده می‌کند؛ پیش‌فرض PROJECT. این طبقه روی metadata، نام فایل، شمارنده، جستجو، نسخه، upload، finalize، تأیید، preview، download و لینک‌های گزارش اعمال می‌شود؛ پنهان‌کردن فقط blob کافی نیست.

| طبقه | دسترسی داخلی | پرتال |
|---|---|---|
| PROJECT | OWNER/ADMIN یا PM/MEMBER عضو فعال پروژه؛ مدیریت metadata/انتشار توسط OWNER/ADMIN/PM | فقط نسخه CLEAN صریحاً منتشرشده برای client پروژه |
| CONTRACT | OWNER/FINANCE یا PM همان پروژه؛ ADMIN تنها مجوز ندارد | فقط نسخه CLEAN صریحاً منتشرشده برای client پروژه |
| FINANCE | فقط OWNER/FINANCE | همیشه ممنوع، حتی با publishedAt دستکاری‌شده |

فهرست عمومی اسناد به‌صورت پیش‌فرض فقط PROJECT است؛ فیلتر accessClass دیگر نیازمند مجوز همان طبقه است. chooser پیوست قرارداد `CONTRACT+CLEAN` و رسید هزینه `FINANCE+CLEAN` را می‌پذیرد. طبقه سند فقط پیش از ایجاد **هرگونه** UploadSession یا DocumentVersion و زیر قفل Document، با مجوز طبقه قدیم و جدید تغییر می‌کند؛ پس از آن `409 INVALID_TRANSITION`. این محدودیت مانع تغییر طبقه در میانه upload یا پس از انتشار است.

`requestApproval` برای PROJECT توسط OWNER/ADMIN/PM، برای CONTRACT توسط OWNER/FINANCE/PM و برای FINANCE فقط OWNER/FINANCE قابل اجراست. reviewer باید اکنون مجوز همان source class را داشته باشد؛ CLIENT علاوه بر تطابق clientId، فقط PROJECT/CONTRACT منتشرشده را می‌پذیرد. `listApprovalReviewers` با documentId، فقط نام و شناسه بازبینان واجد شرایط را می‌دهد. شمارنده‌های داشبورد و خروجی نیز قبل از aggregation به همین policy محدود می‌شوند.

`listFinanceProjects` selector حداقلی پروژه برای نقش مالی است؛ نیاز به دسترسی فهرست عمومی داخلی ندارد. `listAssignedApprovals` صفحه سراسری تأییدهای تخصیص‌یافته و `listAccessibleMeetings` تقویم سراسری مجاز را فراهم می‌کنند. جابه‌جایی position مرحله در `updatePhase` زیر قفل پروژه، همراه shift مراحل درگیر و افزایش version همه ردیف‌های تغییرکرده در یک تراکنش انجام می‌شود؛ ترتیب میانی یکتا و مثبت، نتیجه نهایی1..1000.

## 7. سیاست مالی دقیق و تراکنش دریافت

واحد ورودی API همان currency پروژه است. IRR با minor unit صفر و EUR/USD با دو رقم پذیرفته می‌شوند. نمایش/ورود تومان مسئولیت UI با انتخاب صریح و تبدیل×10 به IRR است. مبلغ بیشتر از minor unit مجاز ارز در دریافت/هزینه مردود؛ unitPrice تا4 رقم برای محاسبه مجاز است. qty باید مثبت، unitPrice نامنفی و جمع فاکتور مثبت باشد؛ taxRate بین0 و100.

برای هر ردیف: `subtotal=roundHalfUp(qty*unitPrice,minorUnit)`، سپس `taxAmount=roundHalfUp(subtotal*taxRate/100,minorUnit)` و `total=subtotal+taxAmount`. جمع فاکتور جمع مقدار گرد‌شده ردیف‌هاست. Decimal library یا PostgreSQL numeric، بدون تبدیل به JavaScript Number. مثال EUR: qty=`1.500`، unitPrice=`100.0050`، taxRate=`9.00` → subtotal=`150.01`، taxAmount=`13.50`، total=`163.51`. یک ردیف دوم total=`50.00`، فاکتور=`213.51`. دریافت=`100.00` → مانده=`113.51`. دو دریافت همزمان=`80.00` فقط یکی قابل ثبت است.

`issueInvoice` در تراکنش شمارنده `NumberCounter(tenantId,series='INV',year=Gregorian issueDate.year)` را قفل و افزایش می‌دهد؛ الگوی شماره `INV-2026-000001`، uniqueness در کل سازمان. شماره پس از صدور تغییر/بازمصرف نمی‌شود. seller/client نام و آدرس و currency/locale در `issuedSnapshot` قفل می‌شوند؛ تغییر مشتری اصلی، فاکتور صادره را تغییر نمی‌دهد. dueDate>=issueDate؛ صدور با اقلام خالی/جمع صفر ممنوع. totals در body قابل ارسال نیستند.

```text
recordPayment(invoiceId, body, actor, key):
  authorize(OWNER or FINANCE, active tenant)
  transaction:
    set tenant RLS context; assert installation authority
    claim idempotency(actor, canonicalRoute, key, bodyHash)
    invoice = SELECT ... WHERE tenantId/id FOR UPDATE
    require invoice.version == body.invoiceVersion
    require invoice.status == ISSUED and currency == body.currency
    receivedNet = SUM(RECEIPT.amount) - SUM(REVERSAL.amount)
    require amount > 0 and amount <= invoice.total - receivedNet
    INSERT Payment(RECEIPT, positive amount, actor)
    UPDATE Invoice SET version=version+1
    INSERT AuditEvent + OutboxEvent
    save safe response; COMMIT
```

`reversePayment` همان lock و invoiceVersion را می‌گیرد؛ فقط یک برگشت کامل برای RECEIPT، به همان مبلغ/ارز/فاکتور، با reason و timestamp جدید؛ unique reversesId از برگشت تکراری جلوگیری می‌کند. رکورد اصلی immutable است. ابطال فاکتور صادره فقط پس از صفرشدن receivedNet مجاز؛ وضعیت `PAID/PARTIAL/UNPAID` و overdue محاسبه‌ای‌اند و در status اصلی ذخیره نمی‌شوند. حسابداری رسمی/قانونی ادعا نشده است.

## 8. زمان، جلسه، پرتال و خروجی

- TimeEntry دستی و روزمحور است، نه timer؛ جمع دقیقه فرد/روز حداکثر1440 با قفل فرد/روز. `userId` از actor؛ `workDate` پس از ایجاد immutable است. اصلاح تاریخ فقط با `deleteTimeEntry` روی DRAFT/REJECTED با audit و ایجاد مجدد؛ SUBMITTED/APPROVED حذف نمی‌شوند. approve خود شخص ممنوع؛ PM/OWNER با دلیل می‌تواند approved را reopen کند.
- جلسه زمان شروع/پایان با offset می‌گیرد؛ `timezone` ذخیره از preference کاربر است؛ اختلاف DST با timestamp واقعی و IANA کنترل شود. شرکت‌کنندگان V1 داخلی‌اند؛ API ارسال دعوت Google/Outlook ندارد. action به task با uniqueness متصل می‌شود؛ تبدیل تکراری همان task را برمی‌گرداند.
- پرتال DTOهای مستقل دارد؛ استفاده از `include:*` یا برگرداندن Project/Invoice داخلی ممنوع. CLIENT فقط Project.clientId خود و Approval.reviewerId خود را می‌بیند. نسخه منتشرنشده، بودجه، هزینه، نرخ زمان، وظایف و یادداشت داخلی حتی با `null` اضافی در payload پرتال نباشند.
- Export برش مجاز داده را snapshot می‌کند؛ مجوز هم زمان تولید و هم دانلود مجدداً کنترل می‌شود؛ محروم‌شدن از پروژه، فایل قبلی را هم غیرقابل دریافت می‌کند. max100k row، deadline5min، blob24h، ticket10min. فرمول CSV با prefix امن برای `= + - @` و آغازهای control/whitespace خنثی شود؛ UTF-8 BOM برای فارسی با quote صحیح. فایل شکست‌خورده ناقص منتشر نمی‌شود.

## 9. نگاشت DTO به Prisma

Serializer لایه صریح است؛ تفاوت اسامی این جدول عمدی است و هیچ فیلد ورودی بدون mapping ذخیره نمی‌شود.

| DTO | Prisma / قاعده |
|---|---|
| `Me.homeDeploymentId` | `Tenant.primaryDeploymentId`؛ نام API برای client routing، نه انتخاب مرجع از browser |
| `TenantSettings.allowCloudHeartbeat` | `Tenant.allowCloudHeartbeat`؛ پیش‌فرض false |
| `User.roles[]` | `UserRole.role[]` |
| `Invitation.roles[0]` | `Invitation.role`؛ فقط یک نقش اولیه |
| `Invitation.status` | acceptedAt/revokedAt/expiresAt مشتق؛ اولویت revoked سپس accepted سپس expired |
| `ProjectMember.projectVersion` | `Project.version`؛ خود join counter جدا ندارد |
| `Document.accessClass` | `Document.accessClass: DocumentAccess`؛ پیش‌فرض PROJECT، ثابت پس از اولین upload |
| `Phase.description` | `Phase.deliverable` |
| `Contract.documentVersionId` | `Contract.attachmentVersionId` |
| `Invoice.taxAmount` / `InvoiceItem.taxAmount` | `Invoice.tax` / `InvoiceItem.tax` |
| `Invoice.notes` | `Invoice.notes` فقط draft؛ در issuedSnapshot متن نهایی حفظ شود |
| `Invoice.receivedNet,balance,paymentStatus,overdue` | محاسبه از پرداخت‌ها و dueDate با همان authorization و زمان مرجع |
| `Expense.spentOn` | `Expense.expenseDate` |
| `TimeEntry.reason` | `TimeEntry.reviewReason` |
| `Meeting.timezone` | از timezone کاربر در ایجاد؛ timestamp ورودی authority زمان واقعی است |
| `MeetingAction.title` | `MeetingAction.description`؛ محدودیت UI200 کاراکتر؛ assignee/dueDate فیلدهای ذخیره‌شده |
| `Notification.entityId/entityType` | `targetId/targetType`؛ type از topic/messageKey شناخته‌شده و allowlist، نه متن دلخواه |
| `ExportJob.status QUEUED/READY/EXPIRED` | PENDING/SUCCEEDED؛ EXPIRED وقتی expiresAt<=now؛ FAILED/RUNNING هم‌نام |
| `DeploymentStatus` | ترکیب رکورد آخر DeploymentStatus + Tenant + health محلی؛ backupLag از lastBackupAt؛ هیچ credential/path |

برای موجودیت‌های فاقد `updatedAt` در مدل Prisma، response timestamp مصنوعی اختراع نشود. خود قرارداد در این موارد فقط فیلدهای موجود/مشتق مشخص را تعریف می‌کند.

## 10. بسته آزمون لازم برای ساخت API

آزمون contract هر operation باید request/response را با OpenAPI validate کند. آزمون منفی tenant/role برای تمام resourceها، injection در filter/search، دسترسی فایل پس از تعلیق، expire/consume دعوت، replay و payload mismatch، stale version، همزمانی دریافت/نسخه فایل/quota/زمان، state transition ممنوع، و گزارش/پرتال بدون نشت در اولویت‌اند. نتیجه این آزمون‌ها پس از ساخت backend قابل ادعاست؛ بررسی JSON و ارجاع‌های این بسته جای آنها را نمی‌گیرد.
