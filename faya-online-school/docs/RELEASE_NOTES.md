# FAYA-Online-School — Release Notes 1.0.0 RC1 / ملاحظات الإصدار 1.0.0

Release date: 2026-12-23 · Target: FAYA Modern School, Yemen · Languages: Arabic (RTL) + English (LTR)
تاريخ الإصدار: 2026-12-23 · الجهة: مدرسة فاي الحديثة، اليمن · اللغتان: العربية والإنجليزية

---

## EN — What ships in 1.0.0

### Platform
- Bilingual (Arabic RTL / English LTR) school management + learning management system on one
  secure Next.js application; every module is nameEn/nameAr dual-field and audited.
- Role-based access: 12 staff/portal roles, 67 granular permissions, permission-gated APIs,
  multi-tenant data model scoped by school and branch.
- Public website: hero, statistics, programs, announcements, events, and contact form — all
  database-driven and bilingual.

### People and academics
- Admissions pipeline (application → review → interview → decision) with public application
  form; student enrollment, guardians, documents with verification workflow, discipline
  records, achievements.
- Courses, grade levels, class rooms, subjects, teacher assignments, timetables, school
  calendar with events and exams.
- Attendance: session-based marking, student QR self check-in, exception approvals, per-child
  parent view, statistics.

### Learning (LMS + examinations)
- Courses with lessons (text + video), lesson progress tracking, course forums.
- Assignments with file/text submissions, teacher grading queue.
- Online examination engine: randomized questions/options, server-enforced duration,
  auto-grading, manual grading queue, publication and retake controls, bilingual question bank.
- Weighted grading with GPA; bilingual printable report cards carrying QR verification codes.

### Finance, HR, library, transport
- Fee structures per grade/year, invoice generation, payment intents (card / bank / at-school)
  with finance confirmation, receipts with QR verification, refunds with approval workflow,
  per-student statements (PDF-ready).
- Employee records, contracts, salary structures, payroll runs with payslip editing.
- Library catalog, borrowing and returns, automatic overdue fines.
- Transport vehicles, routes, stops, per-student assignments with capacity control.

### Communication and engagement
- Notification center: bilingual template CRUD, broadcast preview/send, emergency workflow,
  delivery history; channels: in-app, email, SMS, WhatsApp, web push (VAPID + service worker).
- Direct messaging between parents/students and staff; outbound webhooks (HMAC-SHA256 signed)
  with subscriptions, delivery log and retry.
- Live classrooms: Zoom / Teams / Google Meet / Jitsi (auto-provisioned rooms) with portal join
  view; per-user ICS calendar subscription feed (RFC 5545, token-authenticated).
- Print/PDF service: bilingual receipts and report cards with verifiable QR codes; public
  /verify page for third-party document verification.

### Security and operations
- JWT httpOnly sessions, bcrypt, account lockout (5 fails / 15 min), TOTP MFA, login audit,
  rate limiting on auth/MFA and attendance check-in, security headers + CSP, IDOR-scoped
  parent/student endpoints, audited exports and mutations.
- `/api/health` liveness + deep database probe; Prometheus/Grafana stack with the full minimum
  alert set; nightly backups with checksums, retention and monthly restore drills (systemd
  timers shipped).

### Verified quality gates (evidence in docs/RELEASE_SIGNOFF.md)
- 30/30 Jest suites, 261/261 unit tests; Playwright e2e journeys; smoke 5/5.
- Integration 53/53 and contract 57/57 on SQLite **and** on a real PostgreSQL 17
  (P9-12 swap gate); permission matrix ALL PASS across 12 roles; load profile p95 9–22 ms
  single, 234 ms under 25-way concurrency, no 5xx.

## AR — ما الذي يوفره الإصدار 1.0.0

### المنصة
- نظام إدارة مدرسية وإدارة تعلم ثنائي اللغة (عربي/إنجليزي) على منصة آمنة واحدة؛ كل وحدة
  تدعم الحقلين nameEn/nameAr مع سجل تدقيق كامل.
- صلاحيات حسب الدور: 12 دورًا و67 صلاحية دقيقة، وواجهات API محمية، وبيانات معزولة لكل
  مدرسة وفرع.
- موقع عام: الواجهة الرئيسية والإحصاءات والبرامج والإعلانات والفعاليات ونموذج التواصل —
  كلها من قاعدة البيانات وثنائية اللغة.

### الشؤون الطلابية والأكاديمية
- مسار القبول (طلب ← مراجعة ← مقابلة ← قرار) مع نموذج تقديم عام؛ التسجيل والأولياء
  والمستندات بالتحقق والسلوك والإنجازات.
- المقررات والمراحل والفصول والمواد والإسناد التدريسي والجداول والتقويم المدرسي.
- الحضور: التسجيل الجلسي، مسح QR ذاتيًا، اعتماد الاستثناءات، ومتابعة ولي الأمر لكل ابن.

### التعلم (LMS والاختبارات)
- مقررات بدروس نصية ومرئية وتتبع التقدم ومنتديات للمقررات.
- واجبات بتسليم ملفات أو نصوص وقائمة تصحيح للمعلم.
- محرك اختبارات إلكترونية: عشوائية الأسئلة والخيارات، مدة مفرضة من الخادم، تصحيح آلي ويدوي،
  ضبط النشر وإعادة الاختبار، وبنك أسئلة ثنائي اللغة.
- تقييم موزون بمعدل GPA، وتقارير درجات ثنائية اللغة قابلة للطباعة برمز تحقق QR.

### المالية والموظفين والمكتبة والنقل
- هياكل رسوم لكل صف وسنة، فواتير، طلبات دفع (بطاقة/تحويل/في المدرسة) باعتماد شؤون الطلبة،
  إيصالات برمز QR، مرتجعات بموافقة، وكشف حساب لكل طالب.
- ملفات الموظفين والعقود والرواتب ودورات الرواتب مع تعديل قسائم الدفع.
- فهرس مكتبة واستعارة وإرجاع وغرامات تأخير تلقائية.
- حافلات ومسارات ونقاط وإسناد الطلاب مع ضبط السعة.

### التواصل والتفاعل
- مركز الإشعارات: قوالب ثنائية اللغة، إرسال جماعي مع معاينة، سير عمل الطوارئ، وسجل التسليم؛
  القنوات: داخل التطبيق والبريد والرسائل النصية وواتساب والإشعارات الفورية.
- مراسلة مباشرة بين الأولياء/الطلاب والمعلمين؛ وwebhooks موقعة HMAC-SHA256 مع اشتراكات
  وإعادة محاولة.
- فصول افتراضية مباشرة (Zoom/Teams/Meet/Jitsi) مع صفحة انضمام داخل البوابة وتقويم ICS لكل
  مستخدم.
- خدمة طباعة PDF ثنائية اللغة للإيصالات وتقارير الدرجات برموز تحقق، وصفحة /verify العامة.

### الأمن والتشغيل
- جلسات JWT آمنة، bcrypt، قفل الحساب بعد 5 محاولات، مصادقة ثنائية TOTP، سجل الدخول، حدود
  معدل على نقاط الدخول والحضور، ترويسات أمان وCSP، وحماية من IDOR لبوابات الأولياء.
- فحص صحة `/api/health` مع فحص قاعدة البيانات؛ مجموعة مراقبة Prometheus/Grafana بكامل
  التنبيهات الدنيا؛ نسخ احتياطي ليلي موثق بمجموع التحقق مع تمرين استعادة شهري.

## Known limitations / قيود معروفة
- Unknown API paths return HTML 404 instead of the JSON envelope (documented deviation —
  framework-level, no app-side fix) / المسارات غير المعروفة تُعيد HTML بدل مغلف JSON (انحراف موثق).
- Antivirus scanning of uploads is a go-live checklist item (ClamAV or storage-side scanning)
  before student/staff uploads open / فحص الملفات المرفوعة بمضاد الفيروسات شرط للتشغيل.
- WAL archiving (RPO below 24 h) is planned for 1.0.1 / أرشفة WAL للنسخ الأسرع خطة للإصدار 1.0.1.
