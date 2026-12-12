# سامانه مدیریت دفتر معماری — برنامه ساخت و پذیرش V1

نسخه 1.0 | 2026-12-06

## 1. برش‌های ساخت با پوشش all

این مراحل برآورد تقویمی یا قول تاریخ انتشار نیستند. هر مرحله خروجی قابل آزمون دارد و تمام ماژول‌های اصلی تا پایان V1 تکمیل می‌شوند.

| مرحله | خروجی قابل تحویل | وابستگی | دروازه پذیرش |
|---|---|---|---|
| M0 — قرارداد | SRS، schema، SQL invariants، OpenAPI و صفحه‌ها | ندارد | بررسی سازگاری و آزمون ساختاری بسته حاضر |
| M1 — پایه | bootstrap مالک، OIDC/MFA، RLS، policy، نشست/دعوت، shell fa/en | M0 | منع tenant دیگر، ابطال نشست، تست CLIENT و آخرین OWNER |
| M2 — عملیات پروژه | مشتری/مخاطب، پروژه/عضویت/مرحله، وظایف/دیدگاه، ثبت زمان، جلسه | M1 | پروژه واقعی آزمایشی، version conflict، زمان و تبدیل اقدام |
| M3 — اسناد و مشتری | upload/scan، نسخه، انتشار، تأیید، پرتال، اعلان/outbox | M2 | immutable key، malware، retry، عدم نشت draft/داخلی |
| M4 — مالی | قرارداد، اقلام، صدور، دریافت/reversal، هزینه | M2؛ پیوست M3 | آزمون Decimal، صدور قفل‌شده، دریافت همزمان، محدودیت نقش |
| M5 — گزارش و عملیات | داشبورد، CSV، audit UI، hybrid profile، backup/restore | M3+M4 | همه FRها، بار مرجع، دسترس‌پذیری و drill بازیابی |

M3 و M4 پس از تثبیت پایه پروژه می‌توانند همزمان توسعه یابند. پیش از M5 هیچ انتشار تولیدی صرفاً به دلیل کارکرد نمونه UI اعلام نمی‌شود.

## 2. تست‌های بحرانی

| ID | Given / When | Then |
|---|---|---|
| AT-01 | دو tenant، شناسه معتبر A در درخواست B | `404` یا نبود در فهرست؛ هیچ داده A در error/export/download نیست |
| AT-02 | runtime DB role بدون tenant context | صفر ردیف خوانده؛ INSERT/UPDATE با RLS رد شود |
| AT-03 | tenant context روی اتصال pool برای A و سپس B | local config بعد commit نشت نکند؛ رکورد A در B قابل مشاهده نباشد |
| AT-04 | CLIENT با clientId C1، query یا URL مشتری C2 | رد؛ DTO فاقد budget/expense/internal notes در هر دو حالت موفق و خطا |
| AT-05 | ADMIN تنها یا MEMBER نقش خود را FINANCE/OWNER می‌کند | رد؛ تعلیق آخرین OWNER و ترکیب CLIENT/internal رد شود |
| AT-06 | تعلیق کاربر دارای cookie و download ticket معتبر | درخواست بعدی رد؛ gateway ticket قدیمی نیز رد کند |
| AT-07 | دعوت 72h منقضی، مصرف دوباره یا ایمیل unverified | رد؛ فقط replay همان هویت و همان key نتیجه قبلی مجاز را می‌دهد |
| AT-08 | پروژه version=4، دو PATCH با expected=4 | یکی موفق version=5؛ دیگری `409`؛ متن آن overwrite نشود |
| AT-09 | دو upload همزمان، quota فقط ظرفیت یکی | رزرو دوم رد؛ finalize تکراری یک نسخه ایجاد کند |
| AT-10 | PUT موقت بعد finalize هنوز معتبر است | محتوای DocumentVersion نهایی تغییر نکند؛ final key جدا و immutable |
| AT-11 | نسخه PENDING/INFECTED/FAILED، publish/download | رد؛ CLEAN شدن نسخه جدید تأیید قدیم را منتقل نکند |
| AT-12 | یک approval PENDING، دو تصمیم همزمان | یک تصمیم commit؛ دوم conflict؛ reason رد اجباری |
| AT-13 | EUR qty=1.500، price=100.0050، tax=9% | subtotal=150.01، tax=13.50، total=163.51؛ بدون Number float |
| AT-14 | فاکتور issued=213.51، دریافت=100.00، دو دریافت همزمان80 | فقط یک80 موفق؛ net=180.00، balance=33.51 |
| AT-15 | received=80، reversal تکراری دو بار | اولین reversal کامل؛ دوم رد؛ net منفی نشود |
| AT-16 | فاکتور صادره یا قرارداد فعال، ویرایش مبلغ/اقلام | رد؛ VOID فاکتور با net مثبت و صدور بدون item رد شود |
| AT-17 | TimeEntry فرد در روز با مجموع1440، افزودن/ویرایش | عبور از1440 رد؛ approve نویسنده توسط خود و delete APPROVED رد شود |
| AT-18 | worker اثر را انجام داده، قبل mark crash می‌کند | replay outbox، اعلان duplicate یا task تکراری نمی‌سازد |
| AT-19 | Idempotency-Key تکراری با body متفاوت یا expiry گذشته ticket | `409` برای بدنه متفاوت؛ replay expiry را تمدید نکند |
| AT-20 | CSV عنوان با whitespace/control سپس `=CMD...` | سلول فرمول اجراشدنی نباشد؛ خروجی پروژه غیرمجاز نباشد |
| AT-21 | گزارش پروژه‌های IRR و EUR | totals هر ارز مستقل؛ جمع چندارزی نمایش داده نشود |
| AT-22 | تعویض fa/en و فرم باز، viewport360 و keyboard | جهت و پیام‌ها درست، داده فرم حفظ، focus قابل دسترسی |
| AT-23 | private LAN فعال، WAN قطع | ورود IdP محلی و عملیات LAN کار کنند؛ کنترل cloud در مسیر write نباشد |
| AT-24 | cutover قدیم→جدید، clone قدیم آنلاین شود | نویسنده قدیم credential/network fence شده باشد؛ دو writer وجود نداشته باشد |
| AT-25 | restore DB+objectها در محیط مجزا با worker paused | checksumها، FK، مالی و RLS صحیح؛ اثر خارجی قبلی تکرار نشود |

## 3. قواعد پذیرش کل بسته

تمام FRهای01–30 به operationId، مدل و صفحه در `07-traceability.json` نگاشت می‌شوند. این نگاشت پوشش طراحی را اثبات می‌کند؛ وضعیت آزمون اجرای backend «اجرا نشده» است تا پس از ساخت و اجرای سرور شاهد واقعی ثبت شود.

هیچ آزمون ساختاری، تضمین کارکرد تمام مسیرها، اجرای migration روی سرور تولید، تست بار یا انطباق حقوقی نیست. نتیجه آزمون‌های انجام‌شده روی همین بسته در `verification/report.json` و `verification/README.fa.md` ثبت می‌شود؛ خطا/محدودیت نیز همان‌جا قابل مشاهده خواهد بود.
