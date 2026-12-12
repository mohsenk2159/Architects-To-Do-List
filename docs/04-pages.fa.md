# سامانه مدیریت دفتر معماری — طراحی اجرایی صفحات و تجربه کاربری V1

نسخه 1.0 | مبنا: `01-SRS.fa.md` | تاریخ: 2026-12-06

## 1. تصمیم طراحی

رابط Professional با زمینه روشن، نوار راهبری سرمه‌ای، رنگ اقدام سبز تیره، جدول‌های خوانا، فاصله‌بندی منظم و حداقل تزئین. اولویت، خواندن وضعیت و انجام اقدام روزانه است. طراحی دسکتاپ‌محور و واکنش‌گراست؛ کارهای اصلی در موبایل نیز قابل انجام‌اند. نسخه اولیه فارسی و انگلیسی دارد و معماری ترجمه قابل توسعه است.

این فایل مشخصات قابل پیاده‌سازی UI است. پوشه `ui/` یک نمونه مستقل HTML/CSS/JS برای مشاهده ظاهر و تعامل است، نه frontend متصل به سرور. بارگذاری فایل، احراز هویت، مالی و گزارش واقعی در prototype اجرا نشده‌اند. fixtureها ساختگی و شامل نشانی‌های `example.test` هستند. هیچ داده‌ای در localStorage، cookie یا سرور ذخیره نمی‌شود.

## 2. الگوی عمومی مسیر و ساختار

- مسیرها با `/{locale}/…` و localeهای `fa/en`. پس از ورود، سازمان فعال از نشست تعیین می‌شود؛ tenantId هیچ‌گاه فیلد آزاد فرم یا query قابل اعتماد نیست.
- shell داخلی: Sidebar → Topbar شامل breadcrumb، جستجوی همان صفحه، تغییر زبان، اعلان و حساب → عنوان صفحه/اقدام اصلی → محتوا → صفحه‌بندی.
- shell پرتال: brand، پروژه‌های من، اسناد، تأییدها و فاکتورها. راهبری داخلی و اطلاعات حساس از server response حذف می‌شوند؛ prototype برای آشنایی همه نماها را در یک shell نمایشی نشان می‌دهد.
- layout با CSS logical properties (`margin-inline-start`, `inset-inline-end`, `text-align:start`) و `dir` ریشه. sidebar در fa راست و در en چپ؛ محتوای عدد/کد/ایمیل با `bdi dir=ltr`.
- breakpoints: تا 767px نوار کشویی؛ 768–1199px پنل فشرده؛ 1200px به بالا فضای کامل. KPIها در موبایل دو ستونی؛ جداول اسکرول افقی با عنوان و ستون شناسایی روشن؛ هیچ داده الزامی فقط در hover نیست.
- یک action اصلی در عنوان هر صفحه؛ اقدام مخرب در منوی ردیف با توضیح پیامد و تأیید صریح. mutation با submit غیرفعال در حین درخواست؛ double click با idempotency سرور خنثی شود.

## 3. Design tokens و کامپوننت‌ها

| مورد | مقدار/قاعده |
|---|---|
| رنگ متن اصلی | `#172F3C` |
| رنگ متن ثانویه | `#596B75` |
| زمینه | `#F4F6F6`؛ سطح `#FFFFFF`؛ خط `#DFE6E9` |
| sidebar | `#102B3A`؛ متن `#D8E5EB` |
| اقدام اصلی | `#126C68`؛ hover `#0B514E`؛ متن سفید |
| هشدار/خطا | هشدار `#805B15` روی `#FFF5DC`؛ خطا `#A63A3A` روی `#FCEEEE` |
| فونت | در prototype فونت system/Tahoma؛ در محصول فایل‌های محلی دارای مجوز برای فارسی/لاتین؛ بدون وابستگی زمان اجرا به CDN |
| اندازه | متن اصلی 13–14px، جدول 12–13px، عنوان صفحه 26–28px؛ اطلاعات ضروری زیر 12px نباشد؛ تراکم prototype نمایشی است. |
| فواصل | مضارب 4px؛ gap اصلی 20–24؛ padding صفحه 32؛ padding کارت 18–20 |
| گوشه | کارت 12px، input/button 7px؛ سایه بسیار کم |
| ورودی | label دائمی، help/error متصل با `aria-describedby`؛ ارتفاع حداقل 40px محصول |
| وضعیت | badge شامل متن+نشانه؛ رنگ به‌تنهایی معنی منتقل نکند |
| جدول | مرتب‌سازی server، 25 ردیف پیش‌فرض/سقف100، فیلتر در URL، skeleton هم‌اندازه ردیف، caption یا عنوان مرتبط |
| Kanban | ستون‌های ثابت TODO/IN_PROGRESS/IN_REVIEW/DONE؛ منوی انتقال با keyboard معادل drag؛ CANCELLED در فیلتر جدا |
| Modal/Drawer | focus trap، بازگشت focus به trigger، Escape در حالت غیرحساس، هشدار خروج با فرم dirty |
| Toast | برای موفقیت غیرحیاتی `role=status`؛ خطای فرم در خود فرم و `role=alert`؛ مدت به‌اندازه خواندن و امکان مشاهده سابقه نتیجه |

در محصول هدف WCAG 2.2 AA و آزمون keyboard/screen reader است؛ prototype ادعای گواهی دسترس‌پذیری ندارد. متن، پس‌زمینه، focus و هدف‌های لمسی باید در QA اندازه‌گیری شوند. نمونه‌های کوچک UI، جای تست واقعی contrast و screen reader را نمی‌گیرند.

## 4. حالت‌های مشترک و قرارداد تعامل

| حالت | رفتار لازم |
|---|---|
| Loading | skeleton برای فهرست، spinner محدود روی اقدام؛ فیلتر/عنوان باقی بماند؛ aria-busy روی region |
| Empty | نبود داده از نبود نتیجه جستجو جدا؛ اولی CTA ایجاد متناسب مجوز، دومی پاک‌کردن فیلتر |
| Error | پیام قابل فهم، requestId قابل کپی، Retry؛ نسخه قبلی داده با برچسب stale در صورت مجاز؛ صفر مالی جای خطا نمایش داده نشود. |
| 401 | پایان نشست و ورود دوباره؛ اطلاعات حساس در storage مرورگر ذخیره نشود؛ فرم در حافظه tab تا بازگشت نگهداری و سپس مجوز مجدد بررسی شود. |
| 403/404 | برای عدم نقش پیام مجوز؛ منبع سازمان/پروژه غیرمجاز جزئیاتش `404`؛ هیچ نام/تعداد/عنوان حساس در خطا نباشد. |
| Validation | پاسخ 422 با field path به input متصل، تمرکز نخستین خطا؛ داده صحیح فرم حفظ شود. |
| Conflict | 409 VERSION_CONFLICT، نمایش current version و مقایسه تغییرها در محدوده مجاز؛ replace یا overwrite خودکار ممنوع. |
| Idempotency conflict | توضیح تکرار درخواست متفاوت؛ کلید قبلی برای retry همان بدنه حفظ، برای اقدام منطقی جدید کلید جدید؛ timeout به معنی شکست قطعی نیست. |
| Offline/data plane unavailable | banner دائمی؛ read cache حساس ایجاد نشود؛ mutation مسدود؛ فرم در حافظه جاری و retry صریح. قطع WAN با LAN سالم با قطع API یکی نیست. |
| Archived | خواندنی، badge واضح؛ CTAهای نوشتن حذف؛ بازگشایی فقط OWNER با دلیل و transition مجاز. |

فیلترها شامل پروژه، وضعیت، بازه تاریخ و q فقط در endpointهای مجاز؛ debounce جستجو 300ms و cancel درخواست قبلی؛ سرور مرجع pagination و sort است. optimistic update فقط برای انتقال ساده task با rollback و version؛ صدور فاکتور، ثبت دریافت و تصمیم تأیید تا پاسخ قطعی pessimistic بمانند.

هر mutation از BFF با cookie نشست، `X-CSRF-Token`، `Idempotency-Key` و برای موجودیت موجود `version` ارسال می‌شود. نقش/tenant/client/project در server policy ارزیابی می‌شود. هیچ permission check در UI به‌تنهایی کافی نیست.

## 5. ورود، دعوت و تنظیم اولیه

### P-01 — ورود `/{locale}/login`؛ FR-01

- ورودی: office slug معتبر، دکمه ورود از IdP همان نصب؛ URL مقصد فقط allowlist داخلی. رمز عبور در خود سامانه مدیریت دفتر معماری دریافت نمی‌شود.
- داده: نمایش نام دفتر فقط از lookup محدود و امن؛ خطای ناشناس و محدودسازی تلاش برای جلوگیری از enumeration.
- API: شروع OIDC/Callback در قرارداد auth؛ پس از callback، نشست BFF ایجاد و پروفایل مجاز بارگیری شود.
- حالت‌ها: هدایت به IdP، لغو ورود، issuer اشتباه، نشست منقضی، data plane قطع. MFA نقش‌های حساس در IdP.
- پذیرش: open redirect ممکن نباشد؛ token در URL نهایی/console/localStorage باقی نماند.

### P-02 — دعوت `/{locale}/invitations/accept`؛ FR-02/05

- token در لینک، نمایش دفتر/نقش فقط بعد از اعتبارسنجی امن؛ ورود با ایمیل verified منطبق.
- نقش و clientId قابل ویرایش توسط پذیرنده نیست. دعوت 72ساعته؛ موفقیت یک‌بارمصرف؛ منقضی/مصرف‌شده پیام مستقل بدون اطلاعات محرمانه.
- برای CLIENT، یک clientId از سازمان فعال لازم است و با نقش داخلی ترکیب نمی‌شود.

### P-03 — تنظیم اولیه `/{locale}/setup`؛ FR-03/05/30

- فقط مالک bootstrap حاصل از نصب/فرایند عملیات؛ ثبت‌نام عمومی مالک وجود ندارد.
- فیلدها: نام دفتر 2–160، slug، locale fa/en، timezone IANA، defaultCurrency از catalog؛ پروفایل نصب از configuration خواندنی.
- عملیات چندمرحله‌ای و اتمی؛ قبل از ایجاد اولین OWNER برنامه قابل استفاده عمومی نیست. تکمیل به داشبورد می‌رود.

## 6. صفحات داخلی

### P-04 — داشبورد `/{locale}/dashboard`؛ FR-04/22/23

- نقش‌ها: هر نقش داخلی تنها KPI مجاز؛ MEMBER وظایف خود، PM پروژه خود، FINANCE مالی؛ CLIENT به پرتال هدایت شود.
- API: `getDashboard`؛ کارت‌ها به فهرست با همان فیلتر و permission scope می‌روند.
- محتوا: پروژه فعال؛ وظایف عقب‌افتاده؛ تأیید منتظر؛ دریافتنی به تفکیک ارز. جدول پروژه، وظایف نزدیک، تأییدها و activityهای مجاز.
- نیاز UI: زمان آخرین به‌روزرسانی؛ صفر واقعی با نشان صفر؛ عدم دسترسی مالی با حذف کارت بدون اثر باقی‌مانده داده.
- پذیرش: تعداد KPI با فهرست مربوط تحت همان نشست و فیلتر برابر؛ چند ارز در یک عدد جمع نشود.

### P-05 — مشتریان `/{locale}/clients` و `/{locale}/clients/{id}`؛ FR-06/28

- مشاهده/مدیریت: OWNER/ADMIN؛ PM فقط اطلاعات لازم مشتری پروژه خود؛ CLIENT داده داخلی مخاطب را نمی‌بیند.
- API: `listClients/getClient/createClient/updateClient/archiveClient` و contact CRUD قرارداد.
- جدول: نام، مخاطب، ایمیل و وضعیت؛ فیلتر q/archived. تعداد پروژه تنها از تعداد رکوردهای واقعاً دریافت‌شده در محدوده مجاز قابل استخراج است و total مشتری فرض نشود.
- فرم مشتری: name الزامی2–160 و email/phone/address اختیاری. فرم Contact: name، email، phone و position؛ همه متعلق به client همان سازمان. legalName/notes/jobTitle/isPrimary ورودی این قرارداد نیستند.
- تب‌ها: خلاصه، مخاطبان، پروژه‌های مرتبط و اسناد مالی فقط در صورت مجوز مالی.
- آرشیو به‌جای حذف؛ dialog اثر بر پروژه‌ها را توضیح دهد؛ تاریخچه قرارداد/فاکتور دست‌نخورده.

### P-06 — فهرست/ایجاد پروژه `/{locale}/projects`؛ FR-07/09/28/29

- API: `listProjects/createProject`؛ lookup مشتری و اعضای مجاز. فیلتر q/status/clientId و sort مجاز.
- ستون‌ها: code، name، client، manager، status، progress مشتق‌شده، dueDate. پیشرفت از مراحل/وظایف طبق گزارش تعریف‌شده؛ عدد دستی بدون منبع وارد نشود.
- فرم: code 2–40 با الگوی API `^[A-Za-z0-9][A-Za-z0-9_-]+$`، name 2–160، clientId، managerId فعال و داخلی، startDate/endDate اختیاری، currency، budget رشته decimal اختیاری، description. در HTML با قواعد regex نوع v، hyphen داخل character class escape شود.
- اعتبارسنجی: کد یکتا؛ end≥start؛ client و manager همان سازمان؛ ساخت پروژه و عضویت PM در یک تراکنش.
- واحد پول پس از اولین سند مالی قفل؛ توضیح روشن علت غیرفعال‌شدن فیلد.
- نمونه تعاملی: افزودن پروژه DRAFT در حافظه، بررسی کد تکراری، فیلتر وضعیت و جستجو کار می‌کند. تاریخ/budget fixture جای فرم کامل محصول را نمی‌گیرند.

### P-07 — جزئیات پروژه `/{locale}/projects/{projectId}`؛ FR-07/08/09/28

- API: `getProject/updateProject/transitionProject`؛ وضعیت صرفاً از transition، نه PATCH عمومی.
- header: code/name، status، مشتری، PM، currency، بازه، budget مجاز، نسخه و آخرین تغییر.
- تب‌ها: Overview، Phases، Tasks، Documents، Approvals، Contracts/Finance، Time، Meetings، Members، Activity. تب مالی بر اساس مجوز؛ اتصال هر تب به endpoint پروژه‌محور همان قرارداد.
- فرم phase: name، position صحیح مثبت، startDate/endDate و description؛ description همان شرح تحویل‌دادنی در DB است؛ reorder با تراکنش و version.
- اعضا: `listProjectMembers/addProjectMember/updateProjectMember/removeProjectMember`؛ فقط کاربر فعال داخلی؛ PM پروژه همواره عضو PM؛ انتقال مسئولیت قبل خروج.
- تکمیل: چک وظایف ناتمام و تأیید باز؛ فهرست blockers قابل کلیک؛ ON_HOLD دلیل؛ بازگشایی OWNER با دلیل. Project وضعیت CANCELLED ندارد.

### P-08 — وظایف `/{locale}/projects/{projectId}/tasks` و جزئیات task؛ FR-10/11/29

- API: `listTasks/createTask/getTask/updateTask/transitionTask/listTaskComments/createTaskComment`.
- فرم: title2–200، description، phaseId اختیاری متعلق به پروژه، assigneeId عضو فعال، dueDate، priority LOW/NORMAL/HIGH/URGENT. مقدار status خارج transition پذیرفته نشود.
- نماهای جدول/کانبان؛ جستجو، مسئول، phase، سررسید و وضعیت؛ انتقال keyboard معادل drag با اعلام زنده نتیجه.
- Drawer جزئیات: شرح، مسئول، تاریخ‌ها، تاریخچه مجاز و دیدگاه plain text1–5000؛ mention/HTML رندر نشود.
- MEMBER فقط وظیفه خود را TODO→IN_PROGRESS→IN_REVIEW؛ DONE توسط PM/OWNER/ADMIN مجاز پروژه. انتقال DONE و CANCELLED دارای مجوز و دلیل طبق SRS.
- پذیرش: conflict کارت را به وضعیت مرجع برگرداند و فرم ویرایش را حفظ کند؛ افزودن دیدگاه دوباره از timeout نسخه تکراری نسازد.
- prototype برای بررسی مسیر بصری انتقال آزاد مراحل را فقط در fixture شبیه‌سازی می‌کند؛ policy واقعی سرور ندارد.

### P-09 — اسناد `/{locale}/projects/{projectId}/documents` و `…/documents/{id}`؛ FR-12/13

- API: `listDocuments/createDocument/getDocument/updateDocument/listDocumentVersions/initiateDocumentUpload/completeDocumentUpload/publishDocumentVersion/createDocumentDownload`.
- جدول سند: name، current version، accessClass، scan، انتشار و آخرین تغییر. شماره نسخه از سرور؛ originalName از کاربر تنها نام نمایش است. code/phase/kind فیلد API سند نیست؛ کدهای نقشه موجود در prototype برچسب ساختگی fixture و غیرقابل ویرایش هستند.
- ایجاد metadata: name، description و accessClass با پیش‌فرض PROJECT؛ سپس بارگذاری نسخه با originalName، contentType، sizeBytes و sha256 مطابق Upload DTO. changelog ورودی قرارداد نسخه نیست.
- طبقه PROJECT برای OWNER/ADMIN و PM/MEMBER پروژه؛ CONTRACT برای OWNER/FINANCE و PM پروژه؛ FINANCE فقط OWNER/FINANCE. ADMIN بدون FINANCE سند مالی را نمی‌بیند. تغییر class فقط پیش از هر UploadSession/نسخه و با مجوز class قدیم و جدید؛ در غیراین‌صورت قفل با علت روشن.
- همین class روی فهرست، جستجو، metadata، نسخه‌ها، بارگذاری، تأیید و دانلود اعمال شود. CLIENT تنها PROJECT/CONTRACT منتشرشده برای client خود؛ FINANCE هرگز انتشار/پرتال ندارد. dropdown فقط گزینه‌های مجاز کاربر را نشان دهد.
- مسیر upload: انتخاب فایل → کنترل اولیه نوع/250MiB → initiate → ارسال به URL قرنطینه → complete → poll scan. complete به معنی CLEAN نیست.
- finalize با `POST /uploads/{uploadId}/complete` و operationId `completeDocumentUpload` اجرا می‌شود؛ uploadId از ticket آغاز بارگذاری می‌آید. پس از بررسی blob، نسخه immutable ایجاد می‌شود. `sizeBytes` در JSON رشته عدد صحیح است تا BigInt بدون افت دقت منتقل شود.
- وضعیت‌ها: uploading با درصد؛ لغو و retry؛ checksum mismatch؛ scan PENDING/CLEAN/INFECTED/FAILED. نسخه غیرCLEAN بدون preview/download/publish؛ علت خطا بی‌خطر و قابل اقدام.
- جزئیات: مشخصات، نسخه‌های immutable با changelog، منتشرشده‌ها، approvalهای مرتبط؛ انتخاب نسخه صریح. فایل CAD/BIM فقط download مجاز، PDF/image پاک قابل preview sandbox.
- انتشار: dialog با نام مشتری و شماره نسخه، دکمه انتشار تنها CLEAN؛ نسخه جدید به‌صورت خودکار منتشر نمی‌شود. لینک دانلود کوتاه‌عمر از API پس از مجوز؛ نمایش objectKey/bucket credential ممنوع.

### P-10 — تأییدها `/{locale}/approvals` یا تب پروژه؛ FR-14/25

- API: `listApprovals/requestApproval/decideApproval` و cancel مطابق قرارداد.
- فرم درخواست: documentId و documentVersionId ثابت CLEAN، reviewerId فعال از `listApprovalReviewers` با documentId الزامی؛ در پرتال متعلق به client پروژه. dueDate/message ورودی این قرارداد نیست. نمایش نام سند+نسخه در عنوان ثابت. فهرست سراسری از `listAssignedApprovals` و فهرست پروژه از `listApprovals`.
- تصمیم: APPROVED یا REJECTED؛ رد نیازمند reason. قبل تأیید، کاربر نسخه مورد تصمیم را می‌بیند. دکمه submit با version و idempotency؛ نتیجه نهایی از server.
- درخواست PENDING فقط برای reviewer تعیین‌شده قابل تصمیم است. تصمیم همزمان `409` و نمایش تصمیم فعلی؛ یک درخواست باز در هر سند.
- درخواست‌کننده/PM مجاز می‌تواند cancel با دلیل؛ تاریخچه تصمیم‌ها مخفی/بازنویسی نشود.

### P-11 — امور مالی `/{locale}/finance` و `/{locale}/projects/{id}/finance`؛ FR-15/16/17/18

- ورود کامل OWNER/FINANCE؛ ADMIN بدون FINANCE رد؛ PM فقط قرارداد و بودجه مجاز پروژه خود. CLIENT صرفاً مسیر portal. انتخاب پروژه برای FINANCE از `listFinanceProjects` با DTO حداقلی انجام شود، نه دریافت جزئیات داخلی کامل پروژه.
- تب Contracts: شماره، پروژه، مبلغ/ارز، تاریخ‌ها و وضعیت. فرم draft مبلغ، dates، snapshot و documentVersionId از سند CONTRACT+CLEAN؛ activate snapshot را قفل می‌کند؛ اصلاح با نسخه جدید supersedes. attachment chooser فقط همان class و پروژه را پیشنهاد کند.
- تب Invoices: شماره، client/project، issueDate، dueDate، total، receivedNet، balance، وضعیت محاسبه‌شده. فیلتر currency لازم؛ جمع فقط همان currency.
- فرم draft: client از پروژه خواندنی، currency از پروژه، items شامل description، qty>0 (3 اعشار)، unitPrice≥0 (4 اعشار)، taxRate0–100 (2 اعشار). preview محاسبه با کتابخانه Decimal؛ totals مرجع از API و rounding policy مشخص.
- API: list/create قرارداد و فاکتور پروژه؛ `getInvoice/updateInvoiceDraft/issueInvoice/voidInvoice/listPayments/recordPayment/reversePayment`؛ هزینه پروژه طبق قرارداد.
- صدور: تأیید عنوان/اقلام/مبلغ/ارز و قفل فاکتور؛ شماره صادره فقط server. وضعیت Paid/Partial/Overdue به‌صورت خروجی محاسبه‌ای.
- دریافت: invoice، amount رشته مثبت و minor unit ارز، paidAt با RFC3339، reference و invoiceVersion؛ مانده خواندنی و receivedNet دقیق از API. method ورودی این قرارداد نیست. دوبار کلیک/timeout idempotent؛ overpayment409/422 مطابق قرارداد به فیلد مبلغ/مانده برگردد. reverse نیز invoiceVersion می‌فرستد.
- برگشت: در V1 full reversal دریافت اصلی؛ دلیل اجباری، تاریخ و مرجع اصلی واضح؛ ویرایش رکورد اصلی یا دریافت منفی آزاد نداریم. ابطال فاکتور فقط net=0 و reason.
- هزینه: description، category، spentOn به‌صورت ISO date، amount/currency و receiptVersionId از سند FINANCE+CLEAN؛ پروژه از مسیر API صریح است. داده داخلی هرگز در payload پرتال.
- در prototype اعداد مالی fixture هستند؛ کلیک صدور/ثبت دریافت پاسخ نمایشی «API متصل نیست» می‌دهد و ادعای ذخیره نمی‌کند.

### P-12 — زمان `/{locale}/time` و تب زمان پروژه؛ FR-19

- API: `listTimeEntries/createTimeEntry/updateTimeEntry/submitTimeEntry/reviewTimeEntry/reopenTimeEntry/deleteTimeEntry` در OpenAPI.
- فرم: projectId عضو، taskId اختیاری همان پروژه، workDate ISO با datepicker locale، minutes1–1440 عدد صحیح، description؛ server مجموع user/day≤1440 را قفل و بررسی کند.
- MEMBER فقط خود؛ PM تأیید تیم پروژه جز خود؛ OWNER نیز خودتأییدی ندارد. کاربر نقش دوم مجوز خودتأییدی به دست نمی‌آورد.
- نما: روز/هفته، فهرست، مجموع دقیقه و وضعیت؛ هیچ فرضی درباره start/end یا DST اعمال نشود چون V1 ثبت دستی دقیقه در روز است.
- APPROVED قفل؛ بازگشایی با دلیل توسط PM/OWNER مجاز؛ history و version حفظ. workDate پس از ایجاد immutable است؛ اصلاح تاریخ فقط حذف منطقی DRAFT/REJECTED از `deleteTimeEntry` با reason+version و سپس ایجاد دوباره. حذف SUBMITTED/APPROVED ممنوع؛ تغییر دقیقه در SUBMITTED نیز ممنوع تا بازگشت.

### P-13 — جلسات `/{locale}/meetings` و جزئیات؛ FR-20

- فرم: projectId، title، startsAt/endsAt با offset، attendees و location مطابق DTO؛ endsAt>startsAt؛ timezone نمایش از تنظیم کاربر. agenda/link/timezone ورودی جدا در این قرارداد نیستند.
- جزئیات: برنامه و شرکت‌کنندگان، صورتجلسه plain text، اقدام‌ها با assignee/due؛ دکمه تبدیل هر action به task یک‌بار/idempotent و سپس لینک task.
- شرکت‌کنندگان جلسه در V1 فقط کاربران داخلی مجاز همان پروژه هستند؛ صورتجلسه داخلی خودکار به پرتال نمی‌رود. ارائه صورتجلسه به مشتری از مسیر سند PROJECT منتشرشده است؛ افزودن مشتری به attendee در این قرارداد وجود ندارد.
- API: `listAccessibleMeetings` برای نمای سراسری و `listMeetings/createMeeting/getMeeting/updateMeeting/createMeetingAction/convertMeetingActionToTask` برای پروژه؛ ارسال خارجی تقویم وجود ندارد.

### P-14 — گزارش‌ها `/{locale}/reports`؛ FR-22/23/24

- گزارش‌های پیشرفت، زمان، بودجه/هزینه و دریافتنی؛ فیلتر projectId/dateFrom/dateTo/currency با بازه معتبر و محدوده API.
- chart واقعی SVG/Chart library در frontend محصول، axes/units/legend و جدول جایگزین دسترس‌پذیر؛ داده خطا به صفر تبدیل نشود. بودجه نمونه با actual جمع مخلوط نشود.
- API گزارش/خروجی: `getProjectReport/createExport/getExport/createExportDownload`.
- Export: درخواست job با snapshot فیلتر → وضعیت QUEUED/RUNNING/READY/FAILED/EXPIRED → لینک دانلود 10دقیقه‌ای؛ فایل24ساعت؛ مجوز دوباره در دانلود. poll با backoff و توقف در terminal state.
- کاربر خروجی ناموجود را «دانلود شد» نبیند؛ انقضا CTA ساخت دوباره. ستون‌های ممنوع نقش از export و chart حذف شوند.

### P-15 — اعضا `/{locale}/team`؛ FR-02/05

- OWNER/ADMIN؛ فرم دعوت email، roles[] با دقیقاً یک نقش اولیه و clientId در صورت CLIENT؛ نقش‌های متعدد داخلی بعد از پذیرش با updateUserRoles. دعوت INTERNAL با clientId ممنوع/بی‌اثر نماند.
- جدول name/email/roles/status/invitation status/last active؛ نمایش فهرست کوچک اعضای مجاز پروژه به PM از endpoint جدا.
- تعلیق، ابطال نشست و تغییر نقش با version و reason؛ last OWNER با خطای روشن؛ self escalation ممنوع؛ انتقال مالکیت action اتمی OWNER و MFA مجدد.
- نقش CLIENT با سایر نقش‌ها قابل انتخاب همزمان نیست؛ UI توضیح و server الزام.
- API: `listUsers/updateUserRoles/suspendUser/reactivateUser/transferOwnership/listInvitations/createInvitation/revokeInvitation/acceptInvitation`.

### P-16 — تنظیمات `/{locale}/settings`؛ FR-03/26/27/30

- تب Office: name، locale، timezone، currency و retention؛ سازمان فعال خواندنی. ADMIN فقط عمومی؛ OWNER نگهداری و استقرار.
- تب Profile در V1 خواندنی؛ displayName و ایمیل verified در IdP مدیریت می‌شوند. locale از انتخاب زبان و timezone از تنظیم کاربر خوانده می‌شود؛ endpoint ویرایش پروفایل شخصی در این قرارداد وجود ندارد.
- تب Audit: actor/action/entity/time/requestId، فیلتر و جزئیات changedFields مجاز؛ append-only، بدون دکمه حذف/ویرایش.
- تب Deployment: cloud/private/hybrid، installationId غیرحساس، appVersion، status، last successful backup، restore drill و lag. هیچ credential/object path/VPN secret نمایش داده نشود.
- نمایش تفاوت target RPO/RTO با آخرین اندازه‌گیری؛ عدم موفقیت backup با وضعیت سالم یکی نیست. انتقال مرجع نصب action عادی یک دکمه‌ای نیست؛ طبق runbook عملیات انجام می‌شود.
- API: `getSettings/updateSettings/getDeploymentStatus`؛ ممیزی مطابق endpoint مجزای قرارداد.

### P-17 — اعلان‌ها `/{locale}/notifications`؛ FR-21

- فقط گیرنده؛ فیلتر unread؛ عنوان مختصر، entity مجاز، زمان و readAt؛ `listNotifications/markNotificationRead` و markRead idempotent.
- اگر دسترسی به entity بعداً لغو شد، مقصد404 و اعلان بدون payload حساس؛ متن server متناسب visibility هنگام تولید و خواندن.
- تعداد unread مستقل از کش کاربر دیگر؛ دریافت با polling و abort هنگام خروج؛ websocket برای V1 لازم نیست.

## 7. پرتال مشتری

### P-18 — `/{locale}/portal` و `…/portal/projects/{projectId}`؛ FR-25

- تنها CLIENT فعال؛ clientId از session. صفحه اصلی پروژه‌های مرتبط و خلاصه progress؛ پروژه غیرمرتبط404.
- تب Published documents فقط versionهایی با publishedAt و scan CLEAN؛ draftها حتی در schema response پرتال حضور ندارند.
- Approvals فقط درخواست‌های تخصیص‌یافته همان کاربر و نسخه قابل مشاهده؛ action مطابق P-10.
- Invoices فقط ISSUED/VOID مرتبط با مشتری، موارد VOID با برچسب؛ دریافتنی/دریافت‌های قابل نمایش بدون افشای هزینه داخلی و حساب بانکی حساس. قراردادها فقط موارد مجاز در قرارداد پرتال.
- پرتال endpoint و DTO جدا دارد؛ استفاده از پاسخ کامل داخلی و پنهان‌کردن ستون در مرورگر ممنوع.
- API: `getPortalDashboard/listPortalProjects/getPortalProject/listPortalDocuments/createPortalDocumentDownload/listPortalApprovals/decidePortalApproval/listPortalInvoices/getPortalInvoice/listPortalContracts`.
- عنوان دفتر/مشتری، logout، locale؛ نبود داده پیغام «هنوز مدرکی منتشر نشده»؛ قرارداشتن فایل داخلی در همان project هرگز مجوز انتشار نیست.

## 8. قرارداد چندزبانه

- کلیدهای معنایی `project.status.active`, `invoice.issue.confirm`؛ status codes و API errors ثابت انگلیسی و message با catalog ترجمه شوند؛ متن server arbitrary به‌عنوان کلید استفاده نشود.
- `fa` RTL با اعداد locale و تاریخ شمسی در نمایش؛ `en` LTR با Gregorian. ورود تاریخ به ISO date تبدیل و round-trip تست؛ timestamp با timezone نام‌گذاری‌شده و offset.
- مبلغ در API رشته Decimal و currency صریح؛ UI از Intl برای قالب‌بندی و Decimal library برای preview استفاده کند، نه floating point. IRR و تومان با برچسب روشن و انتخاب ورودی صریح؛ در prototype فقط IRR.
- کد/ایمیل/UUID/شماره فاکتور `bdi`؛ جهت نمادهای ناوبری با locale و keyboard logic سازگار؛ تراز ستون عددی مستقل.
- زبان محتوای کاربر و نام مشتری خودکار ترجمه نشود. fixtureهای prototype برای مقایسه دو نما دو برچسب ساختگی دارند؛ این رفتار ترجمه داده واقعی محصول نیست.
- تغییر زبان داده فرم را حفظ کند؛ error locale و title/aria labels نیز تغییر کنند؛ تاریخ fixture مبتنی بر 2026-12-06، بدون ادعای زمان زنده.

## 9. وضعیت نمونه تعاملی و پذیرش frontend

اجرای نمونه: `ui/index.html` را باز کنید؛ نیازی به نصب، شبکه یا API نیست. ناوبری، جستجوی پروژه/وظیفه/سند/مشتری/فاکتور، فیلتر وضعیت پروژه، تب‌های پروژه/مالی، افزودن پروژه نمایشی، انتقال کارت وظیفه، read اعلان، تعویض fa/en و نمایش حالت‌های خطا کار می‌کنند. دکمه‌های غیرمتصل پیام محدودیت روشن می‌دهند. prototype فاقد احراز هویت واقعی، persistence، آپلود، download و محاسبات مالی عملیاتی است.

| تست | معیار پذیرش محصول |
|---|---|
| UI-01 | همه صفحات در fa/en، 360/768/1440px؛ overflow فقط در region جدول/کانبان؛ هیچ کنترل ضروری خارج viewport یا بدون keyboard نباشد. |
| UI-02 | ایجاد پروژه، conflict همزمان، انتقال task و برگشت خطا بدون گم‌شدن فرم؛ پیمایش tabs با arrow/Home/End و focus بازگشتی dialog. |
| UI-03 | user بدون مجوز مالی هیچ total/amount از پاسخ داخلی دریافت نکند؛ client با URL دستکاری‌شده سند داخلی را نبیند. |
| UI-04 | فایل PENDING/INFECTED/FAILED هیچ preview/download/publish فعال ندارد؛ complete فقط ورود به scan است. |
| UI-05 | صدور فاکتور/دریافت/تصمیم دوبار از کلیک+timeout یک اثر داشته باشد؛ موفقیت فقط پس از پاسخ قطعی server. |
| UI-06 | loading/empty/search-empty/error/401/403/404/422/409/offline برای هر فهرست و فرم قابل تست باشند؛ مالی error≠zero. |
| UI-07 | بررسی screen reader، contrast، targets و RTL؛ هدف WCAG با گزارش تست اثبات شود، نه صرف وجود aria. |
| UI-08 | reload نمونه تمام تغییرات محلی را حذف کند؛ هیچ network call یا ذخیره حساس مرورگر از prototype صادر نشود. |

پیاده‌سازی frontend از قرارداد `api/openapi.json` type تولید می‌کند و componentها به policy flags برگشتی متکی‌اند؛ آزمون integration با پاسخ‌های قراردادی و تست end-to-end برای مسیر اصلی SRS لازم است.


