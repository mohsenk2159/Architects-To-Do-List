# سامانه مدیریت دفتر معماری — ماتریس ردیابی و کنترل سازگاری V1

نسخه1.0 | 2026-12-06

این سند و `07-traceability.json` فقط پوشش **طراحی** را نگاشت می‌کنند. backend پیاده‌سازی/استقرار نشده و هیچ AT اجرایی در این مرحله پاس‌شده تلقی نمی‌شود. شناسه operationها مستقیماً از `x-requirements` قرارداد استخراج شده‌اند؛ مدل‌ها با schema و شناسه صفحات/تست‌ها با اسناد04 و06 تطبیق داده شده‌اند.

## 1. نتیجه کنترل ساختاری

- 30 نیازمندی FR، 30 دارای operation واقعی؛ 32 مدل Prisma؛ 115 operation؛ 18 بخش صفحه و25 سناریوی AT مرتبط.
- خطاهای ساختاری این نگاشت: 0.
- فیلدهای مشترک مورد نیاز Invitation/Contact/Phase/Invoice/Tenant/MeetingAction و Document.accessClass در schema بررسی شده‌اند.
- نتیجه validator کامل Prisma/OpenAPI و بررسی UI را فقط از گزارش verification بخوانید؛ این کنترل، validator رسمی یا آزمون API نیست.

## 2. نگاشت نیازمندی‌ها

جدول برای خوانایی operationهای طولانی را خلاصه می‌کند؛ JSON فهرست کامل method/path/operationId را برای تک‌تک FRها دارد.

| FR | نیازمندی | مدل‌ها | operationIdهای واقعی | صفحه | AT مرتبط |
|---|---|---|---|---|---|
| FR-01 | ورود، نشست و ابطال | Tenant، User، UserRole، Session | `beginLogin`، `completeLogin`، `getAuthContext`، `logout`، `getMe` | P-01، P-16 | AT-06، AT-07، AT-23 |
| FR-02 | دعوت و پذیرش یک‌بارمصرف | Invitation، User، UserRole، Session، OutboxEvent، IdempotencyRecord | `listInvitations`، `createInvitation`، `revokeInvitation`، `acceptInvitation` | P-02، P-15 | AT-07، AT-18، AT-19 |
| FR-03 | تنظیمات دفتر و پیش‌فرض‌ها | Tenant، User، AuditEvent | `getSettings`، `updateSettings` | P-03، P-16 | AT-22، AT-23 |
| FR-04 | جداسازی سازمان، پروژه و نقش | Tenant، User، UserRole، ProjectMember، Client، Document، Session | `beginLogin`، `completeLogin`، `getAuthContext`، `logout`، `getMe`؛ مجموع115 در JSON | P-01، P-02، P-03، P-04، P-05، P-06، P-07، P-08، P-09، P-10، P-11، P-12، P-13، P-14، P-15، P-16، P-17، P-18 | AT-01، AT-02، AT-03، AT-04، AT-05، AT-06 |
| FR-05 | نقش‌ها، تعلیق و مالکیت | Tenant، User، UserRole، Invitation، Session، ProjectMember | `listUsers`، `updateUserRoles`، `suspendUser`، `reactivateUser`، `transferOwnership` | P-02، P-03، P-15 | AT-05، AT-06، AT-07 |
| FR-06 | مشتری و مخاطبان | Client، Contact، Project، AuditEvent | `listClients`، `createClient`، `getClient`، `updateClient`، `archiveClient`؛ مجموع9 در JSON | P-05 | AT-01، AT-08 |
| FR-07 | پروژه و قواعد آن | Project، Client، User، ProjectMember، AuditEvent | `listProjects`، `createProject`، `getProject`، `updateProject`، `transitionProject` | P-06، P-07 | AT-01، AT-08 |
| FR-08 | مراحل و تکمیل پروژه | Phase، Project، Task، Approval | `transitionProject`، `listPhases`، `createPhase`، `updatePhase` | P-07 | AT-08 |
| FR-09 | عضویت پروژه | ProjectMember، Project، User، UserRole | `listProjectMembers`، `addProjectMember`، `updateProjectMember`، `removeProjectMember` | P-06، P-07 | AT-01، AT-05، AT-08 |
| FR-10 | وظیفه و کانبان | Task، Phase، Project، ProjectMember | `listTasks`، `createTask`، `getTask`، `updateTask`، `transitionTask` | P-08 | AT-01، AT-08، AT-22 |
| FR-11 | دیدگاه و حذف منطقی | TaskComment، Task، User، AuditEvent | `listTaskComments`، `createTaskComment`، `updateTaskComment`، `deleteTaskComment` | P-08 | AT-01، AT-19 |
| FR-12 | آپلود، نسخه و اسکن | Document، DocumentVersion، UploadSession، Tenant، OutboxEvent | `listDocuments`، `createDocument`، `getDocument`، `updateDocument`، `listDocumentVersions`؛ مجموع8 در JSON | P-09 | AT-09، AT-10، AT-11 |
| FR-13 | انتشار نسخه برای مشتری | Document، DocumentVersion، Client، User | `publishDocumentVersion`، `listPortalDocuments`، `createPortalDocumentDownload` | P-09، P-18 | AT-04، AT-06، AT-11 |
| FR-14 | درخواست و تصمیم تأیید | Approval، Document، DocumentVersion، User، ProjectMember | `listApprovals`، `requestApproval`، `decideApproval`، `cancelApproval`، `listPortalApprovals`؛ مجموع8 در JSON | P-10، P-18 | AT-04، AT-11، AT-12 |
| FR-15 | قرارداد و نسخه اصلاحی | Contract، Project، Document، DocumentVersion، AuditEvent | `listContracts`، `createContract`، `getContract`، `updateContractDraft`، `transitionContract`، `listPortalContracts`، `listFinanceProjects` | P-11، P-18 | AT-13، AT-16 |
| FR-16 | فاکتور، اقلام و صدور | Invoice، InvoiceItem، NumberCounter، Client، Project، Contract | `listInvoices`، `createInvoice`، `getInvoice`، `updateInvoiceDraft`، `issueInvoice`؛ مجموع9 در JSON | P-11، P-18 | AT-13، AT-14، AT-16، AT-19 |
| FR-17 | دریافت و برگشت کامل | Payment، Invoice، User، IdempotencyRecord، AuditEvent | `listPayments`، `recordPayment`، `reversePayment` | P-11 | AT-14، AT-15، AT-19 |
| FR-18 | هزینه و رسید مالی | Expense، Project، Document، DocumentVersion، User | `listExpenses`، `createExpense`، `updateExpense`، `listFinanceProjects` | P-11 | AT-01، AT-04، AT-13، AT-21 |
| FR-19 | زمان دستی و تأیید | TimeEntry، User، Project، Task، AuditEvent | `listTimeEntries`، `createTimeEntry`، `updateTimeEntry`، `submitTimeEntry`، `reviewTimeEntry`، `reopenTimeEntry`، `deleteTimeEntry` | P-12 | AT-08، AT-17 |
| FR-20 | جلسه و اقدام به وظیفه | Meeting، MeetingAttendee، MeetingAction، Task، ProjectMember | `listMeetings`، `createMeeting`، `getMeeting`، `updateMeeting`، `createMeetingAction`، `convertMeetingActionToTask`، `listAccessibleMeetings` | P-13، P-08 | AT-18، AT-22 |
| FR-21 | اعلان درون‌برنامه | Notification، OutboxEvent، User | `listNotifications`، `markNotificationRead` | P-17، P-04 | AT-01، AT-06، AT-18 |
| FR-22 | داشبورد مجاز | Project، Task، Approval، Invoice، Payment، Document | `getDashboard` | P-04، P-14 | AT-04، AT-21 |
| FR-23 | گزارش زمان، پیشرفت و مالی | Project، Task، TimeEntry، Expense، Invoice، Payment | `getProjectReport` | P-04، P-14 | AT-04، AT-20، AT-21 |
| FR-24 | CSV و دانلود محدود | ExportJob، OutboxEvent، User، AuditEvent، IdempotencyRecord | `createExport`، `getExport`، `createExportDownload` | P-14 | AT-06، AT-19، AT-20، AT-21 |
| FR-25 | پرتال مشتری | Client، User، Project، Document، DocumentVersion، Approval، Invoice، Contract | `getPortalDashboard`، `listPortalProjects`، `getPortalProject`، `listPortalDocuments`، `createPortalDocumentDownload`؛ مجموع10 در JSON | P-18 | AT-01، AT-04، AT-06، AT-11، AT-12 |
| FR-26 | چندزبانه و جهت | User، Tenant | `getMe`، `updateMyPreferences` | P-01، P-02، P-03، P-04، P-05، P-06، P-07، P-08، P-09، P-10، P-11، P-12، P-13، P-14، P-15، P-16، P-17، P-18 | AT-22 |
| FR-27 | ممیزی و لاگ امنیت | AuditEvent، OutboxEvent، User، Tenant | `logout`، `updateMyPreferences`، `updateUserRoles`، `suspendUser`، `reactivateUser`؛ مجموع66 در JSON | P-16 | AT-01، AT-02، AT-03، AT-06 |
| FR-28 | آرشیو و حفظ سابقه | Client، Contact، Project، Contract، Invoice، Payment، DocumentVersion، AuditEvent | `archiveClient`، `archiveContact`، `transitionProject` | P-05، P-07، P-16 | AT-08، AT-16 |
| FR-29 | کنترل نسخه و idempotency | IdempotencyRecord، Project، Task، Invoice، Approval، UploadSession، OutboxEvent | `logout`، `updateMyPreferences`، `updateUserRoles`، `suspendUser`، `reactivateUser`؛ مجموع65 در JSON | P-06، P-07، P-08، P-09، P-10، P-11 | AT-08، AT-09، AT-12، AT-14، AT-15، AT-18، AT-19 |
| FR-30 | سلامت، پشتیبان و استقرار | Tenant، DeploymentStatus، OutboxEvent، AuditEvent | `getDeploymentStatus`، `getLiveness`، `getReadiness` | P-03، P-16 | AT-23، AT-24، AT-25 |

## 3. سطح عملیاتی و فرض‌های افزوده

bootstrap سازمان/مالک، migration، backup، restore و fencing فرمان مدیریتی/runbook هستند؛ نبود endpoint عمومی برای آنها شکاف پنهان تلقی نشده و در JSON صریحاً operational/manual ثبت شده است. FR-30 فقط observation سلامت و پشتیبان را از API دریافت می‌کند. worker/outbox/scan نیز سرویس داخلی‌اند.

فرض A-01 دامنه مدیریت دفتر معماری است. فرض اجرایی جدید **A-05**، استفاده از SMTP محلی/پیکربندی‌شده برای دعوت است؛ SRS اولیه روش انتقال دعوت را مشخص نکرده بود. فعال‌سازی کانال و کلید envelope پیش‌نیاز محیط است، نه ارسال ایمیل واقعی توسط این بسته.

## 4. مواردی که هنوز شاهد آزمون لازم دارند

وجود یک AT مرتبط به معنی پوشش کامل تمام بندهای FR نیست. موارد زیر باید در ساخت محصول به تست اختصاصی تبدیل و اجرا شوند:

- **FR-01:** آزمون اختصاصی state/nonce/PKCE، redirect و MFA باید در زمان ساخت افزوده شود.
- **FR-02:** تحویل واقعی SMTP و پاک‌سازی envelope باید با کانال انتخاب‌شده آزموده شود.
- **FR-03:** تست اختصاصی validation تنظیمات timezone/retention/currency و حفظ پیش‌فرض سابقه لازم است.
- **FR-04:** AT-01 باید به‌صورت parameterized برای همه operationهای داده‌دار گسترش یابد؛ health عمومی داده tenant ندارد.
- **FR-05:** سناریوی مثبت انتقال اتمی مالکیت و همزمانی دو انتقال باید افزوده شود.
- **FR-06:** CRUD مثبت، نرمال‌سازی و آرشیو مشتری/مخاطب تست اختصاصی پذیرش می‌خواهد.
- **FR-07:** کد تکراری، تاریخ معکوس و قفل ارز پس از اولین سند مالی باید تست اختصاصی داشته باشند.
- **FR-08:** reorder اتمی با جابه‌جایی position و blockerهای تکمیل هنوز تست اجرایی اختصاصی ندارند.
- **FR-09:** حذف PM فعلی/مسئول کار باز و انتساب عضو suspended در acceptance افزوده شود.
- **FR-10:** state machine کامل و مرز assignee/PM نیاز به جدول تست مثبت/منفی اختصاصی دارند.
- **FR-11:** حد متن، escape و خروجی tombstone دیدگاه حذف‌شده باید مستقل آزموده شوند.
- **FR-12:** scan واقعی و checksum/نوع فایل روی object store انتخابی هنوز اجرا نشده‌اند.
- **FR-13:** طبقه FINANCE هرگز publish/portal نمی‌شود؛ آزمون اختصاصی هر سه accessClass لازم است.
- **FR-14:** علاوه بر همزمانی، reviewer غیرهم‌مشتری و فاقد source-class باید آزموده شود.
- **FR-15:** پیوست CONTRACT+CLEAN و supersedes در همان پروژه سناریوی اختصاصی می‌خواهند.
- **FR-16:** تخصیص همزمان شماره و snapshot نام/آدرس پس از تغییر Client باید آزموده شود.
- **FR-17:** آزمون‌ها طراحی شده‌اند؛ تراکنش واقعی DB و پاسخ HTTP هنوز اجرا نشده‌اند.
- **FR-18:** رسید فقط FINANCE+CLEAN، منع metadata برای MEMBER/ADMIN تنها، و currency mismatch باید اختصاصی تست شود.
- **FR-19:** حذف draft و ایجاد مجدد برای اصلاح تاریخ، و همزمانی روز با API واقعی تست شود.
- **FR-20:** start/end و IANA/DST، اعضای داخلی و replay تبدیل اقدام تست اختصاصی می‌خواهند.
- **FR-21:** فیلتر گیرنده و پاک‌سازی متن پس از لغو مجوز، افزون بر replay worker، باید بررسی شود.
- **FR-22:** برابری KPI با drill-down و تمایز صفر/خطا سناریوی پذیرش اختصاصی لازم دارد.
- **FR-23:** نمونه عددی report/filter/timezone باید پس از ساخت با fixture مرجع مقایسه شود.
- **FR-24:** انقضای24h فایل و100k row/5min در worker واقعی اندازه‌گیری نشده‌اند.
- **FR-25:** آزمون accessClass مالی و عدم نشت DTO باید روی تمام endpointهای portal parameterized شود.
- **FR-26:** دیکشنری محصول، datepicker شمسی و screen reader در برنامه واقعی هنوز ساخته/آزموده نشده‌اند.
- **FR-27:** AT مستقل برای منع UPDATE/DELETE audit، پوشش تمام mutationها و secret-redaction باید افزوده شود.
- **FR-28:** حالت read-only آرشیو و بازگشایی OWNER با reason نیاز به تست اختصاصی دارند.
- **FR-29:** برای همه65+ mutation، CAS یا علت استثنای lifecycle در x-concurrency آمده؛ integration واقعی اجرا نشده است.
- **FR-30:** اجرای backup/restore/fencing عملیاتی و دستی طبق runbook است؛ API صرفاً health/status را می‌دهد.

## 5. قواعد جلوگیری از drift

- typeهای frontend/API از OpenAPI تولید شوند؛ Prisma type، DTO عمومی نیست.
- اسامی alias مانند Phase.description→deliverable و Expense.spentOn→expenseDate فقط از serializer جدول03 عبور کنند.
- accessClass در metadata، شمارنده و انتقال فایل/تأیید یکسان اعمال شود؛ FINANCE هیچ‌گاه منتشر نشود.
- هر operation جدید باید x-requirements و policy/concurrency روشن داشته باشد؛ هر FR تازه به مدل/صفحه/آزمون واقعی متصل شود.
- موفقیت runtime، migration، performance، دسترس‌پذیری و restore فقط با گزارش اجرای واقعی قابل ادعاست.
