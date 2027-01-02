'use strict';

// Ons admin panel: a standalone web app. It signs in at /api/admin/login, keeps its own
// cookies and sends X-Ons-Panel on every request, so it never shares a session with the
// public site.

const LANGUAGE_KEY = 'ons.language';
const ENGLISH = {
  'تصدير Excel': 'Export Excel', 'تصدير PDF': 'Export PDF', 'التقرير': 'Report', 'يومي': 'Daily', 'شهري': 'Monthly', 'مدة محددة': 'Custom period', 'اليوم': 'Day', 'من': 'From', 'إلى': 'To', 'عرض': 'Show',
  'المبالغ المعادة': 'Amounts returned', 'التحويلات للملاك والمقدمين': 'Transfers to owners & providers',
  'اعتراضات العملاء': 'Customer objections', 'حسابات جديدة': 'New accounts', 'طلبات الدعم': 'Support requests', 'مدفوعات تجريبية': 'Simulated payments',
  'مدفوعات تجريبية قديمة لا تدخل في المجموع': 'Old simulated payments, not included in the total', 'حسب اليوم': 'By day', 'حسب الشهر': 'By month', 'العمليات': 'Operations',
  'لا توجد عمليات في هذه المدة.': 'No operations in this period.', 'التفاصيل': 'Details', 'الطرف': 'Party', 'مفتوح': 'Open', 'أُغلق': 'Closed',
  'اختر تاريخ بداية ونهاية صالحين.': 'Choose a valid start and end date.', 'أقصى مدة للتقرير سنتان.': 'A report can cover at most two years.',
  'موقوف مؤقتًا': 'On hold',
  'المبلغ المستحق إرجاعه': 'Amount to be returned',
  'المبلغ المعاد': 'Amount returned',
  'قرار الإدارة': 'Administration decision',
  'انتهت المناسبة: عاين القاعة': 'The event has ended: inspect the venue',
  'اعتراض عميل ينتظر قرارك': 'A customer objection needs your decision',
  'تصبح المستحقات قابلة للتحويل بعد 48 ساعة من انتهاء المناسبة إذا لم يعترض العميل.': 'Dues become payable 48 hours after the event ends unless the customer objects.',
  'كشف التحويل (Excel)': 'Transfer statement (Excel)',
  'الحساب البنكي': 'Bank account',
  'المتاح للتحويل': 'Payable now',
  'بيانات الحساب ناقصة': 'Bank details missing',
  'بانتظار معاينة صاحب القاعة': 'Awaiting the owner’s inspection',
  'اعترض صاحب القاعة': 'The owner objected',
  'بانتظار الإرجاع': 'Awaiting return',
  'اكتملت التسوية': 'Settled',
  'اعتراض العميل': 'Customer objection',
  'قرار الاعتراض': 'Decide objection',
  'قرار اعتراض العميل': 'Decide customer objection',
  'تسجيل إرجاع يدوي': 'Record manual refund',
  'اكتب صفرًا لرفض الاعتراض وصرف المستحقات كاملة، أو المبلغ الذي يعود للعميل ويُخصم من المستحقات.': 'Enter zero to reject the objection and release the full dues, or the amount that goes back to the customer and is deducted from the dues.',
  'قرار الإدارة (يظهر للطرفين)': 'Administration decision (shown to both sides)',
  'قرار الإدارة (يظهر للطرفين) *': 'Administration decision (shown to both sides) *',
  'تأكيد القرار': 'Confirm decision',
  'سُجل قرار الاعتراض.': 'The decision was recorded.',
  'أدخل المبلغ، أو صفرًا لرفض الاعتراض.': 'Enter an amount, or zero to reject the objection.',
  'إضافة وإدارة الخدمات': 'Add & manage services',
  'لا توجد خدمات مطابقة.': 'No matching services.',
  'الخدمات': 'Services',
  'على هذه الخدمة حجوزات سابقة، فلا يمكن حذفها. عطّلها لتختفي عن العملاء.': 'This service has past bookings and cannot be deleted. Disable it to hide it from customers.',
  'مقدمو الخدمات': 'Service providers',
  'الحسابات والصلاحيات': 'Accounts & permissions',
  'إعدادات النظام': 'System settings',
  'مطلوب قرارك': 'Needs your decision',
  'مركز الإجراءات اليوم': 'Today’s action centre',
  'حجوزات مطلوبة': 'Requested bookings',
  'بانتظار المراجعة': 'Awaiting review',
  'طلبات الملاك': 'Owner applications',
  'قاعات للمراجعة': 'Venues to review',
  'إيصالات الدفع': 'Payment receipts',
  'كل شيء على المسار': 'All on track',
  'لا توجد مهام عاجلة': 'No urgent tasks',
  'حالة الحجوزات': 'Booking status',
  'أنس': 'Ons',
  'التشغيل': 'Operations',
  'المالية': 'Finance',
  'الحسابات': 'Accounts',
  'الإعدادات': 'Settings',
  'حجوزات القاعات هذا الشهر': 'Venue bookings this month',
  'المدفوعات هذا الشهر': 'Payments this month',
  'إجمالي حجوزات القاعات': 'Total venue bookings',
  'بعملات أخرى': 'In other currencies',
  'القاعات المنشورة': 'Published venues',
  'الفترة نفسها من الشهر الماضي': 'Same period last month',
  'أداء المنصة': 'Platform performance',
  'آخر 3 أشهر': 'Last 3 months',
  'آخر 6 أشهر': 'Last 6 months',
  'آخر 12 شهرًا': 'Last 12 months',
  'حجوزات القاعات حسب الشهر': 'Venue bookings by month',
  'المدفوعات حسب شهر الحجز': 'Payments by booking month',
  'المدفوعات': 'Payments',
  'الشهر': 'Month',
  'عرض الأرقام في جدول': 'Show figures as a table',
  'أكثر القاعات حجزًا': 'Most booked venues',
  'لا توجد حجوزات في هذه الفترة.': 'No bookings in this period.',
  'لا توجد نتائج مطابقة.': 'No matching results.',
  'البحث في القاعات': 'Search venues',
  'اسم القاعة أو المدينة أو المالك': 'Venue, city or owner',
  'البحث في الحجوزات': 'Search bookings',
  'رقم الحجز أو القاعة أو العميل أو التاريخ': 'Booking number, venue, customer or date',
  'تعرض القائمة ويشمل البحث أحدث الحجوزات فقط:': 'The list and search cover the latest bookings only:',
  'السابق': 'Previous',
  'التالي': 'Next',
  'تنقل الصفحات': 'Pagination',
  'مهلة رد صاحب القاعة أو مقدم الخدمة (ساعة)': 'Owner or provider response time (hours)',
  'مهلة الدفع بعد الموافقة (ساعة)': 'Payment time after approval (hours)',
  'يُلغى الطلب تلقائيًا ويُفتح تاريخه إذا انتهت مهلة الرد أو الدفع. يطبّق تغيير المهل على الطلبات والموافقات التالية فقط.': 'Requests are cancelled automatically and their date reopens when the response or payment time runs out. Changes apply only to later requests and approvals.',
  'إرسال إشعارات الحجوزات بالبريد أيضًا': 'Also send booking notifications by email',
  'اسم المنصة في رأس الصفحة': 'Platform name in page header',
  'بريد الدعم في نموذج التواصل': 'Support email in contact form',
  'التحقق بخطوتين للمدير': 'Administrator two-factor authentication',
  'فعّل التحقق باستخدام تطبيق مصادقة، واحتفظ برموز الاسترداد في مكان آمن.': 'Enable authentication with an authenticator app and keep recovery codes in a safe place.',
  'يجب إعداد مفتاح التشفير على الخادم قبل التفعيل.': 'A server encryption key must be configured before enabling this feature.',
  'تفعيل التحقق بخطوتين': 'Enable two-factor authentication',
  'إيقاف التحقق بخطوتين': 'Disable two-factor authentication',
  'رمز المصادقة أو الاسترداد': 'Authentication or recovery code',
  'أدخل رمز تطبيق المصادقة أو أحد رموز الاسترداد.': 'Enter your authenticator code or a recovery code.',
  'كلمة المرور الحالية': 'Current password',
  'متابعة': 'Continue',
  'ربط تطبيق المصادقة': 'Connect an authenticator app',
  'امسح الرمز بتطبيق المصادقة أو أدخل المفتاح يدويًا. ينتهي الإعداد بعد عشر دقائق.': 'Scan the code with your authenticator app or enter the key manually. Setup expires after ten minutes.',
  'رمز ربط تطبيق المصادقة': 'Authenticator app QR code',
  'رمز تطبيق المصادقة': 'Authenticator code',
  'احفظ رموز الاسترداد': 'Save your recovery codes',
  'تظهر هذه الرموز مرة واحدة فقط. احفظها في مكان آمن؛ يستخدم كل رمز مرة واحدة عند فقدان تطبيق المصادقة.': 'These codes are shown only once. Store them safely; each code can be used once if you lose access to your authenticator app.',
  'إيقاف التحقق': 'Disable authentication',
  'تم إيقاف التحقق بخطوتين.': 'Two-factor authentication has been disabled.',
  'جلسات المدير': 'Administrator sessions',
  'تظهر جلسات حسابك النشطة فقط. معلومات المتصفح غير متاحة للجلسات القديمة.': 'Only your active sessions are shown. Browser information is unavailable for older sessions.',
  'الجهاز أو المتصفح': 'Device or browser',
  'بدأت الجلسة': 'Session started',
  'تنتهي الجلسة': 'Session expires',
  'غير معروف': 'Unknown',
  'الجلسة الحالية': 'Current session',
  'إنهاء الجلسة': 'End session',
  'هل تريد إنهاء جلسة المدير هذه؟': 'End this administrator session?',
  'بريد الدعم الافتراضي محلي وغير ظاهر للعملاء؛ استبدله ببريد حقيقي لإظهاره.': 'The default support address is local and hidden from customers; replace it with a real address to display it.',
  'اللغة الافتراضية للزائر الجديد': 'Default language for new visitors',
  'تعرض هذه الصفحة الإعدادات السارية. راجعها قبل الحفظ؛ لن تُفعّل القيم القديمة غير المطبّقة تلقائيًا.': 'This page shows effective settings. Review before saving; previously inactive values will not be enabled automatically.',
  'المنطقة الزمنية يحددها سوق القاعة، وتستخدم الخدمات توقيت مسقط؛ تغييرها من هنا غير متاح حاليًا.': 'Venue time zones are set by their markets; services use Muscat time. Changing the time zone here is not available.',
  'إلزام توثيق البريد عند إنشاء الحساب': 'Require email verification when creating an account',
  'اعتماد القاعات الجديدة المضافة مباشرةً تلقائيًا': 'Automatically approve new venues added directly',
  'السماح بإلغاء الحجوزات الجديدة': 'Allow cancellation of new bookings',
  'مهلة الإلغاء العامة بالأيام': 'General cancellation deadline in days',
  'تظل تعديلات القاعات المنشورة خاضعة لموافقة المدير. تطبّق مهلة الإلغاء الأشد على الحجوزات الجديدة القابلة للاسترداد فقط؛ صفر يعني عدم إضافة مهلة عامة.': 'Edits to published venues still require administrator approval. The stricter deadline applies only to new refundable bookings; zero adds no general deadline.',
  'نظرة عامة': 'Overview', 'القاعات': 'Venues', 'الحجوزات': 'Bookings', 'المستخدمون': 'Users',
  'المفاتيح محفوظة': 'Keys saved', 'المفاتيح غير محفوظة': 'Keys not saved',
  'تم حفظ مفاتيح ثواني.': 'Thawani keys saved.',
  'الدفع عبر ثواني مفعّل': 'Thawani checkout enabled',
  'ثواني - دفع حقيقي': 'Thawani - real payments', 'ثواني - بيئة الاختبار': 'Thawani - test environment',
  'إعداد مفاتيح ثواني': 'Set up Thawani keys', 'إعداد مفاتيح ثواني الحقيقية': 'Set up live Thawani keys', 'إعداد مفاتيح ثواني التجريبية': 'Set up test Thawani keys',
  'المفاتيح محفوظة مسبقًا. أدخل المفتاحين لاستبدالهما.': 'Keys are already saved. Enter both keys to replace them.',
  'لم تُحفظ المفاتيح بعد.': 'No keys have been saved yet.',
  'انسخ مفاتيح الإنتاج من بوابة تاجر ثواني. تُحفظ مشفّرة ولا تُعرض مرة أخرى.': 'Copy the production keys from the Thawani merchant portal. They are stored encrypted and never shown again.',
  'المفتاح العام (Publishable Key)': 'Publishable key', 'المفتاح السري (Secret Key)': 'Secret key',
  'عند التفعيل يدفع العميل حجوزات القاعات والخدمات بالبطاقة في صفحة ثواني، وتُخصم أموال حقيقية.': 'When enabled, customers pay venue and service bookings by card on Thawani’s page, and real money is charged.',
  'بعد التفعيل تُخصم أموال حقيقية من بطاقات العملاء. هل تريد المتابعة؟': 'Once enabled, real money is charged to customers’ cards. Continue?',
  'تفعيل الدفع الحقيقي': 'Enable real payments', 'تنبيه': 'Warning',
  'حجوزات دُفعت بالمحاكاة سابقًا ولم تُحصَّل أموالها، ولا تدخل في المستحقات:': 'Bookings paid earlier in simulation, with no money collected. Not included in dues:',
  'دفعات تحتاج إرجاعًا': 'Payments to return', 'السبب': 'Reason', 'وصلت بعد إغلاق الحجز': 'Arrived after the booking closed', 'لا تطابق مبلغ الحجز': 'Does not match the booking amount',
  'أُعيد المبلغ': 'Returned', 'الاسترداد قيد المعالجة': 'Refund in progress', 'إرجاع المبلغ': 'Return the money', 'إرجاع دفعة': 'Return a payment',
  'حذف المرفق': 'Delete attachment', 'هل تريد حذف هذا المرفق؟ يُحفظ الحذف فورًا.': 'Delete this attachment? It is removed immediately.', 'تم حذف المرفق.': 'Attachment deleted.',
  'بانتظار إرجاع المبلغ': 'Waiting for refund', 'استرداد': 'Refund', 'استرداد حجز الخدمة': 'Refund service booking', 'إرجاع المبلغ المستحق': 'Return the amount due',
  'إرجاع المبلغ إلى البطاقة': 'Return to the card', 'تأكيد الاسترداد': 'Confirm refund', 'سبب الاسترداد (5 أحرف على الأقل)': 'Refund reason (at least 5 characters)',
  'سيُعاد المبلغ فعليًا إلى بطاقة العميل عبر ثواني. لا يمكن التراجع بعد التأكيد.': 'The money will really be returned to the customer’s card through Thawani. This cannot be undone.',
  'سيُرسل الاسترداد إلى بيئة ثواني التجريبية.': 'The refund will be sent to Thawani’s test environment.',
  'دُفع هذا الحجز بتحويل بنكي إلى صاحب القاعة. سيُلغى الحجز ويُسجل الاسترداد فقط، ويُعيد صاحب القاعة المبلغ بنفسه.': 'This booking was paid by bank transfer to the venue owner. It will be cancelled and the refund only recorded; the owner returns the money directly.',
  'دُفع هذا الحجز بالمحاكاة. سيُسجل الاسترداد دون تحويل أموال.': 'This booking was paid in simulation. The refund is recorded without moving money.',
  'أُرسل الاسترداد إلى ثواني وهو قيد المعالجة.': 'The refund was sent to Thawani and is being processed.', 'أُعيد المبلغ إلى بطاقة العميل.': 'The money was returned to the customer’s card.', 'سُجل الاسترداد.': 'Refund recorded.',
  'استرداد المبالغ للعملاء': 'Customer refunds',
  'ملفات التحويل الجماعي · بنك مسقط': 'Bulk transfer files · Bank Muscat',
  'إعدادات التحويل': 'Payout settings',
  'ملف داخل بنك مسقط': 'Within Bank Muscat file',
  'ملف البنوك الأخرى': 'Other banks file',
  'تأكيد تحويل الدفعة': 'Confirm batch transfer',
  'تسجيل الدفعة': 'Record batch',
  'مرجع الدفعة من بنك مسقط': 'Bank Muscat batch reference',
  'مدة احتجاز المستحقات بعد المناسبة (من 2 إلى 60 يومًا)': 'Days dues are held after the event (2 to 60)',
  'رقم حساب المنصة الذي يُخصم منه (بنك مسقط)': 'Platform debit account number (Bank Muscat)',
  'اسم حساب الخصم': 'Debit account name',
  'وصف التحويل بالإنجليزية (يظهر للمستفيد)': 'Transfer details in English (shown to the beneficiary)',
  'صدّر الملفين وارفعهما في خدمات الشركات لدى بنك مسقط. بعد تنفيذ البنك للتحويل اضغط «تأكيد تحويل الدفعة» لتسجيلها وإبلاغ المستفيدين.': 'Export both files and upload them to Bank Muscat corporate banking. Once the bank makes the transfers, press “Confirm batch transfer” to record them and tell the beneficiaries.',
  'حدد حساب الخصم من «إعدادات التحويل» أولًا.': 'Set the debit account in “Payout settings” first.',
  'لا توجد مبالغ مستحقة لحسابات في بنك مسقط.': 'No amounts are owed to Bank Muscat accounts.',
  'لا توجد مبالغ مستحقة لحسابات في بنوك أخرى.': 'No amounts are owed to accounts at other banks.',
  'ثواني لا تُرجع المبالغ تلقائيًا. عندما يصبح للعميل مبلغ مستحق، حوّله من حساب المنصة إلى حسابه البنكي، ثم سجّل مرجع التحويل من صفحة الحجز.': 'Thawani does not return money automatically. When a customer is owed money, transfer it from the platform account to their bank account, then record the transfer reference on the booking.',
  'بانتظار التحويل': 'awaiting transfer',
  'تسجيل تحويل المبلغ للعميل': 'Record transfer to the customer',
  'حوّل المبلغ من حساب المنصة إلى حساب العميل أدناه، ثم اكتب مرجع التحويل. يُبلَّغ العميل فور التسجيل، ولا يمكن التراجع.': 'Transfer the amount from the platform account to the customer’s account below, then enter the transfer reference. The customer is told at once, and this cannot be undone.',
  'حساب العميل للاسترداد': 'Customer refund account',
  'صاحب الحساب': 'Account holder',
  'رقم الحساب': 'Account number',
  'مرجع التحويل البنكي': 'Bank transfer reference',
  'تسجيل التحويل': 'Record transfer',
  'سُجل التحويل وأُبلغ العميل.': 'Transfer recorded and the customer told.',
  'الدفع عبر ثواني متوقف': 'Thawani checkout disabled',
  'عند التفعيل ينتقل العميل إلى صفحة ثواني التجريبية لدفع حجوزات القاعات والخدمات. لا تُحصَّل أموال حقيقية.': 'When enabled, customers pay venue and service bookings on Thawani’s test page. No real money is collected.',
  'اختبار الاتصال': 'Test connection', 'نجح الاتصال بثواني.': 'Connected to Thawani.',
  'تفعيل الدفع عبر ثواني': 'Enable Thawani checkout', 'إيقاف الدفع عبر ثواني': 'Disable Thawani checkout',
  'تم تحديث الدفع عبر ثواني.': 'Thawani checkout updated.',
  'لا تستخدم مفاتيح الإنتاج. بعد الحفظ استخدم اختبار الاتصال ثم فعّل الدفع.': 'Do not use production keys. After saving, test the connection, then enable checkout.',
  'طلبات مقدمي الخدمات': 'Service provider applications', 'المتقدم': 'Applicant', 'البنك والحساب': 'Bank & account', 'السجل التجاري': 'Commercial record',
  'لا توجد طلبات مقدمي خدمات.': 'No service provider applications.', 'الموافقة على طلب مقدم الخدمة؟': 'Approve this service provider application?',
  'رفض طلب مقدم الخدمة': 'Reject service provider application', 'اعتماد المقدم': 'Approve provider', 'تم اعتماد مقدم الخدمة.': 'Service provider approved.',
  'لا تظهر للعملاء': 'Hidden from customers', 'ظاهرة للعملاء': 'Visible to customers', 'الحساب ليس مقدم خدمة': 'The account is not a service provider',
  'حساب المقدم معطل': 'The provider account is disabled', 'لا توجد نسبة عمولة للمقدم': 'The provider has no commission rate',
  'التخصص غير مضاف للمقدم': 'The provider does not have this category', 'التخصص مخفي من إدارة التخصصات': 'This category is hidden', 'الخدمة متوقفة': 'The service is paused',
  'تعطيل الحساب': 'Disable account', 'لهذا الحساب أكثر من دور. سيتوقف الحساب كله، بما فيه مساحة العميل والقاعات. متابعة؟': 'This account has more than one role. The whole account will stop, including its customer workspace and venues. Continue?',
  'الدعم والرسائل': 'Support & messages', 'الإعلانات': 'Ads', 'التحويلات المالية': 'Payouts',
  'أنواع القاعات': 'Venue types', 'الأسواق والضرائب': 'Markets & taxes',
  'عمولات مقدمي الخدمات': 'Service provider commissions', 'بوابات وعمليات الدفع': 'Payments',
  'المستندات القانونية': 'Legal documents', 'سجل النشاط': 'Activity log',
  'مؤكد': 'Confirmed',
  'مرفوض': 'Rejected', 'ملغي': 'Cancelled',
  'بطاقة بنكية': 'Bank card', 'محفظة رقمية': 'Digital wallet',
  'تحويل بنكي': 'Bank transfer', 'عميل': 'Customer', 'صاحب قاعة': 'Venue owner',
  'مقدم خدمات': 'Service provider', 'مدير': 'Admin', 'أعلى نتائج البحث': 'Search top',
  'ضمن نتائج البحث': 'In search results', 'قسم العروض': 'Offers section', 'ثواني': 'Thawani',
  'مخصص': 'Custom', 'سياسة الخصوصية': 'Privacy policy', 'الشروط والأحكام': 'Terms and conditions',
  'شروط أصحاب القاعات': 'Venue owner terms', 'إخلاء المسؤولية': 'Disclaimer',
  'لا توجد عناصر.': 'No items found.', 'حفظ': 'Save', 'إغلاق': 'Close', 'تأكيد': 'Confirm',
  'أكمل الحقول المطلوبة.': 'Complete all required fields.', 'تعذر إكمال الطلب. أعد المحاولة.': 'The request could not be completed. Please try again.',
  'تعذر قراءة الملف.': 'Unable to read the file.', 'انتهت الجلسة. سجّل الدخول مجددًا.': 'Your session has expired. Please sign in again.',
  'تم تنفيذ الإجراء.': 'Action completed.', 'تم التحديث.': 'Updated.', 'تم الحفظ.': 'Saved.',
  'تم تحديث الحالة.': 'Status updated.', 'تم اعتماد القاعة.': 'Venue approved.',
  'تم حفظ الإعلان.': 'Ad saved.', 'تم حفظ القاعة.': 'Venue saved.',
  'تم قبول الإيصال.': 'Receipt accepted.', 'تمت المعالجة.': 'Resolved.',
  'تمت الموافقة على الطلب.': 'Booking approved.',
  'لوحة إدارة أنس': 'Ons Admin Panel', 'تسجيل دخول المدير. هذه اللوحة مستقلة عن موقع العملاء.': 'Administrator sign-in. This panel is separate from the customer website.',
  'البريد الإلكتروني': 'Email address', 'كلمة المرور': 'Password', 'تسجيل الدخول': 'Sign in',
  'دخول تجريبي (محليًا)': 'Demo sign-in (local only)', 'مساحة الإدارة': 'Administration',
  'تسجيل الخروج': 'Sign out',
  'طلبات الدعم المفتوحة': 'Open support requests', 'إجمالي الحجوزات': 'Total bookings',
  'حجوزات مؤكدة': 'Confirmed bookings', 'إجمالي المدفوعات': 'Total payments',
  'قاعات بانتظار المراجعة': 'Venues awaiting review', 'إيصالات تحويل للمراجعة': 'Transfer receipts to review',
  'طلبات حجز بانتظار الموافقة': 'Bookings awaiting approval', 'المدينة': 'City',
  'الإجراء': 'Action', 'اعتماد': 'Approve', 'تعديل': 'Edit', 'لا توجد قاعات بانتظار المراجعة.': 'No venues awaiting review.',
  'الحجز': 'Booking', 'العميل': 'Customer', 'فتح': 'Open', 'لا توجد إيصالات بانتظار المراجعة.': 'No transfer receipts awaiting review.', 'مراجعة الإيصال': 'Review receipt', 'المبلغ المطلوب': 'Amount due', 'تم قبول الإيصال وتأكد حجز الخدمة.': 'Receipt accepted; the service booking is confirmed.',
  'التاريخ': 'Date', 'لا توجد طلبات معلّقة.': 'No pending requests.',
  'مميزة': 'Featured', 'المالك': 'Owner', 'السعة': 'Capacity',
  'السعر': 'Price', 'العمولة': 'Commission', 'الحالة': 'Status', 'إيقاف': 'Deactivate',
  'الرقم': 'Number', 'القاعة والعميل': 'Venue & customer', 'الإجمالي': 'Total',
  'الخدمة': 'Service', 'المزوّد والعميل': 'Provider & customer', 'لا توجد حجوزات خدمات.': 'No service bookings.',
  'الاسم': 'Name', 'البريد': 'Email', 'الدور': 'Role', 'التسجيل': 'Registered', 'نشط': 'Active',
  'غير نشط': 'Inactive', 'إعادة تعيين كلمة المرور': 'Reset password', 'المعرّف': 'ID',
  'الرسالة': 'Message', 'مفتوحة': 'Open', 'مُعالَجة': 'Resolved', 'تمت المعالجة': 'Resolve',
  'المحتوى': 'Content', 'أقسام الصفحة الرئيسية': 'Home page sections', 'الأسئلة الشائعة': 'FAQ', 'المدونة': 'Blog',
  'سؤال جديد': 'New question', 'السؤال': 'Question', 'الجواب': 'Answer', 'التصنيف': 'Category',
  'تعديل السؤال': 'Edit question', 'ظاهر للزوار': 'Visible to visitors', 'تم حفظ السؤال.': 'Question saved.', 'لا توجد أسئلة بعد.': 'No questions yet.',
  'عام': 'General', 'الحجز والدفع': 'Booking & payment', 'أصحاب القاعات': 'Venue owners',
  'أعلى صفحة خدمات المناسبات': 'Top of the event services page',
  'تعبئة بالنص المقترح': 'Fill with the suggested text',
  'كلمة المرور: حرف إنجليزي كبير وصغير ورقم ورمز مثل ! @ #، بدون تسلسل مثل 1234 أو اسم الحساب. حساب المدير 12 حرفًا على الأقل.': 'Password: an upper- and lower-case English letter, a digit and a symbol such as ! @ #, no runs like 1234 or the account name. Administrator accounts need 12 characters.',
  'كلمة مرور الحسابين التجريبيين (10 أحرف على الأقل: حرف كبير وصغير ورقم ورمز)': 'Password for the two test accounts (10 characters or more: upper and lower case, a digit and a symbol)',
  'الأيقونات': 'Icons', 'بدون': 'None', 'بدون أيقونة': 'No icon',
  'اختر الأيقونة التي تظهر بجانب عنوان كل قسم في صفحة «اتصل بنا» في الموقع والتطبيق.': 'Choose the icon shown beside the title of each part of the contact page, on the site and in the app.',
  'خدمات للمراجعة': 'Services to review', 'بانتظار موافقة الإدارة': 'Awaiting admin approval', 'مرفوضة، بانتظار تعديل المقدم': 'Rejected, waiting for the provider to edit',
  'لا تظهر الخدمة الجديدة للعملاء قبل اعتمادها، وتبقى الخدمة المنشورة كما هي حتى تعتمد تعديلها.': 'A new service is hidden from customers until approved, and a published service stays as it is until you approve its change.',
  'خدمة جديدة': 'New service', 'طلب تعديل': 'Change request', 'مراجعة': 'Review', 'مراجعة خدمة جديدة': 'Review a new service', 'مراجعة تعديل خدمة': 'Review a service change',
  'رفض طلب الخدمة': 'Reject the service request',
  'سبب الرفض، يصل لمقدم الخدمة (3 أحرف على الأقل)': 'Reason for rejecting, sent to the provider (at least 3 characters)',
  'تم الاعتماد وأُبلغ مقدم الخدمة.': 'Approved, and the provider was told.',
  'طلب المقدم أن تظهر للعملاء فور الاعتماد.': 'The provider asked for it to show to customers once approved.',
  'طلب المقدم أن تبقى متوقفة بعد الاعتماد.': 'The provider asked for it to stay paused after approval.',
  'في دفعات OMPAY يعود المبلغ للبطاقة تلقائيًا من صفحة الحجز.': 'For OMPAY payments the money goes back to the card automatically from the booking page.',
  'الدفع بالبطاقة': 'Card payments', 'البوابة المستخدمة:': 'Gateway in use:', 'دفع حقيقي': 'Real payments', 'بيئة الاختبار': 'Test environment',
  'الدفع بالبطاقة مفعّل': 'Card payments enabled', 'الدفع بالبطاقة متوقف': 'Card payments disabled',
  'تفعيل الدفع بالبطاقة': 'Enable card payments', 'إيقاف الدفع بالبطاقة': 'Disable card payments', 'تم تحديث الدفع بالبطاقة.': 'Card payments updated.',
  'تبديل البوابة لا يمس الدفعات السابقة: تبقى كل دفعة واستردادها على البوابة التي دُفعت بها.': 'Switching gateways does not touch earlier payments: each payment and its refund stay with the gateway it was paid through.',
  'التحويل إلى OMPAY': 'Switch to OMPAY', 'التحويل إلى ثواني': 'Switch to Thawani',
  'للتحويل إلى OMPAY احفظ مفاتيحها أولًا.': 'Save the OMPAY keys first to switch to it.', 'للتحويل إلى ثواني احفظ مفاتيحها أولًا.': 'Save the Thawani keys first to switch to it.',
  'ثواني لا تعيد الأموال تلقائيًا: كل استرداد تحويل بنكي من حساب المنصة يُسجَّل بمرجعه.': 'Thawani does not return money automatically: each refund is a bank transfer from the platform account, recorded with its reference.',
  'OMPAY - دفع حقيقي': 'OMPAY - real payments', 'OMPAY - بيئة الاختبار': 'OMPAY - test environment',
  'تُقسَم كل دفعة عند الدفع: صافي صاحب القاعة أو مقدم الخدمة (الإيجار بعد العمولة) يذهب إلى حسابه في OMPAY ويصله بعد يوم عمل، وتبقى العمولة في حساب المنصة.': 'Each payment is split when it is made: the venue owner\'s or provider\'s net (the rental after commission) goes to their OMPAY account and reaches them after one working day, and the commission stays in the platform account.',
  'استرداد الإيجار عند الإلغاء يعود للبطاقة تلقائيًا ويُخصم من تسويات صاحبه القادمة.': 'A rental refund on cancellation goes back to the card automatically and is taken from its owner\'s next settlements.',
  'من ليس له حساب في OMPAY تبقى مستحقاته في حساب المنصة وتُحوَّل له بملف بنك مسقط كالمعتاد. الحسابات المربوطة:': 'Anyone without an OMPAY account keeps their earnings in the platform account, paid out through the Bank Muscat file as usual. Linked accounts:',
  'عنوان الإشعارات:': 'Notification address:',
  'إعداد مفاتيح OMPAY': 'Set up OMPAY keys', 'إعداد مفاتيح OMPAY الحقيقية': 'Set up live OMPAY keys', 'إعداد مفاتيح OMPAY التجريبية': 'Set up test OMPAY keys',
  'ربط الإشعارات بالموقع': 'Connect notifications to the site', 'نجح الاتصال بـ OMPAY.': 'Connected to OMPAY.', 'رُبطت إشعارات OMPAY بالموقع.': 'OMPAY notifications connected to the site.',
  'تم حفظ مفاتيح OMPAY.': 'OMPAY keys saved.',
  'انسخ مفاتيح الإنتاج من لوحة تاجر OMPAY. تُحفظ مشفّرة ولا تُعرض مرة أخرى.': 'Copy the production keys from the OMPAY merchant dashboard. They are stored encrypted and never shown again.',
  'انسخ المفاتيح من لوحة OMPAY التجريبية (sandbox). بعد الحفظ اختبر الاتصال ثم اربط الإشعارات بالموقع.': 'Copy the keys from the OMPAY sandbox dashboard. After saving, test the connection and then connect the notifications to the site.',
  'حساب OMPAY': 'OMPAY account', 'حساب OMPAY ✓': 'OMPAY account ✓', 'رقم حساب التسوية': 'Settlement account ID', 'تم حفظ حساب OMPAY.': 'OMPAY account saved.',
  'بعد الحفظ يذهب صافي نصيبه من كل دفعة جديدة إلى هذا الحساب مباشرة، ولا يدخل في ملف بنك مسقط. اترك الحقل فارغًا لإلغاء الربط والعودة للتحويل اليدوي.': 'After saving, their net share of each new payment goes straight to this account and is left out of the Bank Muscat file. Leave it empty to unlink and go back to manual payouts.',
  'إرجاع المبلغ للعميل': 'Return the money to the customer', 'تنفيذ الاسترداد': 'Make the refund', 'مرجع تحويل التأمين البنكي': 'Deposit bank transfer reference',
  'يُبلَّغ العميل فور التنفيذ، ولا يمكن التراجع.': 'The customer is told straight away, and this cannot be undone.',
  'طُلب الاسترداد من OMPAY وأُبلغ العميل.': 'The refund was requested from OMPAY and the customer was told.',
  'النسخ الاحتياطي لقاعدة البيانات': 'Database backup',
  'ينزّل نسخة كاملة من قاعدة البيانات الآن: الحسابات والقاعات والحجوزات والمدفوعات والمحتوى. احفظها على جهازك أو في تخزين سحابي خاص، لأن النسخ اليومية التلقائية محفوظة على نفس الخادم. الصور المرفوعة غير مشمولة.': 'Downloads a full copy of the database now: accounts, venues, bookings, payments and content. Keep it on your device or in private cloud storage, because the automatic daily copies are on the same server. Uploaded pictures are not included.',
  'الملف فيه بيانات العملاء الشخصية، فلا ترسله لأحد ولا تحفظه في مكان مشترك.': 'The file holds customers\' personal data: do not send it to anyone or keep it in a shared place.',
  'تنزيل نسخة احتياطية الآن': 'Download a backup now',
  'استرجاع نسخة احتياطية': 'Restore a backup',
  'استرجاع نسخة احتياطية…': 'Restore a backup…',
  'يستبدل كل بيانات الموقع الحالية بما في نسخة نزّلتها سابقًا. استخدمه فقط عند الضرورة، مثل حذف بيانات بالخطأ أو تلفها.': 'Replaces all of the site\'s current data with a copy you downloaded earlier. Use it only when needed, such as after data was deleted by mistake or damaged.',
  'يمر الاسترجاع بثلاث خطوات: رفع الملف وفحصه، ثم مراجعة ما سيُفقد، ثم التأكيد بكلمة وكلمة المرور. لا يتغير شيء قبل الخطوة الأخيرة.': 'Restoring takes three steps: upload and check the file, review what will be lost, then confirm with a word and your password. Nothing changes before the last step.',
  'استرجاع نسخة احتياطية — الخطوة ١ من ٣': 'Restore a backup — step 1 of 3',
  'استرجاع نسخة احتياطية — الخطوة ٢ من ٣': 'Restore a backup — step 2 of 3',
  'استرجاع نسخة احتياطية — التأكيد الأخير ٣ من ٣': 'Restore a backup — final confirmation, 3 of 3',
  'رفع الملف وفحصه': 'Upload and check the file',
  'متابعة إلى التأكيد الأخير': 'Continue to the final confirmation',
  'استرجاع الآن': 'Restore now',
  'جاري الاسترجاع': 'Restoring',
  'ملف النسخة الاحتياطية': 'Backup file',
  'كلمة مرور حسابك': 'Your account password',
  'البيان': 'Item',
  'في الموقع الآن': 'On the site now',
  'في النسخة': 'In the copy',
  'سيُفقد': 'Will be lost',
  'حجوزات القاعات': 'Venue bookings',
  'حجوزات الخدمات': 'Service bookings',
  'عمليات الدفع': 'Payments',
  'رسائل الدعم': 'Support messages',
  'اختر ملف النسخة الاحتياطية.': 'Choose the backup file.',
  'ضع علامة على التأكيد للمتابعة.': 'Tick the confirmation to continue.',
  'عاد الموقع ويعمل على بيانات النسخة. سجّل الدخول من جديد.': 'The site is back and running on the copy\'s data. Sign in again.',
  'لم يعد الموقع بعد. أعد تشغيل التطبيق من لوحة Hostinger، ثم حدّث هذه الصفحة.': 'The site is not back yet. Restart the app from the Hostinger panel, then refresh this page.',
  'إذا لم يعد الموقع خلال دقيقتين، أعد تشغيل التطبيق من لوحة Hostinger.': 'If the site is not back within two minutes, restart the app from the Hostinger panel.',
  'قرأت ما سيُفقد، وأفهم أن كل البيانات الحالية ستُستبدل بما في هذه النسخة.': 'I have read what will be lost, and I understand all current data will be replaced by this copy.',
  'نُزّلت النسخة الاحتياطية.': 'The backup was downloaded.',
  'تعذر تنزيل النسخة الاحتياطية. أعد المحاولة.': 'The backup could not be downloaded. Try again.',
  'إضافة الأسئلة المقترحة': 'Add the suggested questions',
  'استخدام النص المقترح': 'Use the suggested text',
  'تعبئة': 'Fill',
  'استبدال النص العربي لسياسة الخصوصية بالنص المقترح؟ راجعه بعد التعبئة وعدّل ما يلزم.': 'Replace the Arabic privacy policy with the suggested text? Review it afterwards and change what you need.',
  'استبدال النص العربي للشروط والأحكام بالنص المقترح؟ راجعه بعد التعبئة وعدّل ما يلزم.': 'Replace the Arabic terms with the suggested text? Review it afterwards and change what you need.',
  'إضافة الأسئلة المقترحة إلى مركز المساعدة؟ يُضاف فقط ما ليس موجودًا، ويمكنك تعديل أي سؤال أو حذفه بعدها.': 'Add the suggested questions to the help center? Only missing ones are added, and you can edit or delete any of them afterwards.',
  'استبدال صفحة «من نحن» بالنص المقترح؟ يُستبدل ما كتبته فيها.': 'Replace the about page with the suggested text? What you wrote there will be replaced.',
  'من نحن': 'About us',
  'حسابات التواصل الاجتماعي': 'Social media accounts',
  'تظهر الحسابات الظاهرة بأيقوناتها في «اتصل بنا» و«من نحن»، ويفتح الضغط عليها صفحة الحساب مباشرة.': 'Shown accounts appear with their icons on "Contact us" and "About us"; tapping one opens the account directly.',
  'الصق رابط الحساب كما يظهر في المتصفح. اترك الرابط فارغًا لحذفه، وأزل علامة «يظهر» لإخفائه دون حذفه.': 'Paste the account link as it appears in the browser. Leave it empty to remove it, or untick "Shown" to hide it without removing it.',
  'المنصة': 'Platform',
  'الرابط': 'Link',
  'لا يوجد رابط': 'No link',
  'غير مضاف': 'Not added',
  'يظهر': 'Shown',
  'عرض الصفحة': 'View page',
  'تعديل الصفحة': 'Edit page',
  'إظهار الصفحة': 'Show page',
  'إخفاء الصفحة': 'Hide page',
  'مخفية': 'Hidden',
  'مضاف': 'Added',
  'بالإنجليزية': 'In English',
  'عنوان الصفحة': 'Page title',
  'المقدمة': 'Introduction',
  'صفحة «من نحن»': 'The "About us" page',
  'الصفحة ظاهرة للمستخدمين': 'The page is shown to users',
  'العنوان والمقدمة بالإنجليزية (اختياري)': 'Title and introduction in English (optional)',
  'لا توجد أقسام.': 'No sections.',
  'تم حفظ صفحة «من نحن».': 'The "About us" page was saved.',
  'الصفحة ظاهرة الآن.': 'The page is shown now.',
  'أُخفيت الصفحة.': 'The page is hidden.',
  'اكتب العنوان والنص لكل قسم، أو اتركهما فارغين لحذفه.': 'Write the title and text of each section, or leave both empty to remove it.',
  'تظهر في الموقع والتطبيق وفي /about، ورابطها في أسفل الصفحات العامة وفي الإعدادات. عند إخفائها يختفي رابطها من كل مكان.': 'Shown on the website, the app and /about, linked at the bottom of the public pages and in Settings. Hiding it removes the link everywhere.',
  'مركز المساعدة': 'Help center',
  'البانر أعلى الصفحة': 'Top banner',
  'البانر أعلى الصفحة الرئيسية': 'Home page top banner',
  'الأقسام بالترتيب': 'Sections in order',
  'تعديل البانر': 'Edit banner',
  'تعديل النقاط': 'Edit points',
  'النقاط': 'Points',
  'يظهر في': 'Shown in',
  'العدد': 'Count',
  'الموقع والتطبيق': 'Website and app',
  'الموقع فقط': 'Website only',
  'عرض الموقع': 'View website',
  'عدد العناصر': 'Number of items',
  'القسم ظاهر': 'Section is shown',
  'الوصف تحت العنوان (اختياري)': 'Description under the title (optional)',
  'الوصف بالإنجليزية (اختياري)': 'English description (optional)',
  'السطر الصغير (اختياري)': 'Small line above (optional)',
  'الوصف (اتركه فارغًا للنص الافتراضي)': 'Description (leave empty for the default)',
  'بالإنجليزية (اختياري)': 'In English (optional)',
  'تم حفظ القسم.': 'Section saved.',
  'تم حفظ البانر.': 'Banner saved.',
  'اتصل بنا': 'Contact us',
  'الزوار': 'Visitors',
  'صفحة إنشاء الحساب': 'Sign-up page',
  'الإعدادات والحساب': 'Settings and account',
  'أسفل الصفحات العامة': 'Footer of public pages',
  'نموذج الحجز': 'Booking form',
  'البدء والحساب': 'Getting started',
  'الإلغاء والاسترداد': 'Cancellation and refunds',
  'إدارة القاعات': 'Managing venues',
  'الخدمات ومقدموها': 'Services and providers',
  'الخصوصية والأمان': 'Privacy and security',
  'مستند جديد': 'New document',
  'مستند قانوني جديد': 'New legal document',
  'لمن يظهر': 'Shown to',
  'أين يظهر': 'Shown in',
  'أين يظهر رابطه': 'Where its link appears',
  'يظهر لـ': 'Shown to',
  'مستند أساسي': 'Core document',
  'عنوان المستند': 'Document title',
  'العنوان بالإنجليزية (اختياري)': 'English title (optional)',
  'المستند ظاهر': 'Document is shown',
  'السؤال مفعّل': 'Question is on',
  'القسم': 'Section',
  'الشرح': 'Explanation',
  'سؤال جديد في مركز المساعدة': 'New help center question',
  'تعديل سؤال المساعدة': 'Edit help question',
  'تعديل البيانات': 'Edit details',
  'بيانات التواصل': 'Contact details',
  'بيانات «اتصل بنا»': 'Contact page details',
  'أرقام الهاتف': 'Phone numbers',
  'رقم الهاتف': 'Phone number',
  'الهاتف': 'Phone',
  'الوصف (اختياري)': 'Label (optional)',
  'رقم واتساب (اختياري)': 'WhatsApp number (optional)',
  'العنوان (اختياري)': 'Address (optional)',
  'أوقات العمل (اختياري)': 'Working hours (optional)',
  'واتساب:': 'WhatsApp:',
  'العنوان:': 'Address:',
  'أوقات العمل:': 'Working hours:',
  'نموذج المراسلة:': 'Message form:',
  'إظهار نموذج «أرسل رسالة» للمستخدمين': 'Show the “Send a message” form to users',
  'تم حفظ بيانات التواصل.': 'Contact details saved.',
  'تم حفظ المستند.': 'Document saved.',
  'أُخفي المستند.': 'Document hidden.',
  'أصبح المستند ظاهرًا.': 'Document is now shown.',
  'اختر فئة واحدة على الأقل يظهر لها المستند.': 'Pick at least one group to show the document to.',
  'اختر فئة واحدة على الأقل يظهر لها السؤال.': 'Pick at least one group to show the question to.',
  'هذا من المستندات الأساسية ولا يُحذف، ويمكنك إخفاؤه بدلًا من ذلك.': 'This is a core document and cannot be deleted; you can hide it instead.',
  'حذف هذا السؤال من مركز المساعدة نهائيًا؟': 'Delete this help center question for good?',
  'البيانات التجريبية': 'Sample data', 'إنشاء بيانات تجريبية': 'Create sample data', 'حذف البيانات التجريبية': 'Delete sample data',
  'حساب صاحب القاعات التجريبي': 'Test venue owner account', 'حساب مقدم الخدمات التجريبي': 'Test service provider account',
  'أُنشئت البيانات التجريبية.': 'Sample data created.',
  'كلمة المرور هي التي اخترتها عند الإنشاء. الحذف يمسح القاعات والخدمات والحسابين وكل الحجوزات التي سُجلت عليها.': 'The password is the one you chose when creating them. Deleting removes the venues, services, both accounts and every booking made on them.',
  'أنشئ 10 قاعات و10 خدمات تجريبية لتجربة الموقع والتطبيق قبل الإطلاق، ومعها حساب صاحب قاعات وحساب مقدم خدمات تختار كلمة مرورهما. احذفها كلها بضغطة واحدة متى انتهيت.': 'Create 10 sample venues and 10 sample services to try the site and the app before launch, with a venue owner and a service provider account whose password you choose. Delete them all with one click when you are done.', 'لمن الباقة': 'Who the package is for', 'لمن': 'For',
  'تمييز الخدمة وتقديمها': 'Features the service and lists it first', 'ظاهرة': 'Shown',
  'الباقات المعروضة للشركاء': 'Packages offered to partners', 'وصف يظهر للشريك': 'Description shown to the partner',
  'مقال جديد': 'New post', 'عرض المدونة': 'View blog', 'منشور': 'Published', 'مسودة': 'Draft', 'تعديل المقال': 'Edit post', 'نص المقال': 'Post text',
  'نُشر المقال.': 'Post published.', 'حُفظت المسودة.': 'Draft saved.', 'لا توجد مقالات بعد.': 'No posts yet.',
  'لماذا الحجز من أنس': 'Why book with Ons', 'تعديل «لماذا الحجز من أنس»': 'Edit “Why book with Ons”', 'أقسام تتحدث تلقائيًا': 'Sections that update automatically',
  'تم حفظ النقاط.': 'Points saved.', 'الأيقونة': 'Icon',
  'رد': 'Reply', 'تعديل الرد': 'Edit reply', 'تم الرد': 'Replied', 'ردّ الإدارة': 'Admin reply', 'إرسال الرد': 'Send reply', 'ردّك': 'Your reply',
  'تواصل عام': 'General enquiry', 'اعتبر الرسالة مُعالَجة بعد الرد': 'Mark the message as resolved after replying',
  'أُرسل الرد إلى العميل.': 'The reply was sent to the customer.',
  'يصل الرد للعميل في إشعارات التطبيق وعلى بريده الإلكتروني.': 'The customer gets the reply in app notifications and by email.',
  'لا توجد رسائل.': 'No messages.', 'إعلان جديد': 'New ad', 'العنوان': 'Title', 'الموضع': 'Placement',
  'الفترة': 'Period', 'متوقف': 'Paused', 'متوقفة': 'Paused', 'لا توجد إعلانات.': 'No ads.',
  'تسجيل تحويل': 'Record payout', 'أرصدة أصحاب القاعات': 'Venue owner balances',
  'إشعارات الهاتف': 'Phone notifications', 'نوع السيارة': 'Car type', 'باقة الزينة': 'Decoration package', 'الربط': 'Connection', 'إرسال إشعار': 'Send notification',
  'تصل الإشعارات إلى تطبيق الجوال والمتصفح حتى لو كان التطبيق مغلقًا، لمن فعّلها ولم يوقفها من حسابه.': 'Notifications reach the mobile app and the browser even when Ons is closed, for everyone who turned them on and has not turned them off.',
  'تُرسل تلقائيًا إشعارات الحجز والموافقة والرفض والدفع والتحويلات. ويمكنك هنا إرسال إشعار يدوي.': 'Booking, approval, rejection, payment and payout notices go out automatically. You can also send one by hand here.',
  'Firebase مربوط': 'Firebase connected', 'Firebase غير مربوط: لن تصل إشعارات الجوال': 'Firebase not connected: phone notifications will not arrive',
  'لربط إشعارات الجوال:': 'To connect phone notifications:',
  'الاسم أو الرقم (مثل C-10001) أو البريد أو الهاتف أو الدور': 'Name, number (e.g. C-10001), email, phone or role',
  'عدد الحسابات في الصفحة': 'Accounts per page',
  'رمز التحقق': 'Verification code', 'مصادقة (Authentication)': 'Authentication', 'رموز التحقق تعمل': 'Verification codes on',
  'رموز التحقق متوقفة': 'Verification codes off', 'إيقاف رموز التحقق': 'Turn off verification codes', 'تشغيل رموز التحقق': 'Turn on verification codes',
  'عند التسجيل أو الدخول برقم الهاتف، وعند توثيق رقم الهاتف. يصل خلال ثوانٍ مع زر «نسخ الرمز».': 'When someone signs up or signs in with a phone number, or verifies their number. It arrives in seconds with a “Copy code” button.',
  'نص رسائل التحقق تكتبه Meta بنفسها، ويُضاف إليه تنبيه أمان ومدة صلاحية الرمز وزر «نسخ الرمز». بعد اعتماده اضغط «تشغيل رموز التحقق»، ثم حدّد طريقة التوثيق من «إعدادات النظام».': 'Meta writes the text of verification messages itself, with a security note, the code\'s expiry and a “Copy code” button. Once approved, press “Turn on verification codes”, then choose how numbers are verified in “System settings”.',
  'السماح بالتسجيل والدخول برقم الهاتف (رمز على واتساب)': 'Allow sign-up and sign-in with a phone number (WhatsApp code)',
  'إلزام توثيق رقم الهاتف برمز واتساب عند إنشاء الحساب': 'Require a phone number verified by WhatsApp code at sign-up',
  'رموز واتساب غير جاهزة': 'WhatsApp codes not ready', 'رموز واتساب جاهزة': 'WhatsApp codes ready',
  'لا يعمل التسجيل برقم الهاتف ولا توثيقه حتى تربط رقم واتساب من صفحة «واتساب والقوالب»، وترسل قالب «رمز التحقق» لاعتماد Meta، ثم تضغط «تشغيل رموز التحقق». حتى ذلك الحين يسجّل الجميع بالبريد الإلكتروني ويبقى رقم الهاتف اختياريًا وغير موثّق.': 'Phone sign-up and phone verification stay off until you connect a WhatsApp number on the “WhatsApp & templates” page, send the “Verification code” template to Meta for approval, then press “Turn on verification codes”. Until then everyone signs up by email and the phone number stays optional and unverified.',
  'بلا بريد': 'No email', 'الهاتف غير موثق': 'Phone not verified',
  'يستطيع المستخدم التسجيل والدخول برقم هاتفه ورمز يصله على واتساب، أو بالبريد الإلكتروني.': 'People can sign up and sign in with their phone number and a WhatsApp code, or by email.',
  'التسجيل والدخول بالبريد الإلكتروني فقط.': 'Sign-up and sign-in by email only.',
  'ويجب على كل حساب جديد بالبريد أن يضيف رقم هاتفه ويوثّقه برمز واتساب.': 'Every new email account must add a phone number and verify it with a WhatsApp code.',
  'ورقم الهاتف اختياري لمن يسجّل بالبريد، ويمكنه توثيقه لاحقًا من إعدادات حسابه.': 'The phone number is optional for email sign-ups, and can be verified later from account settings.',
  'كل رسالة رمز تُحسب عليك من Meta.': 'Meta charges for every code message.',
  'في Firebase: Project settings ثم Service accounts ثم Generate new private key.': 'In Firebase: Project settings, then Service accounts, then Generate new private key.',
  'أضف في إعدادات الاستضافة المتغير': 'In the hosting settings add the variable', 'وقيمته محتوى الملف كاملًا، ثم أعد تشغيل الموقع.': 'with the whole file as its value, then restart the site.',
  'لا يوجد جوال ولا متصفح مربوط بهذا الحساب. اطلب منه تثبيت آخر نسخة من التطبيق وتسجيل الدخول والسماح بالإشعارات.': 'No phone or browser is linked to this account. Ask them to install the latest app, sign in and allow notifications.',
  'إشعارات المتصفح': 'Browser notifications', 'مفعّلة في الموقع': 'On for the website',
  'غير مفعّلة: يظهر زر الإشعارات في التطبيق فقط': 'Off: only the app offers notifications',
  'تغيير إعدادات المتصفح': 'Change browser settings', 'ربط إشعارات المتصفح': 'Connect browser notifications',
  'إيقاف إشعارات المتصفح': 'Turn off browser notifications', 'متصفح': 'Browser',
  'إعدادات تطبيق الويب (firebaseConfig)': 'Web app settings (firebaseConfig)', 'مفتاح Web Push (Key pair)': 'Web Push key (Key pair)',
  'هذه القيم ليست سرية: يراها كل زائر للموقع. لا تلصق هنا ملف حساب الخدمة.': 'These values are not secret: every visitor\'s browser sees them. Do not paste the service account file here.',
  'من كان مشتركًا في إشعارات المتصفح سابقًا يحتاج أن يضغط «تفعيل الإشعارات» مرة أخرى.': 'People who subscribed in a browser before need to press “Turn on notifications” again.',
  'فُعّلت إشعارات المتصفح.': 'Browser notifications are on.', 'المشروع:': 'Project:',
  'في Firebase افتح Project settings ← General ← Your apps ← Add app ← Web، واكتب اسمًا مثل «أنس ويب» ثم اضغط Register app.': 'In Firebase open Project settings → General → Your apps → Add app → Web, type a name such as “Ons web” and press Register app.',
  'انسخ كتلة firebaseConfig التي تظهر والصقها في الخانة الأولى، أو انسخها لاحقًا من Your apps ← SDK setup and configuration ← Config.': 'Copy the firebaseConfig block it shows into the first box, or copy it later from Your apps → SDK setup and configuration → Config.',
  'افتح Project settings ← Cloud Messaging ← Web Push certificates ← Generate key pair، وانسخ المفتاح الظاهر في الخانة الثانية.': 'Open Project settings → Cloud Messaging → Web Push certificates → Generate key pair, and copy the key into the second box.',
  'إيقاف إشعارات المتصفح؟ يختفي زر الإشعارات من الموقع، وتبقى إشعارات التطبيق.': 'Turn off browser notifications? The website stops offering them; the app keeps its notifications.',
  'يقرأ التطبيق المعرّف من الموقع تلقائيًا، فلا يحتاج إلى نسخة جديدة.': 'The app reads the ID from the site, so it needs no new version.',
  'آخر الإشعارات اليدوية': 'Recent manual notifications', 'الإشعار': 'Notification', 'لم تُرسل إشعارات يدوية بعد.': 'No manual notifications yet.',
  'إرسال إشعار للهاتف': 'Send a phone notification', 'العنوان (حتى 80 حرفًا)': 'Title (up to 80 characters)', 'النص (حتى 300 حرف)': 'Text (up to 300 characters)',
  'المجموعة (من لم يوقف الإشعارات)': 'Group (accounts with notifications on)', 'يظهر الإشعار أيضًا في صفحة الإشعارات داخل حساب كل مستلم.': 'It also appears on each recipient\'s notifications page.',
  'جارٍ الإرسال': 'Sending', 'أُرسل': 'Sent', 'تعذر الإرسال': 'Failed',
  'رقم الحساب البنكي': 'Bank account number', 'تعديل الحساب': 'Edit account',
  'طلبات تغيير الحساب البنكي لمقدمي الخدمات': 'Provider bank account change requests',
  'لا تُستخدم الحسابات الجديدة في التحويلات حتى تعتمدها. تأكد من صاحب الحساب قبل الموافقة.': 'New accounts are not used for payouts until you approve them. Check the account holder before approving.',
  'مقدم الخدمة': 'Provider', 'الحساب الحالي': 'Current account', 'الحساب المطلوب': 'Requested account', 'تاريخ الطلب': 'Requested on',
  'رفض طلب تغيير الحساب البنكي': 'Reject the bank account change', 'سبب الرفض (يصل لمقدم الخدمة)': 'Reason (sent to the provider)',
  'IBAN (اختياري)': 'IBAN (optional)',
  'يغيّر هذا الطلب الحساب البنكي الذي تُحوَّل إليه مستحقات القاعة. تأكد من صاحب القاعة قبل الاعتماد.': 'This request changes the bank account the venue is paid into. Check with the venue owner before approving.',
  'أرصدة مقدمي الخدمات': 'Service provider balances', 'آخر التحويلات': 'Recent payouts',
  'القاعة والمالك': 'Venue & owner', 'المستحق': 'Earned', 'المحوَّل': 'Transferred', 'المتبقي': 'Remaining',
  'الصافي': 'Net', 'الجهة': 'Recipient', 'المبلغ': 'Amount', 'المرجع': 'Reference',
  'لا توجد أرصدة.': 'No balances.', 'لا توجد تحويلات.': 'No payouts.', 'نوع جديد': 'New type',
  'النوع': 'Type', 'ظاهر': 'Visible', 'مخفي': 'Hidden', 'إخفاء': 'Hide', 'إظهار': 'Show',
  'تعديل الاسم': 'Rename', 'حذف': 'Delete', 'السوق': 'Market', 'العملة': 'Currency', 'الضريبة': 'Tax',
  'مفعّل': 'Enabled', 'تعديل الضريبة': 'Edit tax', 'لا يوجد مقدمو خدمات.': 'No service providers.',
  'غير محددة (خدماته لا تظهر للعملاء)': 'Not set (services are hidden from customers)',
  'بوابة جديدة': 'New gateway', 'بوابات الدفع': 'Payment gateways', 'الطريقة': 'Method',
  'لا توجد بوابات.': 'No payment gateways.', 'آخر عمليات الدفع': 'Recent payment attempts',
  'لا توجد عمليات.': 'No payment attempts.', 'المستند': 'Document', 'آخر تحديث': 'Last updated',
  'لم يُنشر بعد': 'Not published', 'تحرير': 'Edit', 'المنفّذ': 'Performed by', 'الوقت': 'Time',
  'النظام': 'System', 'الضيوف': 'Guests', 'الباقة': 'Package', 'التأمين': 'Deposit', 'التأمين (نقدًا لصاحب القاعة)': 'Deposit (cash to the venue owner)',
  'حالة الدفع': 'Payment status', 'مدفوع': 'Paid', 'مُسترد': 'Refunded', 'غير مدفوع': 'Unpaid',
  'طريقة الدفع': 'Payment method', 'سبب الرفض': 'Rejection reason', 'سبب الإلغاء': 'Cancellation reason',
  'مبلغ الاعتراض': 'Disputed amount', 'سبب الاعتراض': 'Dispute reason',
  'مبلغ الإرجاع': 'Refund amount', 'تقييم العميل': 'Customer rating', 'قبول الطلب': 'Approve booking', 'مرتبط بتغيير الموعد': 'Drives date changes',
  'طلب تغيير الموعد': 'Date change request', 'الموعد السابق': 'Previous date', 'رفض تغيير الموعد': 'Decline date change',
  'الموافقة على الموعد الجديد': 'Approve the new date', 'تغير موعد الحجز.': 'The booking date changed.',
  'رفض الطلب': 'Reject booking', 'قبول الإيصال': 'Accept receipt', 'رفض الإيصال': 'Reject receipt',
  'تسجيل الإرجاع التجريبي': 'Record test refund',
  'استرداد الحجز': 'Refund booking',
  'اسم القاعة': 'Venue name', 'اسم النوع': 'Type name',
  'اسم البنك': 'Bank name', 'اسم صاحب الحساب': 'Account holder name', 'المحافظة': 'Governorate',
  'الولاية / المدينة': 'Region / city', 'المنطقة / الحي': 'Area / neighborhood', 'نوع القاعة': 'Venue type',
  'السعة (ضيف)': 'Capacity (guests)', 'الباقات (سطر لكل باقة: الاسم | السعر | المحتويات مفصولة بفاصلة)': 'Packages (one per line: name | price | comma-separated inclusions)',
  'الباقة الأساسية': 'Basic package', 'استخدام القاعة': 'Venue use',
  'مبلغ التأمين (0 لبدون تأمين)': 'Deposit amount (0 for none)', 'سياسة الإلغاء': 'Cancellation policy',
  'غير قابل للاسترداد': 'Non-refundable', 'استرداد قبل مهلة محددة': 'Refund before a specified deadline',
  'أيام مهلة الإلغاء': 'Cancellation notice days', 'وقت الدخول': 'Check-in time', 'وقت الخروج': 'Check-out time',
  'المزايا (افصل بفاصلة)': 'Features (comma-separated)', 'خط العرض': 'Latitude', 'خط الطول': 'Longitude',
  'عنوان العرض': 'Offer title', 'انتهاء العرض': 'Offer expiry', 'تفاصيل العرض': 'Offer details',
  'نسبة العمولة %': 'Commission rate %', 'تعديل القاعة': 'Edit venue', 'صورة الغلاف': 'Cover image',
  'صور إضافية (حتى 8)': 'Additional images (up to 8)', 'مرفقات PDF (حتى 5)': 'PDF attachments (up to 5)',
  'الصور الحالية': 'Current images', 'صورة الغلاف الحالية': 'Current cover image',
  'حذف الصورة': 'Delete image', 'هل تريد حذف هذه الصورة؟ يُحفظ الحذف فورًا.': 'Delete this image? The deletion takes effect immediately.',
  'تم حذف الصورة.': 'Image deleted.',
  'تعديلات بانتظار المراجعة': 'Changes awaiting review', 'مسودة غير مرسلة': 'Unsubmitted draft',
  'مراجعة التعديلات': 'Review changes', 'إلغاء المسودة': 'Discard draft',
  'إلغاء الرفع المتعثر': 'Cancel stalled uploads', 'إلغاء الرفع': 'Cancel uploads',
  'إلغاء مسودة القاعة': 'Discard venue draft', 'رفض تعديلات القاعة': 'Reject venue changes',
  'البيانات الحالية باقية للزوار حتى اعتماد هذا الطلب. تحقق من التفاصيل والملفات قبل الموافقة.': 'Current information remains visible to visitors until approval. Check details and files before approving.',
  'الحقل': 'Field', 'الحالي': 'Current', 'المطلوب': 'Proposed', 'الموقع الحالي': 'Current location',
  'الموقع المطلوب': 'Proposed location', 'لا يوجد موقع.': 'No location.',
  'الصور والمرفقات الحالية': 'Current images and attachments', 'الصور والمرفقات المطلوبة': 'Proposed images and attachments',
  'لا توجد صور.': 'No images.', 'المرفقات:': 'Attachments:', 'لا توجد مرفقات.': 'No attachments.',
  'لا توجد تغييرات في البيانات النصية.': 'There are no text changes.',
  'رفض التعديلات': 'Reject changes', 'اعتماد التعديلات': 'Approve changes',
  'تم اعتماد التعديلات.': 'Changes approved.',
  'تعديلات قاعات للمراجعة': 'Venue changes to review', 'لا توجد تعديلات قاعات بانتظار المراجعة.': 'No venue changes awaiting review.',
  'الترخيص البلدي (يظهر للمالك والمدير فقط)': 'Municipal license (visible to the owner and admin only)',
  'لا يوجد ترخيص مرفوع لهذه القاعة.': 'No license has been uploaded for this venue.',
  'نقل إلى صور القاعة': 'Move to venue photos',
  'ستظهر هذه الصورة للعملاء ضمن صور القاعة. هل تريد نقلها؟': 'Customers will see this picture among the venue photos. Move it?',
  'نُقلت الصورة إلى صور القاعة.': 'The picture was moved to the venue photos.',
  'ملف الترخيص البلدي (PDF أو صورة)': 'Municipal license file (PDF or image)',
  'فتح الموقع على الخريطة': 'Open location on map',
  'موقع القاعة المحفوظ': 'Saved venue location',
  'لم يُحدد موقع لهذه القاعة.': 'No location has been set for this venue.',
  'سطر الباقة غير صالح:': 'Invalid package line:', 'أضف من باقة واحدة إلى خمس باقات.': 'Add between one and five packages.',
  'تعديل الإعلان': 'Edit ad', 'القاعة': 'Venue', 'الوصف': 'Description', 'يبدأ في': 'Starts on',
  'ينتهي في': 'Ends on', 'اكتب كل بند بعنوان في سطر يبدأ بـ # يليه نص البند.': 'Enter each section with a heading on a line starting with #, followed by its text.',
  'النص': 'Text', 'أضف بندًا واحدًا على الأقل بعنوان يبدأ بـ #.': 'Add at least one section with a heading starting with #.',
  'رفض الطلب (5 أحرف على الأقل)': 'Rejection reason (at least 5 characters)', 'سبب رفض الإيصال': 'Receipt rejection reason',
  'سبب الاسترداد': 'Refund reason',
  'مرجع التسجيل': 'Transaction reference',
  'كلمة المرور الجديدة (12 حرفًا على الأقل)': 'New password (at least 12 characters)',
  'حذف هذا الإعلان؟': 'Delete this ad?', 'تحويل لمالك': 'Payout to owner', 'المبلغ (المتبقي': 'Amount (remaining',
  'تاريخ التحويل': 'Transfer date', 'مرجع التحويل': 'Payout reference', 'تحويل لمقدم الخدمة': 'Payout to service provider',
  'المرجع التجريبي': 'Test reference', 'نسبة الضريبة %': 'Tax rate %', 'النسبة %': 'Rate %',
  'بوابة دفع جديدة': 'New payment gateway', 'حذف هذه البوابة؟': 'Delete this gateway?',
  'حذف النوع': 'Delete type', 'الكل': 'All',
  'لكل مناسبة، مكان يليق بها': 'A place for every occasion',
  'شعار أنس': 'Ons logo', 'تفعيل': 'Enable',
  'إضافة قاعة': 'Add venue', 'إيصال للمراجعة': 'Receipt for review',
  'موقوف': 'Inactive', 'إدارة المنصة': 'Platform admin',
  'بانتظار الدفع': 'Awaiting payment', 'بانتظار الموافقة': 'Awaiting approval',
  'منشورة': 'Published', 'موقوفة': 'Inactive', 'قيد المراجعة': 'Under review',
  'بانتظار المالك': 'Awaiting owner', 'متنازع عليه': 'Disputed', 'مستحق': 'Due',
  'مكتمل': 'Completed', 'فشل': 'Failed', 'قيد الانتظار': 'Pending', 'معلّق': 'Paused',
  'لا توجد إجراءات متاحة.': 'No actions available.', 'لا توجد قاعات منشورة للإعلان.': 'No published venues available for ads.',
  'إيصال التحويل:': 'Transfer receipt:',
  'إغلاق القائمة': 'Close menu', 'فتح القائمة': 'Open menu',
  'إيصال التحويل': 'Transfer receipt',
  'معلّقة': 'Pending', 'قيد التنفيذ': 'In progress',
  'awaiting_owner': 'Awaiting owner', 'disputed': 'Disputed', 'pending_review': 'Pending review',
  'paid': 'Paid', 'refunded': 'Refunded', 'unpaid': 'Unpaid', 'active': 'Active',
  'inactive': 'Inactive', 'paused': 'Paused', 'failed': 'Failed', 'succeeded': 'Succeeded',
  'قاعة مميزة': 'Featured venue',
};
const state = {
  user: null, data: null, thawani: null, summary: null, reports: {}, chartMonths: 6, report: null, period: { mode: 'month', day: '', month: '', from: '', to: '' }, listPages: {}, page: 'overview', filters: {},
  language: (() => { try { return localStorage.getItem(LANGUAGE_KEY) === 'en' ? 'en' : 'ar'; } catch { return 'ar'; } })(),
};

function translateText(value) {
  if (state.language !== 'en') return value;
  const text = String(value);
  if (!text.trim()) return text;
  if (text !== text.trim()) {
    const leading = text.match(/^\s*/)[0];
    const trailing = text.match(/\s*$/)[0];
    return `${leading}${translateText(text.trim())}${trailing}`;
  }
  if (ENGLISH[text]) return ENGLISH[text];
  if (text.endsWith(' *') && ENGLISH[text.slice(0, -2)]) return `${ENGLISH[text.slice(0, -2)]} *`;
  const counted = text.match(/^(.*) \((.+)\)$/);
  if (counted && ENGLISH[counted[1]]) return `${ENGLISH[counted[1]]} (${counted[2]})`;
  const patterns = [
    [/^الكل \((.+)\)$/, 'All ($1)'],
    [/^(\d+) مهمة$/, '$1 tasks'],
    [/^الحجز (.+)$/, 'Booking $1'],
    [/^إعادة تعيين كلمة مرور (.+)$/, 'Reset password for $1'],
    [/^تحويل لمالك (.+)$/, 'Payout to owner $1'],
    [/^تحويل لمقدم الخدمة (.+)$/, 'Payout to service provider $1'],
    [/^ضريبة (.+)$/, 'Tax for $1'],
    [/^عمولة (.+)$/, 'Commission for $1'],
    [/^المبلغ \(المتاح (.+?)\)( \*)?$/, 'Amount (available $1)$2'],
    [/^المبلغ المعاد للعميل \(الحد الأعلى (.+?)\)( \*)?$/, 'Amount returned to the customer (maximum $1)$2'],
    [/^قاعات بانتظار المراجعة \((.+)\)$/, 'Venues awaiting review ($1)'],
    [/^إيصالات تحويل للمراجعة \((.+)\)$/, 'Transfer receipts to review ($1)'],
    [/^طلبات حجز بانتظار الموافقة \((.+)\)$/, 'Bookings awaiting approval ($1)'],
    [/^حذف النوع «(.+)»؟$/, 'Delete type “$1”?'],
    [/^سطر الباقة غير صالح: (.+)$/, 'Invalid package line: $1'],
    [/^وصل إلى (\d+) جوال$/, 'Reached $1 phones'],
    [/^آخر إشعار (.+)$/, 'Last notification $1'],
    [/^نسخة (.+)$/, 'Version $1'],
  ];
  for (const [pattern, replacement] of patterns) {
    if (pattern.test(text)) return text.replace(pattern, replacement);
  }
  return text;
}

function localizedError(value) {
  const translated = translateText(value);
  return state.language === 'en' && translated === value && /[\u0600-\u06FF]/.test(String(value))
    ? 'The request could not be completed. Please try again.'
    : translated;
}

function translateTree(root) {
  if (state.language !== 'en') return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (!walker.currentNode.parentElement.closest('textarea, [contenteditable="true"]')) {
      walker.currentNode.nodeValue = translateText(walker.currentNode.nodeValue);
    }
  }
  for (const element of root.querySelectorAll('[aria-label], [alt], [title], [placeholder]')) {
    for (const attr of ['aria-label', 'alt', 'title', 'placeholder']) {
      if (element.hasAttribute(attr)) element.setAttribute(attr, translateText(element.getAttribute(attr)));
    }
  }
}

function languagePicker() {
  return `<label class="language-control"><span>${state.language === 'en' ? 'Language' : 'اللغة'}</span><select data-language-select aria-label="${state.language === 'en' ? 'Language' : 'اللغة'}"><option value="ar" ${state.language === 'ar' ? 'selected' : ''}>العربية</option><option value="en" ${state.language === 'en' ? 'selected' : ''}>English</option></select></label>`;
}

function setLanguage(language) {
  state.language = language === 'en' ? 'en' : 'ar';
  try { localStorage.setItem(LANGUAGE_KEY, state.language); } catch { /* Storage may be unavailable. */ }
  document.documentElement.lang = state.language;
  document.documentElement.dir = state.language === 'en' ? 'ltr' : 'rtl';
  document.title = state.language === 'en' ? 'Ons Admin Panel' : 'لوحة إدارة أنس';
  render();
}

const PAGE_GROUPS = [
  ['التشغيل', [['overview', 'نظرة عامة'], ['bookings', 'الحجوزات'], ['venues', 'القاعات'], ['providers', 'مقدمو الخدمات'], ['support', 'الدعم والرسائل'], ['chatFlags', 'مراقبة المحادثات'], ['ads', 'الإعلانات']]],
  ['المالية', [['payouts', 'التحويلات المالية'], ['promos', 'أكواد الخصم ودعوة صديق'], ['packages', 'الباقات والاشتراكات'], ['payments', 'بوابات وعمليات الدفع'], ['commissions', 'عمولات مقدمي الخدمات'], ['markets', 'الأسواق والضرائب']]],
  ['الحسابات', [['users', 'الحسابات والصلاحيات'], ['audit', 'سجل النشاط']]],
  ['المحتوى', [['home', 'أقسام الصفحة الرئيسية'], ['faqs', 'الأسئلة الشائعة'], ['help', 'مركز المساعدة'], ['contact', 'اتصل بنا'], ['about', 'من نحن'], ['legal', 'المستندات القانونية'], ['policies', 'بنود سياسات القاعات'], ['blog', 'المدونة']]],
  ['الإعدادات', [['types', 'أنواع القاعات'], ['facilities', 'مرافق القاعات'], ['reviewCriteria', 'بنود التقييم'], ['whatsapp', 'واتساب والقوالب'], ['push', 'إشعارات الهاتف'], ['settings', 'إعدادات النظام']]],
];
const PAGES = PAGE_GROUPS.flatMap(([, pages]) => pages);
// The open page lives in the address (#whatsapp), so a reload or a shared link opens the same page.
const pageFromHash = () => {
  const key = decodeURIComponent(location.hash.slice(1));
  return PAGES.some(([page]) => page === key) ? key : 'overview';
};

const ICONS = {
  overview: '<path d="M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z"/>',
  venues: '<path d="M3 21h18M5 21V10l7-6 7 6v11M10 21v-6h4v6"/>',
  chatFlags: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12zM12 8v4M12 15h.01"/>',
  promos: '<path d="M20 12l-8 8-9-9V3h8zM7.5 7.5h.01"/>',
  bookings: '<path d="M4 6h16v15H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4"/>',
  providers: '<path d="M3 8h18v12H3zM9 8V5h6v3M3 13h18"/>',
  support: '<path d="M4 5h16v12H9l-5 4z"/>',
  ads: '<path d="M4 10v4h4l8 5V5L8 10zM20 9v6"/>',
  payouts: '<path d="M4 8h15l-4-4M20 16H5l4 4"/>',
  packages: '<path d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8"/>',
  push: '<path d="M6 9a6 6 0 0 1 12 0c0 6 3 7 3 7H3s3-1 3-7M10 20a2 2 0 0 0 4 0"/>',
  whatsapp: '<path d="M4 20l1.5-4.5A8 8 0 1 1 8.5 18.5zM9 9c0 3 3 6 6 6l1-1.5-2-1-1 1c-1-.5-2-1.5-2.5-2.5l1-1-1-2z"/>',
  payments: '<path d="M3 6h18v13H3zM3 10h18M7 15h4"/>',
  commissions: '<path d="M19 5L5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
  markets: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c4 4 4 14 0 18M12 3c-4 4-4 14 0 18"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-8 13-8 13 0M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 1 3.5 2.5 3.5 5.5"/>',
  audit: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  types: '<path d="M4 6h2M4 12h2M4 18h2M10 6h10M10 12h10M10 18h10"/>',
  facilities: '<path d="M4 20V9l8-5 8 5v11M9 20v-5h6v5"/><path d="m9 11 2 2 4-4"/>',
  reviewCriteria: '<path d="m12 3 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.3 6.8 19.1l1-5.8-4.3-4.1 5.9-.8z"/>',
  legal: '<path d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7"/>',
  policies: '<path d="M5 4h14v16H5zM8 9l1.5 1.5L12 8M8 15l1.5 1.5L12 14M14 9h3M14 15h3"/>',
  home: '<path d="M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6"/>',
  faqs: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.5"/>',
  blog: '<path d="M5 4h11l3 3v13H5zM8 9h8M8 13h8M8 17h5"/>',
  help: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M5.6 5.6l3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6"/>',
  contact: '<path d="M4 6h16v12H4z"/><path d="M4 7l8 6 8-6"/>',
  about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
};
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

const BOOKING_STATUS = {
  pending: ['بانتظار الموافقة', 'warn'],
  awaiting_payment: ['بانتظار الدفع', 'info'],
  confirmed: ['مؤكد', 'ok'],
  rejected: ['مرفوض', 'bad'],
  cancelled: ['ملغي', 'mute'],
};
const VENUE_STATUS = { active: ['منشورة', 'ok'], review: ['قيد المراجعة', 'warn'], inactive: ['موقوفة', 'bad'] };
const PAYMENT_METHODS = { bank_card: 'بطاقة بنكية', digital_wallet: 'محفظة رقمية', apple_pay: 'Apple Pay', samsung_pay: 'Samsung Pay', bank_transfer: 'تحويل بنكي' };
const ROLES = { customer: 'عميل', owner: 'صاحب قاعة', provider: 'مقدم خدمات', admin: 'مدير' };
const PLACEMENTS = { search_top: 'أعلى نتائج البحث', search_inline: 'ضمن نتائج البحث', offers: 'قسم العروض' };
/** Provider ads have one place: the top of the customers' event services page. */
const SERVICE_PLACEMENTS = { services_top: 'أعلى صفحة خدمات المناسبات' };
const PACKAGE_AUDIENCES = { owner: 'أصحاب القاعات', provider: 'مقدمو الخدمات' };
const placementLabel = (placement) => PLACEMENTS[placement] || SERVICE_PLACEMENTS[placement] || placement;
const orderTarget = (o) => o.venue_name || o.service_name || '';
/** The Thawani payment behind a booking, if its money can really be returned. */
const thawaniPayment = (bookingId) => (state.data?.thawaniPayments || []).find((item) => item.booking_id === bookingId && item.status === 'paid');

const GATEWAYS = { thawani: 'ثواني', ompay: 'OMPAY', custom: 'مخصص' };
// ---------- venue policy items ----------
// The admin writes the items; owners answer yes or no (and days for "yes" when the item asks for them).
// The cancellation item (system_key "cancellation") is stored as the venue's refund policy, not in policy_answers.
const POLICY_KINDS = { yes_no: 'نعم / لا', yes_no_days: 'نعم / لا مع عدد الأيام' };

function policyAnswerOf(item, venue) {
  if (item.system_key === 'cancellation') {
    return venue.cancellation_policy === 'deadline' ? { allowed: true, days: venue.cancellation_days } : { allowed: false, days: null };
  }
  return venue.policy_answers?.[item.id] || null;
}

function policyAnswerText(item, answer) {
  if (!answer) return 'لم يُحدد';
  if (!answer.allowed) return 'لا';
  return item.kind === 'yes_no_days' && answer.days ? `نعم · قبل ${answer.days} يوم` : 'نعم';
}

/** One "label: answer" line per item, for venue and application details. */
function policyAnswerLines(venue) {
  return (state.data.venuePolicyItems || []).map((item) => `${item.label_ar}: ${policyAnswerText(item, policyAnswerOf(item, venue))}`).join('\n');
}

/** Yes/no selects with a days input that shows only for "yes". Cancellation is left to the venue's own fields. */
function policyFields(venue) {
  const items = (state.data.venuePolicyItems || []).filter((item) => item.active && item.system_key !== 'cancellation');
  if (!items.length) return '';
  return `<section><h3>بنود سياسات القاعة</h3>${items.map((item) => {
    const answer = venue?.policy_answers?.[item.id];
    const value = answer ? (answer.allowed ? 'yes' : 'no') : '';
    return `<div class="row">${field({ name: `policy_${item.id}`, label: item.label_ar, value, options: [['', 'لم يُحدد'], ['yes', 'نعم'], ['no', 'لا']] })}
      ${item.kind === 'yes_no_days' ? `<span data-policy-days="${h(item.id)}" ${value === 'yes' ? '' : 'hidden'}>${field({ name: `policy_days_${item.id}`, label: 'المدة بالأيام', type: 'number', min: 1, max: 365, value: answer?.days ?? '' })}</span>` : ''}</div>`;
  }).join('')}</section>`;
}

function bindPolicyFields(form) {
  form.querySelectorAll('select[name^="policy_"]').forEach((select) => {
    const days = form.querySelector(`[data-policy-days="${CSS.escape(select.name.slice(7))}"]`);
    if (days) select.addEventListener('change', () => { days.hidden = select.value !== 'yes'; });
  });
}

function readPolicyFields(form) {
  const answers = {};
  for (const item of (state.data.venuePolicyItems || []).filter((x) => x.active && x.system_key !== 'cancellation')) {
    const value = form.get(`policy_${item.id}`);
    if (!value) continue;
    answers[item.id] = { allowed: value === 'yes', ...(value === 'yes' && item.kind === 'yes_no_days' ? { days: Number(form.get(`policy_days_${item.id}`)) } : {}) };
  }
  return answers;
}

function policies() {
  const items = state.data.venuePolicyItems || [];
  return `${head('بنود سياسات القاعات', btn('إضافة بند', 'add-policy-item'))}${panel('', `<p style="color:var(--muted)">تظهر هذه البنود لصاحب القاعة عند التسجيل وعند تعديل قاعته، ويجيب عن كل بند بنعم أو لا، ثم تظهر إجاباته للعملاء في صفحة القاعة. بند إلغاء الحجز مرتبط باسترداد المبلغ، فلا يمكن حذفه أو إيقافه، ويمكن تعديل نصه.</p>${table(['الترتيب', 'البند', 'English', 'النوع', 'الحالة', ''], items.map((item) =>
    `<tr><td>${h(item.position)}</td><td>${h(item.label_ar)}${item.system_key ? ` ${pill(item.system_key === 'reschedule' ? 'مرتبط بتغيير الموعد' : 'مرتبط بالاسترداد', 'info')}` : ''}</td><td dir="ltr">${h(item.label_en || '—')}</td><td>${h(POLICY_KINDS[item.kind] || item.kind)}</td>
      <td>${item.active ? pill('ظاهر', 'ok') : pill('مخفي', 'warn')}</td>
      <td class="actions">${btn('تعديل', 'edit-policy-item', { id: item.id })}${item.system_key ? '' : `${btn(item.active ? 'إخفاء' : 'إظهار', 'toggle-policy-item', { id: item.id, active: item.active ? '0' : '1' })}${btn('حذف', 'delete-policy-item', { id: item.id }, 'danger')}`}</td></tr>`), 'لا توجد بنود.')}`)}`;
}

function policyItemDialog(id) {
  const item = id ? (state.data.venuePolicyItems || []).find((x) => x.id === id) : null;
  openDialog({
    title: item ? 'تعديل البند' : 'إضافة بند',
    body: `${field({ name: 'label_ar', label: 'نص البند بالعربية', value: item?.label_ar, required: true, placeholder: 'مثال: السماح بدخول الأطفال' })}
      ${field({ name: 'label_en', label: 'نص البند بالإنجليزية', value: item?.label_en, placeholder: 'Children allowed' })}
      <div class="row">${item?.system_key ? '' : field({ name: 'kind', label: 'نوع الإجابة', value: item?.kind || 'yes_no', options: Object.entries(POLICY_KINDS) })}
      ${field({ name: 'position', label: 'الترتيب', type: 'number', min: 0, max: 1000, value: item?.position ?? '' })}</div>`,
    onOpen: (form) => form.querySelector('input[name="label_en"]')?.setAttribute('dir', 'ltr'),
    onSubmit: async (form) => {
      const body = { label_ar: String(form.get('label_ar')).trim(), label_en: String(form.get('label_en')).trim() };
      if (form.get('kind')) body.kind = form.get('kind');
      if (String(form.get('position')).trim() !== '') body.position = Number(form.get('position'));
      await api(item ? `/api/admin/venue-policy-items/${item.id}` : '/api/admin/venue-policy-items', { method: item ? 'PATCH' : 'POST', body });
      toast('تم حفظ البند.');
    },
  });
}

/** Who an item is shown to, and where a legal document's link appears. */
const SHOWN_TO_LABELS = { visitor: 'الزوار', customer: 'العملاء', owner: 'أصحاب القاعات', provider: 'مقدمو الخدمات' };
const PLACEMENT_LABELS = { signup: 'صفحة إنشاء الحساب', settings: 'الإعدادات والحساب', footer: 'أسفل الصفحات العامة', booking: 'نموذج الحجز' };
const HELP_TOPIC_LABELS = { start: 'البدء والحساب', booking: 'الحجز والدفع', cancel: 'الإلغاء والاسترداد', venues: 'إدارة القاعات', services: 'الخدمات ومقدموها', security: 'الخصوصية والأمان' };
const labelsOf = (keys, labels) => (keys || []).map((key) => translateText(labels[key] || key)).join(state.language === 'en' ? ', ' : '، ') || '—';
/** A row of checkboxes; the form returns the ticked values with form.getAll(name). */
const checkGroup = (name, legend, labels, picked = []) => `<fieldset class="check-group"><legend>${h(legend)}</legend>${Object.entries(labels).map(([value, label]) =>
  `<label class="check"><input type="checkbox" name="${h(name)}" value="${h(value)}" ${picked.includes(value) ? 'checked' : ''} /> <span>${h(label)}</span></label>`).join('')}</fieldset>`;
const sortedLegal = () => Object.entries(state.data.legalDocuments || {}).sort(([, a], [, b]) => (a.position ?? 0) - (b.position ?? 0));

const $ = (selector) => document.querySelector(selector);
const h = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

function money(value, currency) {
  const n = Number(value || 0);
  return `${Number.isInteger(n) ? n : n.toFixed(2)} ${currency || ''}`.trim();
}

function currencyOf(venue) {
  return (state.data.markets.find((m) => m.code === venue?.market_code) || state.data.markets[0] || {}).currency_code || '';
}

class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function csrfToken() {
  const match = document.cookie.match(/(?:^|; )riwaq_admin_csrf=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : '';
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'X-Ons-Panel': 'admin' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken();
  const response = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = {};
  try {
    data = await response.json();
  } catch {
    // Non-JSON error bodies fall through to the generic message below.
  }
  if (!response.ok) {
    if (response.status === 401 && state.user && !path.startsWith('/api/admin/')) {
      state.user = null;
      render();
      toast('انتهت الجلسة. سجّل الدخول مجددًا.', true);
    }
    throw new ApiError(data.error || 'تعذر إكمال الطلب. أعد المحاولة.', response.status, data.code);
  }
  return data;
}

function toast(message, error = false) {
  const el = $('#toast');
  el.textContent = error ? localizedError(message) : translateText(message);
  el.className = `toast${error ? ' error' : ''}`;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 4500);
}

/** A redraw would throw away anything the administrator is typing or choosing. */
function pageIsBusy() {
  return document.hidden || $('#dialog').open || state.page === 'settings'
    || Boolean(document.activeElement?.matches('input, select, textarea, [contenteditable]'));
}

/** Shows payments, objections and new requests without reloading the page. */
async function refreshIfChanged() {
  const before = state.data;
  if (refreshIfChanged.running || !state.user || !before || pageIsBusy()) return;
  refreshIfChanged.running = true;
  try {
    const { version } = await api('/api/changes');
    if (version === before.version || state.data !== before || pageIsBusy()) return;
    const scroll = window.scrollY;
    await refresh(() => state.data === before && !pageIsBusy());
    window.scrollTo(0, scroll);
  } catch (error) {
    // The next check tries again; a lost connection must not interrupt the administrator.
    console.warn('Automatic refresh failed.', error);
  } finally {
    refreshIfChanged.running = false;
  }
}

async function refresh(stillWanted = () => true) {
  const [data, reports, thawani, ompay] = await Promise.all([
    api('/api/bootstrap'), api('/api/reports'),
    state.page === 'payments' ? api('/api/admin/thawani/credentials') : Promise.resolve(null),
    state.page === 'payments' ? api('/api/admin/ompay/credentials') : Promise.resolve(null),
    state.page === 'overview' ? loadReport() : null,
  ]);
  if (!stillWanted()) return;
  state.data = data;
  state.thawani = thawani;
  state.ompay = ompay;
  if (Array.isArray(data.providerCategoryTypes)) {
    PROVIDER_CATEGORY_LABELS = Object.fromEntries(data.providerCategoryTypes
      .filter((category) => category.active)
      .map((category) => [category.key, category.name]));
  }
  state.user = data.user;
  state.summary = reports.summary;
  state.reports = reports;
  render();
}

/** Runs a write, shows the outcome and reloads the data. Returns true on success. */
async function act(task, success) {
  try {
    await task();
    await refresh();
    if (success) toast(success);
    return true;
  } catch (error) {
    toast(error.message, true);
    return false;
  }
}

// ---------- shared building blocks ----------

const pill = (label, tone = '') => `<span class="pill ${tone}">${h(label)}</span>`;
const statusPill = (map, key) => { const [label, tone] = map[key] || [key, '']; return pill(label, tone); };
const empty = (text) => `<div class="empty">${h(text)}</div>`;

function table(heads, rows, emptyText = 'لا توجد عناصر.') {
  if (!rows.length) return empty(emptyText);
  return `<div class="table-wrap"><table><thead><tr>${heads.map((x) => `<th>${h(x)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

const PAGE_SIZE = 20;

/** Cuts a filtered list to the current page and returns it with its pager. */
/** Rows per page the administrator may pick under a list; the choice is remembered on this browser. */
const PAGE_SIZE_CHOICES = [10, 20, 50, 100, 200];
const pageSizeOf = (name) => {
  let saved = 0;
  try { saved = Number(globalThis.localStorage?.getItem(`ons.admin.pageSize.${name}`)); } catch {}
  return PAGE_SIZE_CHOICES.includes(saved) ? saved : PAGE_SIZE;
};

function paginate(name, items, { sizes = false } = {}) {
  const size = sizes ? pageSizeOf(name) : PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(state.listPages[name] || 1, pages);
  const start = (page - 1) * size;
  const step = (label, target, disabled) => `<button class="btn small" type="button" data-action="list-page" data-list="${name}" data-target="${target}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  const picker = sizes ? `<label class="page-size"><span>عدد الحسابات في الصفحة</span><select data-page-size="${name}">${PAGE_SIZE_CHOICES.map((choice) => `<option value="${choice}" ${choice === size ? 'selected' : ''}>${choice}</option>`).join('')}</select></label>` : '';
  const count = items.length ? `<span dir="ltr">${start + 1}–${Math.min(start + size, items.length)} / ${items.length}</span>` : '';
  return {
    items: items.slice(start, start + size),
    pager: pages === 1 && !sizes ? '' : `<nav class="pager" aria-label="تنقل الصفحات">${pages > 1 ? step('السابق', page - 1, page === 1) : ''}${count}${pages > 1 ? step('التالي', page + 1, page === pages) : ''}${picker}</nav>`,
  };
}

const searchBox = (name, label, placeholder) =>
  `<label class="field list-search"><span>${h(label)}</span><input type="search" data-list-search="${name}" value="${h(state.filters[name] || '')}" placeholder="${h(placeholder)}" /></label>`;

function matchesSearch(name, values) {
  const q = String(state.filters[name] || '').trim().toLowerCase();
  return !q || values.some((value) => String(value ?? '').toLowerCase().includes(q));
}

const btn = (label, action, data = {}, cls = '') =>
  `<button class="btn small ${cls}" type="button" data-action="${h(action)}" ${Object.entries(data).map(([k, v]) => `data-${k}="${h(v)}"`).join(' ')}>${h(label)}</button>`;

const chips = (options, active, action) =>
  `<div class="chips">${options.map(([key, label]) => `<button type="button" class="chip ${active === key ? 'active' : ''}" data-action="${action}" data-key="${h(key)}">${h(label)}</button>`).join('')}</div>`;

function field({ name, label, type = 'text', value = '', required = false, options, step, placeholder = '', rows, min, max }) {
  const attrs = `name="${h(name)}" ${required ? 'required' : ''} ${placeholder ? `placeholder="${h(placeholder)}"` : ''}`;
  let control;
  if (options) {
    control = `<select ${attrs}>${options.map(([v, l]) => `<option value="${h(v)}" ${String(v) === String(value) ? 'selected' : ''}>${h(l)}</option>`).join('')}</select>`;
  } else if (type === 'textarea') {
    control = `<textarea ${attrs} rows="${rows || 4}">${h(value)}</textarea>`;
  } else {
    control = `<input type="${type}" ${attrs} value="${h(value)}" ${step ? `step="${step}"` : ''} ${min !== undefined ? `min="${min}"` : ''} ${max !== undefined ? `max="${max}"` : ''} />`;
  }
  return `<label class="field"><span>${h(label)}${required ? ' *' : ''}</span>${control}</label>`;
}

function openDialog({ title, body, submit = 'حفظ', onSubmit, onOpen, successMessage, preventCloseWhileSubmitting = false }) {
  const dialog = $('#dialog');
  if (dialog.open) dialog.close();
  dialog.innerHTML = `<form novalidate><header>${h(title)}</header><div class="body"><p class="form-error" hidden></p>${body}</div>
    <footer>${onSubmit ? `<button class="btn primary" type="submit">${h(submit)}</button>` : ''}<button class="btn" type="button" data-close>إغلاق</button></footer></form>`;
  translateTree(dialog);
  const form = dialog.querySelector('form');
  const error = form.querySelector('.form-error');
  const closeButton = form.querySelector('[data-close]');
  closeButton.addEventListener('click', () => dialog.close());
  if (preventCloseWhileSubmitting) {
    const preventCancel = (event) => {
      if (form.querySelector('[type="submit"]')?.disabled) event.preventDefault();
    };
    dialog.addEventListener('cancel', preventCancel);
    dialog.addEventListener('close', () => dialog.removeEventListener('cancel', preventCancel), { once: true });
  }
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!onSubmit) return;
    const missing = [...form.querySelectorAll('[required]')].find((el) => !String(el.value).trim());
    if (missing) {
      error.textContent = 'أكمل الحقول المطلوبة.';
      error.hidden = false;
      missing.focus();
      return;
    }
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    if (preventCloseWhileSubmitting) closeButton.disabled = true;
    error.hidden = true;
    try {
      await onSubmit(new FormData(form), form);
      dialog.close();
      if (successMessage) toast(successMessage);
      await refresh();
    } catch (cause) {
      error.textContent = localizedError(cause.message);
      error.hidden = false;
    } finally {
      submitButton.disabled = false;
      closeButton.disabled = false;
    }
  });
  dialog.showModal();
  onOpen?.(form);
}

const askReason = (title, label, path, extra = {}) => openDialog({
  title,
  body: field({ name: 'reason', label, type: 'textarea', required: true, rows: 3 }),
  submit: 'تأكيد',
  onSubmit: async (form) => { await api(path, { method: 'POST', body: { ...extra, reason: String(form.get('reason')).trim() } }); toast('تم تنفيذ الإجراء.'); },
});

const readFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error('تعذر قراءة الملف.'));
  reader.readAsDataURL(file);
});

// ---------- views ----------

function loginView() {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  return `<div class="login-wrap"><form class="login-card" id="login-form">${languagePicker()}
    <img class="login-logo" src="/ons-logo.jpg" alt="شعار أنس" />
    <span class="eyebrow">إدارة المنصة</span><h1>لوحة إدارة أنس</h1><p>تسجيل دخول المدير. هذه اللوحة مستقلة عن موقع العملاء.</p>
    <p class="form-error" id="login-error" hidden></p>
    ${field({ name: 'email', label: 'البريد الإلكتروني', type: 'email', required: true })}
    ${field({ name: 'password', label: 'كلمة المرور', type: 'password', required: true })}
    <label class="field" id="login-factor" hidden><span>رمز المصادقة أو الاسترداد *</span><input name="two_factor_code" autocomplete="one-time-code" maxlength="24" /></label>
    <button class="btn primary" type="submit" style="width:100%">تسجيل الدخول</button>
    ${local ? '<button class="btn" type="button" data-action="demo-login" style="width:100%;margin-top:8px">دخول تجريبي (محليًا)</button>' : ''}
  </form></div>`;
}

function layoutView() {
  const openSupport = state.data.counts?.open_support || 0;
  const activePage = PAGES.find(([key]) => key === state.page)?.[1] || 'نظرة عامة';
  const todayLabel = new Intl.DateTimeFormat(state.language === 'en' ? 'en-GB' : 'ar-OM', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const nav = PAGE_GROUPS.map(([caption, pages]) => `<div class="nav-caption">${h(caption)}</div>${pages.map(([key, label]) =>
    `<button type="button" class="${state.page === key ? 'active' : ''}" ${state.page === key ? 'aria-current="page"' : ''} data-action="nav" data-page="${key}">${icon(key)}<span>${h(label)}</span>${key === 'support' && openSupport ? `<span class="badge">${openSupport}</span>` : ''}</button>`).join('')}`).join('');
  return `<div class="layout"><aside class="sidebar">
    <div class="brand"><img src="/ons-logo.jpg" alt="" /><span><strong>أنس</strong><small>لكل مناسبة، مكان يليق بها</small></span></div>
    <nav class="nav" aria-label="مساحة الإدارة">${nav}</nav>
    <div class="sidebar-foot"><span class="avatar">${h(state.user.name.slice(0, 1))}</span><span class="user-details"><strong>${h(state.user.name)}</strong><small>${h(state.user.email)}</small></span>
      <button class="btn small logout" type="button" data-action="logout">تسجيل الخروج</button></div></aside>
    <button class="sidebar-backdrop" type="button" data-action="close-menu" aria-label="إغلاق القائمة" hidden></button>
    <main class="main"><header class="topbar"><button class="mobile-menu" type="button" data-action="toggle-menu" aria-label="فتح القائمة">☰</button><div class="breadcrumb"><span>أنس</span><span class="crumb-separator">/</span><strong>${h(activePage)}</strong></div>${languagePicker()}<span class="today-label">${h(todayLabel)}</span></header>
      <div class="page-content">${pageView()}</div></main></div>`;
}

function pageView() {
  const views = { overview, venues, chatFlags, promos, bookings, users, support, ads, payouts, packages, whatsapp, push, home, faqs, help, contact, about, blog, types, facilities, reviewCriteria, policies, markets, commissions, payments, legal, settings, providers, audit };
  return views[state.page]();
}

const head = (title, actions = '') => `<div class="page-head"><h1>${h(title)}</h1>${actions}</div>`;
const panel = (title, body) => `<section class="panel">${title ? `<h2>${h(title)}</h2>` : ''}${body}</section>`;

const note = (label, value) => `<small class="stat-note"><span>${h(label)}</span> <b>${h(value)}</b></small>`;
const statCard = (label, value, extra = '') => `<article class="stat"><span>${h(label)}</span><strong>${h(value)}</strong>${extra}</article>`;

/** Compares this month so far with the same days of last month; no percentage without a base. */
function comparison(value, previous, previousLabel) {
  const change = previous > 0 ? Math.round(((value - previous) / previous) * 100) : null;
  const badge = change === null ? '' : `<em class="trend ${change > 0 ? 'up' : change < 0 ? 'down' : ''}" dir="ltr">${change > 0 ? '▲' : change < 0 ? '▼' : '='} ${Math.abs(change)}%</em>`;
  return `<small class="stat-note">${badge}<span>الفترة نفسها من الشهر الماضي</span> <b>${h(previousLabel)}</b></small>`;
}

const compactNumber = (value) => (value >= 10000 ? `${+(value / 1000).toFixed(1)}K` : String(+Number(value).toFixed(2)));

/** Round axis ticks from zero that cover the highest value. */
function axisTicks(highest) {
  if (!(highest > 0)) return [0, 1];
  const rough = highest / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].find((factor) => factor * power >= rough) * power);
  return Array.from({ length: Math.ceil(highest / step) + 1 }, (_, index) => index * step);
}

function monthLabel(key, style) {
  return new Intl.DateTimeFormat(state.language === 'en' ? 'en-GB' : 'ar-OM-u-nu-latn', style === 'long' ? { month: 'long', year: 'numeric', timeZone: 'UTC' } : { month: 'short', timeZone: 'UTC' })
    .format(new Date(`${key}-01T00:00:00Z`));
}

function columnChart(title, measure, rows, format) {
  const ticks = axisTicks(Math.max(...rows.map((row) => row.value)));
  const top = ticks.at(-1);
  const peak = rows.reduce((best, row) => (row.value > best.value ? row : best), rows[0]);
  const labelled = (row) => row.value > 0 && (row === peak || row === rows.at(-1));
  return `<section class="panel chart-panel"><h2>${h(title)}</h2>
    <div class="columns ${rows.length > 6 ? 'dense' : ''}">
      <div class="axis" aria-hidden="true">${ticks.map((tick) => `<span style="bottom:${(tick / top) * 100}%"><i>${compactNumber(tick)}</i></span>`).join('')}</div>
      <div class="plot">${rows.map((row) => `<div class="column" tabindex="0" role="img" aria-label="${h(`${monthLabel(row.month, 'long')}: ${format(row.value)}`)}">
        <span class="bar" style="height:${(row.value / top) * 100}%">${labelled(row) ? `<b dir="ltr">${compactNumber(row.value)}</b>` : ''}</span>
        <span class="column-label">${h(monthLabel(row.month))}</span><span class="tip"><b>${h(format(row.value))}</b><span>${h(monthLabel(row.month, 'long'))}</span></span></div>`).join('')}</div>
    </div>
    <details class="chart-data"><summary>عرض الأرقام في جدول</summary>${table(['الشهر', measure], rows.map((row) => `<tr><td>${h(monthLabel(row.month, 'long'))}</td><td>${h(format(row.value))}</td></tr>`))}</details></section>`;
}

function barList(title, rows, emptyText) {
  const top = Math.max(1, ...rows.map((row) => row.value));
  return `<section class="panel chart-panel"><h2>${h(title)}</h2>${rows.some((row) => row.value > 0) ? `<div class="bar-chart">${rows.map((row) =>
    `<div class="bar-row"><span>${h(row.label)}</span><span class="bar-track">${row.value ? `<i class="${row.tone}" style="width:${(row.value / top) * 100}%"></i>` : ''}</span><strong>${h(row.value)}</strong></div>`).join('')}</div>` : empty(emptyText)}</section>`;
}

function chartsSection(reports, currency) {
  const months = state.chartMonths;
  const rows = reports.monthly.slice(-months);
  const period = reports.periods?.[months] || { statuses: {}, top_venues: [] };
  return `<div class="charts-head"><h2>أداء المنصة</h2>${chips([['3', 'آخر 3 أشهر'], ['6', 'آخر 6 أشهر'], ['12', 'آخر 12 شهرًا']], String(months), 'chart-months')}</div>
    <div class="charts-grid">
      ${columnChart('حجوزات القاعات حسب الشهر', 'الحجوزات', rows.map((row) => ({ month: row.month, value: row.bookings })), (value) => String(value))}
      ${columnChart('المدفوعات حسب شهر الحجز', 'المدفوعات', rows.map((row) => ({ month: row.month, value: row.paid })), (value) => money(value, currency))}
      ${barList('أكثر القاعات حجزًا', period.top_venues.map((venue) => ({ label: venue.name, value: venue.bookings, tone: 'brand' })), 'لا توجد حجوزات في هذه الفترة.')}
      ${barList('حالة الحجوزات', Object.entries(BOOKING_STATUS).map(([key, [label, tone]]) => ({ label, value: period.statuses[key] || 0, tone })), 'لا توجد حجوزات في هذه الفترة.')}
    </div>`;
}

const REPORT_TYPES = {
  venue_booking: 'حجوزات القاعات', service_booking: 'حجوزات الخدمات', payment: 'المدفوعات', refund: 'المبالغ المعادة',
  payout: 'التحويلات للملاك والمقدمين', dispute: 'اعتراضات العملاء', account: 'حسابات جديدة', support: 'طلبات الدعم', simulated_payment: 'مدفوعات تجريبية',
};
const REPORT_CARDS = Object.keys(REPORT_TYPES).filter((type) => type !== 'simulated_payment');
const REPORT_MODES = [['day', 'يومي'], ['month', 'شهري'], ['range', 'مدة محددة']];
const BREAKDOWN_TYPES = ['venue_booking', 'service_booking', 'payment', 'refund', 'payout', 'account'];
const omanToday = () => new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10);

/** The chosen day, month or period as two Oman days. */
function periodRange() {
  const { period } = state;
  const now = omanToday();
  period.day ||= now;
  period.month ||= now.slice(0, 7);
  period.to ||= now;
  period.from ||= new Date(Date.parse(now) - 29 * 86400000).toISOString().slice(0, 10);
  if (period.mode === 'day') return [period.day, period.day];
  if (period.mode === 'range') return [period.from, period.to];
  const [year, month] = period.month.split('-').map(Number);
  return [`${period.month}-01`, new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)];
}

async function loadReport() {
  const [from, to] = periodRange();
  state.report = await api(`/api/reports/period?from=${from}&to=${to}`);
}

/** Isolated so that dates keep their order inside Arabic text. */
const isolated = (text) => `\u2066${text}\u2069`;
const periodLabel = () => (state.report.from === state.report.to ? isolated(state.report.from) : `من ${isolated(state.report.from)} إلى ${isolated(state.report.to)}`);
const amountsText = (entry) => Object.entries(entry?.amounts || {}).filter(([, amount]) => amount)
  .map(([currency, amount]) => money(amount, currency)).join(' · ');
const breakdownValue = (row, type) => (['payment', 'refund', 'payout'].includes(type) ? amountsText(row[type]) || 0 : row[type]?.count || 0);

/** What a row says about itself: the booking's state, how it was paid, or the account's role. */
function operationStatus(row) {
  if (['venue_booking', 'service_booking'].includes(row.type)) return BOOKING_STATUS[row.status]?.[0] || row.status;
  if (['payment', 'simulated_payment', 'refund'].includes(row.type)) return row.status === 'thawani' ? 'ثواني' : row.status === 'ompay' ? 'OMPAY' : PAYMENT_METHODS[row.status] || row.status;
  if (row.type === 'account') return ROLES[row.status] || row.status;
  return { open: 'مفتوح', resolved: 'أُغلق' }[row.status] || '';
}

/** The same tables for Excel and PDF. */
function reportSheets() {
  const { totals, breakdown, operations, activity, grouping } = state.report;
  return [
    { sheet: 'الملخص', rows: Object.entries(REPORT_TYPES).filter(([type]) => REPORT_CARDS.includes(type) || totals[type])
      .map(([type, label]) => ({ 'البند': label, 'العدد': totals[type]?.count || 0, 'المبلغ': amountsText(totals[type]) })) },
    { sheet: grouping === 'month' ? 'حسب الشهر' : 'حسب اليوم', rows: breakdown.map((row) => ({
      'التاريخ': row.key, ...Object.fromEntries(BREAKDOWN_TYPES.map((type) => [REPORT_TYPES[type], breakdownValue(row, type)])),
    })) },
    { sheet: 'العمليات', rows: operations.map((row) => ({
      'التاريخ': row.day, 'الوقت': row.time, 'النوع': REPORT_TYPES[row.type], 'المرجع': row.reference, 'التفاصيل': row.subject,
      'الطرف': row.party, 'المبلغ': row.amount ?? '', 'العملة': row.currency, 'الحالة': operationStatus(row),
    })) },
    { sheet: 'سجل النشاط', rows: activity.map((row) => ({ 'التاريخ': row.day, 'الوقت': row.time, 'الإجراء': row.action, 'المنفّذ': row.actor || 'النظام' })) },
  ];
}

function periodReport() {
  const { report, period } = state;
  if (!report) return '';
  const input = (name, label, type) => `<label class="field"><span>${label}</span><input type="${type}" data-period="${name}" value="${h(period[name])}" max="${type === 'month' ? omanToday().slice(0, 7) : omanToday()}" /></label>`;
  const inputs = {
    day: () => input('day', 'اليوم', 'date'), month: () => input('month', 'الشهر', 'month'), range: () => input('from', 'من', 'date') + input('to', 'إلى', 'date'),
  }[period.mode]();
  const card = (type) => statCard(REPORT_TYPES[type], report.totals[type]?.count || 0, amountsText(report.totals[type]) ? note('المبلغ', amountsText(report.totals[type])) : '');
  const filter = report.totals[state.filters.report] ? state.filters.report : '';
  const list = paginate('report', report.operations.filter((row) => !filter || row.type === filter));
  // Quiet days are left out here; the exported files list every day.
  const groups = [...report.breakdown].reverse().filter((row) => Object.keys(row).length > 1);
  const breakdown = period.mode === 'day' ? '' : `<h3>${report.grouping === 'month' ? 'حسب الشهر' : 'حسب اليوم'}</h3>
    ${table(['التاريخ', ...BREAKDOWN_TYPES.map((type) => REPORT_TYPES[type])], groups.map((row) =>
      `<tr><td><bdi dir="ltr">${h(row.key)}</bdi></td>${BREAKDOWN_TYPES.map((type) => `<td>${h(breakdownValue(row, type))}</td>`).join('')}</tr>`), 'لا توجد عمليات في هذه المدة.')}`;
  return `<section class="panel period-report"><div class="period-head"><div><h2>التقرير</h2><p class="list-note">${report.from === report.to ? `<bdi dir="ltr">${h(report.from)}</bdi>` : `<span>من</span> <bdi dir="ltr">${h(report.from)}</bdi> <span>إلى</span> <bdi dir="ltr">${h(report.to)}</bdi>`}</p></div>
      <div class="account-export-actions">${btn('تصدير Excel', 'report-excel', {})}${btn('تصدير PDF', 'report-pdf', {})}</div></div>
    ${chips(REPORT_MODES, period.mode, 'report-mode')}
    <div class="period-form">${inputs}<button class="btn primary" type="button" data-action="report-show">عرض</button></div>
    <div class="grid">${REPORT_CARDS.map(card).join('')}</div>
    ${report.totals.simulated_payment ? `<p class="list-note"><span>مدفوعات تجريبية قديمة لا تدخل في المجموع</span>: ${report.totals.simulated_payment.count}</p>` : ''}
    ${breakdown}
    <h3>العمليات</h3>
    ${chips([['', `الكل (${report.operations.length})`], ...Object.entries(REPORT_TYPES).filter(([type]) => report.totals[type])], filter, 'report-type')}
    ${table(['التاريخ', 'النوع', 'التفاصيل', 'الطرف', 'المبلغ', 'الحالة'], list.items.map((row) =>
      `<tr><td><bdi dir="ltr">${h(row.day)}</bdi><small>${h(row.time)}</small></td><td>${h(REPORT_TYPES[row.type])}</td><td>${h(row.subject)}<small><bdi>${h(row.reference)}</bdi></small></td><td>${h(row.party)}</td>
       <td>${row.amount === null ? '—' : money(row.amount, row.currency)}</td><td>${h(operationStatus(row))}</td></tr>`), 'لا توجد عمليات في هذه المدة.')}${list.pager}</section>`;
}

function overview() {
  const d = state.data;
  const s = state.summary || {};
  const currency = (d.markets.find((m) => m.code === 'OM') || d.markets[0] || {}).currency_code || '';
  const ownerApplications = (d.ownerApplications || []).filter((item) => item.status === 'pending').length;
  const providerApplications = (d.providerApplications || []).filter((item) => item.status === 'pending').length;
  const actionCenter = [
    ['طلبات الملاك', ownerApplications, 'users', 'nav', 'users', 'rose'],
    ['طلبات مقدمي الخدمات', providerApplications, 'providers', 'nav', 'providers', 'purple'],
    ['قاعات للمراجعة', d.venues.filter((item) => item.status === 'review').length, 'venues', 'nav', 'venues', 'gold'],
    ['تعديلات قاعات للمراجعة', d.venues.filter((item) => item.pending_edit).length, 'venues', 'nav', 'venues', 'gold'],
    ['خدمات للمراجعة', waitingServices().length, 'providers', 'nav', 'providers', 'purple'],
    ['حجوزات مطلوبة', d.bookings.filter((item) => item.status === 'pending').length, 'bookings', 'nav', 'bookings', 'blue'],
    ['إيصالات الدفع', d.bookings.filter((item) => item.payment_review_status === 'pending_review').length
      + (d.serviceBookings || []).filter((item) => item.payment_review_status === 'pending_review' && item.status === 'awaiting_payment').length, 'payments', 'nav', 'payments', 'green'],
  ].filter(([, count]) => count > 0);
  const actionCenterMarkup = actionCenter.length
    ? `<section class="panel action-center"><div class="action-center-head"><div><span class="eyebrow">مطلوب قرارك</span><h2>مركز الإجراءات اليوم</h2></div><span class="action-count">${actionCenter.reduce((sum, [, count]) => sum + count, 0)} مهمة</span></div><div class="action-card-grid">${actionCenter.map(([label, count, iconName, action, page, tone]) => `
      <button type="button" class="action-card ${tone}" data-action="${action}" data-page="${page}">
        <span class="action-card-badge" aria-label="${count} طلب">${count}</span>
        <span class="action-card-icon">${icon(iconName)}</span>
        <span class="action-card-copy"><strong>${h(label)}</strong><small>بانتظار المراجعة</small></span>
      </button>`).join('')}</div></section>`
    : '<section class="panel action-center clear"><div class="action-center-head"><div><span class="eyebrow">كل شيء على المسار</span><h2>لا توجد مهام عاجلة</h2></div><span class="action-count ok">مكتمل</span></div></section>';
  const reviewing = d.venues.filter((v) => v.status === 'review');
  const pendingVenueEdits = d.venues.filter((v) => v.pending_edit);
  const pendingBookings = d.bookings.filter((b) => b.status === 'pending');
  const receipts = [
    ...d.bookings.filter((b) => b.payment_review_status === 'pending_review').map((b) => ({ id: b.id, name: b.venue, customer: b.customer, action: 'booking' })),
    ...(d.serviceBookings || []).filter((b) => b.payment_review_status === 'pending_review' && b.status === 'awaiting_payment')
      .map((b) => ({ id: b.id, name: b.service_name, customer: b.customer_name, action: 'service-receipt' })),
  ];
  const reports = state.reports || {};
  const monthly = reports.monthly || [];
  const currentMonth = monthly.at(-1) || { bookings: 0, paid: 0 };
  const previous = reports.previous || { bookings: 0, paid: 0 };
  const mainCurrency = reports.currency || currency;
  const paid = reports.paid || [];
  const mainPaid = paid.find((item) => item.currency === mainCurrency)?.amount || 0;
  const otherPaid = paid.filter((item) => item.currency !== mainCurrency).map((item) => money(item.amount, item.currency)).join(' · ');
  const venueCount = (status) => d.venues.filter((v) => v.status === status).length;
  return `${head('نظرة عامة')}${actionCenterMarkup}<div class="grid">
    ${statCard('حجوزات القاعات هذا الشهر', currentMonth.bookings, comparison(currentMonth.bookings, previous.bookings, previous.bookings))}
    ${statCard('المدفوعات هذا الشهر', money(currentMonth.paid, mainCurrency), comparison(currentMonth.paid, previous.paid, money(previous.paid, mainCurrency)))}
    ${statCard('إجمالي حجوزات القاعات', s.bookings || 0, note('حجوزات مؤكدة', s.confirmed || 0))}
    ${statCard('إجمالي المدفوعات', money(mainPaid, mainCurrency), otherPaid ? note('بعملات أخرى', otherPaid) : '')}
    ${statCard('بانتظار الدفع', s.awaiting_payment || 0, note('بانتظار الموافقة', s.pending || 0))}
    ${statCard('القاعات المنشورة', venueCount('active'), `${note('قيد المراجعة', venueCount('review'))}${note('موقوفة', venueCount('inactive'))}`)}
    ${statCard('المستخدمون', d.counts?.users || 0)}
    ${statCard('طلبات الدعم المفتوحة', d.counts?.open_support || 0)}</div>
    ${periodReport()}
    ${monthly.length ? chartsSection(reports, mainCurrency) : ''}
    ${reviewing.length ? panel(`قاعات بانتظار المراجعة (${reviewing.length})`, table(['القاعة', 'المدينة', 'الإجراء'], reviewing.map((v) =>
      `<tr><td>${h(v.name)}</td><td>${h(v.city)}</td><td class="actions">${btn('اعتماد', 'publish-venue', { id: v.id }, 'primary')}${btn('تعديل', 'edit-venue', { id: v.id })}</td></tr>`))) : ''}
    ${pendingVenueEdits.length ? panel('تعديلات قاعات للمراجعة', table(['القاعة', 'المدينة', 'الإجراء'], pendingVenueEdits.map((v) =>
      `<tr><td>${h(v.name)}</td><td>${h(v.city)}</td><td>${btn('مراجعة التعديلات', 'review-venue-edit', { id: v.id }, 'primary')}</td></tr>`))) : ''}
    ${receipts.length ? panel(`إيصالات تحويل للمراجعة (${receipts.length})`, table(['الحجز', 'القاعة', 'العميل', ''], receipts.map((b) =>
      `<tr><td>${h(b.id)}</td><td>${h(b.name)}</td><td>${h(b.customer)}</td><td>${btn('فتح', b.action, { id: b.id })}</td></tr>`))) : ''}
    ${pendingBookings.length ? panel(`طلبات حجز بانتظار الموافقة (${pendingBookings.length})`, table(['الحجز', 'القاعة', 'التاريخ', ''], pendingBookings.slice(0, 8).map((b) =>
      `<tr><td>${h(b.id)}</td><td>${h(b.venue)}</td><td>${h(b.date)}</td><td>${btn('فتح', 'booking', { id: b.id })}</td></tr>`))) : ''}`;
}

function venues() {
  const d = state.data;
  const ownerOf = (v) => d.users.find((u) => u.id === v.owner_id);
  const all = filteredVenues();
  const list = paginate('venues', all);
  const perGovernorate = all.reduce((counts, v) => counts.set(v.governorate || '', (counts.get(v.governorate || '') || 0) + 1), new Map());
  const rows = list.items.flatMap((v, index) => {
    const owner = ownerOf(v);
    // A heading row wherever the governorate changes, also at the top of each page.
    const heading = index === 0 || list.items[index - 1].governorate !== v.governorate
      ? [`<tr class="group-row"><th colspan="7">${h(v.governorate || 'بدون محافظة')} <small>(${perGovernorate.get(v.governorate || '')})</small></th></tr>`] : [];
    return [...heading, `<tr><td><strong>${h(v.name)}</strong><small>${h(v.city)}${v.area ? ` · ${h(v.area)}` : ''} · ${h(v.type)}</small></td>
      <td>${h(owner ? owner.name : 'إدارة المنصة')}</td><td>${v.capacity}</td><td>${money(v.price, currencyOf(v))}</td>
      <td>${h(v.commission_rate)}%${v.is_featured ? ' · مميزة' : ''}${v.verified ? ' · موثقة ✓' : ''}</td><td>${statusPill(VENUE_STATUS, v.status)}${v.pending_edit ? '<small>تعديلات بانتظار المراجعة</small>' : v.edit_in_progress ? '<small>مسودة غير مرسلة</small>' : ''}</td>
      <td class="actions">${btn('تعديل', 'edit-venue', { id: v.id })}${v.status === 'active' ? btn(v.verified ? 'إلغاء التوثيق' : 'توثيق ✓', 'venue-verified', { id: v.id, verified: v.verified ? '0' : '1' }, v.verified ? '' : 'primary') : ''}${ompayButton('venue', v.id, v.name)}${v.status === 'review' ? btn('اعتماد', 'publish-venue', { id: v.id }, 'primary') : ''}
      ${v.pending_edit ? btn('مراجعة التعديلات', 'review-venue-edit', { id: v.id }, 'primary') : ''}
      ${v.edit_in_progress ? btn('إلغاء المسودة', 'cancel-venue-edit', { id: v.id, revision: v.edit_in_progress.revision }, 'danger') : ''}
      ${v.upload_in_progress ? btn('إلغاء الرفع المتعثر', 'cancel-venue-upload', { id: v.id }, 'danger') : ''}
      ${v.status === 'active' ? btn('إيقاف', 'set-venue-status', { id: v.id, status: 'inactive' }) : ''}${v.status === 'inactive' ? btn('تفعيل', 'set-venue-status', { id: v.id, status: 'active' }) : ''}</td></tr>`];
  });
  const filter = state.filters.venues || '';
  return `${head('القاعات', '<div class="account-export-actions"><button class="btn" type="button" data-action="export-venues-excel">تصدير Excel</button><button class="btn" type="button" data-action="export-venues-pdf">تصدير PDF</button><button class="btn primary" type="button" data-action="new-venue">إضافة قاعة</button></div>')}
    ${chips([['', `الكل (${d.venues.length})`], ...Object.entries(VENUE_STATUS).map(([k, [label]]) => [k, `${label} (${d.venues.filter((v) => v.status === k).length})`])], filter, 'filter-venues')}
    ${searchBox('venueSearch', 'البحث في القاعات', 'اسم القاعة أو المدينة أو المالك')}
    ${(d.pendingVideos || []).length ? panel(`فيديوهات قاعات بانتظار المراجعة (${d.pendingVideos.length})`, table(['القاعة', 'الفيديو', 'الحجم', ''], d.pendingVideos.map((item) =>
      `<tr><td>${h(item.venue)}</td><td><video src="${h(item.path)}" controls preload="metadata" style="width:200px;max-height:130px;border-radius:6px;background:#000"></video><small>${h(item.name)}</small></td>
       <td>${h((item.size / 1048576).toFixed(1))} م.ب</td><td class="actions">${btn('اعتماد', 'approve-venue-video', { id: item.id }, 'primary')}${btn('رفض', 'reject-venue-video', { id: item.id }, 'danger')}</td></tr>`))) : ''}
    ${panel('', table(['القاعة', 'المالك', 'السعة', 'السعر', 'العمولة', 'الحالة', ''], rows, 'لا توجد نتائج مطابقة.') + list.pager)}`;
}

/** The venues the admin is looking at: the chosen status and the search, across every page. */
function filteredVenues() {
  const d = state.data;
  const filter = state.filters.venues || '';
  const ownerOf = (v) => d.users.find((u) => u.id === v.owner_id);
  return d.venues.filter((v) => (!filter || v.status === filter) && matchesSearch('venueSearch', [v.name, v.city, v.area, v.governorate, v.type, ownerOf(v)?.name]))
    .sort(byPlace);
}

/**
 * Venues in the order of the markets' own lists: governorate, then wilaya as the markets list them
 * (Muscat first, as in the forms), then area and name. Places not in a list follow, alphabetically.
 */
function byPlace(a, b) {
  const order = new Map();
  for (const market of state.data.markets || []) {
    for (const [governorate, wilayas] of Object.entries(market.governorates || {})) {
      if (!order.has(governorate)) order.set(governorate, { rank: order.size, wilayas: Array.isArray(wilayas) ? wilayas : [] });
    }
  }
  const rank = (list, value) => { const at = list.indexOf(value); return at < 0 ? Infinity : at; };
  const place = (v) => order.get(v.governorate) || { rank: Infinity, wilayas: [] };
  const text = (x, y) => String(x || '').localeCompare(String(y || ''), 'ar');
  const [pa, pb] = [place(a), place(b)];
  return (pa.rank - pb.rank) || (pa.rank === Infinity && text(a.governorate, b.governorate))
    || (rank(pa.wilayas, a.city) - rank(pb.wilayas, b.city)) || text(a.city, b.city)
    || text(a.area, b.area) || text(a.name, b.name);
}

function venueExportRows() {
  const d = state.data;
  return filteredVenues().map((v) => {
    const owner = d.users.find((u) => u.id === v.owner_id);
    const bookings = d.bookings.filter((b) => b.venue_id === v.id);
    return {
      'المحافظة': v.governorate || '',
      'الولاية': v.city || '',
      'المنطقة': v.area || '',
      'القاعة': v.name || '',
      'النوع': v.type || '',
      'المالك': owner ? owner.name : 'إدارة المنصة',
      'بريد المالك': owner?.email || '',
      'هاتف المالك': owner?.phone || '',
      'السعة': Number(v.capacity) || 0,
      'السعر': Number(v.price) || 0,
      'العملة': currencyOf(v),
      'التأمين': Number(v.deposit) || 0,
      'العمولة %': Number(v.commission_rate) || 0,
      'مميزة': v.is_featured ? 'نعم' : 'لا',
      'التقييم': v.rating ? Number(v.rating) : '',
      'عدد الحجوزات': bookings.length,
      'الحالة': (VENUE_STATUS[v.status] || [v.status])[0],
      'تاريخ الإضافة': String(v.created_at || '').slice(0, 10),
    };
  });
}

/** The providers the admin is looking at, and their services, for Excel and PDF. */
function providerExportSheets() {
  const d = state.data;
  const q = String(state.filters.providerSearch || '').trim().toLowerCase();
  const providersList = d.providerCommissions.filter((p) => !q || `${p.name} ${p.email || ''} ${p.phone || ''}`.toLowerCase().includes(q));
  const services = d.providerServices.filter((item) => !q || `${item.name} ${item.provider_name || ''} ${item.provider_email || ''}`.toLowerCase().includes(q));
  return [
    {
      sheet: 'مقدمو الخدمات',
      rows: providersList.map((p) => ({
        'المقدم': p.name || '',
        'البريد الإلكتروني': p.email || '',
        'الهاتف': p.phone || '',
        'التخصصات': d.providerCategories.filter((item) => item.user_id === p.id).map((item) => PROVIDER_CATEGORY_LABELS[item.category] || item.category).join('، '),
        'عدد الخدمات': Number(p.services_count) || 0,
        'الخدمات النشطة': Number(p.active_services_count) || 0,
        'العمولة %': p.rate === null || p.rate === undefined ? 'غير محددة' : Number(p.rate),
        'الحالة': p.active ? 'نشط' : 'غير نشط',
      })),
    },
    {
      sheet: 'الخدمات',
      rows: services.map((s) => ({
        'الخدمة': s.name || '',
        'المقدم': s.provider_name || '',
        'التصنيف': PROVIDER_CATEGORY_LABELS[s.category] || s.category || '',
        'السعر (ر.ع.)': Number(s.price) || 0,
        'من': s.start || '',
        'إلى': s.end || '',
        'الظهور للعملاء': hiddenServiceReason(s) ? `لا تظهر: ${hiddenServiceReason(s)}` : 'ظاهرة',
      })),
    },
  ];
}

const exportStamp = (count) => `تاريخ التصدير: ${new Date().toLocaleDateString('ar-OM')} · عدد السجلات: ${count}`;

const disputeNote = (b) => (b.dispute_status === 'open' ? '<small>اعتراض عميل ينتظر قرارك</small>' : '');

const serviceReceiptPending = (b) => b.payment_review_status === 'pending_review' && b.status === 'awaiting_payment';

/** A service paid by transfer to the platform's account: the admin checks the receipt against the price. */
function serviceReceiptDialog(id) {
  const b = (state.data.serviceBookings || []).find((item) => item.id === id);
  if (!b) return;
  const kv = [['الخدمة', b.service_name], ['المقدم', b.provider_name], ['العميل', b.customer_name], ['التاريخ', `${b.date} (${b.start} - ${b.end})`], ['المبلغ المطلوب', money(b.price, 'OMR')]];
  openDialog({
    title: `إيصال حجز الخدمة ${b.id}`,
    body: `<dl class="kv">${kv.map(([k, v]) => `<dt>${h(k)}</dt><dd>${h(v)}</dd>`).join('')}</dl>
      ${b.payment_receipt ? `<p>إيصال التحويل:</p><img class="receipt" src="${h(b.payment_receipt)}" alt="إيصال التحويل" />` : ''}
      <div class="actions" style="margin-top:12px">${serviceReceiptPending(b)
    ? btn('قبول الإيصال', 'sb-verify', { id }, 'primary') + btn('رفض الإيصال', 'sb-reject-payment', { id }) : '<span class="empty">لا توجد إجراءات متاحة.</span>'}</div>`,
  });
}

function serviceRefundAction(b) {
  if (thawaniPayment(b.id)?.refund_status === 'processing') return pill('الاسترداد قيد المعالجة', 'warn');
  const refundable = b.payment_status === 'paid' && (b.refund_status === 'due' || (b.status === 'confirmed' && !b.refund_status));
  return (b.dispute_status === 'open' ? btn('قرار الاعتراض', 'service-dispute', { id: b.id }, 'primary') : '')
    + (refundable ? btn('استرداد', 'service-refund', { id: b.id }, 'danger') : '');
}

function bookings() {
  const d = state.data;
  const filter = state.filters.bookings || '';
  const list = paginate('bookings', d.bookings.filter((b) => (!filter || b.status === filter)
    && matchesSearch('bookingSearch', [b.id, b.venue, b.customer, b.customer_email, b.date, codeOf(b.customer_id, 'customer')])));
  const serviceList = paginate('serviceBookings', d.serviceBookings.filter((b) =>
    matchesSearch('bookingSearch', [b.service_name, b.provider_name, b.customer_name, b.date, codeOf(b.customer_id, 'customer'), codeOf(b.provider_id, 'provider')])));
  const total = Number(state.summary?.bookings || 0);
  const rows = list.items.map((b) =>
    `<tr><td>${h(b.id)}</td><td>${h(b.venue)}<small>${h(b.customer)}${codeTag(b.customer_id, 'customer')}</small></td><td>${h(b.date)}</td><td>${money(b.total, b.currency)}</td>
     <td>${statusPill(BOOKING_STATUS, b.status)}${b.payment_review_status === 'pending_review' ? '<small>إيصال للمراجعة</small>' : ''}${disputeNote(b)}${b.refund_status === 'due' ? '<small>بانتظار إرجاع المبلغ</small>' : ''}</td><td>${btn('فتح', 'booking', { id: b.id })}</td></tr>`);
  const serviceRows = serviceList.items.map((b) =>
    `<tr><td>${h(b.service_name)}</td><td>${h(b.provider_name)}${codeTag(b.provider_id, 'provider')}<small>${h(b.customer_name)}${codeTag(b.customer_id, 'customer')}</small></td><td>${h(b.date)}</td><td>${money(b.price, 'OMR')}</td><td>${statusPill(BOOKING_STATUS, b.status)}${serviceReceiptPending(b) ? '<small>إيصال للمراجعة</small>' : ''}${b.refund_status === 'due' ? '<small>بانتظار إرجاع المبلغ</small>' : b.payment_status === 'refunded' ? '<small>مُسترد</small>' : ''}${disputeNote(b)}</td>
     <td class="actions">${serviceReceiptPending(b) ? btn('مراجعة الإيصال', 'service-receipt', { id: b.id }, 'primary') : ''}${serviceRefundAction(b)}</td></tr>`);
  return `${head('الحجوزات')}${chips([['', `الكل (${d.bookings.length})`], ...Object.entries(BOOKING_STATUS).map(([k, [label]]) => [k, `${label} (${d.bookings.filter((b) => b.status === k).length})`])], filter, 'filter-bookings')}
    ${searchBox('bookingSearch', 'البحث في الحجوزات', 'رقم الحجز أو القاعة أو العميل أو التاريخ')}
    ${total > d.bookings.length ? `<p class="list-note"><span>تعرض القائمة ويشمل البحث أحدث الحجوزات فقط:</span> <b dir="ltr">${d.bookings.length} / ${total}</b></p>` : ''}
    ${panel('', table(['الرقم', 'القاعة والعميل', 'التاريخ', 'الإجمالي', 'الحالة', ''], rows, 'لا توجد نتائج مطابقة.') + list.pager)}
    ${panel('حجوزات الخدمات', table(['الخدمة', 'المزوّد والعميل', 'التاريخ', 'السعر', 'الحالة', ''], serviceRows, 'لا توجد حجوزات خدمات.') + serviceList.pager)}`;
}

function users() {
  const d = state.data;
  const roleFilter = state.filters.accountRole || '';
  const statusFilter = state.filters.accountStatus || '';
  const accountList = paginate('accounts', filteredAccountRows(), { sizes: true });
  const ownerApplications = d.ownerApplications || [];
  const ownerApplicationRows = ownerApplications.map((application) =>
    `<tr><td><strong>${h(application.owner_full_name)}</strong><small>${h(application.account_email)}</small></td>
     <td>${h(application.venue_name_ar)}<small>${h(application.venue_name_en)}</small></td>
     <td>${h(application.governorate)} · ${h(application.city)}</td>
     <td>${h(application.status === 'pending' ? 'بانتظار الموافقة' : application.status === 'approved' ? 'مقبول' : 'مرفوض')}</td>
     <td class="actions">${btn('التفاصيل', 'owner-application-detail', { id: application.id })}
       ${application.status === 'pending' ? `${btn('موافقة', 'approve-owner-application', { id: application.id }, 'primary')}${btn('رفض', 'reject-owner-application', { id: application.id }, 'danger')}` : ''}</td></tr>`);
  const counts = {
    customer: d.users.filter((u) => u.role === 'customer').length,
    owner: d.users.filter((u) => holdsRole(u, 'owner')).length,
    provider: d.users.filter((u) => holdsRole(u, 'provider')).length,
    admin: d.users.filter((u) => u.role === 'admin').length,
  };
  const exportActions = `<div class="account-export-actions"><button class="btn" type="button" data-action="export-users-excel">تصدير Excel</button><button class="btn" type="button" data-action="export-users-pdf">تصدير PDF</button><button class="btn primary" type="button" data-action="new-user">إضافة حساب</button></div>`;
  return `${head('الحسابات والصلاحيات', exportActions)}
    ${panel(`طلبات أصحاب القاعات (${ownerApplications.length})`, table(['المالك والبريد', 'القاعة', 'الموقع', 'الحالة', 'الإجراء'], ownerApplicationRows, 'لا توجد طلبات تسجيل أصحاب قاعات.'))}
    <div class="grid account-summary">
      ${['customer','owner','provider','admin'].map((role) => `<div class="stat"><span>${h(ROLES[role])}</span><strong>${counts[role]}</strong></div>`).join('')}
    </div>
    <div class="panel account-toolbar">
      <label class="field"><span>البحث في الحسابات</span><input type="search" data-account-search value="${h(state.filters.accounts || '')}" placeholder="الاسم أو الرقم (مثل C-10001) أو البريد أو الهاتف أو الدور" /></label>
      <label class="field"><span>الدور</span><select data-account-role><option value="">كل الأدوار</option>${Object.entries(ROLES).map(([v,l]) => `<option value="${v}" ${roleFilter === v ? 'selected' : ''}>${h(l)}</option>`).join('')}</select></label>
      <label class="field"><span>الحالة</span><select data-account-status><option value="">جميع الحالات</option><option value="active" ${statusFilter === 'active' ? 'selected' : ''}>نشط</option><option value="inactive" ${statusFilter === 'inactive' ? 'selected' : ''}>غير نشط</option></select></label>
    </div>
    ${panel('', table(['الحساب', 'الدور والصلاحية', 'التحقق', 'الجلسات', 'الحالة', ''], accountList.items.map((u) =>
      `<tr><td><strong>${h(u.name)}</strong>${accountCodes(u).map((code) => ` <bdi class="account-code">${h(code)}</bdi>`).join('')}<small>${[contactEmail(u), u.phone].filter(Boolean).map((v) => `<bdi>${h(v)}</bdi>`).join(' · ')}</small><small>تسجيل: ${h(String(u.created_at).slice(0, 10))}</small></td>
       <td>${h(ROLES[u.role] || u.role)}<small>${u.role === 'admin' ? 'صلاحيات إدارة كاملة' : u.role === 'owner' ? 'إدارة القاعات والحجوزات' : u.role === 'provider' ? 'إدارة الخدمات والتحويلات' : 'البحث والحجز والتقييمات'}</small>${extraRoles(u).length ? `<small>أدوار إضافية: ${extraRoles(u).map((role) => h(ROLES[role])).join('، ')}</small>` : ''}</td>
       <td>${!contactEmail(u) ? pill('بلا بريد', '') : u.email_verified ? pill('البريد موثق', 'ok') : pill('البريد غير موثق', 'warn')} ${u.phone_verified ? pill('الهاتف موثق', 'ok') : u.phone ? pill('الهاتف غير موثق', 'warn') : ''}</td>
       <td>${h(u.session_count || 0)} جلسة</td>
       <td>${u.active ? pill('نشط', 'ok') : pill('غير نشط', 'bad')}</td>
       <td class="actions">${u.id === state.user.id ? '' : btn('تعديل', 'edit-user', { id: u.id })}${u.id === state.user.id ? '' : btn(u.active ? 'تعطيل' : 'تفعيل', 'toggle-user', { id: u.id, active: u.active ? '0' : '1' }, u.active ? 'danger' : 'primary')}
       ${u.id === state.user.id ? '' : btn('إعادة تعيين كلمة المرور', 'reset-password', { id: u.id, name: u.name })}
        ${u.id === state.user.id || u.role === 'admin' ? '' : btn('حذف', 'delete-user', { id: u.id, name: u.name }, 'danger')}
       ${u.id === state.user.id || !u.session_count ? '' : btn('إنهاء الجلسات', 'revoke-user-sessions', { id: u.id }, 'danger')}</td></tr>`), 'لا توجد حسابات مطابقة للفلاتر.') + accountList.pager)}`;
}

function venueMapUrl(latitude, longitude) {
  if (latitude === null || latitude === undefined || String(latitude).trim() === ''
    || longitude === null || longitude === undefined || String(longitude).trim() === '') return '';
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) return '';
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`;
}

function venueMapLink(latitude, longitude) {
  const url = venueMapUrl(latitude, longitude);
  return url ? `<a href="${h(url)}" target="_blank" rel="noopener noreferrer">فتح الموقع على الخريطة</a>` : '';
}

/** The application keeps {answers, cancellation}; show them like a venue's answers. */
function applicationPolicyLines(application) {
  let saved = {};
  try { saved = JSON.parse(application.policy_answers || '{}') || {}; } catch { saved = {}; }
  if (!saved.answers && !saved.cancellation) return '';
  const cancellation = saved.cancellation || {};
  return policyAnswerLines({ policy_answers: saved.answers || {}, cancellation_policy: cancellation.policy, cancellation_days: cancellation.days });
}

function ownerApplicationDetails(application) {
  const groups = [
    ['بيانات المالك', [
      ['نوع المالك', application.owner_type === 'company' ? 'شركة' : 'فرد'],
      ['الاسم الثلاثي', application.owner_full_name],
      ['هاتف المالك', application.phone],
      ['بريد الحساب', application.account_email],
      ['بريد العقار', application.property_email],
    ]],
    ['معلومات القاعة', [
      ['الاسم بالعربية', application.venue_name_ar],
      ['الاسم بالإنجليزية', application.venue_name_en],
      ['الوصف بالعربية', application.venue_description_ar],
      ['الوصف بالإنجليزية', application.venue_description_en],
      ['نوع العقار', application.property_type],
      ['رقم الترخيص', application.license_number],
      ['المساحة (م²)', application.venue_area],
      ['الغرف', application.rooms],
      ['دورات المياه', application.bathrooms],
      ['المرافق', application.amenities],
      ['سياسات القاعة', applicationPolicyLines(application)],
    ]],
    ['الموقع والتواصل', [
      ['الدولة', application.country],
      ['المحافظة', application.governorate],
      ['المدينة', application.city],
      ['القرية / المنطقة', application.village],
      ['هاتف التواصل الأول', application.contact_phone_1],
      ['هاتف التواصل الثاني', application.contact_phone_2],
    ]],
    ['بيانات البنك', [
      ['البنك', application.bank_name],
      ['رقم الحساب', application.bank_account_number],
      ['الاسم المستعار', application.bank_alias],
      ['IBAN', application.bank_iban],
      ['اسم صاحب الحساب بالإنجليزية', application.account_holder_english],
    ]],
  ];
  const fields = groups.map(([title, entries]) => `<section><h3>${h(title)}</h3><dl class="kv">${entries.map(([label, value]) =>
    `<dt>${h(label)}</dt><dd>${value === null || value === undefined || value === '' ? '—' : h(value)}</dd>`).join('')}</dl>${title === 'الموقع والتواصل' ? (venueMapLink(application.latitude, application.longitude) || '<p>لم يُحدد موقع لهذه القاعة.</p>') : ''}</section>`).join('');
  const applicationImages = (application.media || []).filter((item) => item.mime_type?.startsWith('image/'));
  const applicationPhotos = applicationImages.length
    ? `<section><h3>صور القاعة المرفقة بالطلب</h3><div class="owner-application-photos">${applicationImages.map((image) =>
      `<a href="${h(image.path)}" target="_blank" rel="noopener"><img src="${h(image.path)}" alt="${h(image.name)}" loading="lazy" /></a>`).join('')}</div></section>`
    : '';
  const linkedVenues = (state.data.venues || []).filter((venue) => venue.owner_id === application.user_id);
  const venueDetails = linkedVenues.length
    ? linkedVenues.map((venue) => {
      const latitude = venue.latitude === null || venue.latitude === undefined || venue.latitude === ''
        ? (application.latitude === null || application.latitude === undefined ? '' : String(application.latitude))
        : String(venue.latitude);
      const longitude = venue.longitude === null || venue.longitude === undefined || venue.longitude === ''
        ? (application.longitude === null || application.longitude === undefined ? '' : String(application.longitude))
        : String(venue.longitude);
      const venueEntries = [
        ['حالة القاعة', VENUE_STATUS[venue.status]?.[0] || venue.status],
        ['نوع القاعة', venue.type],
        ['المحافظة والمدينة', [venue.governorate, venue.city, venue.area].filter(Boolean).join(' · ')],
        ['خط العرض', venue.latitude],
        ['خط الطول', venue.longitude],
        ['السعة', venue.capacity],
        ['السعر الأساسي', money(venue.price, currencyOf(venue))],
        ['موعد الحجز', [venue.booking_start, venue.booking_end].filter(Boolean).join(' – ')],
        ['التأمين وسياسة الإلغاء', [venue.deposit ? money(venue.deposit, currencyOf(venue)) : '', venue.cancellation_policy, venue.cancellation_days ? `${venue.cancellation_days} يوم` : ''].filter(Boolean).join(' · ')],
        ['المرافق والتجهيزات', Array.isArray(venue.features) ? venue.features.join('، ') : venue.features],
        ['سياسات القاعة', venue.policies],
        ['بنود السياسات', policyAnswerLines(venue)],
        ['البنك', venue.bank_name],
        ['اسم صاحب الحساب', venue.bank_account_name],
        ['IBAN', venue.bank_iban],
        ['رقم الحساب', venue.bank_account_number],
      ];
      const venueMedia = venue.media || [];
      const images = [
        ...(venue.image ? [{ path: venue.image, label: `${venue.name} · صورة الغلاف` }] : []),
        ...venueMedia.filter((item) => item.kind === 'image').map((item) => ({ path: item.path, label: `${venue.name} · ${item.name}` })),
      ];
      const attachments = venueMedia.filter((item) => item.kind === 'attachment');
      return `<section><h3>بيانات القاعة: ${h(venue.name)}</h3><dl class="kv">${venueEntries.map(([label, value]) =>
        `<dt>${h(label)}</dt><dd>${value === null || value === undefined || value === '' ? '—' : h(value)}</dd>`).join('')}</dl>${venueMapLink(latitude, longitude) || ''}
        <h4>صور القاعة</h4>${images.length
          ? `<div class="owner-application-photos">${images.map((image) =>
            `<a href="${h(image.path)}" target="_blank" rel="noopener"><img src="${h(image.path)}" alt="${h(image.label)}" loading="lazy" /></a>`).join('')}</div>`
          : '<p>لا توجد صور مرفوعة.</p>'}
        <h4>الترخيص والمرفقات</h4>${attachments.length
          ? `<ul>${attachments.map((item) => `<li><a href="${h(item.path)}" target="_blank" rel="noopener">${h(item.name)}</a></li>`).join('')}</ul>`
          : '<p>لا توجد مرفقات مرفوعة.</p>'}</section>`;
    }).join('')
    : '<section><h3>ملف القاعة</h3><p>لم يُنشأ سجل قاعة مرتبط بهذا الحساب بعد؛ تفاصيل القاعة وملفاتها تظهر هنا بعد إرسالها.</p></section>';
  return `${fields}${applicationPhotos}${venueDetails}<p class="help-text">أُرسل طلب الحساب في ${h(String(application.created_at || '').replace('T', ' ').slice(0, 19))} · الحالة: ${h(application.status)}</p>`;
}

function ownerApplicationDialog(id) {
  const application = (state.data.ownerApplications || []).find((item) => item.id === id);
  if (!application) return;
  openDialog({ title: `طلب صاحب القاعة · ${application.venue_name_ar}`, body: ownerApplicationDetails(application) });
}

function support() {
  const d = state.data;
  return `${head('الدعم والرسائل')}${panel('', table(['المعرّف', 'العميل', 'الرسالة', 'الحالة', ''], d.supportTickets.map((t) =>
    `<tr><td>${h(t.id)}${t.booking_id ? `<small>الحجز ${h(t.booking_id)}</small>` : ''}</td><td>${h(t.customer)}${codeTag(t.customer_id)}</td><td style="white-space:normal">${h(t.message)}</td>
     <td>${t.status === 'open' ? pill('مفتوحة', 'warn') : pill('مُعالَجة', 'ok')}${t.reply ? pill('تم الرد', 'ok') : ''}</td>
     <td class="actions">${btn(t.reply ? 'تعديل الرد' : 'رد', 'reply-support', { id: t.id }, t.reply ? '' : 'primary')}${t.status === 'open' ? btn('تمت المعالجة', 'resolve-support', { id: t.id }) : ''}</td></tr>${t.reply
      ? `<tr class="support-reply-row"><td></td><td colspan="4"><div class="support-reply"><strong>ردّ الإدارة</strong>${t.replied_at ? `<small>${h(String(t.replied_at).slice(0, 16).replace('T', ' '))}</small>` : ''}<p>${h(t.reply)}</p></div></td></tr>` : ''}`), 'لا توجد رسائل.'))}`;
}

function supportReplyDialog(id) {
  const t = (state.data.supportTickets || []).find((item) => item.id === id);
  if (!t) return;
  openDialog({
    title: `الرد على ${t.customer}`,
    submit: 'إرسال الرد',
    body: `<div class="support-original"><small>${t.booking_id ? `الحجز ${h(t.booking_id)}` : 'تواصل عام'} · ${h(String(t.created_at).slice(0, 10))}</small><p>${h(t.message)}</p></div>
      ${field({ name: 'reply', label: 'ردّك', type: 'textarea', rows: 6, value: t.reply || '', required: true, placeholder: 'يصل الرد للعميل في إشعارات التطبيق وعلى بريده الإلكتروني.' })}
      <label class="check"><input type="checkbox" name="resolve" ${t.status === 'open' ? 'checked' : 'checked disabled'} /> <span>اعتبر الرسالة مُعالَجة بعد الرد</span></label>`,
    onSubmit: async (form) => {
      await post(`/api/support/${id}/reply`, { reply: String(form.get('reply') || '').trim(), resolve: t.status !== 'open' || form.get('resolve') === 'on' });
      toast('أُرسل الرد إلى العميل.');
    },
  });
}

function ads() {
  const d = state.data;
  return `${head('الإعلانات', '<button class="btn primary" type="button" data-action="new-ad">إعلان جديد</button>')}${panel('', table(['الصورة', 'العنوان', 'القاعة', 'الموضع', 'الفترة', 'الحالة', ''], d.ads.map((a) =>
    `<tr><td>${a.image_path ? `<a href="${h(a.image_path)}" target="_blank" rel="noopener"><img class="ad-thumb" src="${h(a.image_path)}" alt="" /></a>` : '<small>صورة القاعة</small>'}</td><td>${h(a.title)}<small>${h(a.description)}</small></td><td>${h(a.venue_name)}</td><td>${h(PLACEMENTS[a.placement] || a.placement)}</td><td>${h(a.starts_on)} → ${h(a.ends_on)}</td>
     <td>${a.status === 'active' ? pill('نشط', 'ok') : pill('متوقف', 'warn')}</td><td class="actions">${btn('تعديل', 'edit-ad', { id: a.id })}${btn('حذف', 'delete-ad', { id: a.id }, 'danger')}</td></tr>`), 'لا توجد إعلانات.'))}`;
}

// ---------- paid packages ----------

const PACKAGE_KINDS = { ad: 'إعلان', subscription: 'اشتراك', registration: 'رسوم تسجيل' };
const ORDER_STATUS = {
  awaiting_payment: ['بانتظار الدفع', 'warn'], active: ['مفعّل', 'ok'], cancelled: ['ملغى', ''], rejected: ['مرفوض', 'danger'],
};
const PAYMENT_STATUS = { unpaid: 'غير مدفوع', pending_review: 'إيصال للمراجعة', paid: 'مدفوع', waived: 'معفى' };
const PAYMENT_METHOD = { bank_card: 'بطاقة (ثواني)', bank_transfer: 'تحويل بنكي', waived: 'إعفاء', free: 'مجاني' };

function orderPeriod(order) {
  if (order.kind === 'registration') return order.ends_on ? `حتى ${h(order.ends_on)}` : order.payment_status === 'waived' ? 'دائم' : '—';
  const running = order.status === 'active' && order.starts_on <= today() && order.ends_on >= today();
  const ended = order.status === 'active' && order.ends_on < today();
  return `${h(order.starts_on)} → ${h(order.ends_on)}${running ? ` ${pill('يعمل الآن', 'ok')}` : ended ? ` ${pill('انتهى', '')}` : ''}`;
}

function packages() {
  const d = state.data;
  const settings = d.packageSettings || {};
  const catalog = d.ownerPackages || [];
  const orders = d.packageOrders || [];
  const pending = orders.filter((o) => o.payment_status === 'pending_review');
  const filtered = orders.filter((o) => matchesSearch('package-orders', [o.id, o.owner_name, o.owner_email, o.venue_name, o.service_name, o.package_name]));
  const { items, pager } = paginate('package-orders', filtered);
  const catalogRows = catalog.map((p) => `<tr><td>${h(p.name)}<small>${h(p.description)}</small></td><td>${h(PACKAGE_AUDIENCES[p.audience] || PACKAGE_AUDIENCES.owner)}</td><td>${h(PACKAGE_KINDS[p.kind])}${p.kind === 'ad' ? `<small>${h(placementLabel(p.placement))}</small>` : `<small>${p.audience === 'provider' ? 'تمييز الخدمة وتقديمها' : 'تمييز القاعة وترتيب أعلى'}</small>`}</td>
    <td>${h(p.duration_days)} يوم</td><td>${money(p.price, 'OMR')}</td><td>${p.active ? pill('ظاهرة', 'ok') : pill('مخفية', 'warn')}</td>
    <td class="actions">${btn('تعديل', 'edit-package', { id: p.id })}${btn(p.active ? 'إخفاء' : 'إظهار', 'toggle-package', { id: p.id, active: p.active ? '0' : '1' })}${btn('حذف', 'delete-package', { id: p.id }, 'danger')}</td></tr>`);
  const receipt = (o) => (o.receipt_path ? `<a href="${h(o.receipt_path)}" target="_blank" rel="noopener">عرض الإيصال</a>` : '');
  const pendingRows = pending.map((o) => `<tr><td>${h(o.owner_name)}<small>${h(o.owner_email)}</small></td><td>${h(o.package_name)}<small>${h(orderTarget(o))}</small></td>
    <td>${money(o.price, o.currency)}</td><td>${receipt(o)}</td>
    <td class="actions">${btn('قبول وتفعيل', 'approve-package-order', { id: o.id }, 'primary')}${btn('رفض', 'reject-package-order', { id: o.id }, 'danger')}</td></tr>`);
  const orderRows = items.map((o) => `<tr><td><bdi>${h(o.id)}</bdi><small>${h(String(o.created_at).slice(0, 10))}</small></td><td>${h(o.owner_name)}<small>${h(o.owner_email)}</small></td>
    <td>${h(PACKAGE_KINDS[o.kind])} · ${h(o.package_name)}${o.renews_order_id ? ` ${pill('تجديد', '')}` : ''}<small>${h(orderTarget(o))}${o.title && o.kind === 'ad' ? ` · ${h(o.title)}` : ''}</small></td>
    <td>${orderPeriod(o)}</td><td>${money(o.price, o.currency)}<small>${h(PAYMENT_STATUS[o.payment_status] || o.payment_status)}${o.payment_method ? ` · ${h(PAYMENT_METHOD[o.payment_method] || o.payment_method)}` : ''}</small></td>
    <td>${statusPill(ORDER_STATUS, o.status)}${o.review_reason ? `<small>${h(o.review_reason)}</small>` : ''}</td>
    <td class="actions">${receipt(o)}${o.kind !== 'registration' && o.status === 'active' && o.ends_on >= today() ? btn('إيقاف', 'stop-package-order', { id: o.id }, 'danger') : ''}
      ${waiverActions(o)}</td></tr>`);
  const waivers = orders.filter((o) => o.kind === 'registration' && o.payment_status === 'waived' && o.status === 'active');
  const waiverRows = waivers.map((o) => `<tr><td>${h(o.owner_name)}<small>${h(o.owner_email)}</small></td>
    <td>${o.ends_on ? `حتى ${h(o.ends_on)}${o.ends_on < today() ? ` ${pill('انتهى', '')}` : ''}` : pill('دائم', 'ok')}<small>منذ ${h(o.starts_on || String(o.created_at).slice(0, 10))}</small></td>
    <td>${h(o.review_reason || '—')}</td><td class="actions">${waiverActions(o)}</td></tr>`);
  const bank = settings.bank_iban
    ? `<bdi>${h(settings.bank_iban)}</bdi><small>${h(settings.bank_account_name)} · ${h(settings.bank_name)}</small>`
    : pill('لم يُضف حساب التحويل؛ الدفع بالبطاقة فقط', 'warn');
  const who = (settings.registration_roles || []).map((role) => (role === 'owner' ? 'أصحاب القاعات' : 'مقدمو الخدمات')).join(' و') || '—';
  return `${head('الباقات والاشتراكات', '<button class="btn primary" type="button" data-action="new-package">باقة جديدة</button>')}
    <p class="list-note"><span>الإعلان يظهر في الموضع المختار طوال مدته. الاشتراك يجعل القاعة أو الخدمة «مميزة» ويقدّمها طوال مدته. حدد لكل باقة لمن هي: أصحاب القاعات أو مقدمو الخدمات. يدفع الشريك بالبطاقة عبر ثواني فتتفعّل فورًا، أو بالتحويل البنكي فتتفعّل بعد قبولك الإيصال.</span></p>
    ${panel('رسوم التسجيل وحساب التحويل', `<div class="table-wrap"><table><tbody>
      <tr><th>رسوم التسجيل</th><td>${settings.registration_fee > 0 ? `${money(settings.registration_fee, 'OMR')} · ${h(who)}` : pill('متوقفة', '')}<small>${settings.registration_days > 0 ? `صالحة ${h(settings.registration_days)} يومًا ثم تُجدَّد؛ بعد انتهائها لا ينشر الشريك قاعة أو خدمة جديدة حتى يجددها.` : 'تُدفع مرة واحدة.'} تُطلب قبل نشر أول قاعة أو تفعيل أول خدمة، والشركاء الذين نشروا قبل تفعيلها معفون.</small></td></tr>
      <tr><th>التذكير بالتجديد</th><td>قبل الانتهاء بـ ${h(settings.renewal_reminder_days ?? 7)} أيام<small>إشعار في التطبيق وبريد، ورسالة واتساب إذا فعّلت قالب «تذكير الشريك بتجديد الباقة». يجدد الشريك من صفحة الباقات خلال آخر 30 يومًا من المدة.</small></td></tr>
      <tr><th>حساب استلام التحويلات</th><td>${bank}</td></tr></tbody></table></div>
      <p>${btn('تعديل الرسوم والحساب', 'edit-package-settings', {}, 'primary')} ${btn('إعفاء حساب من الرسوم', 'waive-registration')}</p>`)}
    ${waivers.length ? panel(`الحسابات المعفاة من رسوم التسجيل (${waivers.length})`, table(['الحساب', 'المدة', 'السبب', ''], waiverRows)) : ''}
    ${pending.length ? panel(`إيصالات بانتظار المراجعة (${pending.length})`, table(['الحساب', 'الباقة', 'المبلغ', 'الإيصال', ''], pendingRows)) : ''}
    ${panel('الباقات المعروضة للشركاء', table(['الباقة', 'لمن', 'النوع', 'المدة', 'السعر', 'الحالة', ''], catalogRows, 'لا توجد باقات بعد. أضف باقة إعلان أو اشتراك.'))}
    ${panel('الطلبات', `${searchBox('package-orders', 'بحث', 'رقم الطلب أو الحساب أو القاعة')}${table(['الطلب', 'الحساب', 'الباقة', 'الفترة', 'المبلغ والدفع', 'الحالة', ''], orderRows, 'لا توجد طلبات.')}${pager}`)}`;
}

function packageDialog(id) {
  const p = id ? state.data.ownerPackages.find((x) => x.id === id) : null;
  openDialog({
    title: p ? `تعديل «${p.name}»` : 'باقة جديدة',
    body: [
      field({ name: 'audience', label: 'لمن الباقة', value: p?.audience || 'owner', options: Object.entries(PACKAGE_AUDIENCES) }),
      field({ name: 'kind', label: 'النوع', value: p?.kind || 'ad', options: [['ad', 'إعلان مدفوع'], ['subscription', 'اشتراك (تمييز وترتيب أعلى)']] }),
      field({ name: 'name', label: 'اسم الباقة', value: p?.name || '', required: true, placeholder: 'مثال: أعلى البحث لمدة أسبوع' }),
      field({ name: 'description', label: 'وصف يظهر للشريك', type: 'textarea', rows: 2, value: p?.description || '' }),
      field({ name: 'placement', label: 'موضع الإعلان (للإعلانات فقط)', value: p?.placement || 'search_top', options: [...Object.entries(PLACEMENTS), ...Object.entries(SERVICE_PLACEMENTS)] }),
      field({ name: 'duration_days', label: 'المدة بالأيام', type: 'number', min: 1, max: 730, value: p?.duration_days || 7, required: true }),
      field({ name: 'price', label: 'السعر (ر.ع.)', type: 'number', step: '0.001', min: 0, value: p?.price ?? '', required: true }),
      field({ name: 'sort_order', label: 'الترتيب في القائمة', type: 'number', value: p?.sort_order ?? 0 }),
    ].join(''),
    onOpen: (form) => {
      const kind = form.querySelector('[name="kind"]');
      const audience = form.querySelector('[name="audience"]');
      const placement = form.querySelector('[name="placement"]');
      if (p) { kind.disabled = true; audience.disabled = true; }
      // Provider ads only go on the services page, venue ads only in the venue search.
      const sync = () => {
        placement.closest('.field').hidden = kind.value !== 'ad';
        const allowed = audience.value === 'provider' ? SERVICE_PLACEMENTS : PLACEMENTS;
        for (const option of placement.options) option.hidden = !(option.value in allowed);
        if (!(placement.value in allowed)) placement.value = Object.keys(allowed)[0];
      };
      kind.addEventListener('change', sync);
      audience.addEventListener('change', sync);
      sync();
    },
    onSubmit: async (data) => {
      const body = {
        kind: p?.kind || data.get('kind'), audience: p?.audience || data.get('audience'), name: data.get('name'), description: data.get('description'), placement: data.get('placement'),
        duration_days: Number(data.get('duration_days')), price: Number(data.get('price')), sort_order: Number(data.get('sort_order') || 0),
      };
      await (p ? api(`/api/admin/packages/${p.id}`, { method: 'PATCH', body }) : post('/api/admin/packages', body));
    },
    successMessage: 'حُفظت الباقة.',
  });
}

function packageSettingsDialog() {
  const s = state.data.packageSettings || {};
  const roles = s.registration_roles || ['owner', 'provider'];
  openDialog({
    title: 'رسوم التسجيل وحساب التحويل',
    body: `${field({ name: 'registration_fee', label: 'رسوم التسجيل (ر.ع.) — صفر لإيقافها', type: 'number', step: '0.001', min: 0, value: s.registration_fee ?? 0, required: true })}
      ${field({ name: 'registration_days', label: 'مدة صلاحية الرسوم بالأيام — صفر تعني مرة واحدة (365 = سنوية)', type: 'number', min: 0, max: 730, value: s.registration_days ?? 0, required: true })}
      ${field({ name: 'renewal_reminder_days', label: 'تذكير الشريك بالتجديد قبل الانتهاء بـ (أيام)', type: 'number', min: 1, max: 30, value: s.renewal_reminder_days ?? 7, required: true })}
      <fieldset class="field"><span>من يدفع رسوم التسجيل</span>
        <label><input type="checkbox" name="role_owner" ${roles.includes('owner') ? 'checked' : ''} /> أصحاب القاعات</label>
        <label><input type="checkbox" name="role_provider" ${roles.includes('provider') ? 'checked' : ''} /> مقدمو الخدمات</label></fieldset>
      <p class="list-note"><span>حساب استلام تحويلات الباقات (يظهر للمالك عند اختيار التحويل البنكي):</span></p>
      ${field({ name: 'bank_name', label: 'اسم البنك', value: s.bank_name || '' })}
      ${field({ name: 'bank_account_name', label: 'اسم صاحب الحساب', value: s.bank_account_name || '' })}
      ${field({ name: 'bank_iban', label: 'رقم الحساب أو الآيبان', value: s.bank_iban || '' })}`,
    onSubmit: (data) => api('/api/admin/package-settings', {
      method: 'PUT',
      body: {
        registration_fee: Number(data.get('registration_fee')),
        registration_days: Number(data.get('registration_days')),
        renewal_reminder_days: Number(data.get('renewal_reminder_days')),
        registration_roles: [data.get('role_owner') ? 'owner' : '', data.get('role_provider') ? 'provider' : ''].filter(Boolean),
        bank_name: data.get('bank_name'), bank_account_name: data.get('bank_account_name'), bank_iban: data.get('bank_iban'),
      },
    }),
    successMessage: 'حُفظت الإعدادات.',
  });
}

const waiverActions = (o) => (o.kind === 'registration' && o.payment_status === 'waived' && o.status === 'active'
  ? `${btn('تعديل الإعفاء', 'edit-waiver', { id: o.id })}${btn('إلغاء الإعفاء', 'revoke-waiver', { id: o.id }, 'danger')}` : '');

/** A partner who has paid or is already exempt is left out of the list. */
function waiveRegistrationDialog() {
  const today_ = today();
  const covered = new Set((state.data.packageOrders || []).filter((o) => o.kind === 'registration' && o.status === 'active'
    && ['paid', 'waived'].includes(o.payment_status) && (!o.ends_on || o.ends_on >= today_)).map((o) => o.owner_id));
  const partners = (state.data.users || []).filter((u) => (u.roles || [u.role]).some((role) => ['owner', 'provider'].includes(role)) && !covered.has(u.id));
  if (!partners.length) { toast('كل الملاك ومقدمي الخدمات دفعوا الرسوم أو أُعفوا منها.', true); return; }
  simpleDialog('إعفاء حساب من رسوم التسجيل', [
    { name: 'user_id', label: 'الحساب', options: partners.map((u) => [u.id, `${u.name} · ${contactEmail(u) || u.phone}`]) },
    { name: 'days', label: 'مدة الإعفاء بالأيام (0 = دائم)', type: 'number', min: 0, max: 3650, value: 0, required: true },
    { name: 'reason', label: 'السبب (اختياري، للإدارة فقط)' },
  ], (v) => post(`/api/admin/users/${v.user_id}/registration-waiver`, { days: Number(v.days || 0), reason: v.reason }), 'إعفاء');
}

function editWaiverDialog(id) {
  const o = (state.data.packageOrders || []).find((item) => item.id === id);
  if (!o) return;
  simpleDialog(`تعديل إعفاء ${o.owner_name}`, [
    { name: 'days', label: `المدة بالأيام من ${o.starts_on || String(o.created_at).slice(0, 10)} (0 = دائم)`, type: 'number', min: 0, max: 3650, value: o.duration_days || 0, required: true },
    { name: 'reason', label: 'السبب (اختياري، للإدارة فقط)', value: o.review_reason || '' },
  ], (v) => api(`/api/admin/package-orders/${id}/waiver`, { method: 'PATCH', body: { days: Number(v.days || 0), reason: v.reason } }));
}

// ---------- WhatsApp review requests ----------

const TEMPLATE_STATUS = {
  draft: ['لم يُرسل لـ Meta', ''], PENDING: ['بانتظار اعتماد Meta', 'warn'], APPROVED: ['معتمد', 'ok'], REJECTED: ['رفضته Meta', 'danger'],
  PAUSED: ['أوقفته Meta مؤقتًا', 'warn'], DISABLED: ['عطّلته Meta', 'danger'], IN_APPEAL: ['قيد الاعتراض', 'warn'], missing: ['غير موجود في Meta', 'warn'],
};
const AUDIENCE_LABELS = { customers: 'العملاء', owners: 'أصحاب القاعات', providers: 'مقدمو الخدمات', partners: 'الملاك ومقدمو الخدمات', all: 'الجميع', chosen: 'حسابات مختارة' };
const MANUAL_TEMPLATES = ['promotion', 'notice'];

function whatsappTemplateCard(t, w) {
  const sent = (channel, status) => (w.sent || []).filter((x) => x.channel === channel && x.status === status).reduce((sum, x) => sum + x.count, 0);
  const sends = (status) => (w.sends || []).filter((x) => x.purpose === t.purpose && x.status === status).reduce((sum, x) => sum + x.count, 0);
  const [statusLabel, tone] = TEMPLATE_STATUS[t.meta_status] || [t.meta_status, ''];
  let counts = '';
  if (t.purpose === 'review') {
    counts = `أُرسل بالواتساب: <b>${sent('whatsapp', 'sent')}</b> · بالبريد: <b>${sent('email', 'sent')}</b> · تعذر: <b>${sent('whatsapp', 'failed') + sent('email', 'failed')}</b>`;
  } else if (t.automatic && t.category !== 'AUTHENTICATION') {
    counts = `أُرسل: <b>${sends('sent')}</b> · تعذر: <b>${sends('failed')}</b>`;
  }
  const code = t.category === 'AUTHENTICATION';
  let auto = pill('يُرسل يدويًا', '');
  if (code) auto = w.codes_ready ? pill('رموز التحقق تعمل', 'ok') : t.enabled ? pill('مفعّل، ينتظر الاعتماد', 'warn') : pill('رموز التحقق متوقفة', '');
  else if (t.automatic && t.enabled) auto = t.meta_status === 'APPROVED' ? pill('يُرسل تلقائيًا', 'ok') : pill('مفعّل، ينتظر الاعتماد', 'warn');
  else if (t.automatic) auto = pill('الإرسال التلقائي متوقف', '');
  const variables = t.variables.map((v, i) => `<bdi>{{${i + 1}}}</bdi> ${h(v)}`).join(' · ');
  const actions = [
    // Meta writes verification messages itself, so their text is not edited here.
    code ? '' : btn('تعديل النص', 'whatsapp-template-edit', { id: t.id }, 'primary'),
    code ? btn(t.enabled ? 'إيقاف رموز التحقق' : 'تشغيل رموز التحقق', 'whatsapp-template-toggle', { id: t.id, enable: t.enabled ? '0' : '1' }, t.enabled ? '' : 'primary')
      : t.automatic ? btn(t.enabled ? 'إيقاف التلقائي' : 'تشغيل التلقائي', 'whatsapp-template-toggle', { id: t.id, enable: t.enabled ? '0' : '1' }) : '',
    w.connected ? btn(t.meta_id ? 'إرسال التعديل للاعتماد' : 'إرسال لاعتماد Meta', 'whatsapp-template-submit', { id: t.id }) : '',
    w.connected ? btn('رسالة تجريبية', 'whatsapp-test', { id: t.id }) : '',
    MANUAL_TEMPLATES.includes(t.purpose) ? btn('إرسال لمجموعة أو أشخاص', 'whatsapp-broadcast', { id: t.id }, t.meta_status === 'APPROVED' ? 'primary' : '') : '',
    MANUAL_TEMPLATES.includes(t.purpose) ? btn('حذف', 'whatsapp-template-delete', { id: t.id }, 'danger') : '',
  ].join(' ');
  return `<article class="template-card">
    <header><div><b>${h(t.label)}</b><small><bdi>${h(t.name)}</bdi> · ${h(t.language)} · ${t.category === 'MARKETING' ? 'تسويقي' : code ? 'مصادقة (Authentication)' : 'خدمي'}</small></div>
      <div>${pill(statusLabel, tone)} ${auto}</div></header>
    <p class="template-body">${h(t.body).replace(/\n/g, '<br>')}</p>
    <small>${variables}</small>
    <small>${h(t.when)}</small>
    ${code ? '<small>نص رسائل التحقق تكتبه Meta بنفسها، ويُضاف إليه تنبيه أمان ومدة صلاحية الرمز وزر «نسخ الرمز». بعد اعتماده اضغط «تشغيل رموز التحقق»، ثم حدّد طريقة التوثيق من «إعدادات النظام».</small>' : ''}
    ${t.meta_reason ? `<small class="danger-text">سبب Meta: ${h(t.meta_reason)}</small>` : ''}
    ${t.edited ? '<small class="danger-text">عدّلت النص بعد إرساله؛ أرسله للاعتماد من جديد حتى يصل النص الجديد.</small>' : ''}
    ${counts ? `<small>${counts}</small>` : ''}
    <p class="actions">${actions}</p>
  </article>`;
}

/** The rules the server checks for any new password; administrator accounts need twelve characters. */
const PASSWORD_RULES = '<p class="list-note"><span>كلمة المرور: حرف إنجليزي كبير وصغير ورقم ورمز مثل ! @ #، بدون تسلسل مثل 1234 أو اسم الحساب. حساب المدير 12 حرفًا على الأقل.</span></p>';

const PUSH_STATUS = { sending: ['جارٍ الإرسال', 'warn'], sent: ['أُرسل', 'ok'], failed: ['تعذر الإرسال', 'bad'] };

/** Phone and browser notifications, both sent by Firebase. They arrive even when Ons is closed. */
function push() {
  const p = state.data.pushAdmin || {};
  const rows = (p.broadcasts || []).map((b) => {
    const [label, tone] = PUSH_STATUS[b.status] || [b.status, ''];
    return `<tr><td>${h(String(b.created_at).slice(0, 16).replace('T', ' '))}</td><td><b>${h(b.title)}</b><small>${h(b.message)}</small></td>
      <td>${h(AUDIENCE_LABELS[b.audience] || b.audience)}</td><td>${h(b.recipients)}${b.delivered != null ? `<small>وصل إلى ${h(b.delivered)} جوال</small>` : ''}</td><td>${pill(label, tone)}${b.error ? `<small>${h(b.error)}</small>` : ''}</td></tr>`;
  });
  const setup = p.configured
    ? `<p>${p.firebase ? pill('Firebase مربوط', 'ok') : pill('Firebase غير مربوط: لن تصل إشعارات الجوال', 'warn')} تصل الإشعارات إلى تطبيق الجوال والمتصفح حتى لو كان التطبيق مغلقًا، لمن فعّلها ولم يوقفها من حسابه.</p>
      <p>تُرسل تلقائيًا إشعارات الحجز والموافقة والرفض والدفع والتحويلات. ويمكنك هنا إرسال إشعار يدوي.</p>
      <p>${btn('إرسال إشعار', 'push-broadcast', {}, 'primary')} ${btn('فحص أجهزة حساب', 'push-devices')}</p>
      <p class="list-note"><span>إذا لم يصل إشعار لشخص، افحص أجهزة حسابه: يجب أن يظهر له جوال أو متصفح «مشترك».</span></p>
      <h3>إشعارات المتصفح</h3>
      <p>${p.web ? pill('مفعّلة في الموقع', 'ok') : pill('غير مفعّلة: يظهر زر الإشعارات في التطبيق فقط', 'warn')}</p>
      <p>${btn(p.web ? 'تغيير إعدادات المتصفح' : 'ربط إشعارات المتصفح', 'push-web-config', {}, p.web ? '' : 'primary')}
        ${p.web ? btn('إيقاف إشعارات المتصفح', 'push-web-off', {}, 'danger') : ''}</p>`
    : `<p>${pill('غير مربوط', 'warn')} لربط إشعارات الجوال:</p>
      <ol><li>في Firebase: Project settings ثم Service accounts ثم Generate new private key.</li>
      <li>أضف في إعدادات الاستضافة المتغير <bdi>FIREBASE_SERVICE_ACCOUNT</bdi> وقيمته محتوى الملف كاملًا، ثم أعد تشغيل الموقع.</li></ol>`;
  return `${head('إشعارات الهاتف')}${panel('الربط', setup)}
    ${panel('آخر الإشعارات اليدوية', table(['الوقت', 'الإشعار', 'إلى', 'المستلمون', 'الحالة'], rows, 'لم تُرسل إشعارات يدوية بعد.'))}`;
}

const PUSH_DEVICE_TYPES = { AndroidPush: 'جوال أندرويد', iOSPush: 'آيفون', WebPush: 'متصفح' };

/** The web app settings and Web Push key from Firebase; both are public, so pasting them here is safe. */
function pushWebConfigDialog() {
  const project = state.data.pushAdmin?.project || '';
  openDialog({
    title: 'ربط إشعارات المتصفح',
    submit: 'حفظ',
    body: `<p>المشروع: <bdi>${h(project)}</bdi></p>
      <ol class="steps"><li>في Firebase افتح Project settings ← General ← Your apps ← Add app ← Web، واكتب اسمًا مثل «أنس ويب» ثم اضغط Register app.</li>
        <li>انسخ كتلة firebaseConfig التي تظهر والصقها في الخانة الأولى، أو انسخها لاحقًا من Your apps ← SDK setup and configuration ← Config.</li>
        <li>افتح Project settings ← Cloud Messaging ← Web Push certificates ← Generate key pair، وانسخ المفتاح الظاهر في الخانة الثانية.</li></ol>
      ${field({ name: 'config', label: 'إعدادات تطبيق الويب (firebaseConfig)', type: 'textarea', rows: 7, required: true, placeholder: 'apiKey: "AIza…", projectId: "…", messagingSenderId: "…", appId: "1:…:web:…"' })}
      ${field({ name: 'vapid_key', label: 'مفتاح Web Push (Key pair)', required: true })}
      <p class="list-note"><span>هذه القيم ليست سرية: يراها كل زائر للموقع. لا تلصق هنا ملف حساب الخدمة.</span></p>
      <p class="list-note"><span>من كان مشتركًا في إشعارات المتصفح سابقًا يحتاج أن يضغط «تفعيل الإشعارات» مرة أخرى.</span></p>`,
    onOpen: (form) => { for (const input of form.querySelectorAll('[name="config"],[name="vapid_key"]')) input.dir = 'ltr'; },
    onSubmit: async (form) => {
      await api('/api/admin/push/web-config', { method: 'PUT', body: { config: String(form.get('config') || ''), vapid_key: String(form.get('vapid_key') || '').trim() } });
      toast('فُعّلت إشعارات المتصفح.');
    },
  });
}

function pushDevicesDialog() {
  const people = (state.data.users || []).filter((u) => u.active);
  openDialog({
    title: 'فحص أجهزة حساب',
    submit: 'فحص',
    body: field({ name: 'user_id', label: 'الحساب', required: true, options: people.map((u) => [u.id, `${u.name} · ${contactEmail(u) || u.phone}`]) }),
    onSubmit: async (form) => {
      const result = await api(`/api/admin/push/devices?user_id=${encodeURIComponent(String(form.get('user_id')))}`);
      const push = result.devices.filter((d) => /Push$/.test(d.type));
      const rows = result.devices.map((d) => `<tr><td>${h(PUSH_DEVICE_TYPES[d.type] || d.type)}</td><td>${h(d.device || '—')}${d.app_version ? `<small>نسخة ${h(d.app_version)}</small>` : ''}</td>
        <td>${d.enabled ? pill('مشترك', 'ok') : pill('غير مشترك', 'warn')}${d.last_sent_at ? `<small>آخر إشعار ${h(String(d.last_sent_at).slice(0, 16).replace('T', ' '))}</small>` : ''}${d.error ? `<small>${h(d.error)}</small>` : ''}</td></tr>`);
      const advice = !result.push_enabled
        ? 'أوقف صاحب الحساب الإشعارات من إعداداته، فلا تُرسل له.'
        : !push.length
          ? 'لا يوجد جوال ولا متصفح مربوط بهذا الحساب. اطلب منه تثبيت آخر نسخة من التطبيق وتسجيل الدخول والسماح بالإشعارات.'
          : !push.some((d) => d.enabled)
            ? 'الجهاز مربوط لكن الإشعارات غير مسموحة عليه. اطلب منه السماح بإشعارات أنس من إعدادات الجوال أو المتصفح.'
            : 'الحساب مشترك، ويجب أن تصله الإشعارات.';
      setTimeout(() => openDialog({ title: `أجهزة ${result.name}`, body: `<p>${h(advice)}</p>${table(['النوع', 'الجهاز', 'الحالة'], rows, 'لا توجد أجهزة.')}` }), 0);
    },
  });
}

function pushBroadcastDialog() {
  const counts = state.data.pushAdmin?.audiences || {};
  const people = (state.data.users || []).filter((u) => u.role !== 'admin' && u.active);
  const groups = Object.entries(AUDIENCE_LABELS).filter(([key]) => key !== 'chosen');
  openDialog({
    title: 'إرسال إشعار للهاتف',
    submit: 'إرسال',
    body: `${field({ name: 'title', label: 'العنوان (حتى 80 حرفًا)', required: true })}
      ${field({ name: 'message', label: 'النص (حتى 300 حرف)', type: 'textarea', rows: 3, required: true })}
      <fieldset class="field"><span>إلى من؟</span>
        <label><input type="radio" name="target" value="group" checked /> مجموعة كاملة</label>
        <label><input type="radio" name="target" value="chosen" /> حسابات أختارها بالاسم</label></fieldset>
      <div data-target="group">${field({ name: 'audience', label: 'المجموعة (من لم يوقف الإشعارات)', options: groups.map(([key, label]) => [key, `${label} (${counts[key] ?? 0})`]) })}</div>
      <div data-target="chosen" hidden>
        <label class="field"><span>ابحث بالاسم أو البريد أو الهاتف</span><input type="search" data-people-search /></label>
        <p class="list-note"><span data-people-count>لم تختر أحدًا بعد.</span></p>
        <div class="people-picker">${people.map((u) => {
          const roles = (u.roles || [u.role]).filter((role) => role !== 'customer' || u.role === 'customer').map((role) => ROLES[role] || role).join('، ');
          return `<label class="people-row" data-search="${h(`${u.name} ${u.email} ${u.phone || ''}`.toLowerCase())}">
            <input type="checkbox" name="user_ids" value="${h(u.id)}" />
            <span><b>${h(u.name)}</b><small>${h(roles)} · <bdi>${h(u.phone || u.email)}</bdi></small></span></label>`;
        }).join('')}</div></div>
      <p class="list-note"><span>يظهر الإشعار أيضًا في صفحة الإشعارات داخل حساب كل مستلم.</span></p>`,
    onOpen: (form) => {
      const sync = () => {
        const target = form.querySelector('[name="target"]:checked').value;
        for (const part of form.querySelectorAll('[data-target]')) part.hidden = part.dataset.target !== target;
      };
      for (const radio of form.querySelectorAll('[name="target"]')) radio.addEventListener('change', sync);
      form.querySelector('[data-people-search]').addEventListener('input', (event) => {
        const q = event.target.value.trim().toLowerCase();
        for (const row of form.querySelectorAll('.people-row')) row.hidden = Boolean(q) && !row.dataset.search.includes(q);
      });
      form.querySelector('.people-picker').addEventListener('change', () => {
        const count = form.querySelectorAll('[name="user_ids"]:checked').length;
        form.querySelector('[data-people-count]').textContent = count ? `اخترت ${count} حساب.` : 'لم تختر أحدًا بعد.';
      });
    },
    onSubmit: async (data) => {
      const chosen = data.get('target') === 'chosen';
      const ids = data.getAll('user_ids').map(String);
      if (chosen && !ids.length) throw new Error('اختر حسابًا واحدًا على الأقل.');
      const text = (name) => String(data.get(name) || '').trim();
      const result = await post('/api/admin/push/broadcast', {
        title: text('title'), message: text('message'), ...(chosen ? { user_ids: ids } : { audience: data.get('audience') }),
      });
      toast(`أُرسل الإشعار إلى ${result.recipients} مستلم.${result.left_out ? ` لم يصل لـ ${result.left_out} لأنهم أوقفوا الإشعارات أو حساباتهم موقوفة.` : ''}`);
    },
  });
}

/** Wedding car services name the car and the decoration package; other services have neither. */
const vehicleFields = (s = {}) => `<div class="row" data-vehicle-fields hidden>
  ${field({ name: 'vehicle_type', label: 'نوع السيارة', value: s.vehicle_type || '' })}
  ${field({ name: 'decoration_package', label: 'باقة الزينة', value: s.decoration_package || '' })}</div>`;

function bindVehicleFields(form) {
  const category = form.querySelector('[name="category"]');
  const box = form.querySelector('[data-vehicle-fields]');
  const sync = () => {
    const cars = category.value === 'wedding_cars';
    box.hidden = !cars;
    for (const input of box.querySelectorAll('input')) input.required = cars;
  };
  category.addEventListener('change', sync);
  sync();
}

const vehicleValues = (form) => (form.get('category') === 'wedding_cars'
  ? { vehicle_type: String(form.get('vehicle_type') || '').trim(), decoration_package: String(form.get('decoration_package') || '').trim() }
  : {});

/** Accounts made with a phone number have a placeholder address that is never shown. */
const contactEmail = (u) => (/@phone\.invalid$/.test(String(u.email || '')) ? '' : u.email);

/** How phone numbers are verified, in words: it all waits on WhatsApp codes being ready. */
function phoneVerificationNote(s) {
  const ready = state.data.whatsapp?.codes_ready;
  if (!ready) {
    return `<p>${pill('رموز واتساب غير جاهزة', 'warn')} لا يعمل التسجيل برقم الهاتف ولا توثيقه حتى تربط رقم واتساب من صفحة «واتساب والقوالب»، وترسل قالب «رمز التحقق» لاعتماد Meta، ثم تضغط «تشغيل رموز التحقق». حتى ذلك الحين يسجّل الجميع بالبريد الإلكتروني ويبقى رقم الهاتف اختياريًا وغير موثّق.</p>`;
  }
  const signup = s.phone_signup ? 'يستطيع المستخدم التسجيل والدخول برقم هاتفه ورمز يصله على واتساب، أو بالبريد الإلكتروني.' : 'التسجيل والدخول بالبريد الإلكتروني فقط.';
  const required = s.require_phone_verification
    ? 'ويجب على كل حساب جديد بالبريد أن يضيف رقم هاتفه ويوثّقه برمز واتساب.'
    : 'ورقم الهاتف اختياري لمن يسجّل بالبريد، ويمكنه توثيقه لاحقًا من إعدادات حسابه.';
  return `<p>${pill('رموز واتساب جاهزة', 'ok')} <span>${signup}</span> <span>${required}</span> <span>كل رسالة رمز تُحسب عليك من Meta.</span></p>`;
}

function whatsapp() {
  const w = state.data.whatsapp || {};
  const connection = w.connected
    ? `<div class="table-wrap"><table><tbody>
        <tr><th>الرقم</th><td><bdi>${h(w.display_phone || '—')}</bdi><small>${h(w.verified_name || '')}</small></td></tr>
        <tr><th>معرّف الرقم</th><td><bdi>${h(w.phone_number_id)}</bdi></td></tr>
        <tr><th>حساب الأعمال (WABA)</th><td>${w.waba_id ? `<bdi>${h(w.waba_id)}</bdi>` : pill('أضفه لإرسال القوالب للاعتماد من هنا', 'warn')}</td></tr>
        <tr><th>الحالة</th><td>${w.enabled ? pill('الإرسال يعمل', 'ok') : pill('كل الرسائل متوقفة', 'warn')}</td></tr></tbody></table></div>
      <p>${btn('تعديل الربط', 'whatsapp-connect', {}, 'primary')} ${btn(w.enabled ? 'إيقاف كل الرسائل' : 'تشغيل الرسائل', 'whatsapp-toggle', { enable: w.enabled ? '0' : '1' })}
        ${btn('إلغاء الربط', 'whatsapp-disconnect', {}, 'danger')}</p>`
    : `<p>${pill('غير مربوط', 'warn')} ${w.email_fallback ? 'تُرسل طلبات التقييم بالبريد الإلكتروني حتى تربط الرقم.' : ''}</p><p>${btn('ربط رقم واتساب', 'whatsapp-connect', {}, 'primary')}</p>`;
  const templates = w.templates || [];
  const automatic = templates.filter((t) => t.automatic).map((t) => whatsappTemplateCard(t, w)).join('');
  const offers = templates.filter((t) => t.purpose === 'promotion').map((t) => whatsappTemplateCard(t, w)).join('');
  const notices = templates.filter((t) => t.purpose === 'notice').map((t) => whatsappTemplateCard(t, w)).join('');
  const audiences = w.audiences?.promotion || {};
  const broadcastRows = (w.broadcasts || []).map((b) => `<tr><td>${h(String(b.created_at).slice(0, 16).replace('T', ' '))}</td><td><bdi>${h(b.template_name || b.template_id)}</bdi></td>
    <td>${h(AUDIENCE_LABELS[b.audience] || b.audience)}</td><td>${h(b.recipients)}</td>
    <td>${h(b.sent)}${b.queued ? `<small>بانتظار الإرسال: ${h(b.queued)}</small>` : ''}${b.failed ? `<small>تعذر: ${h(b.failed)}</small>` : ''}${b.skipped ? `<small>لم تُرسل (ألغى الموافقة أو أُوقف حسابه): ${h(b.skipped)}</small>` : ''}</td></tr>`);
  return `${head('واتساب والقوالب', w.connected && w.waba_id ? btn('تحديث حالة القوالب من Meta', 'whatsapp-sync') : '')}
    ${panel('ربط الرقم', connection)}
    ${w.connected ? panel('تقارير التسليم', whatsappDeliveryPanel(w)) : ''}
    <p class="list-note"><span>كل رسالة تبدأ بها المنصة تحتاج قالبًا تعتمده Meta. عدّل النص هنا ثم اضغط «إرسال لاعتماد Meta»، وبعد الموافقة (عادة من دقائق إلى يوم) اضغط «تحديث حالة القوالب». تُرسل الرسائل من 10 صباحًا حتى 9 مساءً بتوقيت عُمان فقط.</span></p>
    ${panel('الرسائل التلقائية', `<div class="template-grid">${automatic}</div>`)}
    ${panel('الإعلانات والعروض (تسويقية)', `<p class="list-note"><span>تُرسل لمجموعة (العملاء، أصحاب القاعات، مقدمو الخدمات، الجميع) أو لحسابات تختارها بالاسم، وتصل فقط لمن فعّل «استلام العروض عبر واتساب» من إعدادات حسابه، كما تشترط Meta. الموافقون الآن: العملاء ${h(audiences.customers ?? 0)} · الملاك ${h(audiences.owners ?? 0)} · مقدمو الخدمات ${h(audiences.providers ?? 0)}.</span></p>
      <p>${btn('قالب إعلان جديد', 'whatsapp-template-new', { purpose: 'promotion' }, 'primary')}</p>
      <div class="template-grid">${offers}</div>`)}
    ${panel('الإشعارات الخدمية', `<p class="list-note"><span>لإبلاغ مجموعة أو حسابات محددة بأمر يخص حساباتهم أو خدمتهم في أنس، مثل تحديث في الشروط أو صيانة أو تذكير الملاك بإكمال بيانات قاعاتهم. تصل لكل من لديه رقم هاتف دون شرط الموافقة على العروض، لذلك لا تضع فيها عروضًا أو تسويقًا وإلا ترفضها Meta أو تحوّلها لتسويقية.</span></p>
      <p>${btn('قالب إشعار جديد', 'whatsapp-template-new', { purpose: 'notice' }, 'primary')}</p>
      <div class="template-grid">${notices}</div>`)}
    ${broadcastRows.length ? panel('آخر الرسائل اليدوية', table(['الوقت', 'القالب', 'إلى', 'المستلمون', 'أُرسل'], broadcastRows)) : ''}
    ${panel('خطوات الربط من Meta (مرة واحدة)', `<ol class="steps">
      <li>أنشئ حساب أعمال في Meta Business، ثم تطبيقًا من developers.facebook.com وأضف له منتج WhatsApp.</li>
      <li>أضف رقم الهاتف الذي سترسل منه. يجب ألا يكون مستخدمًا في تطبيق واتساب على هاتف.</li>
      <li>من إعدادات الأعمال أنشئ «مستخدم نظام» (System user) وامنحه صلاحيتي whatsapp_business_messaging و whatsapp_business_management، ثم أنشئ له رمز وصول دائمًا (Access token).</li>
      <li>اضغط «ربط رقم واتساب» وأدخل معرّف الرقم (Phone number ID) ومعرّف حساب واتساب للأعمال (WhatsApp Business Account ID) والرمز. تجدها كلها في صفحة API Setup.</li>
      <li>أرسل القوالب للاعتماد من هذه الصفحة، وبعد اعتمادها جرّب كل قالب برسالة لرقمك ثم شغّل الإرسال التلقائي.</li></ol>
      <p class="list-note"><span>يُحفظ الرمز مشفرًا على الخادم ولا يظهر مرة أخرى في اللوحة.</span></p>`)}`;
}

const MESSAGE_STATUS = {
  accepted: ['قبلتها Meta', ''], sent: ['أُرسلت', ''], delivered: ['سُلِّمت', 'ok'], read: ['قُرئت', 'ok'], failed: ['فشلت', 'bad'],
};
const MESSAGE_PURPOSE = { otp: 'رمز تحقق', test: 'تجربة', review: 'طلب تقييم', thanks: 'شكر', booking_reminder: 'تذكير بالموعد',
  renewal_reminder: 'تذكير تجديد', promotion: 'عرض', notice: 'إشعار' };

/** Whether Meta reports back, what became of the last messages, and why any failed. */
function whatsappDeliveryPanel(w) {
  const hook = w.webhook || {};
  const counts = Object.fromEntries((w.delivery || []).map((item) => [item.status, item.count]));
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const setup = hook.configured
    ? `<p>${hook.last_event_at ? pill('يستقبل التقارير', 'ok') : pill('بانتظار أول تقرير من Meta', 'warn')}
        ${hook.subscribed_at ? pill('حساب الأعمال مشترك في التطبيق', 'ok') : ''}
        ${hook.last_event_at ? `<small>آخر تقرير: ${h(String(hook.last_event_at).slice(0, 16).replace('T', ' '))}</small>` : '<small>أكمل الخطوة في Meta بالرابط ورمز التحقق أدناه، ثم أرسل رسالة تجريبية.</small>'}</p>`
    : `<p>${pill('غير مفعّلة', 'warn')} <small>بدونها لا تعرف المنصة هل وصلت الرسالة أم امتنعت Meta عن تسليمها.</small></p>`;
  const rows = (w.messages || []).map((m) => {
    const [label, tone] = MESSAGE_STATUS[m.status] || [m.status, ''];
    return `<tr><td>${h(String(m.created_at).slice(0, 16).replace('T', ' '))}</td><td>${h(MESSAGE_PURPOSE[m.purpose] || m.purpose || '—')}<small><bdi>${h(m.template_name)}</bdi></small></td>
      <td><bdi>${h(m.phone)}</bdi></td><td>${pill(label, tone)}</td><td style="white-space:normal"><small>${h(m.error_detail || '')}${m.error_code ? ` <bdi>(${h(m.error_code)})</bdi>` : ''}</small></td></tr>`;
  });
  const subscribe = hook.configured && !hook.subscribed_at
    ? `<p>${pill('حساب الأعمال غير مشترك في التطبيق', 'bad')} <small>بدون هذا تصل الرسائل ولا تصل تقاريرها.${hook.subscribe_error ? ` ${h(hook.subscribe_error)}` : ''}</small>
        ${btn('إعادة المحاولة', 'whatsapp-subscribe', {}, 'primary')}</p>` : '';
  return `${setup}${subscribe}
    <div class="table-wrap"><table><tbody>
      <tr><th>رابط Webhook (Callback URL)</th><td><bdi>${h(hook.url || '')}</bdi></td></tr>
      <tr><th>رمز التحقق (Verify token)</th><td>${hook.verify_token ? `<bdi>${h(hook.verify_token)}</bdi>` : '<small>يظهر بعد حفظ الرمز السري</small>'}</td></tr></tbody></table></div>
    <p>${btn(hook.configured ? 'تغيير الرمز السري للتطبيق' : 'تفعيل تقارير التسليم', 'whatsapp-webhook', {}, hook.configured ? '' : 'primary')}</p>
    <ol class="steps">
      <li>في developers.facebook.com افتح تطبيقك ← الإعدادات ← الإعدادات الأساسية، وانسخ «الرمز السري للتطبيق» (App secret) وألصقه بالزر أعلاه.</li>
      <li>افتح WhatsApp ← الإعداد (Configuration) ← Webhook ← تعديل، وألصق الرابط ورمز التحقق أعلاه، ثم «تحقق وحفظ».</li>
      <li>في حقول Webhook نفسها اضغط «اشتراك» (Subscribe) بجانب <bdi>messages</bdi>.</li></ol>
    ${total ? `<p class="list-note"><span>آخر 30 يومًا: ${h(String(total))} رسالة · سُلِّمت أو قُرئت ${h(String((counts.delivered || 0) + (counts.read || 0)))} · فشلت ${h(String(counts.failed || 0))} · بلا تقرير بعد ${h(String((counts.accepted || 0) + (counts.sent || 0)))}</span></p>` : ''}
    ${rows.length ? table(['الوقت', 'الرسالة', 'إلى', 'الحالة', 'سبب الفشل'], rows) : '<p><small>لا توجد رسائل مسجلة بعد.</small></p>'}`;
}

function whatsappWebhookDialog() {
  openDialog({
    title: 'تقارير تسليم واتساب',
    body: `${field({ name: 'app_secret', label: 'الرمز السري للتطبيق (App secret)', type: 'password', required: true })}
      <p class="list-note"><span>يُحفظ مشفرًا على الخادم، وتستخدمه المنصة للتأكد أن التقارير مرسلة من Meta فعلًا.</span></p>`,
    onOpen: (form) => form.querySelector('input[name="app_secret"]')?.setAttribute('dir', 'ltr'),
    onSubmit: async (form) => {
      await api('/api/admin/whatsapp/webhook', { method: 'PUT', body: { app_secret: String(form.get('app_secret') || '').trim() } });
      toast('حُفظ. أكمل الخطوتين في Meta بالرابط ورمز التحقق.');
    },
  });
}

function whatsappDialog() {
  const w = state.data.whatsapp || {};
  openDialog({
    title: 'ربط رقم واتساب',
    body: [
      field({ name: 'phone_number_id', label: 'معرّف الرقم (Phone number ID)', value: w.phone_number_id || '', required: true }),
      field({ name: 'waba_id', label: 'معرّف حساب واتساب للأعمال (WhatsApp Business Account ID)', value: w.waba_id || '' }),
      field({ name: 'access_token', label: w.connected ? 'رمز الوصول (اتركه فارغًا للإبقاء على الحالي)' : 'رمز الوصول الدائم (Access token)', type: 'password', required: !w.connected }),
    ].join(''),
    submit: 'تحقق واحفظ',
    onSubmit: (data) => api('/api/admin/whatsapp', {
      method: 'PUT',
      body: { phone_number_id: data.get('phone_number_id'), waba_id: data.get('waba_id'), access_token: data.get('access_token'), enabled: w.connected ? w.enabled : true },
    }),
    successMessage: 'تم ربط الرقم.',
  });
}

function whatsappTemplateDialog(id, purpose = 'promotion') {
  const t = id ? (state.data.whatsapp?.templates || []).find((x) => x.id === id) : null;
  const variables = (t ? t.variables : ['اسم المستلم']).map((v, i) => `<bdi>{{${i + 1}}}</bdi> ${h(v)}`).join(' · ');
  openDialog({
    title: t ? `قالب «${t.label}»` : purpose === 'notice' ? 'قالب إشعار جديد' : 'قالب إعلان جديد',
    body: [
      field({ name: 'name', label: 'اسم القالب في Meta (أحرف إنجليزية صغيرة وأرقام و _ )', value: t?.name || (purpose === 'notice' ? 'ons_notice_' : 'ons_offer_'), required: true }),
      field({ name: 'language', label: 'اللغة', value: t?.language || 'ar', options: [['ar', 'العربية (ar)'], ['en', 'English (en)'], ['en_US', 'English US (en_US)']] }),
      field({ name: 'body', label: 'نص الرسالة', type: 'textarea', rows: 6, value: t?.body || 'مرحبًا {{1}}، ', required: true }),
      `<p class="list-note"><span>المتغيرات: ${variables}. استخدمها كلها، ولا تبدأ النص أو تنهِه بمتغير، ولا تضع متغيرين متجاورين. تغيير الاسم أو اللغة يعني قالبًا جديدًا يحتاج اعتمادًا.</span></p>`,
    ].join(''),
    onSubmit: async (data) => {
      const body = { name: data.get('name'), language: data.get('language'), body: data.get('body'), ...(t ? {} : { purpose }) };
      await (t ? api(`/api/admin/whatsapp/templates/${t.id}`, { method: 'PATCH', body }) : post('/api/admin/whatsapp/templates', body));
    },
    successMessage: 'حُفظ القالب. أرسله لاعتماد Meta حتى يُستخدم.',
  });
}

/** Sends a hand-sent template to a whole group, or to accounts the administrator ticks one by one. */
function whatsappBroadcastDialog(id) {
  const w = state.data.whatsapp || {};
  const t = (w.templates || []).find((x) => x.id === id);
  if (!t) return;
  if (!w.connected) { toast('اربط رقم واتساب أولًا من «ربط الرقم» أعلى الصفحة.', true); return; }
  if (t.meta_status !== 'APPROVED') { toast('لم تعتمد Meta هذا القالب بعد. أرسله للاعتماد ثم حدّث الحالة.', true); return; }
  const offer = t.purpose === 'promotion';
  const counts = w.audiences?.[t.purpose] || {};
  const optedIn = new Set(w.opted_in || []);
  const people = (state.data.users || []).filter((u) => u.role !== 'admin' && u.active);
  const reason = (u) => (!u.phone ? 'لا يوجد رقم هاتف' : offer && !optedIn.has(u.id) ? 'لم يوافق على العروض' : '');
  const groups = Object.entries(AUDIENCE_LABELS).filter(([key]) => key !== 'chosen');
  openDialog({
    title: `إرسال «${t.name}»`,
    submit: 'إرسال',
    body: `<fieldset class="field"><span>إلى من؟</span>
        <label><input type="radio" name="target" value="group" checked /> مجموعة كاملة</label>
        <label><input type="radio" name="target" value="chosen" /> حسابات أختارها بالاسم</label></fieldset>
      <div data-target="group">${field({ name: 'audience', label: offer ? 'المجموعة (الموافقون على العروض فقط)' : 'المجموعة (من لديه رقم هاتف)', options: groups.map(([key, label]) => [key, `${label} (${counts[key] ?? 0})`]) })}</div>
      <div data-target="chosen" hidden>
        <label class="field"><span>ابحث بالاسم أو البريد أو الهاتف</span><input type="search" data-people-search /></label>
        <p class="list-note"><span data-people-count>لم تختر أحدًا بعد.</span></p>
        <div class="people-picker">${people.map((u) => {
          const blocked = reason(u);
          const roles = (u.roles || [u.role]).filter((role) => role !== 'customer' || u.role === 'customer').map((role) => ROLES[role] || role).join('، ');
          return `<label class="people-row" data-search="${h(`${u.name} ${u.email} ${u.phone || ''}`.toLowerCase())}">
            <input type="checkbox" name="user_ids" value="${h(u.id)}" ${blocked ? 'disabled' : ''} />
            <span><b>${h(u.name)}</b><small>${h(roles)} · <bdi>${h(u.phone || u.email)}</bdi>${blocked ? ` · ${h(blocked)}` : ''}</small></span></label>`;
        }).join('')}</div></div>
      <p class="list-note"><span>تصل الرسائل تدريجيًا من 10 صباحًا حتى 9 مساءً بتوقيت عُمان.</span></p>`,
    onOpen: (form) => {
      const sync = () => {
        const target = form.querySelector('[name="target"]:checked').value;
        for (const part of form.querySelectorAll('[data-target]')) part.hidden = part.dataset.target !== target;
      };
      for (const radio of form.querySelectorAll('[name="target"]')) radio.addEventListener('change', sync);
      form.querySelector('[data-people-search]').addEventListener('input', (event) => {
        const q = event.target.value.trim().toLowerCase();
        for (const row of form.querySelectorAll('.people-row')) row.hidden = Boolean(q) && !row.dataset.search.includes(q);
      });
      form.querySelector('.people-picker').addEventListener('change', () => {
        const count = form.querySelectorAll('[name="user_ids"]:checked').length;
        form.querySelector('[data-people-count]').textContent = count ? `اخترت ${count} حساب.` : 'لم تختر أحدًا بعد.';
      });
    },
    onSubmit: async (data) => {
      const chosen = data.get('target') === 'chosen';
      const ids = data.getAll('user_ids').map(String);
      if (chosen && !ids.length) throw new Error('اختر حسابًا واحدًا على الأقل.');
      const result = await post(`/api/admin/whatsapp/templates/${id}/broadcast`, chosen ? { user_ids: ids } : { audience: data.get('audience') });
      toast(`ستصل الرسالة إلى ${result.recipients} مستلم تدريجيًا خلال ساعات الإرسال.${result.left_out ? ` لم تُرسل لـ ${result.left_out} لعدم توفر الشروط.` : ''}`);
    },
  });
}

const bankAccount = (b) => (b.bank_iban || b.bank_account_number
  ? `<bdi>${h(b.bank_account_number || b.bank_iban)}</bdi>${b.bank_account_number && b.bank_iban ? `<small dir="ltr">${h(b.bank_iban)}</small>` : ''}<small>${h(b.bank_account_name)} · ${h(b.bank_name)}</small>` : pill('بيانات الحساب ناقصة', 'warn'));

/** A provider's request to be paid into a new account, beside the account in use. */
function payoutRequestsPanel() {
  const requests = state.data.payoutAccountRequests || [];
  if (!requests.length) return '';
  const account = (name, bank, number, iban) => `<bdi>${h(number)}</bdi>${iban ? `<small dir="ltr">${h(iban)}</small>` : ''}<small>${h(name)} · ${h(bank)}</small>`;
  return panel('طلبات تغيير الحساب البنكي لمقدمي الخدمات', `<p>لا تُستخدم الحسابات الجديدة في التحويلات حتى تعتمدها. تأكد من صاحب الحساب قبل الموافقة.</p>
    ${table(['مقدم الخدمة', 'الحساب الحالي', 'الحساب المطلوب', 'تاريخ الطلب', ''], requests.map((r) => `<tr><td>${h(r.provider)}</td>
      <td>${account(r.current_account_name, r.current_bank_name, r.current_account_number, r.current_iban)}</td>
      <td>${account(r.account_name, r.bank_name, r.account_number, r.iban)}</td><td>${h(String(r.created_at).slice(0, 10))}</td>
      <td class="actions">${btn('اعتماد', 'payout-request-approve', { id: r.id }, 'primary')}${btn('رفض', 'payout-request-reject', { id: r.id }, 'danger')}</td></tr>`))}`);
}

/** Everything that can be transferred today, one row per bank transfer. */
const payoutStatementRows = () => [
  ...state.data.payoutBalances.map((b) => ({ ...b, kind: 'قاعة', payee: b.venue })),
  ...state.data.serviceBalances.map((b) => ({ ...b, kind: 'خدمة', payee: b.provider_name, currency: 'OMR' })),
].filter((b) => b.remaining > 0).map((b) => ({
  'النوع': b.kind,
  'المستفيد': b.payee,
  'صاحب الحساب': b.bank_account_name || '',
  'البنك': b.bank_name || '',
  'الآيبان': b.bank_iban || '',
  'رقم الحساب': b.bank_account_number || '',
  'المبلغ': b.remaining,
  'العملة': b.currency,
}));

/** Hold period text; the administrator sets it in the payout settings. */
function holdPeriodText(days = Number(state.data.platformSettings?.payout_hold_days) || 2) {
  return days === 2 ? 'يومين' : days <= 10 ? `${days} أيام` : `${days} يومًا`;
}

const isBankMuscat = (name) => /مسقط|muscat/i.test(String(name || ''));

/** Bank files carry Latin text, so the Arabic bank names people pick are written in English there. */
const BANK_NAMES_EN = {
  'بنك مسقط': 'Bank Muscat', 'البنك الوطني العُماني': 'National Bank of Oman', 'بنك صحار': 'Sohar International Bank',
  'بنك ظفار': 'Bank Dhofar', 'بنك العز الإسلامي': 'Alizz Islamic Bank', 'بنك عُمان العربي': 'Oman Arab Bank',
  'بنك نزوى': 'Bank Nizwa', 'الأهلي بنك': 'Ahli Bank', 'بنك المشرق': 'Mashreq Bank',
  'بنك ستاندرد تشارترد': 'Standard Chartered Bank', 'بنك HSBC عُمان': 'HSBC Bank Oman', 'بنك قطر الوطني': 'Qatar National Bank',
  'بنك الإسكان العُماني': 'Oman Housing Bank', 'بنك أبوظبي الأول': 'First Abu Dhabi Bank', 'بنك بيروت': 'Bank Beirut',
  'بنك ملي إيران': 'Bank Melli Iran', 'بنك صادرات إيران': 'Bank Saderat Iran', 'بنك ستيت بنك أوف إنديا': 'State Bank of India',
};
const bankNameEn = (name) => BANK_NAMES_EN[String(name || '').trim()] || String(name || '');

/**
 * Everyone owed money now, split for bank bulk files: Bank Muscat accounts go in the within-bank file,
 * other Omani banks in the other-banks file. Payees without an account cannot be paid and are listed apart.
 */
function bankPayees() {
  const d = state.data;
  const all = [
    ...d.payoutBalances.map((b) => ({ kind: 'venue', id: b.venue_id, payee: b.venue, ...b })),
    ...d.serviceBalances.map((b) => ({ kind: 'provider', id: b.provider_id, payee: b.provider_name, currency: 'OMR', ...b })),
  ].filter((b) => b.remaining > 0);
  const ready = [];
  const missing = [];
  for (const b of all) {
    const within = isBankMuscat(b.bank_name);
    const account = String((within ? b.bank_account_number || b.bank_iban : b.bank_iban || b.bank_account_number) || '').replace(/\s+/g, '');
    if (!account || !b.bank_name || !b.bank_account_name || b.currency !== 'OMR') missing.push(b);
    else ready.push({ ...b, within, account, holder: b.bank_account_name });
  }
  return { ready, missing };
}

/** The transfer reference: the payee's account number (H-20003, S-30001), and the venue for owners. */
function bankReference(b) {
  const code = b.kind === 'venue' ? codeOf(b.owner_id, 'owner') : codeOf(b.id, 'provider');
  const fallback = `${b.kind === 'venue' ? 'V' : 'P'}-${b.id}`;
  return `ONS-${code ? (b.kind === 'venue' ? `${code}-${b.id}` : code) : fallback}`.slice(0, 35);
}

/** A bulk transfer sheet: the debit account and totals on top, one row per beneficiary below. */
async function downloadBankFile(scope) {
  const settings = state.data.platformSettings;
  if (!settings.payout_debit_account) throw new Error('حدد حساب الخصم من «إعدادات التحويل» أولًا.');
  const rows = bankPayees().ready.filter((b) => b.within === (scope === 'within'));
  if (!rows.length) throw new Error(scope === 'within' ? 'لا توجد مبالغ مستحقة لحسابات في بنك مسقط.' : 'لا توجد مبالغ مستحقة لحسابات في بنوك أخرى.');
  if (!window.writeXlsxFile) throw new Error('تعذر تحميل مكتبة Excel. أعد تحميل الصفحة وحاول مجددًا.');
  const total = Math.round(rows.reduce((sum, b) => sum + b.remaining, 0) * 1000) / 1000;
  const cell = (value) => (value === null ? null : typeof value === 'number' ? { value, type: Number, format: '0.000' } : { value: String(value), type: String });
  const bold = (value) => ({ value, type: String, fontWeight: 'bold' });
  const header = ['Sl No', 'Beneficiary Name', scope === 'within' ? 'Beneficiary Account No' : 'Beneficiary IBAN / Account No',
    ...(scope === 'within' ? [] : ['Beneficiary Bank']), 'Amount (OMR)', 'Payment Details', 'Reference'];
  const data = [
    ['Debit Account No', 'Debit Account Name', 'Value Date', 'Number of Transfers', 'Total Amount (OMR)'].map(bold),
    [settings.payout_debit_account, settings.payout_debit_name || '', today(), rows.length, total].map(cell),
    [null],
    header.map(bold),
    ...rows.map((b, index) => [
      index + 1, b.holder, b.account, ...(scope === 'within' ? [] : [bankNameEn(b.bank_name)]), b.remaining,
      settings.payout_narration || 'Ons payout', bankReference(b),
    ].map(cell)),
  ];
  const blob = await window.writeXlsxFile([{ sheet: scope === 'within' ? 'Within Bank' : 'Other Banks', columns: header.map(() => ({ width: 26 })), data }]).toBlob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `ons-bank-muscat-${scope === 'within' ? 'within-bank' : 'other-banks'}-${today()}.xlsx`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function payouts() {
  const d = state.data;
  const owners = d.payoutBalances.map((b) =>
    `<tr><td>${h(b.venue)}<small>${h(b.owner)}${codeTag(b.owner_id, 'owner')}</small></td><td>${bankAccount(b)}</td><td>${money(b.earned, b.currency)}</td><td>${money(b.held, b.currency)}</td><td>${money(b.transferred, b.currency)}</td><td>${money(b.remaining, b.currency)}</td>
     <td class="actions">${b.remaining > 0 ? btn('تسجيل تحويل', 'owner-payout', { id: b.venue_id }, 'primary') : ''}${btn('تعديل الحساب', 'edit-venue', { id: b.venue_id })}</td></tr>`);
  const providers = d.serviceBalances.map((b) =>
    `<tr><td>${h(b.provider_name)}${codeTag(b.provider_id, 'provider')}</td><td>${bankAccount(b)}</td><td>${money(b.net, 'OMR')}</td><td>${money(b.held, 'OMR')}</td><td>${money(b.transferred, 'OMR')}</td><td>${money(b.remaining, 'OMR')}</td>
     <td class="actions">${b.remaining > 0 ? btn('تسجيل تحويل', 'service-payout', { id: b.provider_id }, 'primary') : ''}${btn('تعديل الحساب', 'provider-payout-account', { id: b.provider_id })}</td></tr>`);
  const recent = [
    ...d.ownerPayouts.map((p) => `<tr><td>${h(p.venue)}</td><td>${money(p.amount, p.currency)}</td><td>${h(p.transfer_date)}</td><td>${h(p.reference)}</td></tr>`),
    ...d.servicePayouts.map((p) => `<tr><td>${h(p.provider_name)}</td><td>${money(p.amount, 'OMR')}</td><td>${h(p.transfer_date)}</td><td>${h(p.reference)}</td></tr>`),
  ];
  const payable = payoutStatementRows().length > 0;
  return `${head('التحويلات المالية', payable ? '<button class="btn primary" type="button" data-action="export-payouts">كشف التحويل (Excel)</button>' : '')}
    ${panel('استرداد المبالغ للعملاء', `<p>ثواني لا تُرجع المبالغ تلقائيًا. عندما يصبح للعميل مبلغ مستحق، حوّله من حساب المنصة إلى حسابه البنكي، ثم سجّل مرجع التحويل من صفحة الحجز.</p>
      <p>في دفعات OMPAY يعود المبلغ للبطاقة تلقائيًا من صفحة الحجز.</p>
      <p>${pill(`${refundsDue()} بانتظار التحويل`, refundsDue() ? 'warn' : 'ok')}</p>`)}
    ${payoutRequestsPanel()}
    ${bankFilesPanel()}
    <p class="list-note"><span>${`تصبح المستحقات قابلة للتحويل بعد ${holdPeriodText()} من انتهاء المناسبة إذا لم يعترض العميل.`}</span></p>
    ${panel('أرصدة أصحاب القاعات', table(['القاعة والمالك', 'الحساب البنكي', 'المستحق', 'موقوف مؤقتًا', 'المحوَّل', 'المتاح للتحويل', ''], owners, 'لا توجد أرصدة.'))}
    ${panel('أرصدة مقدمي الخدمات', table(['المزوّد', 'الحساب البنكي', 'الصافي', 'موقوف مؤقتًا', 'المحوَّل', 'المتاح للتحويل', ''], providers, 'لا توجد أرصدة.'))}
    ${panel('آخر التحويلات', table(['الجهة', 'المبلغ', 'التاريخ', 'المرجع'], recent, 'لا توجد تحويلات.'))}`;
}

function types() {
  const d = state.data;
  return `${head('أنواع القاعات', '<button class="btn primary" type="button" data-action="new-type">نوع جديد</button>')}${panel('', table(['النوع', 'الحالة', ''], d.venueTypes.map((t) =>
    `<tr><td>${h(t.name)}</td><td>${t.active ? pill('ظاهر', 'ok') : pill('مخفي', 'warn')}</td><td class="actions">${btn(t.active ? 'إخفاء' : 'إظهار', 'toggle-type', { name: t.name, active: t.active ? '0' : '1' })}${btn('تعديل الاسم', 'rename-type', { name: t.name })}${btn('حذف', 'delete-type', { name: t.name }, 'danger')}</td></tr>`)))}`;
}

function markets() {
  const d = state.data;
  const phoneOf = (m) => (m.phone_dial ? `<bdi dir="ltr">+${h(m.phone_dial)}</bdi> · ${h(m.phone_length)} أرقام · يبدأ بـ ${h([...String(m.phone_starts)].join(' أو '))}` : '<span style="color:var(--muted)">غير محدد</span>');
  return `${head('الأسواق والضرائب', btn('إضافة دولة', 'add-market'))}${panel('', `<p style="color:var(--muted)">الدولة المفعّلة تظهر لعملائها، ويسجّل أهلها بأرقام هواتفهم حسب رمزها وعدد أرقامها. إذا فعّلت أكثر من دولة تظهر قائمة لاختيار رمز الدولة بجانب رقم الهاتف.</p>${table(['السوق', 'العملة', 'الضريبة', 'رقم الهاتف', 'الحالة', ''], d.markets.map((m) =>
    `<tr><td>${h(m.name)}</td><td>${h(m.currency_code)}</td><td>${h(m.tax)}%</td><td>${phoneOf(m)}</td><td>${m.active ? pill('مفعّل', 'ok') : pill('متوقف', 'warn')}</td>
     <td class="actions">${btn('تعديل', 'edit-tax', { code: m.code })}${btn(m.active ? 'إيقاف' : 'تفعيل', 'toggle-market', { code: m.code, active: m.active ? '0' : '1' })}</td></tr>`))}`)}`;
}

function commissions() {
  const d = state.data;
  const rows = (d.providerCategoryTypes || []).map((category) =>
    `<tr><td><strong>${h(category.name)}</strong><small>${h(category.key)}</small></td>
     <td>${h(category.commission_rate ?? 10)}%</td>
     <td>${category.active ? pill('ظاهر', 'ok') : pill('مخفى', 'warn')}</td>
     <td>${btn('تعديل العمولة', 'edit-provider-category', { key: category.key })}</td></tr>`);
  return `${head('عمولات تخصصات مقدمي الخدمات')}${panel('', table(['التخصص', 'العمولة', 'الحالة', ''], rows, 'لا توجد تخصصات مسجلة.'))}`;
}

let PROVIDER_CATEGORY_LABELS = {
  photography: 'التصوير',
  hospitality: 'الضيافة',
  wedding_cars: 'تأجير وتزيين السيارات',
};

/** Why customers cannot see a service; empty when it is visible. */
function hiddenServiceReason(service) {
  const d = state.data;
  const provider = d.providerCommissions.find((item) => item.id === service.provider_id);
  if (!provider) return 'الحساب ليس مقدم خدمة';
  if (!provider.active) return 'حساب المقدم معطل';
  if (provider.rate === null || provider.rate === undefined) return 'لا توجد نسبة عمولة للمقدم';
  if (!d.providerCategories.some((item) => item.user_id === service.provider_id && item.category === service.category)) return 'التخصص غير مضاف للمقدم';
  if ((d.providerCategoryTypes || []).some((item) => item.key === service.category && !item.active)) return 'التخصص مخفي من إدارة التخصصات';
  if (service.review_state === 'pending_new') return 'بانتظار موافقة الإدارة';
  if (service.review_state === 'rejected') return 'مرفوضة، بانتظار تعديل المقدم';
  return service.active ? '' : 'الخدمة متوقفة';
}

/** New services and changes to published ones that wait for an administrator. */
const waitingServices = () => (state.data.providerServices || []).filter((s) => s.review_state === 'pending_new' || s.pending_edit);

const SERVICE_VALUE = {
  category: (value) => PROVIDER_CATEGORY_LABELS[value] || value,
  price: (value) => money(value, 'OMR'),
  cancellation_policy: (value) => (value === 'deadline' ? 'قابل للاسترداد قبل الموعد' : 'غير قابل للاسترداد'),
  cancellation_days: (value) => (Number(value) === 1 ? 'يوم واحد' : Number(value) <= 10 ? `${value} أيام` : `${value} يومًا`),
};
const serviceValue = (key, value) => (SERVICE_VALUE[key] ? SERVICE_VALUE[key](value) : String(value ?? '') || '—');

function serviceReviewPanel() {
  const items = waitingServices();
  if (!items.length) return '';
  return panel(`خدمات بانتظار المراجعة (${items.length})`, `<p>لا تظهر الخدمة الجديدة للعملاء قبل اعتمادها، وتبقى الخدمة المنشورة كما هي حتى تعتمد تعديلها.</p>${table(['الخدمة', 'المقدم', 'الطلب', 'التاريخ', ''], items.map((s) =>
    `<tr><td><strong>${h(s.name)}</strong><small>${h(PROVIDER_CATEGORY_LABELS[s.category] || s.category)} · ${money(s.price, 'OMR')}</small></td><td>${h(s.provider_name)}</td>
     <td>${s.review_state === 'pending_new' ? pill('خدمة جديدة', 'warn') : pill('طلب تعديل', 'warn')}</td>
     <td>${h(String(s.pending_edit?.submitted_at || s.updated_at).slice(0, 10))}</td>
     <td class="actions">${btn('مراجعة', 'review-service', { id: s.id }, 'primary')}</td></tr>`))}`);
}

function serviceReviewDialog(id) {
  const s = (state.data.providerServices || []).find((item) => item.id === id);
  if (!s || !(s.review_state === 'pending_new' || s.pending_edit)) return toast('لم يعد هذا الطلب متاحًا.', true);
  const keys = ['category', 'name', 'description', 'vehicle_type', 'decoration_package', 'price', 'start', 'end', 'cancellation_policy', 'cancellation_days'];
  const labels = { category: 'النوع', name: 'الاسم', description: 'الوصف', vehicle_type: 'نوع السيارة', decoration_package: 'باقة الزينة', price: 'السعر',
    start: 'وقت البداية', end: 'وقت النهاية', cancellation_policy: 'سياسة الإلغاء', cancellation_days: 'مهلة الإلغاء' };
  const body = s.review_state === 'pending_new'
    ? `<p>خدمة جديدة من <b>${h(s.provider_name)}</b>. لن تظهر للعملاء قبل اعتمادها.</p>
      <dl class="kv">${keys.filter((key) => String(s[key] ?? '') !== '').map((key) => `<dt>${h(labels[key])}</dt><dd>${h(serviceValue(key, s[key]))}</dd>`).join('')}</dl>
      <p>${s.requested_active ? 'طلب المقدم أن تظهر للعملاء فور الاعتماد.' : 'طلب المقدم أن تبقى متوقفة بعد الاعتماد.'}</p>`
    : `<p>طلب <b>${h(s.provider_name)}</b> تعديل «${h(s.name)}». يرى العملاء البيانات الحالية حتى تعتمد التعديل.</p>
      ${table(['البيان', 'الحالي', 'المطلوب'], s.pending_edit.changes.map((c) =>
        `<tr><td>${h(c.label)}</td><td>${h(serviceValue(c.key, c.from))}</td><td><b>${h(serviceValue(c.key, c.to))}</b></td></tr>`))}`;
  openDialog({
    title: s.review_state === 'pending_new' ? 'مراجعة خدمة جديدة' : 'مراجعة تعديل خدمة',
    body: `${body}<div class="actions" style="margin-top:12px">${btn('اعتماد', 'approve-service', { id }, 'primary')}${btn('رفض', 'reject-service', { id }, 'danger')}</div>`,
  });
}

function servicesTable(services, emptyText, withProvider = false) {
  return table(['الخدمة', ...(withProvider ? ['المقدم'] : []), 'التصنيف', 'السعر', 'الحالة', 'الإجراء'], services.map((s) =>
    `<tr><td><strong>${h(s.name)}</strong><small>${h(s.description || '')}</small></td>${withProvider ? `<td>${h(s.provider_name)}</td>` : ''}
     <td>${h(PROVIDER_CATEGORY_LABELS[s.category] || s.category)}</td><td>${money(s.price, 'OMR')}</td>
     <td>${hiddenServiceReason(s) ? `${pill('لا تظهر للعملاء', 'bad')}<small>${h(hiddenServiceReason(s))}</small>` : pill('ظاهرة للعملاء', 'ok')}</td>
     <td class="actions">${btn('تعديل', 'edit-provider-service', { provider: s.provider_id, service: s.id })}${btn(s.active ? 'تعطيل' : 'تفعيل', 'toggle-provider-service', { provider: s.provider_id, service: s.id, active: s.active ? '0' : '1' }, s.active ? 'danger' : 'primary')}${btn('حذف', 'delete-provider-service', { provider: s.provider_id, service: s.id }, 'danger')}</td></tr>`), emptyText);
}

function providerApplicationsPanel() {
  const applications = state.data.providerApplications || [];
  return panel(`طلبات مقدمي الخدمات (${applications.filter((item) => item.status === 'pending').length})`, table(['المتقدم', 'التخصص', 'البنك والحساب', 'السجل التجاري', 'الحالة', ''], applications.map((a) =>
    `<tr><td><strong>${h(a.provider_full_name)}</strong><small>${h(a.account_email)} · <span dir="ltr">${h(a.phone)}</span></small></td>
     <td>${h(PROVIDER_CATEGORY_LABELS[a.service_type] || a.service_type)}</td>
     <td>${h(a.bank_name)}<small><span dir="ltr">${h(a.bank_account_number)}</span> · ${h(a.account_holder_english)}</small></td>
     <td>${a.has_commercial_record ? h(a.commercial_record_number) : 'لا يوجد'}</td>
     <td>${a.status === 'pending' ? pill('بانتظار الموافقة', 'warn') : a.status === 'approved' ? pill('مقبول', 'ok') : `${pill('مرفوض', 'bad')}<small>${h(a.rejection_reason)}</small>`}</td>
     <td class="actions">${a.status === 'pending' ? `${btn('موافقة', 'approve-provider-application', { id: a.id }, 'primary')}${btn('رفض', 'reject-provider-application', { id: a.id }, 'danger')}` : ''}</td></tr>`), 'لا توجد طلبات مقدمي خدمات.'));
}

function providers() {
  const d = state.data;
  const q = String(state.filters.providerSearch || '').trim().toLowerCase();
  const providersList = d.providerCommissions.filter((p) =>
    !q || `${p.name} ${p.email || ''} ${p.phone || ''}`.toLowerCase().includes(q));
  const serviceList = paginate('services', d.providerServices.filter((item) =>
    !q || `${item.name} ${item.provider_name || ''} ${item.provider_email || ''}`.toLowerCase().includes(q)));
  const pendingPortfolio = (d.providerPortfolio || []).filter((item) => item.status === 'pending');
  const pendingReviews = (d.serviceReviewModeration || []).filter((item) => item.status === 'pending');
  return `${head('مقدمو الخدمات', '<div class="account-export-actions"><button class="btn" type="button" data-action="export-providers-excel">تصدير Excel</button><button class="btn" type="button" data-action="export-providers-pdf">تصدير PDF</button><button class="btn" type="button" data-action="manage-provider-categories">إدارة التخصصات</button><button class="btn primary" type="button" data-action="new-provider">إضافة مقدم خدمة</button></div>')}
    ${providerApplicationsPanel()}
    <div class="provider-toolbar"><label class="field"><span>البحث عن مقدم خدمة</span><input type="search" data-provider-search value="${h(state.filters.providerSearch || '')}" placeholder="الاسم أو البريد أو الهاتف" /></label></div>
    ${panel('', table(['المقدم', 'التخصصات', 'الخدمات', 'الحالة', ''], providersList.map((p) => {
      const categories = d.providerCategories.filter((item) => item.user_id === p.id).map((item) => PROVIDER_CATEGORY_LABELS[item.category] || item.category);
      const services = d.providerServices.filter((item) => item.provider_id === p.id);
      const hidden = services.filter((item) => hiddenServiceReason(item));
      const reasons = [...new Set(hidden.map(hiddenServiceReason))];
      const missingRate = p.rate === null || p.rate === undefined;
      return `<tr><td><strong>${h(p.name)}</strong><small>${h(p.email || '')}${p.phone ? ` · ${h(p.phone)}` : ''}</small></td>
        <td>${categories.length ? categories.map((category) => pill(category)).join(' ') : pill('غير محدد', 'warn')}</td>
        <td>${h(p.services_count || 0)} إجمالي${p.active_services_count ? ` · ${h(p.active_services_count)} نشطة` : ''}${hidden.length ? `<small>${h(hidden.length)} لا تظهر للعملاء: ${reasons.map(h).join('، ')}</small>` : !services.length && missingRate ? '<small>لا توجد نسبة عمولة للمقدم</small>' : ''}</td>
        <td>${p.active ? pill('نشط', 'ok') : pill('غير نشط', 'bad')}</td>
        <td class="actions">${missingRate ? btn('اعتماد المقدم', 'approve-provider', { id: p.id }, 'primary') : ''}${btn('تعديل', 'edit-provider', { id: p.id })}${btn(p.active ? 'تعطيل' : 'تفعيل', 'toggle-provider', { id: p.id, active: p.active ? '0' : '1' }, p.active ? 'danger' : 'primary')}
        ${btn('إضافة وإدارة الخدمات', 'provider-services', { id: p.id })}${ompayButton('provider', p.id, p.name)}</td></tr>`;
    }), 'لا يوجد مقدمو خدمات مطابقون.'))}
    ${serviceReviewPanel()}
    ${panel(`الخدمات (${d.providerServices.length})`, servicesTable(serviceList.items, 'لا توجد خدمات مطابقة.', true) + serviceList.pager)}
    ${panel(`صور أعمال بانتظار الاعتماد (${pendingPortfolio.length})`, table(['المقدم', 'الصورة', 'الخدمة', ''], pendingPortfolio.map((item) =>
      `<tr><td>${h(item.provider_name)}</td><td><a href="${h(item.path)}" target="_blank" rel="noopener"><img src="${h(item.path)}" alt="${h(item.name)}" style="width:90px;height:58px;object-fit:cover;border-radius:6px" /></a><small>${h(item.name)}</small></td>
       <td>${h(item.service_name || 'عام')}</td><td class="actions">${btn('اعتماد', 'approve-provider-portfolio', { id: item.id }, 'primary')}${btn('رفض', 'reject-provider-portfolio', { id: item.id }, 'danger')}</td></tr>`), 'لا توجد صور بانتظار الاعتماد.'))}
    ${panel(`تقييمات الخدمات بانتظار الاعتماد (${pendingReviews.length})`, table(['العميل والمقدم', 'الخدمة', 'التقييم', ''], pendingReviews.map((item) =>
      `<tr><td>${h(item.customer_name)}<small>${h(item.provider_name)}</small></td><td>${h(item.service_name)}</td><td style="white-space:normal">${h(item.rating)} نجوم${aspectScores(item.criteria)}<small>${h(item.message)}</small></td>
       <td class="actions">${btn('اعتماد', 'approve-service-review', { id: item.booking_id }, 'primary')}${btn('رفض', 'reject-service-review', { id: item.booking_id }, 'danger')}</td></tr>`), 'لا توجد تقييمات بانتظار الاعتماد.'))}`;
}

const CARD_GATEWAYS = { thawani: 'ثواني', ompay: 'OMPAY' };

/** The button that links a venue or a provider to their OMPAY settlement account, marked when linked. */
function ompayButton(kind, id, name) {
  const linked = (state.data.ompayPayees || []).some((item) => item.kind === kind && item.subject_id === id);
  return btn(linked ? 'حساب OMPAY ✓' : 'حساب OMPAY', 'ompay-payee', { kind, id, name });
}

/** Which gateway customers pay by card through, and whether card payment is on at all. */
function cardGatewayPanel() {
  const { enabled = false, live = false, simulated_paid: simulated = 0 } = state.thawani || {};
  const active = state.data.cardGateway?.key || 'thawani';
  const other = active === 'ompay' ? 'thawani' : 'ompay';
  const otherReady = other === 'ompay' ? state.ompay?.configured : state.thawani?.configured;
  return panel('الدفع بالبطاقة', `<p>البوابة المستخدمة: <b>${h(CARD_GATEWAYS[active])}</b> · ${live ? pill('دفع حقيقي', 'warn') : pill('بيئة الاختبار', 'ok')}</p>
      <p>${enabled ? pill('الدفع بالبطاقة مفعّل', 'ok') : pill('الدفع بالبطاقة متوقف', 'warn')}</p>
      <p>${live ? `عند التفعيل يدفع العميل حجوزات القاعات والخدمات بالبطاقة في صفحة ${h(CARD_GATEWAYS[active])}، وتُخصم أموال حقيقية.` : `عند التفعيل ينتقل العميل إلى صفحة ${h(CARD_GATEWAYS[active])} التجريبية للدفع. لا تُحصَّل أموال حقيقية.`}</p>
      <p>تبديل البوابة لا يمس الدفعات السابقة: تبقى كل دفعة واستردادها على البوابة التي دُفعت بها.</p>
      ${simulated ? `<p>${pill('تنبيه', 'warn')} <span>حجوزات دُفعت بالمحاكاة سابقًا ولم تُحصَّل أموالها، ولا تدخل في المستحقات:</span> <b>${h(simulated)}</b></p>` : ''}
      <div class="actions">${btn(enabled ? 'إيقاف الدفع بالبطاقة' : 'تفعيل الدفع بالبطاقة', 'toggle-thawani', { enable: enabled ? '0' : '1' }, enabled ? '' : 'primary')}
      ${otherReady ? btn(`التحويل إلى ${CARD_GATEWAYS[other]}`, 'switch-gateway', { gateway: other }) : `<small>للتحويل إلى ${h(CARD_GATEWAYS[other])} احفظ مفاتيحها أولًا.</small>`}</div>`);
}

function thawaniPanel() {
  const { configured = false, live = false } = state.thawani || {};
  return panel(live ? 'ثواني - دفع حقيقي' : 'ثواني - بيئة الاختبار', `<p>${configured ? pill('المفاتيح محفوظة', 'ok') : pill('المفاتيح غير محفوظة', 'warn')}</p>
      <p>ثواني لا تعيد الأموال تلقائيًا: كل استرداد تحويل بنكي من حساب المنصة يُسجَّل بمرجعه.</p>
      <button class="btn" type="button" data-action="configure-thawani">إعداد مفاتيح ثواني</button>
      ${configured ? btn('اختبار الاتصال', 'test-thawani', {}) : ''}`);
}

/** OMPAY splits each payment: the owner's or provider's net share goes straight to their OMPAY account. */
function ompayPanel() {
  const { configured = false, live = false, webhook_url: hook = '' } = state.ompay || {};
  const linked = (state.data.ompayPayees || []).length;
  return panel(live ? 'OMPAY - دفع حقيقي' : 'OMPAY - بيئة الاختبار', `<p>${configured ? pill('المفاتيح محفوظة', 'ok') : pill('المفاتيح غير محفوظة', 'warn')}</p>
      <p>تُقسَم كل دفعة عند الدفع: صافي صاحب القاعة أو مقدم الخدمة (الإيجار بعد العمولة) يذهب إلى حسابه في OMPAY ويصله بعد يوم عمل، وتبقى العمولة في حساب المنصة.</p>
      <p>استرداد الإيجار عند الإلغاء يعود للبطاقة تلقائيًا ويُخصم من تسويات صاحبه القادمة.</p>
      <p>من ليس له حساب في OMPAY تبقى مستحقاته في حساب المنصة وتُحوَّل له بملف بنك مسقط كالمعتاد. الحسابات المربوطة: <b>${linked}</b></p>
      ${hook ? `<p>عنوان الإشعارات: <code dir="ltr">${h(hook)}</code></p>` : ''}
      <div class="actions"><button class="btn" type="button" data-action="configure-ompay">إعداد مفاتيح OMPAY</button>
      ${configured ? `${btn('اختبار الاتصال', 'test-ompay', {})}${btn('ربط الإشعارات بالموقع', 'ompay-webhook', {})}` : ''}</div>`);
}

/** Money Thawani collected without a matching booking: late or different from the amount asked for. */
function unappliedPayments() {
  const items = (state.data.thawaniPayments || []).filter((item) => item.status !== 'paid');
  if (!items.length) return '';
  return panel('دفعات تحتاج إرجاعًا', table(['الحجز', 'المبلغ', 'السبب', 'التاريخ', ''], items.map((item) =>
    `<tr><td>${h(item.booking_id)}</td><td>${money(item.amount, 'OMR')}</td><td>${item.status === 'late' ? 'وصلت بعد إغلاق الحجز' : 'لا تطابق مبلغ الحجز'}</td><td>${h(String(item.paid_at).slice(0, 10))}</td>
     <td>${item.refund_status === 'done' ? pill('أُعيد المبلغ', 'ok') : item.refund_status === 'processing' ? pill('الاسترداد قيد المعالجة', 'warn') : btn('إرجاع المبلغ', 'refund-unapplied', { id: item.session_id }, 'danger')}</td></tr>`)));
}

function payments() {
  const d = state.data;
  return `${head('بوابات وعمليات الدفع', '<button class="btn primary" type="button" data-action="new-gateway">بوابة جديدة</button>')}
    ${cardGatewayPanel()}
    ${thawaniPanel()}
    ${ompayPanel()}
    ${unappliedPayments()}
    ${panel('بوابات الدفع', table(['الاسم', 'النوع', 'الحالة', ''], d.paymentGateways.map((g) =>
      `<tr><td>${h(g.name)}</td><td>${h(GATEWAYS[g.provider] || g.provider)}</td><td>${g.active ? pill('مفعّلة', 'ok') : pill('متوقفة', 'warn')}</td>
       <td class="actions">${btn(g.active ? 'إيقاف' : 'تفعيل', 'toggle-gateway', { id: g.id, active: g.active ? '0' : '1' })}${btn('حذف', 'delete-gateway', { id: g.id }, 'danger')}</td></tr>`), 'لا توجد بوابات.'))}
    ${panel('آخر عمليات الدفع', table(['الحجز', 'المبلغ', 'الطريقة', 'الحالة', 'التاريخ'], d.paymentAttempts.slice(0, 60).map((a) =>
      `<tr><td>${h(a.booking_id)}</td><td>${money(a.amount, a.currency)}</td><td>${h(PAYMENT_METHODS[a.provider] || a.provider)}</td><td>${h(a.status)}</td><td>${h(String(a.created_at).slice(0, 10))}</td></tr>`), 'لا توجد عمليات.'))}`;
}

function legal() {
  const docs = state.data.legalDocuments || {};
  const origin = h(globalThis.location?.origin || '');
  const saved = (date) => (date ? h(String(date).slice(0, 10)) : 'لم يُنشر بعد');
  // Each document has an Arabic and an English version; users see the one for the language they chose.
  // Each version has a public page (for the app stores and visitors) on the main site.
  const link = (key, en) => `<a href="/legal/${h(key)}${en ? '?lang=en' : ''}" target="_blank" rel="noopener" title="${origin}/legal/${h(key)}${en ? '?lang=en' : ''}">${en ? 'English ↗' : 'العربية ↗'}</a>`;
  const list = sortedLegal();
  return `${head('المستندات القانونية', '<button class="btn primary" type="button" data-action="new-legal">مستند جديد</button>')}${panel('', `<p style="color:var(--muted)">يرى المستخدم النسخة التي تطابق اللغة التي اختارها. إذا لم تُكتب النسخة الإنجليزية بعد تظهر العربية. المستند المخفي لا يظهر لأحد ولا تعمل صفحته العامة.</p>${table(['#', 'المستند', 'لمن يظهر', 'أين يظهر', 'الحالة', 'العربية', 'English', 'الرابط العام', ''], list.map(([key, d], index) =>
    `<tr><td>${index + 1}</td><td style="white-space:normal"><strong>${h(d.title)}</strong>${d.title_en ? `<small dir="ltr">${h(d.title_en)}</small>` : ''}${d.builtin ? '<small>مستند أساسي</small>' : ''}</td>
      <td style="white-space:normal">${h(labelsOf(d.audience, SHOWN_TO_LABELS))}</td><td style="white-space:normal">${h(labelsOf(d.placements, PLACEMENT_LABELS))}</td>
      <td>${d.active ? pill('ظاهر', 'ok') : pill('مخفي', 'warn')}</td>
      <td>${saved(docs[key]?.updated_at)}<br>${btn('تحرير بالعربية', 'edit-legal', { key, lang: 'ar' })}${SUGGESTED_LEGAL_KEYS.includes(key) ? btn('تعبئة بالنص المقترح', 'suggest-content', { target: key }) : ''}</td>
      <td>${saved(docs[key]?.updated_at_en)}<br>${btn('Edit in English', 'edit-legal', { key, lang: 'en' })}</td>
      <td>${d.active ? `${link(key, false)}<br>${link(key, true)}` : '<small>مخفي</small>'}</td>
      <td class="actions">${index ? btn('↑', 'move-legal', { key, direction: 'up' }) : ''}${index < list.length - 1 ? btn('↓', 'move-legal', { key, direction: 'down' }) : ''}${btn('الإعدادات', 'legal-settings', { key })}${btn(d.active ? 'إخفاء' : 'إظهار', 'toggle-legal', { key })}${d.builtin ? '' : btn('حذف', 'delete-legal', { key }, 'danger')}</td></tr>`), 'لا توجد مستندات.')}`)}`;
}

function legalMeta(d) {
  return { title: d.title, title_en: d.title_en || '', audience: d.audience || [], placements: d.placements || [], active: d.active !== false };
}

function legalSettingsDialog(key) {
  const d = key ? state.data.legalDocuments?.[key] : null;
  openDialog({
    title: d ? `إعدادات «${d.title}»` : 'مستند قانوني جديد',
    body: `${field({ name: 'title', label: 'عنوان المستند', value: d?.title, required: true })}
      ${field({ name: 'title_en', label: 'العنوان بالإنجليزية (اختياري)', value: d?.title_en || '' })}
      ${checkGroup('audience', 'لمن يظهر', SHOWN_TO_LABELS, d?.audience || Object.keys(SHOWN_TO_LABELS))}
      ${checkGroup('placements', 'أين يظهر رابطه', PLACEMENT_LABELS, d?.placements || ['settings', 'footer'])}
      <p class="list-note"><span>«الزوار» من لم يسجّل الدخول. «أسفل الصفحات العامة» يظهر للزوار فقط. «نموذج الحجز» يظهر تحت زر إرسال طلب الحجز.</span></p>
      <label class="check"><input type="checkbox" name="active" ${!d || d.active ? 'checked' : ''} /> <span>المستند ظاهر</span></label>
      ${d ? '' : '<p class="list-note"><span>بعد الحفظ اكتب نص المستند من «تحرير بالعربية».</span></p>'}`,
    onOpen: (form) => form.querySelector('input[name="title_en"]')?.setAttribute('dir', 'ltr'),
    onSubmit: async (form) => {
      const body = {
        title: String(form.get('title')).trim(), title_en: String(form.get('title_en') || '').trim(),
        audience: form.getAll('audience'), placements: form.getAll('placements'), active: form.get('active') === 'on',
      };
      if (!body.audience.length) throw new Error('اختر فئة واحدة على الأقل يظهر لها المستند.');
      await api(d ? `/api/admin/legal-documents/${key}` : '/api/admin/legal-documents', { method: d ? 'PATCH' : 'POST', body });
      toast('تم حفظ المستند.');
    },
  });
}

function settings() {
  const s = state.data.platformSettings || {};
  const settingField = (label, name, value, type = 'text', extra = {}) => field({ name, label, type, value: String(value ?? ''), required: true, ...extra });
  const toggle = (label, name, checked) => `<label class="settings-toggle"><input type="checkbox" name="${h(name)}" ${checked ? 'checked' : ''}/><span><strong>${h(label)}</strong></span></label>`;
  return `${head('إعدادات النظام')}
    <section class="panel backup-panel"><h2>النسخ الاحتياطي لقاعدة البيانات</h2>
      <p>ينزّل نسخة كاملة من قاعدة البيانات الآن: الحسابات والقاعات والحجوزات والمدفوعات والمحتوى. احفظها على جهازك أو في تخزين سحابي خاص، لأن النسخ اليومية التلقائية محفوظة على نفس الخادم. الصور المرفوعة غير مشمولة.</p>
      <p><strong>الملف فيه بيانات العملاء الشخصية، فلا ترسله لأحد ولا تحفظه في مكان مشترك.</strong></p>
      <button class="btn primary" type="button" data-action="download-backup">تنزيل نسخة احتياطية الآن</button></section>
    <section class="panel restore-panel"><h2>استرجاع نسخة احتياطية</h2>
      <p>يستبدل كل بيانات الموقع الحالية بما في نسخة نزّلتها سابقًا. استخدمه فقط عند الضرورة، مثل حذف بيانات بالخطأ أو تلفها.</p>
      <p>يمر الاسترجاع بثلاث خطوات: رفع الملف وفحصه، ثم مراجعة ما سيُفقد، ثم التأكيد بكلمة وكلمة المرور. لا يتغير شيء قبل الخطوة الأخيرة.</p>
      <button class="btn danger" type="button" data-action="restore-backup">استرجاع نسخة احتياطية…</button></section>
    <form class="settings-form" data-settings-form novalidate>
      <section class="panel"><h2>إعدادات عامة</h2><p>تعرض هذه الصفحة الإعدادات السارية. راجعها قبل الحفظ؛ لن تُفعّل القيم القديمة غير المطبّقة تلقائيًا.</p>
        <div class="row">
          ${settingField('اسم المنصة في رأس الصفحة', 'platform_name', s.platform_name)}
          ${settingField('بريد الدعم في نموذج التواصل', 'support_email', s.support_email, 'email')}
          ${field({ name: 'default_language', label: 'اللغة الافتراضية للزائر الجديد', options: [['ar','العربية'],['en','English']], value: s.default_language })}
        </div><p>بريد الدعم الافتراضي محلي وغير ظاهر للعملاء؛ استبدله ببريد حقيقي لإظهاره.</p><p>المنطقة الزمنية يحددها سوق القاعة، وتستخدم الخدمات توقيت مسقط؛ تغييرها من هنا غير متاح حاليًا.</p></section>
      <section class="panel"><h2>الحسابات والأمان</h2><div class="settings-toggle-grid">
        ${toggle('السماح بإنشاء حسابات جديدة', 'allow_registration', s.allow_registration)}
        ${toggle('إلزام توثيق البريد عند إنشاء الحساب', 'require_email_verification', s.require_email_verification)}
        ${toggle('السماح بالتسجيل والدخول برقم الهاتف (رمز على واتساب)', 'phone_signup', s.phone_signup)}
        ${toggle('إلزام توثيق رقم الهاتف برمز واتساب عند إنشاء الحساب', 'require_phone_verification', s.require_phone_verification)}
        ${toggle('تفعيل وضع الصيانة', 'maintenance_mode', s.maintenance_mode)}
      </div><div class="row">
        ${settingField('مدة الجلسة بالأيام', 'session_days', s.session_days, 'number')}
        ${settingField('حد محاولات تسجيل الدخول', 'login_attempt_limit', s.login_attempt_limit, 'number')}
        ${settingField('أقل طول لكلمة المرور', 'password_min_length', s.password_min_length, 'number', { min: 8, max: 32, step: 1 })}
      </div>${phoneVerificationNote(s)}</section>
      <section class="panel"><h2>التحقق بخطوتين للمدير</h2>
        <p>فعّل التحقق باستخدام تطبيق مصادقة، واحتفظ برموز الاسترداد في مكان آمن.</p>
        ${state.data.adminTwoFactor?.enabled
          ? btn('إيقاف التحقق بخطوتين', 'disable-two-factor', {}, 'danger')
          : state.data.adminTwoFactor?.encryption_configured
            ? btn('تفعيل التحقق بخطوتين', 'setup-two-factor')
            : '<p>يجب إعداد مفتاح التشفير على الخادم قبل التفعيل.</p>'}
      </section>
      <section class="panel"><h2>جلسات المدير</h2>
        <p>تظهر جلسات حسابك النشطة فقط. معلومات المتصفح غير متاحة للجلسات القديمة.</p>
        ${table(['الجهاز أو المتصفح', 'بدأت الجلسة', 'تنتهي الجلسة', ''], (state.data.adminSessions || []).map((s) =>
          `<tr><td>${h(s.user_agent || translateText('غير معروف'))}</td><td dir="ltr">${h(s.created_at)}</td>
          <td dir="ltr">${h(new Date(s.expires_at * 1000).toISOString())}</td>
          <td>${s.is_current ? pill('الجلسة الحالية', 'ok') : btn('إنهاء الجلسة', 'revoke-admin-session', { id: s.display_id }, 'danger')}</td></tr>`))}
      </section>
      <section class="panel"><h2>الحجوزات والخدمات</h2><div class="settings-toggle-grid">
        ${toggle('اعتماد القاعات الجديدة المضافة مباشرةً تلقائيًا', 'auto_approve_venues', s.auto_approve_venues)}
        ${toggle('اعتماد الحجوزات تلقائيًا', 'auto_approve_bookings', s.auto_approve_bookings)}
        ${toggle('السماح بإلغاء الحجوزات الجديدة', 'allow_cancellations', s.allow_cancellations)}
        ${toggle('تفعيل حجوزات خدمات المناسبات', 'service_booking_enabled', s.service_booking_enabled)}
      </div><p>تظل تعديلات القاعات المنشورة خاضعة لموافقة المدير. تطبّق مهلة الإلغاء الأشد على الحجوزات الجديدة القابلة للاسترداد فقط؛ صفر يعني عدم إضافة مهلة عامة.</p><p>يُلغى الطلب تلقائيًا ويُفتح تاريخه إذا انتهت مهلة الرد أو الدفع. يطبّق تغيير المهل على الطلبات والموافقات التالية فقط.</p>
      <div class="row">${settingField('مهلة الإلغاء العامة بالأيام', 'cancellation_window_days', s.cancellation_window_days, 'number')}
        ${settingField('مهلة رد صاحب القاعة أو مقدم الخدمة (ساعة)', 'owner_response_hours', s.owner_response_hours, 'number', { min: 1, max: 720, step: 1 })}
        ${settingField('مهلة الدفع بعد الموافقة (ساعة)', 'payment_hours', s.payment_hours, 'number', { min: 1, max: 720, step: 1 })}
        ${settingField('عدد صور أعمال مقدم الخدمة', 'max_provider_portfolio_images', s.max_provider_portfolio_images, 'number')}
        ${settingField('حجم ملف صورة العمل (ميغابايت)', 'max_provider_upload_mb', s.max_provider_upload_mb, 'number')}</div></section>
      <section class="panel"><h2>الإشعارات والتواصل</h2><div class="settings-toggle-grid">
        ${toggle('إشعار الإدارة عند حجز جديد', 'notify_admin_new_booking', s.notify_admin_new_booking)}
        ${toggle('إشعار الإدارة عند إضافة قاعة', 'notify_admin_new_venue', s.notify_admin_new_venue)}
        ${toggle('إشعار الإدارة عند رسالة دعم', 'notify_admin_support', s.notify_admin_support)}
        ${toggle('إشعار صاحب القاعة بتغير الحجز', 'notify_owner_booking', s.notify_owner_booking)}
        ${toggle('إشعار العميل بتغير حالة الحجز', 'notify_customer_status', s.notify_customer_status)}
        ${toggle('إرسال إشعارات الحجوزات بالبريد أيضًا', 'notify_email', s.notify_email)}
      </div></section>
      <div class="settings-actions"><button class="btn primary" type="submit">حفظ إعدادات النظام</button></div>
     </form>
    ${testDataPanel()}
    ${launchResetPanel()}`;
}

/** Clears everything made while trying the platform, for the real launch. */
function launchResetPanel() {
  return panel('تهيئة المنصة للإطلاق', `<p>تحذف كل الحسابات ما عدا حسابات المدير، وكل القاعات والخدمات والحجوزات والمدفوعات والتقييمات والرسائل والإشعارات، والصور والملفات المرفوعة عليها.</p>
    <p>يبقى كما هو: حساب المدير، وإعدادات النظام، وربط الدفع وواتساب والقوالب، وصفحات المحتوى والأسئلة والمدونة، والمستندات القانونية، وأنواع القاعات والمرافق وبنود التقييم والباقات.</p>
    <p>تُحفظ نسخة احتياطية كاملة من قاعدة البيانات قبل الحذف. وأنصح أيضًا بتنزيل نسخة احتياطية إلى جهازك قبلها.</p>
    <p>${btn('تهيئة المنصة للإطلاق', 'launch-reset', {}, 'danger')}</p>`);
}

/** Sample venues and services for trying the site and the app before launch. */
function testDataPanel() {
  const t = state.data.testData || {};
  const body = t.active
    ? `<p>موجودة منذ ${h(String(t.created_at || '').slice(0, 10))}: ${h(t.venues)} قاعات و${h(t.services)} خدمات، وعليها ${h(t.bookings)} حجوزات. تظهر للعملاء وقبل كل اسم «[تجربة]».</p>
      <div class="table-wrap"><table><tbody>
        <tr><th>حساب صاحب القاعات التجريبي</th><td dir="ltr">${h(t.owner_email)}</td></tr>
        <tr><th>حساب مقدم الخدمات التجريبي</th><td dir="ltr">${h(t.provider_email)}</td></tr>
      </tbody></table></div>
      <p>كلمة المرور هي التي اخترتها عند الإنشاء. الحذف يمسح القاعات والخدمات والحسابين وكل الحجوزات التي سُجلت عليها.</p>
      <p>${btn('حذف البيانات التجريبية', 'remove-test-data', {}, 'danger')}</p>`
    : `<p>أنشئ 10 قاعات و10 خدمات تجريبية لتجربة الموقع والتطبيق قبل الإطلاق، ومعها حساب صاحب قاعات وحساب مقدم خدمات تختار كلمة مرورهما. احذفها كلها بضغطة واحدة متى انتهيت.</p>
      <p>${btn('إنشاء بيانات تجريبية', 'create-test-data', {}, 'primary')}</p>`;
  return panel('البيانات التجريبية', body);
}

// ---------- Discount codes, invite a friend, chat review ----------

/** Loads a page's own list once; the page draws again when it arrives. */
function lazy(key, path, pick) {
  if (state[key] === undefined) {
    state[key] = null;
    api(path).then((data) => { state[key] = pick(data); render(); }).catch((error) => { state[key] = undefined; toast(error.message, true); });
  }
  return state[key];
}

function promos() {
  const codes = lazy('promoCodes', '/api/admin/promo-codes', (data) => data.promoCodes);
  const referral = lazy('referralSettings', '/api/admin/referral', (data) => data.referral);
  const money0 = (value) => money(value, 'OMR');
  const rows = (codes || []).map((p) => `<tr><td><strong dir="ltr">${h(p.code)}</strong><small>${h(p.label || '')}</small></td>
    <td>${p.funded_by === 'platform' ? pill('المنصة', 'ok') : pill(`صاحب القاعة${p.owner_name ? ` · ${p.owner_name}` : ''}`)}</td>
    <td>${p.kind === 'percent' ? `${p.value}%${p.max_discount ? ` (حتى ${money0(p.max_discount)})` : ''}` : money0(p.value)}${p.min_price ? `<small>من ${money0(p.min_price)}</small>` : ''}</td>
    <td>${h(p.venue_name || 'كل القاعات')}</td><td>${p.uses}${p.max_uses ? ` / ${p.max_uses}` : ''}</td>
    <td>${h(p.starts_on || '—')} ← ${h(p.ends_on || '—')}</td><td>${p.active ? pill('يعمل', 'ok') : pill('متوقف', 'warn')}</td>
    <td class="actions">${p.funded_by === 'platform' ? btn('تعديل', 'promo-edit', { id: p.id }) : ''}${btn(p.active ? 'إيقاف' : 'تشغيل', 'promo-toggle', { id: p.id, active: p.active ? '0' : '1' })}</td></tr>`);
  const referralBody = !referral ? empty('جارٍ التحميل…') : `<p>${referral.enabled ? pill('مفعّل', 'ok') : pill('متوقف', 'warn')}
      مكافأة كل طرف: <b>${money0(referral.amount)}</b> · صلاحية الكود: <b>${referral.valid_days}</b> يومًا</p>
    <p>دعوات مسجلة: <b>${referral.invited}</b> · مكافآت صُرفت: <b>${referral.rewarded}</b></p>
    <p>يحصل الداعي والمدعو كلٌّ على كود خصم شخصي تدفعه المنصة، بعد أول حجز مدفوع للمدعو تمر مناسبته دون إلغاء. لا يتجاوز الخصم عمولة المنصة، فلا يتأثر صاحب القاعة.</p>
    <div class="actions">${btn('تعديل', 'referral-edit', {}, 'primary')}</div>`;
  return `${head('أكواد الخصم ودعوة صديق', btn('+ كود خصم من المنصة', 'promo-new', {}, 'primary'))}
    ${panel('دعوة صديق', referralBody)}
    ${panel('الأكواد', `<p>كود المنصة لا يتجاوز عمولتها في الحجز، فيصل لصاحب القاعة كامل مستحقه. كود صاحب القاعة يخفض سعره هو.</p>
      ${codes ? table(['الكود', 'الممول', 'الخصم', 'القاعة', 'الاستخدام', 'الفترة', 'الحالة', ''], rows, 'لا أكواد بعد.') : empty('جارٍ التحميل…')}`)}`;
}

function promoDialog(id) {
  const p = id ? (state.promoCodes || []).find((item) => item.id === id) : null;
  const venueOptions = [['', 'كل القاعات'], ...state.data.venues.filter((v) => v.status === 'active').map((v) => [v.id, v.name])];
  openDialog({
    title: p ? `تعديل الكود ${p.code}` : 'كود خصم من المنصة',
    body: `${p ? '' : field({ name: 'code', label: 'الكود (حروف إنجليزية كبيرة وأرقام وشرطة)', required: true, placeholder: 'WELCOME10' })}
      ${field({ name: 'label', label: 'وصف قصير', value: p?.label || '' })}
      ${field({ name: 'kind', label: 'النوع', value: p?.kind || 'percent', options: [['percent', 'نسبة %'], ['fixed', 'مبلغ ثابت']] })}
      ${field({ name: 'value', label: 'القيمة', type: 'number', step: '0.1', min: 0, required: true, value: p?.value ?? '' })}
      ${field({ name: 'max_discount', label: 'أقصى خصم للنسبة (0 = بلا حد)', type: 'number', min: 0, value: p?.max_discount ?? 0 })}
      ${field({ name: 'min_price', label: 'أقل سعر للحجز', type: 'number', min: 0, value: p?.min_price ?? 0 })}
      ${field({ name: 'max_uses', label: 'عدد مرات الاستخدام (0 = بلا حد)', type: 'number', min: 0, step: '1', value: p?.max_uses ?? 0 })}
      ${p ? '' : field({ name: 'venue_id', label: 'القاعة', options: venueOptions })}
      ${field({ name: 'starts_on', label: 'يبدأ في', type: 'date', value: p?.starts_on || '' })}
      ${field({ name: 'ends_on', label: 'ينتهي في', type: 'date', value: p?.ends_on || '' })}`,
    submit: p ? 'حفظ' : 'إنشاء',
    successMessage: p ? 'حُفظ الكود.' : 'أُنشئ الكود.',
    onSubmit: async (form) => {
      const value = (name) => String(form.get(name) ?? '').trim();
      const body = { label: value('label'), kind: value('kind'), value: Number(value('value')), max_discount: Number(value('max_discount') || 0),
        min_price: Number(value('min_price') || 0), max_uses: Number(value('max_uses') || 0), starts_on: value('starts_on'), ends_on: value('ends_on') };
      const result = p
        ? await api(`/api/admin/promo-codes/${p.id}`, { method: 'PATCH', body })
        : await post('/api/admin/promo-codes', { ...body, code: value('code').toUpperCase(), venue_id: value('venue_id') });
      state.promoCodes = result.promoCodes;
    },
  });
}

function referralDialog() {
  const r = state.referralSettings || { enabled: false, amount: 5, valid_days: 180 };
  openDialog({
    title: 'إعداد دعوة صديق',
    body: `${field({ name: 'enabled', label: 'الحالة', value: r.enabled ? '1' : '0', options: [['1', 'مفعّل'], ['0', 'متوقف']] })}
      ${field({ name: 'amount', label: 'مكافأة كل طرف (ر.ع)', type: 'number', step: '0.5', min: 0.5, required: true, value: r.amount })}
      ${field({ name: 'valid_days', label: 'صلاحية كود المكافأة (أيام)', type: 'number', min: 7, max: 730, step: '1', required: true, value: r.valid_days })}`,
    successMessage: 'حُفظ الإعداد.',
    onSubmit: async (form) => {
      const result = await api('/api/admin/referral', { method: 'PUT', body: { enabled: form.get('enabled') === '1', amount: Number(form.get('amount')), valid_days: Number(form.get('valid_days')) } });
      state.referralSettings = result.referral;
    },
  });
}

function chatFlags() {
  const data = lazy('chatFlagData', '/api/admin/chat-flags', (result) => result);
  if (!data) return `${head('مراقبة المحادثات')}${panel('', empty('جارٍ التحميل…'))}`;
  const suspended = table(['الحساب', 'المحاولات', 'أُوقف في', ''], data.suspended.map((s) => `<tr><td>${h(s.name)}${codeTag(s.user_id)}</td><td>${s.strikes}</td>
    <td>${h(String(s.updated_at).replace('T', ' ').slice(0, 16))}</td><td class="actions">${btn('إعادة المحادثة', 'chat-restore', { id: s.user_id }, 'primary')}</td></tr>`), 'لا حسابات موقوفة.');
  const flags = table(['الحساب', 'الرسالة المحجوبة', 'السبب', 'الوقت', ''], data.flags.map((f) => `<tr><td>${h(f.name)}${codeTag(f.user_id)}<small>محاولات: ${f.strikes}${f.suspended ? ' · موقوف' : ''}</small></td>
    <td>${h(f.body)}</td><td>${h(f.reasons.join('، '))}</td><td>${h(String(f.created_at).replace('T', ' ').slice(0, 16))}</td>
    <td class="actions">${f.conversation_id ? btn('عرض المحادثة', 'chat-view', { id: f.conversation_id }) : ''}</td></tr>`), 'لم تُحجب رسائل بعد.');
  return `${head('مراقبة المحادثات', btn('تحديث', 'chat-flags-reload'))}
    ${panel('حسابات أوقفت محادثتها', `<p>تُوقف المحادثة تلقائيًا بعد المحاولة الثالثة لمشاركة رقم أو بريد أو رابط قبل تأكيد الحجز ودفعه.</p>${suspended}`)}
    ${panel('الرسائل المحجوبة', `<p>لم تصل هذه الرسائل للطرف الآخر. راجعها لتعرف إن كان الحجب صحيحًا.</p>${flags}`)}`;
}

async function chatViewDialog(id) {
  const { conversation } = await api(`/api/admin/chat/${id}`);
  openDialog({
    title: `${conversation.title} · ${conversation.subtitle || ''}`,
    body: `<div class="chat-review">${conversation.messages.map((m) => `<p><b>${m.from === 'customer' ? 'العميل' : m.from === 'partner' ? 'الشريك' : 'النظام'}</b>
      <small>${h(String(m.created_at).replace('T', ' ').slice(0, 16))}</small><br>${m.kind === 'quote' && m.quote ? `عرض سعر: ${money(m.quote.price, 'OMR')} · ${h(m.quote.date)} · ${h(m.quote.package)}` : h(m.body)}</p>`).join('') || empty('لا رسائل.')}</div>`,
  });
}

function audit() {
  return `${head('سجل النشاط')}${panel('', table(['الإجراء', 'المنفّذ', 'الوقت'], state.data.audit.map((a) =>
    `<tr><td>${h(a.action)}</td><td>${h(a.actor || 'النظام')}</td><td>${h(String(a.created_at).replace('T', ' ').slice(0, 19))}</td></tr>`)))}`;
}

function render() {
  // The whole layout is rebuilt, so keep the sidebar where the administrator left it.
  const sidebarScroll = $('.sidebar')?.scrollTop || 0;
  $('#app').innerHTML = state.user && state.data ? layoutView() : loginView();
  translateTree($('#app'));
  const sidebar = $('.sidebar');
  if (!sidebar) return;
  sidebar.scrollTop = sidebarScroll;
  $('.nav button.active')?.scrollIntoView({ block: 'nearest' });
}

// ---------- dialogs ----------

/** The administrator grants the customer part of the rent or price, or nothing. */
function disputeDialog(booking, max, currency, path) {
  openDialog({
    title: 'قرار اعتراض العميل',
    body: `<p><span>سبب الاعتراض</span>: ${h(booking.dispute_reason)}</p>
      <p>اكتب صفرًا لرفض الاعتراض وصرف المستحقات كاملة، أو المبلغ الذي يعود للعميل ويُخصم من المستحقات.</p>
      ${field({ name: 'amount', label: `المبلغ المعاد للعميل (الحد الأعلى ${max} ${currency})`, type: 'number', step: '0.01', min: 0, required: true })}
      ${field({ name: 'reason', label: 'قرار الإدارة (يظهر للطرفين)', type: 'textarea', required: true, rows: 3 })}`,
    submit: 'تأكيد القرار',
    onSubmit: async (form) => {
      if (String(form.get('amount')).trim() === '') throw new Error('أدخل المبلغ، أو صفرًا لرفض الاعتراض.');
      await post(path, { amount: Number(form.get('amount')), reason: String(form.get('reason')).trim() });
      toast('سُجل قرار الاعتراض.');
    },
  });
}

function bookingDialog(id) {
  const b = state.data.bookings.find((item) => item.id === id);
  if (!b) return;
  const kv = [
    ['العميل', `${b.customer}${codeOf(b.customer_id, 'customer') ? ` · ${codeOf(b.customer_id, 'customer')}` : ''} (${b.customer_email})`], ['القاعة', b.venue], ['التاريخ', `${b.date} (${b.start} - ${b.end})`], ['الضيوف', b.guests], ['الباقة', b.package],
    ['السعر', money(b.price, b.currency)], ['الضريبة', money(b.tax, b.currency)], ...(b.cash_deposit > 0 ? [['التأمين (نقدًا لصاحب القاعة)', money(b.cash_deposit, b.currency)]] : []),
    ['الإجمالي', money(b.total, b.currency)], ['العمولة', b.commission_rate === undefined ? '—' : `${b.commission_rate}%`],
    ['حالة الدفع', b.payment_status === 'paid' ? 'مدفوع' : b.payment_status === 'refunded' ? 'مُسترد' : 'غير مدفوع'],
    ...(b.payment_method ? [['طريقة الدفع', PAYMENT_METHODS[b.payment_method] || b.payment_method]] : []),
    ...(b.rejection_reason ? [['سبب الرفض', b.rejection_reason]] : []), ...(b.cancellation_reason ? [['سبب الإلغاء', b.cancellation_reason]] : []),
    ...(b.refund_due > 0 ? [[b.refund_status === 'recorded' ? 'المبلغ المعاد' : 'المبلغ المستحق إرجاعه', money(b.refund_due, b.currency)]] : []),
    ...(b.reschedule_status === 'pending' ? [['طلب تغيير الموعد', b.reschedule_date]] : []),
    ...(b.reschedule_status === 'approved' ? [['الموعد السابق', b.reschedule_from]] : []),
    ...(b.reschedule_status === 'rejected' ? [['رفض تغيير الموعد', b.reschedule_reason]] : []),
    ...(b.dispute_status ? [['اعتراض العميل', b.dispute_reason]] : []), ...(b.dispute_resolution ? [['قرار الإدارة', b.dispute_resolution]] : []), ...(b.rating ? [['تقييم العميل', `${b.rating}/5 ${b.review || ''}`]] : []),
  ];
  const actions = [];
  if (b.status === 'pending') actions.push(btn('قبول الطلب', 'b-approve', { id }, 'primary'), btn('رفض الطلب', 'b-reject', { id }));
  if (b.payment_method === 'bank_transfer' && b.payment_review_status === 'pending_review') actions.push(btn('قبول الإيصال', 'b-verify', { id }, 'primary'), btn('رفض الإيصال', 'b-reject-payment', { id }));
  if (b.dispute_status === 'open') actions.push(btn('قرار اعتراض العميل', 'b-dispute', { id }, 'primary'));
  if (b.status === 'confirmed' && b.reschedule_status === 'pending') {
    actions.push(btn('الموافقة على الموعد الجديد', 'b-reschedule-approve', { id }, 'primary'), btn('رفض تغيير الموعد', 'b-reschedule-reject', { id }));
  }
  const online = thawaniPayment(id);
  // A card payment is refunded through the gateway once, so a later amount is returned by hand and recorded here.
  const byHand = online?.refund_status === 'done';
  if (online?.refund_status === 'processing') actions.push(pill('الاسترداد قيد المعالجة', 'warn'));
  else if (b.refund_status === 'due' && b.refund_due > 0) actions.push(btn(online?.gateway === 'ompay' && !byHand ? 'إرجاع المبلغ للعميل' : 'تسجيل تحويل المبلغ للعميل', online && !byHand ? 'b-return-due' : 'b-record-refund', { id }, 'primary'));
  else if (b.payment_status === 'paid' && !b.refund_status) actions.push(btn('استرداد الحجز', 'b-refund', { id }, 'danger'));
  openDialog({
    title: `الحجز ${b.id}`,
    body: `<dl class="kv">${kv.map(([k, v]) => `<dt>${h(k)}</dt><dd>${h(v)}</dd>`).join('')}</dl>
      ${b.payment_receipt && b.payment_review_status ? `<p>إيصال التحويل:</p><img class="receipt" src="${h(b.payment_receipt)}" alt="إيصال التحويل" />` : ''}
      <div class="actions" style="margin-top:12px">${actions.join('') || '<span class="empty">لا توجد إجراءات متاحة.</span>'}</div>`,
  });
}

/** Says plainly whether money will move before an administrator confirms. */
function bankFilesPanel() {
  const settings = state.data.platformSettings;
  const { ready, missing } = bankPayees();
  const within = ready.filter((b) => b.within);
  const other = ready.filter((b) => !b.within);
  const sum = (rows) => money(Math.round(rows.reduce((total, b) => total + b.remaining, 0) * 100) / 100, 'OMR');
  return panel('ملفات التحويل الجماعي · بنك مسقط', `<p>حساب الخصم: ${settings.payout_debit_account
      ? `<b>${h(settings.payout_debit_name || '—')}</b> · <span dir="ltr">${h(settings.payout_debit_account)}</span>` : pill('غير محدد', 'warn')}
      · مدة احتجاز المستحقات: <b>${holdPeriodText()}</b> بعد المناسبة</p>
    <p>داخل بنك مسقط: <b>${within.length}</b> (${sum(within)}) · البنوك الأخرى: <b>${other.length}</b> (${sum(other)})</p>
    ${missing.length ? `<p class="form-error" style="display:block">لا يمكن إدراج ${missing.length} لعدم اكتمال بيانات الحساب البنكي: ${missing.map((b) => h(b.payee)).join('، ')}</p>` : ''}
    <p>صدّر الملفين وارفعهما في خدمات الشركات لدى بنك مسقط. بعد تنفيذ البنك للتحويل اضغط «تأكيد تحويل الدفعة» لتسجيلها وإبلاغ المستفيدين.</p>
    <div class="actions">${btn('إعدادات التحويل', 'payout-settings')}
      ${btn('ملف داخل بنك مسقط', 'bank-file', { scope: 'within' }, within.length ? 'primary' : '')}
      ${btn('ملف البنوك الأخرى', 'bank-file', { scope: 'other' }, other.length ? 'primary' : '')}
      ${ready.length ? btn('تأكيد تحويل الدفعة', 'payout-batch', {}, 'primary') : ''}</div>`);
}

/** How many customers wait for money to be transferred back to them. */
function refundsDue() {
  const d = state.data;
  return d.bookings.filter((b) => b.refund_status === 'due' && b.refund_due > 0).length
    + (d.serviceBookings || []).filter((b) => b.refund_status === 'due' && b.payment_status === 'paid').length;
}

/** The bank account a customer gave for refunds, or a note that they have not given one yet. */
function refundAccountMarkup(customer) {
  const account = (state.data.refundAccounts || []).find((item) => item.user_id === customer?.customer_id);
  const contact = [customer?.customer || customer?.customer_name, customer?.customer_email].filter(Boolean).join(' · ');
  if (!account) {
    return `<p class="form-error" style="display:block">لم يضف العميل حسابًا بنكيًا للاسترداد بعد${contact ? ` (${h(contact)})` : ''}. اطلب منه إضافته من «حسابي» ثم عد إلى هنا.</p>`;
  }
  return `<div class="kv-box"><b>حساب العميل للاسترداد</b>
    <dl class="kv"><dt>صاحب الحساب</dt><dd>${h(account.account_name)}</dd><dt>البنك</dt><dd>${h(account.bank_name)}</dd>
    <dt>رقم الحساب</dt><dd dir="ltr">${h(account.account_number)}</dd>${account.iban ? `<dt>IBAN</dt><dd dir="ltr">${h(account.iban)}</dd>` : ''}</dl></div>`;
}

/**
 * Thawani does not return money, so a refund of a card payment is a bank transfer the administrator
 * makes to the customer's account and then records here with its reference.
 */
function refundDialog({ title, amount, currency = 'OMR', path, body = {}, online, bank = false, askForReason = true, transfer = false, customer = null }) {
  // OMPAY returns money to the card by itself; Thawani refunds are bank transfers recorded by hand.
  const toCard = online?.gateway === 'ompay';
  const byTransfer = !toCard && (Boolean(online) || transfer);
  const explain = toCard
    ? `<p>يعود <b>${money(amount, currency)}</b> إلى بطاقة العميل تلقائيًا عبر OMPAY، ويُخصم نصيب صاحب القاعة أو مقدم الخدمة منه من تسوياته القادمة لدى OMPAY.</p>
      <p>يُبلَّغ العميل فور التنفيذ، ولا يمكن التراجع.</p>`
    : `<p>${byTransfer ? 'حوّل المبلغ من حساب المنصة إلى حساب العميل أدناه، ثم اكتب مرجع التحويل. يُبلَّغ العميل فور التسجيل، ولا يمكن التراجع.'
      : bank ? 'دُفع هذا الحجز بتحويل بنكي إلى صاحب القاعة. سيُلغى الحجز ويُسجل الاسترداد فقط، ويُعيد صاحب القاعة المبلغ بنفسه.' : 'دُفع هذا الحجز بالمحاكاة. سيُسجل الاسترداد دون تحويل أموال.'}</p>`;
  openDialog({
    title,
    body: `<p><span>المبلغ</span>: <b>${money(amount, currency)}</b></p>
      ${explain}
      ${byTransfer ? refundAccountMarkup(customer) : ''}
      ${byTransfer ? field({ name: 'reference', label: 'مرجع التحويل البنكي', required: true, placeholder: 'مثال: FT2412345678' }) : ''}
      ${askForReason ? field({ name: 'reason', label: 'سبب الاسترداد (5 أحرف على الأقل)', type: 'textarea', required: true, rows: 3 }) : ''}`,
    submit: toCard ? 'تنفيذ الاسترداد' : byTransfer ? 'تسجيل التحويل' : 'تأكيد الاسترداد',
    preventCloseWhileSubmitting: true,
    onSubmit: async (form) => {
      await post(path, {
        ...body,
        ...(askForReason ? { reason: String(form.get('reason')).trim() } : {}),
        ...(byTransfer ? { reference: String(form.get('reference')).trim() } : {}),
      });
      toast(toCard ? 'طُلب الاسترداد من OMPAY وأُبلغ العميل.' : byTransfer ? 'سُجل التحويل وأُبلغ العميل.' : 'سُجل الاسترداد.');
    },
  });
}

function venueImagePreview(v) {
  const images = [
    ...(v?.image ? [{ path: v.image, name: 'صورة الغلاف الحالية', id: '' }] : []),
    ...(v?.media || []).filter((item) => item.kind === 'image' && item.path !== v.image),
  ];
  if (!images.length) return '';
  return `<section class="venue-edit-images"><h3>الصور الحالية</h3><div class="venue-edit-gallery">${images.map((image) =>
    `<div class="venue-edit-image" data-image-path="${h(image.path)}"><a href="${h(image.path)}" target="_blank" rel="noopener noreferrer"><img src="${h(image.path)}" alt="${h(image.name)}" /></a><span>${h(image.name)}</span><button type="button" class="btn small danger" data-delete-venue-image="${h(image.id)}">حذف الصورة</button></div>`).join('')}</div></section>`;
}

/** The municipal licence, seen only by the owner and the admin: pictures show as thumbnails, PDFs as links.
 * A picture uploaded here by mistake can be moved to the venue's public photos. */
function venueAttachments(v) {
  if (!v) return '';
  const attachments = (v.media || []).filter((item) => item.kind === 'attachment');
  const isImage = (item) => String(item.mime_type || '').startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(item.path || '');
  return `<section class="venue-edit-images"><h3>الترخيص البلدي (يظهر للمالك والمدير فقط)</h3>${attachments.length
    ? `<div class="venue-edit-gallery">${attachments.map((item) => `<div class="venue-edit-image" data-attachment-id="${h(item.id)}">
        <a href="${h(item.path)}" target="_blank" rel="noopener noreferrer">${isImage(item)
          ? `<img src="${h(item.path)}" alt="${h(item.name)}" loading="lazy" />`
          : '<span class="attachment-file">PDF</span>'}</a>
        <span>${h(item.name)}</span>
        ${isImage(item) ? `<button type="button" class="btn small" data-move-venue-attachment="${h(item.id)}">نقل إلى صور القاعة</button>` : ''}
        <button type="button" class="btn small danger" data-delete-venue-attachment="${h(item.id)}">حذف المرفق</button></div>`).join('')}</div>`
    : '<p>لا يوجد ترخيص مرفوع لهذه القاعة.</p>'}</section>`;
}

function venueEditDialog(id) {
  const venue = state.data.venues.find((item) => item.id === id);
  const edit = venue?.pending_edit;
  if (!edit) return toast('لم يعد طلب التعديل متاحًا.', true);
  const labels = {
    name: 'اسم القاعة', governorate: 'المحافظة', city: 'الولاية', area: 'المنطقة', type: 'النوع',
    capacity: 'السعة', price: 'السعر', deposit: 'التأمين', cancellation_policy: 'سياسة الإلغاء',
    cancellation_days: 'مهلة الإلغاء', booking_start: 'وقت الدخول', booking_end: 'وقت الخروج',
    packages: 'الباقات', latitude: 'خط العرض', longitude: 'خط الطول', features: 'المزايا',
    policies: 'سياسات القاعة', offer_title: 'عنوان العرض', offer_description: 'تفاصيل العرض',
    offer_expires_at: 'انتهاء العرض', bank_name: 'البنك', bank_account_name: 'صاحب الحساب',
    bank_iban: 'IBAN', bank_account_number: 'رقم الحساب', setup_complete: 'اكتملت البيانات', policy_answers: 'بنود السياسات',
  };
  const bankChanged = ['bank_name', 'bank_account_name', 'bank_iban', 'bank_account_number']
    .some((key) => edit.fields[key] !== undefined && String(venue[key] ?? '') !== String(edit.fields[key] ?? ''));
  const normalize = (key, value) => key === 'packages' && Array.isArray(value)
    ? value.map(({ included_services, ...item }) => ({
      ...item, ...(included_services && Object.keys(included_services).length ? { included_services } : {}),
    })) : value;
  const format = (key, value) => {
    if (key === 'packages' && Array.isArray(value)) return value.map((item) => {
      const services = Object.entries(item.included_services || {})
        .map(([service, included]) => `${PROVIDER_CATEGORY_LABELS[service] || service}: ${included ? 'مشمول' : 'غير مشمول'}`);
      return [`${item.name} — ${money(item.price, currencyOf(venue))}`, ...(item.includes || []), ...services].join('\n');
    }).join('\n\n');
    if (Array.isArray(value)) return value.join('، ');
    if (key === 'cancellation_policy') return value === 'deadline' ? 'استرداد قبل مهلة محددة' : 'غير قابل للاسترداد';
    if (key === 'policy_answers') return (state.data.venuePolicyItems || []).filter((item) => item.system_key !== 'cancellation')
      .map((item) => `${item.label_ar}: ${policyAnswerText(item, value?.[item.id])}`).join('\n');
    return typeof value === 'object' && value !== null ? JSON.stringify(value, null, 2) : String(value ?? '—');
  };
  const changes = Object.entries(labels).filter(([key]) => JSON.stringify(normalize(key, venue[key])) !== JSON.stringify(normalize(key, edit.fields[key])))
    .map(([key, label]) => `<tr><td>${h(label)}</td><td><pre>${h(format(key, venue[key]))}</pre></td><td><pre>${h(format(key, edit.fields[key]))}</pre></td></tr>`);
  const files = (data) => {
    const images = [
      ...(data.image_path ? [{ path: data.image_path, name: 'الغلاف' }] : []),
      ...(data.media || []).filter((item) => item.kind === 'image' && item.path !== data.image_path),
    ];
    const attachments = (data.media || []).filter((item) => item.kind === 'attachment');
    return `<div class="venue-edit-gallery">${images.map((image) =>
      `<div class="venue-edit-image"><a href="${h(image.path)}" target="_blank" rel="noopener noreferrer"><img src="${h(image.path)}" alt="${h(image.name)}" /></a><span>${h(image.name)}</span></div>`).join('') || '<p>لا توجد صور.</p>'}</div>
      <p>المرفقات: ${attachments.map((item) => `<a href="${h(item.path)}" target="_blank" rel="noopener noreferrer">${h(item.name)}</a>`).join(' · ') || 'لا توجد مرفقات.'}</p>`;
  };
  openDialog({
    title: `مراجعة تعديلات ${venue.name}`,
    body: `<p>البيانات الحالية باقية للزوار حتى اعتماد هذا الطلب. تحقق من التفاصيل والملفات قبل الموافقة.</p>
      ${bankChanged ? '<p class="form-error" style="display:block">يغيّر هذا الطلب الحساب البنكي الذي تُحوَّل إليه مستحقات القاعة. تأكد من صاحب القاعة قبل الاعتماد.</p>' : ''}
      <div class="venue-edit-diff">${table(['الحقل', 'الحالي', 'المطلوب'], changes, 'لا توجد تغييرات في البيانات النصية.')}</div>
      <h3>الموقع الحالي</h3>${venueMapLink(venue.latitude, venue.longitude) || '<p>لا يوجد موقع.</p>'}
      <h3>الموقع المطلوب</h3>${venueMapLink(edit.fields.latitude, edit.fields.longitude) || '<p>لا يوجد موقع.</p>'}
      <h3>الصور والمرفقات الحالية</h3>${files(venue)}
      <h3>الصور والمرفقات المطلوبة</h3>${files({ ...edit.fields, media: edit.media })}
      <button class="btn danger" type="button" data-reject-edit>رفض التعديلات</button>`,
    submit: 'اعتماد التعديلات',
    onSubmit: () => api(`/api/venues/${encodeURIComponent(id)}/edit/approve`, {
      method: 'POST', body: { revision: edit.revision },
    }),
    successMessage: 'تم اعتماد التعديلات.',
    onOpen: (form) => form.querySelector('[data-reject-edit]').addEventListener('click', () =>
      askReason('رفض تعديلات القاعة', 'سبب الرفض', `/api/venues/${encodeURIComponent(id)}/edit/reject`, { revision: edit.revision })),
  });
}

function venueOwnerOptions(users, venue) {
  const owners = users.filter((u) => u.id === venue?.owner_id
    || (u.active && (u.role === 'owner' || u.roles?.includes('owner'))));
  const options = [['', 'إدارة المنصة'], ...owners.map((o) => [o.id, o.name])];
  // The users list is capped, so keep the current owner selectable even when absent from it.
  if (venue?.owner_id && !owners.some((o) => o.id === venue.owner_id)) options.push([venue.owner_id, venue.owner_id]);
  return options;
}

function venueDialog(id) {
  const d = state.data;
  const v = id ? d.venues.find((item) => item.id === id) : null;
  const marketCode = v?.market_code || (d.markets.find((m) => m.code === 'OM') || d.markets[0])?.code || 'OM';
  const types = d.venueTypes.filter((t) => t.active || t.name === v?.type);
  const packages = v?.packages?.length ? v.packages : [{ name: 'الباقة الأساسية', price: 250, includes: ['استخدام القاعة'] }];
  const packagesText = packages.map((p) => `${p.name} | ${p.price} | ${(p.includes || []).join('، ')}`).join('\n');
  openDialog({
    title: v ? 'تعديل القاعة' : 'إضافة قاعة',
    body: `${field({ name: 'name', label: 'اسم القاعة', value: v?.name, required: true })}
      <div class="row">${field({ name: 'market_code', label: 'السوق', value: marketCode, options: d.markets.map((m) => [m.code, m.name]) })}
      ${field({ name: 'governorate', label: 'المحافظة', options: [] })}${field({ name: 'city', label: 'الولاية / المدينة', options: [] })}</div>
      <div class="row">${field({ name: 'area', label: 'المنطقة / الحي', value: v?.area, required: true })}
      ${field({ name: 'type', label: 'نوع القاعة', value: v?.type, options: types.map((t) => [t.name, t.name]) })}
      ${field({ name: 'capacity', label: 'السعة (ضيف)', type: 'number', value: v?.capacity ?? 200, min: 1, required: true })}</div>
      ${field({ name: 'packages', label: 'الباقات (سطر لكل باقة: الاسم | السعر | المحتويات مفصولة بفاصلة)', type: 'textarea', value: packagesText, required: true, rows: 4 })}
      <div class="row">${field({ name: 'deposit', label: 'مبلغ التأمين (0 لبدون تأمين)', type: 'number', step: '0.01', min: 0, value: v?.deposit ?? 0 })}
      ${field({ name: 'cancellation_policy', label: 'سياسة الإلغاء', value: v?.cancellation_policy || 'non_refundable', options: [['non_refundable', 'غير قابل للاسترداد'], ['deadline', 'استرداد قبل مهلة محددة']] })}
      ${field({ name: 'cancellation_days', label: 'أيام مهلة الإلغاء', type: 'number', min: 1, max: 365, value: v?.cancellation_days ?? 1 })}</div>
      <div class="row">${field({ name: 'booking_start', label: 'وقت الدخول', type: 'time', value: v?.booking_start || '17:00', required: true })}
      ${field({ name: 'booking_end', label: 'وقت الخروج', type: 'time', value: v?.booking_end || '23:00', required: true })}</div>
      ${field({ name: 'features', label: 'المزايا (افصل بفاصلة)', value: (v?.features || []).join('، ') })}
      ${policyFields(v)}
      <div class="row">${field({ name: 'latitude', label: 'خط العرض', type: 'number', step: 'any', value: v?.latitude ?? '' })}${field({ name: 'longitude', label: 'خط الطول', type: 'number', step: 'any', value: v?.longitude ?? '' })}</div>
      ${v ? `<section><h3>موقع القاعة المحفوظ</h3>${venueMapLink(v.latitude, v.longitude) || '<p>لم يُحدد موقع لهذه القاعة.</p>'}</section>` : ''}
      <div class="row">${field({ name: 'offer_title', label: 'عنوان العرض', value: v?.offer_title })}${field({ name: 'offer_expires_at', label: 'انتهاء العرض', type: 'date', value: v?.offer_expires_at })}</div>
      ${field({ name: 'offer_description', label: 'تفاصيل العرض', type: 'textarea', value: v?.offer_description, rows: 2 })}
      <div class="row">${field({ name: 'bank_name', label: 'اسم البنك', value: v?.bank_name })}${field({ name: 'bank_account_name', label: 'اسم صاحب الحساب', value: v?.bank_account_name })}${field({ name: 'bank_iban', label: 'IBAN', value: v?.bank_iban })}</div>
      ${field({ name: 'bank_account_number', label: 'رقم الحساب البنكي', value: v?.bank_account_number })}
      <div class="row">${field({ name: 'status', label: 'الحالة', value: v?.status || 'active', options: Object.entries(VENUE_STATUS).map(([k, [l]]) => [k, l]) })}
      ${v ? field({ name: 'owner_id', label: 'المالك', value: v.owner_id || '', options: venueOwnerOptions(d.users, v) }) : ''}
      ${v ? field({ name: 'commission_rate', label: 'نسبة العمولة %', type: 'number', step: '0.01', min: 0, max: 100, value: v.commission_rate }) : ''}</div>
      <label class="check"><input type="checkbox" name="is_featured" ${v?.is_featured ? 'checked' : ''} /> قاعة مميزة</label>
      ${venueImagePreview(v)}
      ${venueAttachments(v)}
      <label class="field"><span>صورة الغلاف</span><input type="file" name="cover" accept="image/jpeg,image/png,image/webp" /></label>
      <label class="field"><span>صور إضافية (حتى 20)</span><input type="file" name="gallery" accept="image/jpeg,image/png,image/webp" multiple /></label>
      <label class="field"><span>ملف الترخيص البلدي (PDF أو صورة)</span><input type="file" name="licence" accept="application/pdf,image/jpeg,image/png,image/webp" /></label>`,
    onOpen: (form) => {
      bindLocation(form, v);
      bindPolicyFields(form);
      form.querySelectorAll('[data-delete-venue-attachment]').forEach((button) => {
        button.addEventListener('click', async () => {
          if (!window.confirm(translateText('هل تريد حذف هذا المرفق؟ يُحفظ الحذف فورًا.'))) return;
          const id = button.dataset.deleteVenueAttachment;
          button.disabled = true;
          try {
            await api(`/api/venues/${encodeURIComponent(v.id)}/attachments/${encodeURIComponent(id)}`, { method: 'DELETE' });
            v.media = (v.media || []).filter((item) => item.id !== id);
            button.closest('[data-attachment-id]')?.remove();
            toast(translateText('تم حذف المرفق.'));
          } catch (error) {
            const errorElement = form.querySelector('.form-error');
            errorElement.textContent = localizedError(error.message);
            errorElement.hidden = false;
            button.disabled = false;
          }
        });
      });
      form.querySelectorAll('[data-move-venue-attachment]').forEach((button) => {
        button.addEventListener('click', async () => {
          if (!window.confirm(translateText('ستظهر هذه الصورة للعملاء ضمن صور القاعة. هل تريد نقلها؟'))) return;
          const id = button.dataset.moveVenueAttachment;
          button.disabled = true;
          try {
            await api(`/api/venues/${encodeURIComponent(v.id)}/attachments/${encodeURIComponent(id)}/to-gallery`, { method: 'POST' });
            v.media = (v.media || []).map((item) => (item.id === id ? { ...item, kind: 'image' } : item));
            button.closest('[data-attachment-id]')?.remove();
            toast(translateText('نُقلت الصورة إلى صور القاعة.'));
          } catch (error) {
            const errorElement = form.querySelector('.form-error');
            errorElement.textContent = localizedError(error.message);
            errorElement.hidden = false;
            button.disabled = false;
          }
        });
      });
      form.querySelectorAll('[data-delete-venue-image]').forEach((button) => {
        button.addEventListener('click', async () => {
          if (!window.confirm(translateText('هل تريد حذف هذه الصورة؟ يُحفظ الحذف فورًا.'))) return;
          const card = button.closest('[data-image-path]');
          const imagePath = card.dataset.imagePath;
          const imageId = button.dataset.deleteVenueImage;
          button.disabled = true;
          try {
            await api(`/api/venues/${encodeURIComponent(v.id)}/${imageId ? `media/${encodeURIComponent(imageId)}` : 'image'}`, {
              method: 'DELETE', ...(imageId ? {} : { body: { image_path: imagePath } }),
            });
            if (v.image === imagePath) v.image = '';
            v.media = (v.media || []).filter((item) => item.kind !== 'image' || item.path !== imagePath);
            card.remove();
            toast(translateText('تم حذف الصورة.'));
          } catch (error) {
            const errorElement = form.querySelector('.form-error');
            errorElement.textContent = localizedError(error.message);
            errorElement.hidden = false;
            button.disabled = false;
          }
        });
      });
    },
    onSubmit: async (form) => {
      // The market select is disabled when editing, so it is absent from the form data.
      const marketValue = form.get('market_code') || v?.market_code;
      const market = d.markets.find((m) => m.code === marketValue);
      const parsed = String(form.get('packages')).split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
        const [name, price, includes = ''] = line.split('|').map((part) => part.trim());
        const amount = Number(price);
        if (!name || !Number.isFinite(amount)) throw new Error(`سطر الباقة غير صالح: ${line}`);
        return { name, price: amount, includes: includes.split(/[,،]/).map((x) => x.trim()).filter(Boolean) };
      });
      if (!parsed.length || parsed.length > 5) throw new Error('أضف من باقة واحدة إلى خمس باقات.');
      const number = (key) => (String(form.get(key)).trim() === '' ? null : Number(form.get(key)));
      const body = {
        name: String(form.get('name')).trim(), market_code: marketValue,
        governorate: market?.code === 'OM' ? form.get('governorate') : '', city: form.get('city'),
        area: String(form.get('area')).trim(), type: form.get('type'), capacity: Number(form.get('capacity')),
        price: Math.min(...parsed.map((p) => p.price)), packages: parsed, deposit: Number(form.get('deposit') || 0),
        cancellation_policy: form.get('cancellation_policy'), cancellation_days: Number(form.get('cancellation_days') || 1),
        booking_start: form.get('booking_start'), booking_end: form.get('booking_end'),
        features: String(form.get('features')).split(/[,،]/).map((x) => x.trim()).filter(Boolean),
        latitude: number('latitude'), longitude: number('longitude'),
        offer_title: String(form.get('offer_title')).trim(), offer_description: String(form.get('offer_description')).trim(), offer_expires_at: String(form.get('offer_expires_at')).trim(),
        bank_name: String(form.get('bank_name')).trim(), bank_account_name: String(form.get('bank_account_name')).trim(), bank_iban: String(form.get('bank_iban')).trim(),
        bank_account_number: String(form.get('bank_account_number') || '').trim(),
        status: form.get('status'), is_featured: form.get('is_featured') === 'on',
        policy_answers: readPolicyFields(form),
      };
      // The server rejects blank bank details, so only send them when filled in.
      for (const key of ['bank_name', 'bank_account_name', 'bank_iban']) if (!body[key]) delete body[key];
      const ownerId = form.get('owner_id') || '';
      if (v && ownerId !== (v.owner_id || '')) body.owner_id = ownerId;
      const saved = v ? await api(`/api/venues/${v.id}`, { method: 'PATCH', body }) : await api('/api/venues', { method: 'POST', body });
      const venueId = saved.venue.id;
      if (v && form.get('commission_rate') !== '' && Number(form.get('commission_rate')) !== Number(v.commission_rate)) {
        await api(`/api/venues/${venueId}/commission`, { method: 'PATCH', body: { commission_rate: Number(form.get('commission_rate')) } });
      }
      const cover = form.get('cover');
      if (cover?.size) await api(`/api/venues/${venueId}/image`, { method: 'POST', body: { data_url: await readFile(cover) } });
      for (const file of form.getAll('gallery').filter((f) => f.size).slice(0, 20)) {
        await api(`/api/venues/${venueId}/media`, { method: 'POST', body: { kind: 'image', name: file.name, data_url: await readFile(file) } });
      }
      const licence = form.get('licence');
      if (licence?.size) {
        await api(`/api/venues/${venueId}/media`, { method: 'POST', body: { kind: 'attachment', name: licence.name, data_url: await readFile(licence) } });
      }
      toast('تم حفظ القاعة.');
    },
  });
}

/** Fills the governorate and city selects from the chosen market's data. */
function bindLocation(form, venue) {
  const markets = state.data.markets;
  const market = form.elements.market_code;
  const governorate = form.elements.governorate;
  const city = form.elements.city;
  const fill = (select, values, selected) => {
    select.innerHTML = values.map((value) => `<option value="${h(value)}" ${value === selected ? 'selected' : ''}>${h(value)}</option>`).join('');
  };
  const update = (initial) => {
    const current = markets.find((m) => m.code === market.value);
    const map = current?.governorates || {};
    const governorates = Object.keys(map);
    governorate.closest('.field').hidden = current?.code !== 'OM';
    fill(governorate, governorates, initial ? venue?.governorate : governorate.value);
    fill(city, map[governorate.value] || [], initial ? venue?.city : undefined);
  };
  market.disabled = Boolean(venue);
  market.addEventListener('change', () => update(false));
  governorate.addEventListener('change', () => fill(city, (markets.find((m) => m.code === market.value)?.governorates || {})[governorate.value] || [], undefined));
  update(true);
}

function adDialog(id) {
  const d = state.data;
  const ad = id ? d.ads.find((a) => a.id === id) : null;
  const venues = d.venues.filter((v) => v.status === 'active' || v.id === ad?.venue_id);
  if (!venues.length) return toast('لا توجد قاعات منشورة للإعلان.', true);
  openDialog({
    title: ad ? 'تعديل الإعلان' : 'إعلان جديد',
    body: `${field({ name: 'venue_id', label: 'القاعة', value: ad?.venue_id, options: venues.map((v) => [v.id, v.name]) })}
      ${field({ name: 'title', label: 'العنوان', value: ad?.title, required: true })}${field({ name: 'description', label: 'الوصف', type: 'textarea', value: ad?.description, rows: 2 })}
      <div class="row">${field({ name: 'placement', label: 'الموضع', value: ad?.placement, options: Object.entries(PLACEMENTS) })}
      ${field({ name: 'status', label: 'الحالة', value: ad?.status || 'active', options: [['active', 'نشط'], ['paused', 'متوقف']] })}</div>
      <div class="row">${field({ name: 'starts_on', label: 'يبدأ في', type: 'date', value: ad?.starts_on || today(), required: true })}${field({ name: 'ends_on', label: 'ينتهي في', type: 'date', value: ad?.ends_on || plus(30), required: true })}</div>
      ${ad?.image_path ? `<p><img class="ad-thumb" src="${h(ad.image_path)}" alt="" /> <label><input type="checkbox" name="remove_image" /> حذف الصورة</label></p>` : ''}
      <label class="field"><span>${ad?.image_path ? 'تغيير صورة الإعلان' : 'صورة الإعلان (اختيارية)'}</span><input type="file" name="image" accept="image/jpeg,image/png,image/webp" /></label>
      <p class="list-note"><span>JPEG أو PNG أو WebP حتى 5 ميغابايت، ويفضل أن تكون عرضية (مثل 1200×600). بدون صورة يظهر الإعلان بصورة القاعة.</span></p>`,
    onSubmit: async (form) => {
      const body = Object.fromEntries(['venue_id', 'title', 'description', 'placement', 'status', 'starts_on', 'ends_on'].map((k) => [k, String(form.get(k)).trim()]));
      const image = form.get('image');
      if (image && image.size) {
        if (image.size > 5 * 1024 * 1024) throw new Error('صورة الإعلان أكبر من 5 ميغابايت.');
        body.image_data_url = await readFile(image);
      } else if (form.get('remove_image')) body.remove_image = true;
      await api(ad ? `/api/ads/${ad.id}` : '/api/ads', { method: ad ? 'PATCH' : 'POST', body });
      toast('تم حفظ الإعلان.');
    },
  });
}

// ---------- site content: questions, blog and home sections ----------

const FAQ_CATEGORY_LABELS = { general: 'عام', booking: 'الحجز والدفع', owners: 'أصحاب القاعات', providers: 'مقدمو الخدمات' };
const HIGHLIGHT_ICON_LABELS = { tag: 'سعر', calendar: 'تقويم', shield: 'أمان', star: 'نجمة', users: 'أشخاص', heart: 'قلب', check: 'علامة صح', support: 'دعم' };

function faqs() {
  const items = state.data.faqs || [];
  // Every question has its own audience; untick a group to hide the question from it.
  return `${head('الأسئلة الشائعة', '<a class="btn" href="/faq" target="_blank" rel="noopener">عرض الصفحة</a><button class="btn primary" type="button" data-action="new-faq">سؤال جديد</button>')}
    <p class="list-note"><span>يظهر كل سؤال مفعّل للفئات المختارة له فقط، في الموقع والتطبيق. الأسئلة الظاهرة للزوار تظهر أيضًا في صفحة <bdi>/faq</bdi> والصفحة الرئيسية.</span></p>
    ${panel('', table(['#', 'السؤال', 'التصنيف', 'لمن يظهر', 'الحالة', ''], items.map((q, index) => `<tr><td>${index + 1}</td><td style="white-space:normal"><strong>${h(q.question)}</strong> ${englishPill(q)}<small style="white-space:pre-line">${h(q.answer)}</small></td>
      <td>${h(FAQ_CATEGORY_LABELS[q.category] || q.category)}</td><td style="white-space:normal">${h(labelsOf(q.audience, SHOWN_TO_LABELS))}</td><td>${q.active ? pill('ظاهر', 'ok') : pill('مخفي', 'warn')}</td>
      <td class="actions">${index ? btn('↑', 'move-faq', { id: q.id, direction: 'up' }) : ''}${index < items.length - 1 ? btn('↓', 'move-faq', { id: q.id, direction: 'down' }) : ''}${btn('تعديل', 'edit-faq', { id: q.id })}${btn('حذف', 'delete-faq', { id: q.id }, 'danger')}</td></tr>`), 'لا توجد أسئلة بعد.'))}`;
}

/** The optional English question and answer, shown to those who chose English. */
const englishQuestionFields = (q, answerLabel) => `<fieldset class="check-group"><legend>بالإنجليزية (اختياري: بدونها يظهر النص العربي لمن اختار الإنجليزية)</legend>
  ${field({ name: 'question_en', label: 'Question', value: q?.question_en || '' })}
  ${field({ name: 'answer_en', label: answerLabel, type: 'textarea', rows: 5, value: q?.answer_en || '' })}</fieldset>`;
const ltrEnglishInputs = (form) => form.querySelectorAll('input[name$="_en"],textarea[name$="_en"]').forEach((input) => input.setAttribute('dir', 'ltr'));
const englishPill = (item) => (item.question_en ? pill('EN', 'ok') : '');

// ---------- venue facilities ----------

const FACILITY_GROUPS = {
  spaces: 'القاعة والمساحات', amenities: 'الخدمات والمرافق العامة', access: 'الوصول والمواقف',
  tech: 'التجهيزات التقنية', comfort: 'الراحة والتكييف', hospitality: 'الضيافة والخدمات',
};

function facilities() {
  const items = state.data.facilities || [];
  const rows = Object.entries(FACILITY_GROUPS).flatMap(([group, label]) => {
    const inGroup = items.filter((item) => item.group === group);
    if (!inGroup.length) return [];
    return [`<tr><th colspan="5" style="text-align:start">${h(label)}</th></tr>`, ...inGroup.map((item) => {
      const index = items.indexOf(item);
      return `<tr><td style="white-space:normal"><strong>${h(item.name)}</strong>${item.name_en ? `<small dir="ltr">${h(item.name_en)}</small>` : ''}</td>
        <td style="white-space:normal"><small>${item.venue_types?.length ? h(item.venue_types.join('، ')) : 'كل الأنواع'}</small></td>
        <td>${item.active ? pill('ظاهر للملاك', 'ok') : pill('مخفي', 'warn')}</td><td>${h(String(item.venues || 0))}</td>
        <td class="actions">${index ? btn('↑', 'move-facility', { id: item.id, direction: 'up' }) : ''}${index < items.length - 1 ? btn('↓', 'move-facility', { id: item.id, direction: 'down' }) : ''}${btn('تعديل', 'edit-facility', { id: item.id })}${btn(item.active ? 'إخفاء' : 'إظهار', 'toggle-facility', { id: item.id })}${btn('حذف', 'delete-facility', { id: item.id }, 'danger')}</td></tr>`;
    })];
  });
  return `${head('مرافق القاعات', '<button class="btn primary" type="button" data-action="new-facility">مرفق جديد</button>')}
    <p class="list-note"><span>هذه القائمة يختار منها أصحاب القاعات في نموذج القاعة، ويرى العميل كل مرفق بلغته. المرفق المخفي لا يظهر للملاك للاختيار، ويبقى في القاعات التي اختارته. حدّد أنواع القاعات ليظهر المرفق لها فقط، أو اتركها فارغة ليظهر لكل الأنواع. حذف المرفق يُبقيه في القاعات التي اختارته كنص كتبه المالك.</span></p>
    ${panel('', table(['المرفق', 'أنواع القاعات', 'الحالة', 'القاعات', ''], rows, 'لا توجد مرافق بعد.'))}`;
}

/** A review's aspect scores by their current names, as it was scored. */
const aspectScores = (criteria) => {
  const names = Object.fromEntries((state.data.reviewCriteria || []).map((item) => [item.id, item.label]));
  const parts = Object.entries(criteria && typeof criteria === 'object' ? criteria : {}).filter(([key]) => names[key]).map(([key, score]) => `${names[key]} ${score}/5`);
  return parts.length ? `<small>${h(parts.join(' · '))}</small>` : '';
};

const REVIEW_SCOPE_LABELS = { venue: 'تقييم القاعات', service: 'تقييم الخدمات' };

/** The aspects customers score, per scope; reviews already written keep the aspects they were scored on. */
function reviewCriteria() {
  const items = state.data.reviewCriteria || [];
  const section = (scope) => {
    const list = items.filter((item) => item.scope === scope);
    const rows = list.map((item, index) => `<tr><td style="white-space:normal"><strong>${h(item.label)}</strong>${item.label_en ? `<small dir="ltr">${h(item.label_en)}</small>` : ''}</td>
      <td>${item.active ? pill('ظاهر للعملاء', 'ok') : pill('مخفي', 'warn')}</td><td>${h(String(item.used || 0))}</td>
      <td class="actions">${index ? btn('↑', 'move-review-criterion', { id: item.id, direction: 'up' }) : ''}${index < list.length - 1 ? btn('↓', 'move-review-criterion', { id: item.id, direction: 'down' }) : ''}${btn('تعديل', 'edit-review-criterion', { id: item.id })}${btn(item.active ? 'إخفاء' : 'إظهار', 'toggle-review-criterion', { id: item.id })}${item.used ? '' : btn('حذف', 'delete-review-criterion', { id: item.id }, 'danger')}</td></tr>`);
    const note = scope === 'service' && !list.some((item) => item.active)
      ? '<p class="list-note"><span>لا توجد بنود ظاهرة، فيقيّم العميل الخدمة بنجوم عامة واحدة.</span></p>' : '';
    return panel(REVIEW_SCOPE_LABELS[scope], `${note}${table(['البند', 'الحالة', 'استُخدم في', ''], rows, 'لا توجد بنود بعد.')}
      <p>${btn('بند جديد', 'new-review-criterion', { scope }, 'primary')}</p>`);
  };
  return `${head('بنود التقييم')}
    <p class="list-note"><span>هذه البنود يقيّمها العميل من نجمة إلى خمس بعد الحجز، والتقييم العام متوسطها. التقييمات السابقة لا تتأثر بأي تغيير: يبقى كل تقييم بالبنود التي قُيّم بها وقتها ودرجته كما هي، والبند الجديد يظهر في التقييمات القادمة فقط. البند المستخدم في تقييمات سابقة لا يُحذف، بل يُخفى، حتى تبقى التقييمات القديمة تعرض اسمه.</span></p>
    ${section('venue')}${section('service')}`;
}

function reviewCriterionDialog(id, scope) {
  const item = id ? (state.data.reviewCriteria || []).find((entry) => entry.id === id) : null;
  const target = item?.scope || scope;
  openDialog({
    title: item ? `تعديل «${item.label}»` : `بند جديد في ${REVIEW_SCOPE_LABELS[target]}`,
    body: `${field({ name: 'label', label: 'اسم البند بالعربية', value: item?.label, required: true })}
      ${field({ name: 'label_en', label: 'الاسم بالإنجليزية', value: item?.label_en || '' })}
      <label class="check"><input type="checkbox" name="active" ${!item || item.active ? 'checked' : ''} /> <span>ظاهر للعملاء في التقييمات الجديدة</span></label>
      ${item?.used ? `<p class="list-note"><span>استُخدم في ${h(String(item.used))} تقييم. تغيير الاسم يظهر في تلك التقييمات أيضًا، ودرجاتها لا تتغير.</span></p>` : ''}`,
    onOpen: (form) => form.querySelector('input[name="label_en"]')?.setAttribute('dir', 'ltr'),
    onSubmit: async (form) => {
      const body = { scope: target, label: String(form.get('label')).trim(), label_en: String(form.get('label_en') || '').trim(), active: form.get('active') === 'on' };
      await api(item ? `/api/admin/review-criteria/${item.id}` : '/api/admin/review-criteria', { method: item ? 'PATCH' : 'POST', body });
      toast('تم حفظ البند.');
    },
  });
}

function facilityDialog(id) {
  const item = id ? (state.data.facilities || []).find((entry) => entry.id === id) : null;
  const types = Object.fromEntries((state.data.venueTypes || []).map((type) => [type.name, type.name]));
  openDialog({
    title: item ? `تعديل «${item.name}»` : 'مرفق جديد',
    body: `${field({ name: 'group', label: 'المجموعة', value: item?.group || 'spaces', options: Object.entries(FACILITY_GROUPS) })}
      ${field({ name: 'name', label: 'الاسم بالعربية', value: item?.name, required: true })}
      ${field({ name: 'name_en', label: 'الاسم بالإنجليزية', value: item?.name_en || '' })}
      ${checkGroup('venue_types', 'يظهر لأنواع القاعات (اتركها كلها فارغة ليظهر لكل الأنواع)', types, item?.venue_types || [])}
      <label class="check"><input type="checkbox" name="active" ${!item || item.active ? 'checked' : ''} /> <span>ظاهر لأصحاب القاعات</span></label>
      ${item?.venues ? `<p class="list-note"><span>تستخدمه ${h(String(item.venues))} قاعة. تغيير الاسم يغيّره فيها كلها.</span></p>` : ''}`,
    onOpen: (form) => form.querySelector('input[name="name_en"]')?.setAttribute('dir', 'ltr'),
    onSubmit: async (form) => {
      const body = { group: String(form.get('group')), name: String(form.get('name')).trim(), name_en: String(form.get('name_en') || '').trim(),
        venue_types: form.getAll('venue_types').map(String), active: form.get('active') === 'on' };
      await api(item ? `/api/admin/facilities/${item.id}` : '/api/admin/facilities', { method: item ? 'PATCH' : 'POST', body });
      toast('تم حفظ المرفق.');
    },
  });
}

function faqDialog(id) {
  const q = id ? (state.data.faqs || []).find((item) => item.id === id) : null;
  openDialog({
    title: q ? 'تعديل السؤال' : 'سؤال جديد',
    onOpen: ltrEnglishInputs,
    body: `${field({ name: 'category', label: 'التصنيف', value: q?.category || 'general', options: Object.entries(FAQ_CATEGORY_LABELS) })}
      ${field({ name: 'question', label: 'السؤال', value: q?.question, required: true })}
      ${field({ name: 'answer', label: 'الجواب', type: 'textarea', rows: 6, value: q?.answer, required: true })}
      ${englishQuestionFields(q, 'Answer')}
      ${checkGroup('audience', 'يظهر لـ', SHOWN_TO_LABELS, q?.audience || Object.keys(SHOWN_TO_LABELS))}
      <label class="check"><input type="checkbox" name="active" ${!q || q.active ? 'checked' : ''} /> <span>السؤال مفعّل</span></label>`,
    onSubmit: async (form) => {
      const body = { category: String(form.get('category')), question: String(form.get('question')).trim(), answer: String(form.get('answer')).trim(),
        question_en: String(form.get('question_en') || '').trim(), answer_en: String(form.get('answer_en') || '').trim(), audience: form.getAll('audience'), active: form.get('active') === 'on' };
      if (Boolean(body.question_en) !== Boolean(body.answer_en)) throw new Error('اكتب السؤال والجواب بالإنجليزية معًا، أو اتركهما فارغين.');
      if (!body.audience.length) throw new Error('اختر فئة واحدة على الأقل يظهر لها السؤال.');
      await api(q ? `/api/admin/faqs/${q.id}` : '/api/admin/faqs', { method: q ? 'PATCH' : 'POST', body });
      toast('تم حفظ السؤال.');
    },
  });
}

function help() {
  const items = state.data.helpArticles || [];
  return `${head('مركز المساعدة', `<a class="btn" href="/help" target="_blank" rel="noopener">عرض الصفحة</a>${btn('إضافة الأسئلة المقترحة', 'suggest-content', { target: 'help' })}<button class="btn primary" type="button" data-action="new-help">سؤال جديد</button>`)}
    <p class="list-note"><span>شروحات مقسّمة حسب الموضوع، مع بحث، في صفحة «مركز المساعدة» بالموقع والتطبيق. يظهر كل سؤال مفعّل للفئات المختارة له فقط، وما يظهر للزوار يظهر أيضًا في <bdi>/help</bdi>.</span></p>
    ${panel('', table(['#', 'السؤال', 'القسم', 'لمن يظهر', 'الحالة', ''], items.map((q, index) => `<tr><td>${index + 1}</td><td style="white-space:normal"><strong>${h(q.question)}</strong> ${englishPill(q)}<small style="white-space:pre-line">${h(q.answer)}</small></td>
      <td>${h(HELP_TOPIC_LABELS[q.topic] || q.topic)}</td><td style="white-space:normal">${h(labelsOf(q.audience, SHOWN_TO_LABELS))}</td><td>${q.active ? pill('ظاهر', 'ok') : pill('مخفي', 'warn')}</td>
      <td class="actions">${index ? btn('↑', 'move-help', { id: q.id, direction: 'up' }) : ''}${index < items.length - 1 ? btn('↓', 'move-help', { id: q.id, direction: 'down' }) : ''}${btn('تعديل', 'edit-help', { id: q.id })}${btn('حذف', 'delete-help', { id: q.id }, 'danger')}</td></tr>`), 'لا توجد أسئلة بعد.'))}`;
}

function helpDialog(id) {
  const q = id ? (state.data.helpArticles || []).find((item) => item.id === id) : null;
  openDialog({
    title: q ? 'تعديل سؤال المساعدة' : 'سؤال جديد في مركز المساعدة',
    onOpen: ltrEnglishInputs,
    body: `${field({ name: 'topic', label: 'القسم', value: q?.topic || 'start', options: Object.entries(HELP_TOPIC_LABELS) })}
      ${field({ name: 'question', label: 'السؤال', value: q?.question, required: true })}
      ${field({ name: 'answer', label: 'الشرح', type: 'textarea', rows: 7, value: q?.answer, required: true })}
      ${englishQuestionFields(q, 'Explanation')}
      ${checkGroup('audience', 'يظهر لـ', SHOWN_TO_LABELS, q?.audience || Object.keys(SHOWN_TO_LABELS))}
      <label class="check"><input type="checkbox" name="active" ${!q || q.active ? 'checked' : ''} /> <span>السؤال مفعّل</span></label>`,
    onSubmit: async (form) => {
      const body = { topic: String(form.get('topic')), question: String(form.get('question')).trim(), answer: String(form.get('answer')).trim(),
        question_en: String(form.get('question_en') || '').trim(), answer_en: String(form.get('answer_en') || '').trim(), audience: form.getAll('audience'), active: form.get('active') === 'on' };
      if (Boolean(body.question_en) !== Boolean(body.answer_en)) throw new Error('اكتب السؤال والجواب بالإنجليزية معًا، أو اتركهما فارغين.');
      if (!body.audience.length) throw new Error('اختر فئة واحدة على الأقل يظهر لها السؤال.');
      await api(q ? `/api/admin/help-articles/${q.id}` : '/api/admin/help-articles', { method: q ? 'PATCH' : 'POST', body });
      toast('تم حفظ السؤال.');
    },
  });
}

function contact() {
  const c = state.data.contactInfo || {};
  const lines = (items) => (items || []).map((item) => `<li>${item.label ? `${h(item.label)}: ` : ''}<bdi dir="ltr">${h(item.value)}</bdi></li>`).join('') || '<li>—</li>';
  return `${head('اتصل بنا', '<a class="btn" href="/contact" target="_blank" rel="noopener">عرض الصفحة</a><button class="btn primary" type="button" data-action="edit-contact">تعديل البيانات</button>')}
    <p class="list-note"><span>تظهر هذه البيانات في صفحة «اتصل بنا» بالموقع والتطبيق وفي <bdi>/contact</bdi>. الحقول الفارغة لا تظهر.</span></p>
    ${panel('بيانات التواصل', `<div class="row"><div><strong>البريد الإلكتروني</strong><ul class="plain-list">${lines(c.emails)}</ul></div>
      <div><strong>الهاتف</strong><ul class="plain-list">${lines(c.phones)}</ul></div></div>
      <ul class="plain-list"><li><strong>واتساب:</strong> <bdi dir="ltr">${h(c.whatsapp || '—')}</bdi></li><li><strong>العنوان:</strong> ${h(c.address || '—')}</li>
      <li><strong>أوقات العمل:</strong> ${h(c.hours || '—')}</li><li><strong>نموذج المراسلة:</strong> ${c.form === false ? 'مخفي' : 'ظاهر'}</li></ul>`)}
    ${panel('حسابات التواصل الاجتماعي', `<p class="list-note"><span>تظهر الحسابات الظاهرة بأيقوناتها في «اتصل بنا» و«من نحن»، ويفتح الضغط عليها صفحة الحساب مباشرة.</span></p>
      ${table(['المنصة', 'الرابط', 'الحالة', ''], socialPlatforms().map((p) => {
        const saved = (c.social || []).find((item) => item.key === p.key);
        return `<tr><td><span class="social-cell">${socialBadge(p, 30)} ${h(p.label)}</span></td><td>${saved?.url ? `<a href="${h(saved.url)}" target="_blank" rel="noopener noreferrer" dir="ltr">${h(saved.url)}</a>` : '<small>لا يوجد رابط</small>'}</td>
          <td>${!saved?.url ? pill('غير مضاف', 'warn') : saved.visible ? pill('ظاهر', 'ok') : pill('مخفي', 'warn')}</td>
          <td class="actions">${saved?.url ? btn(saved.visible ? 'إخفاء' : 'إظهار', 'toggle-social', { key: p.key }) : ''}${btn(saved?.url ? 'تعديل' : 'إضافة', 'edit-contact')}</td></tr>`;
      }), '')}`)}`;
}

function socialPlatforms() {
  return state.data.socialPlatforms || [];
}

// The icons are fixed drawings from the server, not text anyone typed.
function socialBadge(platform, size = 30) {
  const icon = Math.round(size * 0.56);
  return `<span class="social-badge" style="background:${h(platform.color)};color:${h(platform.ink)};width:${size}px;height:${size}px"><svg viewBox="0 0 24 24" width="${icon}" height="${icon}" aria-hidden="true">${platform.icon}</svg></span>`;
}

function contactBody(c, social = c.social || []) {
  return {
    emails: c.emails || [], phones: c.phones || [], whatsapp: c.whatsapp || '', address: c.address || '', hours: c.hours || '', form: c.form !== false, social,
  };
}

function about() {
  const a = state.data.aboutPage || {};
  return `${head('من نحن', `<a class="btn" href="/about" target="_blank" rel="noopener">عرض الصفحة</a>${btn('استخدام النص المقترح', 'suggest-content', { target: 'about' })}${btn(a.active === false ? 'إظهار الصفحة' : 'إخفاء الصفحة', 'toggle-about')}<button class="btn primary" type="button" data-action="edit-about">تعديل الصفحة</button>`)}
    <p class="list-note"><span>تظهر في الموقع والتطبيق وفي <bdi>/about</bdi>، ورابطها في أسفل الصفحات العامة وفي الإعدادات. عند إخفائها يختفي رابطها من كل مكان.</span></p>
    ${panel(`${h(a.title || 'من نحن')} ${a.active === false ? pill('مخفية', 'warn') : pill('ظاهرة', 'ok')}`, `<p style="white-space:pre-line">${h(a.intro || '—')}</p>
      ${table(['#', 'القسم', 'النص', 'بالإنجليزية'], (a.sections || []).map((s, index) => `<tr><td>${index + 1}</td><td><strong>${h(s.title)}</strong></td><td style="white-space:pre-line">${h(s.body)}</td><td>${s.title_en || s.body_en ? pill('مضاف', 'ok') : '<small>—</small>'}</td></tr>`), 'لا توجد أقسام.')}`)}`;
}

const ABOUT_SLOTS = 6;

/** Restoring a backup: three dialogs, and nothing changes on the server before the third is confirmed. */
const RESTORE_WARNINGS = [
  'كل البيانات الحالية تُستبدل بما في النسخة: الحسابات والقاعات والخدمات والحجوزات والمدفوعات والمحتوى والإعدادات.',
  'أي حساب أو حجز أو دفعة أو رسالة سُجّلت بعد تاريخ النسخة ستُفقد من الموقع.',
  'عمليات الدفع التي تمت فعلًا لدى البنك أو ثواني لا تُلغى، لكن سجلها في الموقع قد يختفي، فراجعها يدويًا بعد الاسترجاع.',
  'يتوقف الموقع لحظات للجميع ثم يعود، وتنتهي كل الجلسات فتحتاج تسجيل الدخول من جديد.',
  'قبل الاسترجاع يحفظ السيرفر نسخة من الوضع الحالي تلقائيًا، فتستطيع التراجع إذا أخطأت.',
  'الصور المرفوعة لا تتغير؛ إن كانت قاعة في النسخة حُذفت صورها لاحقًا فلن تظهر صورها.',
];

function restoreDialog() {
  openDialog({
    title: 'استرجاع نسخة احتياطية — الخطوة ١ من ٣',
    submit: 'رفع الملف وفحصه',
    preventCloseWhileSubmitting: true,
    body: `<div class="restore-warning"><strong>⚠️ ما الذي سيحدث عند الاسترجاع</strong><ul>${RESTORE_WARNINGS.map((item) => `<li>${h(item)}</li>`).join('')}</ul></div>
      <p>اختر ملف نسخة نزّلته من «تنزيل نسخة احتياطية الآن» (ينتهي بـ <bdi>.sqlite3</bdi>). في هذه الخطوة يُفحص الملف فقط ولا يتغير شيء.</p>
      <label class="field"><span>ملف النسخة الاحتياطية</span><input type="file" name="file" accept=".sqlite3,.sqlite,.db" required /></label>`,
    onSubmit: async (form) => {
      const file = form.get('file');
      if (!(file instanceof File) || !file.size) throw new Error('اختر ملف النسخة الاحتياطية.');
      const response = await fetch('/api/admin/database-restore/upload', {
        method: 'POST', body: file,
        headers: { 'X-Ons-Panel': 'admin', 'X-CSRF-Token': csrfToken(), 'Content-Type': 'application/octet-stream' },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new ApiError(data.error || 'تعذر فحص الملف. أعد المحاولة.', response.status, data.code);
      setTimeout(() => restoreReview(data), 0);
    },
  });
}

function restoreReview(upload) {
  let proceeding = false;
  const lost = upload.changes.filter((row) => row.lost > 0);
  const when = upload.lastActivity ? new Date(upload.lastActivity).toLocaleString(state.language === 'en' ? 'en-GB' : 'ar-OM') : 'غير معروف';
  openDialog({
    title: 'استرجاع نسخة احتياطية — الخطوة ٢ من ٣',
    submit: 'متابعة إلى التأكيد الأخير',
    body: `<p>الملف سليم وهو نسخة من قاعدة بيانات أنس. راجع الفرق بينه وبين الموقع الآن:</p>
      <p><strong>آخر نشاط مسجّل في النسخة:</strong> ${h(when)} · <strong>الحجم:</strong> ${h((upload.size / 1048576).toFixed(1))} ميغابايت</p>
      ${table(['البيان', 'في الموقع الآن', 'في النسخة', 'سيُفقد'], upload.changes.map((row) => `<tr><td>${h(row.label)}</td><td>${row.now}</td><td>${row.inCopy}</td><td>${row.lost ? `<strong style="color:var(--bad)">${row.lost}</strong>` : '0'}</td></tr>`), '')}
      <div class="restore-warning">${lost.length
        ? `<strong>⚠️ سيُفقد من الموقع: ${h(lost.map((row) => `${row.lost} من ${row.label}`).join('، '))}.</strong>`
        : '<strong>لن يُفقد أي حساب أو حجز موجود الآن، لكن كل التعديلات بعد تاريخ النسخة ستُلغى.</strong>'}</div>
      <label class="settings-toggle"><input type="checkbox" name="understood" /><span><strong>قرأت ما سيُفقد، وأفهم أن كل البيانات الحالية ستُستبدل بما في هذه النسخة.</strong></span></label>`,
    onSubmit: async (form) => {
      if (!form.get('understood')) throw new Error('ضع علامة على التأكيد للمتابعة.');
      proceeding = true;
      setTimeout(() => restoreConfirm(upload), 0);
    },
  });
  // Leaving at this step deletes the uploaded file from the server.
  cancelRestoreOnClose(() => proceeding);
}

/**
 * Cancels the upload when the admin closes the dialog. A dialog's close event arrives after the next step has
 * already opened, so a close is only counted when no dialog is showing.
 */
function cancelRestoreOnClose(moved) {
  const dialog = $('#dialog');
  const onClose = () => {
    if (dialog.open) return;
    dialog.removeEventListener('close', onClose);
    if (!moved()) post('/api/admin/database-restore/cancel').catch(() => {});
  };
  dialog.addEventListener('close', onClose);
}

function restoreConfirm(upload) {
  let done = false;
  openDialog({
    title: 'استرجاع نسخة احتياطية — التأكيد الأخير ٣ من ٣',
    submit: 'استرجاع الآن',
    preventCloseWhileSubmitting: true,
    body: `<div class="restore-warning"><strong>⚠️ هذه آخر خطوة. بعد الضغط على «استرجاع الآن» يتوقف الموقع لحظات ويعود على بيانات النسخة، ولا يمكن إيقاف العملية.</strong></div>
      <label class="field"><span>اكتب كلمة «${h(upload.phrase)}» للتأكيد</span><input name="phrase" autocomplete="off" required /></label>
      <label class="field"><span>كلمة مرور حسابك</span><input name="password" type="password" autocomplete="current-password" required /></label>`,
    onSubmit: async (form) => {
      if (String(form.get('phrase')).trim() !== upload.phrase) throw new Error(`اكتب كلمة «${upload.phrase}» كما هي للتأكيد.`);
      const result = await post('/api/admin/database-restore/confirm', {
        token: upload.token, understood: true, phrase: String(form.get('phrase')).trim(), password: String(form.get('password')),
      });
      done = true;
      setTimeout(() => restoreWaiting(result.safety), 0);
    },
  });
  cancelRestoreOnClose(() => done);
}

function restoreWaiting(safety) {
  openDialog({
    title: 'جاري الاسترجاع',
    body: `<p data-restore-status><strong>يُعاد تشغيل الموقع على بيانات النسخة الآن… انتظر في هذه الصفحة.</strong></p>
      <p>حُفظت البيانات التي كانت قبل الاسترجاع على الخادم باسم <bdi>${h(safety)}</bdi> في مجلد <bdi>data/backups</bdi>.</p>
      <p>إذا لم يعد الموقع خلال دقيقتين، أعد تشغيل التطبيق من لوحة Hostinger.</p>`,
  });
  const started = Date.now();
  const check = async () => {
    const status = $('#dialog [data-restore-status]');
    if (!status) return;
    // The old server answers 503 until it stops; the new one answers 200.
    const ok = await fetch('/api/public-config', { cache: 'no-store' }).then((r) => r.ok && Date.now() - started > 4000).catch(() => false);
    if (ok) {
      status.innerHTML = `<strong>${h(translateText('عاد الموقع ويعمل على بيانات النسخة. سجّل الدخول من جديد.'))}</strong>`;
      setTimeout(() => globalThis.location.reload(), 2500);
      return;
    }
    if (Date.now() - started > 120000) {
      status.innerHTML = `<strong style="color:var(--bad)">${h(translateText('لم يعد الموقع بعد. أعد تشغيل التطبيق من لوحة Hostinger، ثم حدّث هذه الصفحة.'))}</strong>`;
      return;
    }
    setTimeout(check, 3000);
  };
  setTimeout(check, 3000);
}

/** Downloads a fresh copy of the database that the server makes and checks at the moment of the press. */
async function downloadBackup() {
  const response = await fetch('/api/admin/database-backup', { method: 'POST', headers: { 'X-Ons-Panel': 'admin', 'X-CSRF-Token': csrfToken() } });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(data.error || 'تعذر تنزيل النسخة الاحتياطية. أعد المحاولة.', response.status, data.code);
  }
  const name = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1] || `ons-backup-${today()}.sqlite3`;
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The pages the server can fill with its suggested text (suggested-content.js), and what each confirm says. */
const SUGGESTED_LEGAL_KEYS = ['privacy-policy', 'terms'];
const SUGGESTED_PROMPTS = {
  'privacy-policy': 'استبدال النص العربي لسياسة الخصوصية بالنص المقترح؟ راجعه بعد التعبئة وعدّل ما يلزم.',
  terms: 'استبدال النص العربي للشروط والأحكام بالنص المقترح؟ راجعه بعد التعبئة وعدّل ما يلزم.',
  help: 'إضافة الأسئلة المقترحة إلى مركز المساعدة؟ يُضاف فقط ما ليس موجودًا، ويمكنك تعديل أي سؤال أو حذفه بعدها.',
  about: 'استبدال صفحة «من نحن» بالنص المقترح؟ يُستبدل ما كتبته فيها.',
};

function aboutDialog() {
  const a = state.data.aboutPage || {};
  const sections = a.sections || [];
  const slot = (index) => {
    const s = sections[index] || {};
    return `<fieldset class="check-group"><legend>القسم ${index + 1}</legend>
      ${field({ name: `s_title_${index}`, label: 'العنوان', value: s.title || '', placeholder: index ? '' : 'مثل: رسالتنا' })}
      ${field({ name: `s_body_${index}`, label: 'النص', type: 'textarea', rows: 3, value: s.body || '' })}
      <details><summary>بالإنجليزية (اختياري)</summary>${field({ name: `s_title_en_${index}`, label: 'Title', value: s.title_en || '' })}${field({ name: `s_body_en_${index}`, label: 'Text', type: 'textarea', rows: 3, value: s.body_en || '' })}</details></fieldset>`;
  };
  openDialog({
    title: 'صفحة «من نحن»',
    body: `${field({ name: 'title', label: 'عنوان الصفحة', value: a.title || 'من نحن', required: true })}
      ${field({ name: 'intro', label: 'المقدمة', type: 'textarea', rows: 4, value: a.intro || '' })}
      <details><summary>العنوان والمقدمة بالإنجليزية (اختياري)</summary>${field({ name: 'title_en', label: 'Title', value: a.title_en || '' })}${field({ name: 'intro_en', label: 'Introduction', type: 'textarea', rows: 3, value: a.intro_en || '' })}</details>
      <p class="list-note"><span>حتى ${ABOUT_SLOTS} أقسام. اترك العنوان والنص فارغين لحذف القسم.</span></p>
      ${Array.from({ length: ABOUT_SLOTS }, (_, index) => slot(index)).join('')}
      <label class="check"><input type="checkbox" name="active" ${a.active === false ? '' : 'checked'} /> <span>الصفحة ظاهرة للمستخدمين</span></label>`,
    onOpen: (form) => form.querySelectorAll('input[name$="_en"],textarea[name$="_en"],input[name^="s_title_en"],textarea[name^="s_body_en"]').forEach((input) => input.setAttribute('dir', 'ltr')),
    onSubmit: async (form) => {
      const value = (name) => String(form.get(name) || '').trim();
      const picked = Array.from({ length: ABOUT_SLOTS }, (_, index) => ({
        title: value(`s_title_${index}`), body: value(`s_body_${index}`), title_en: value(`s_title_en_${index}`), body_en: value(`s_body_en_${index}`),
      })).filter((s) => s.title || s.body);
      const half = picked.find((s) => !s.title || !s.body);
      if (half) throw new Error('اكتب العنوان والنص لكل قسم، أو اتركهما فارغين لحذفه.');
      await api('/api/admin/about-page', { method: 'PUT', body: {
        active: form.get('active') === 'on', title: value('title'), title_en: value('title_en'), intro: value('intro'), intro_en: value('intro_en'), sections: picked,
      } });
      toast('تم حفظ صفحة «من نحن».');
    },
  });
}

const CONTACT_ICON_SLOTS = [['emails', 'البريد الإلكتروني'], ['phones', 'الهاتف'], ['whatsapp', 'واتساب'], ['address', 'العنوان'], ['hours', 'أوقات العمل']];

/** One row of icons to pick from for a part of the contact page, with «none» first. */
function contactIconPicker(slot, label, chosen) {
  const icons = state.data.contactIcons || {};
  const option = (key, title, drawing) => `<label class="icon-choice" title="${h(title)}"><input type="radio" name="icon_${slot}" value="${h(key)}" ${chosen === key ? 'checked' : ''} /><span>${drawing}</span></label>`;
  return `<div class="icon-picker"><strong>${h(label)}</strong><div class="icon-choices">${option('none', 'بدون أيقونة', '<small>بدون</small>')}${Object.entries(icons).map(([key, icon]) => option(key, icon.label, icon.svg)).join('')}</div></div>`;
}

function contactDialog() {
  const c = state.data.contactInfo || {};
  const rows = (name, items, placeholder) => Array.from({ length: 4 }, (_, index) => `<div class="row">
    ${field({ name: `${name}_label_${index}`, label: 'الوصف (اختياري)', value: items?.[index]?.label || '', placeholder: index ? '' : 'مثل: الدعم الفني' })}
    ${field({ name: `${name}_value_${index}`, label: placeholder, value: items?.[index]?.value || '' })}</div>`).join('');
  openDialog({
    title: 'بيانات «اتصل بنا»',
    body: `<p class="list-note"><span>حتى ٤ عناوين بريد و٤ أرقام. اترك الحقل فارغًا لحذفه.</span></p>
      <fieldset class="check-group"><legend>البريد الإلكتروني</legend>${rows('email', c.emails, 'البريد الإلكتروني')}</fieldset>
      <fieldset class="check-group"><legend>أرقام الهاتف</legend>${rows('phone', c.phones, 'رقم الهاتف')}</fieldset>
      ${field({ name: 'whatsapp', label: 'رقم واتساب (اختياري)', value: c.whatsapp || '', placeholder: '+968 9xxxxxxx' })}
      ${field({ name: 'address', label: 'العنوان (اختياري)', type: 'textarea', rows: 2, value: c.address || '' })}
      ${field({ name: 'hours', label: 'أوقات العمل (اختياري)', type: 'textarea', rows: 2, value: c.hours || '', placeholder: 'مثل: من الأحد إلى الخميس، ٩ صباحًا – ٥ مساءً' })}
      <fieldset class="check-group"><legend>الأيقونات</legend><p class="list-note"><span>اختر الأيقونة التي تظهر بجانب عنوان كل قسم في صفحة «اتصل بنا» في الموقع والتطبيق.</span></p>
        ${CONTACT_ICON_SLOTS.map(([slot, label]) => contactIconPicker(slot, label, c.icons?.[slot] || '')).join('')}</fieldset>
      <label class="check"><input type="checkbox" name="form" ${c.form === false ? '' : 'checked'} /> <span>إظهار نموذج «أرسل رسالة» للمستخدمين</span></label>
      <fieldset class="check-group"><legend>حسابات التواصل الاجتماعي</legend><p class="list-note"><span>الصق رابط الحساب كما يظهر في المتصفح. اترك الرابط فارغًا لحذفه، وأزل علامة «يظهر» لإخفائه دون حذفه.</span></p>
        ${socialPlatforms().map((p) => {
          const saved = (c.social || []).find((item) => item.key === p.key);
          return `<div class="social-edit">${socialBadge(p, 34)}${field({ name: `social_${p.key}`, label: p.label, value: saved?.url || '', placeholder: `https://${p.hosts?.[0] || ''}/…` })}
            <label class="check"><input type="checkbox" name="social_visible_${p.key}" ${saved && !saved.visible ? '' : 'checked'} /> <span>يظهر</span></label></div>`;
        }).join('')}</fieldset>`,
    onOpen: (form) => form.querySelectorAll('input[name^="email_value"],input[name^="phone_value"],input[name="whatsapp"],input[name^="social_"]').forEach((input) => input.setAttribute('dir', 'ltr')),
    onSubmit: async (form) => {
      const pick = (name) => Array.from({ length: 4 }, (_, index) => ({
        label: String(form.get(`${name}_label_${index}`) || '').trim(), value: String(form.get(`${name}_value_${index}`) || '').trim(),
      })).filter((item) => item.value);
      await api('/api/admin/contact-info', { method: 'PUT', body: {
        emails: pick('email'), phones: pick('phone'), whatsapp: String(form.get('whatsapp') || '').trim(),
        address: String(form.get('address') || '').trim(), hours: String(form.get('hours') || '').trim(), form: form.get('form') === 'on',
        social: socialPlatforms().map((p) => ({ key: p.key, url: String(form.get(`social_${p.key}`) || '').trim(), visible: form.get(`social_visible_${p.key}`) === 'on' })).filter((item) => item.url),
        icons: Object.fromEntries(CONTACT_ICON_SLOTS.map(([slot]) => [slot, String(form.get(`icon_${slot}`) || c.icons?.[slot] || 'none')])),
      } });
      toast('تم حفظ بيانات التواصل.');
    },
  });
}

function blog() {
  const posts = state.data.blogPosts || [];
  return `${head('المدونة', '<a class="btn" href="/blog" target="_blank" rel="noopener">عرض المدونة</a><button class="btn primary" type="button" data-action="new-post">مقال جديد</button>')}
    <p class="list-note"><span>المقالات المنشورة تظهر في <bdi>/blog</bdi> ويقرأها Google، وتظهر أحدثها في الصفحة الرئيسية وفي التطبيق. المسودات لا يراها أحد غير الإدارة.</span></p>
    ${panel('', table(['الصورة', 'العنوان', 'الحالة', 'التاريخ', ''], posts.map((p) => `<tr><td>${p.cover_path ? `<img class="ad-thumb" src="${h(p.cover_path)}" alt="" />` : '<small>بدون صورة</small>'}</td>
      <td style="white-space:normal"><strong>${h(p.title)}</strong>${p.excerpt ? `<small>${h(p.excerpt)}</small>` : ''}</td>
      <td>${p.status === 'published' ? pill('منشور', 'ok') : pill('مسودة', 'warn')}</td><td>${h(String(p.published_at || p.created_at || '').slice(0, 10))}</td>
      <td class="actions">${p.status === 'published' ? `<a class="btn small" href="/blog/${encodeURIComponent(p.slug)}" target="_blank" rel="noopener">فتح</a>` : ''}${btn('تعديل', 'edit-post', { id: p.id })}${btn('حذف', 'delete-post', { id: p.id }, 'danger')}</td></tr>`), 'لا توجد مقالات بعد.'))}`;
}

function postDialog(id) {
  const p = id ? (state.data.blogPosts || []).find((item) => item.id === id) : null;
  openDialog({
    title: p ? 'تعديل المقال' : 'مقال جديد',
    preventCloseWhileSubmitting: true,
    body: `${field({ name: 'title', label: 'العنوان', value: p?.title, required: true })}
      ${field({ name: 'excerpt', label: 'ملخص قصير (يظهر في القوائم ونتائج البحث)', type: 'textarea', rows: 2, value: p?.excerpt })}
      ${field({ name: 'body', label: 'نص المقال', type: 'textarea', rows: 14, value: p?.body, required: true })}
      <p class="list-note"><span>اترك سطرًا فارغًا بين الفقرات. ابدأ السطر بـ <bdi>##</bdi> لعنوان فرعي، وبـ <bdi>-</bdi> لنقاط.</span></p>
      ${p?.cover_path ? `<p><img class="ad-thumb" src="${h(p.cover_path)}" alt="" /> <label><input type="checkbox" name="remove_cover" /> حذف الصورة</label></p>` : ''}
      <label class="field"><span>${p?.cover_path ? 'تغيير صورة المقال' : 'صورة المقال (اختيارية)'}</span><input type="file" name="cover" accept="image/jpeg,image/png,image/webp" /></label>
      <div class="row">${field({ name: 'status', label: 'الحالة', value: p?.status || 'draft', options: [['draft', 'مسودة'], ['published', 'منشور']] })}
      ${field({ name: 'slug', label: 'رابط المقال (اختياري)', value: p?.slug || '', placeholder: 'يُنشأ من العنوان' })}</div>`,
    onSubmit: async (form) => {
      const body = Object.fromEntries(['title', 'excerpt', 'body', 'status', 'slug'].map((k) => [k, String(form.get(k) || '').trim()]));
      const cover = form.get('cover');
      if (cover && cover.size) {
        if (cover.size > 5 * 1024 * 1024) throw new Error('صورة المقال أكبر من 5 ميغابايت.');
        body.cover_data_url = await readFile(cover);
      } else if (form.get('remove_cover')) body.remove_cover = true;
      await api(p ? `/api/admin/blog/${p.id}` : '/api/admin/blog', { method: p ? 'PATCH' : 'POST', body });
      toast(body.status === 'published' ? 'نُشر المقال.' : 'حُفظت المسودة.');
    },
  });
}

/** What each home section shows, and where (some exist on the website only). */
const HOME_SECTION_INFO = {
  ads: ['إعلانات القاعات المدفوعة والمعتمدة.', 'الموقع والتطبيق'],
  featured: ['القاعات التي علّمتها الإدارة «مميزة»، والمشتركة أولًا.', 'الموقع والتطبيق'],
  luxury: ['القصور والقاعات التي في اسمها أو مرافقها «فاخر» أو «قصر».', 'الموقع والتطبيق'],
  offers: ['القاعات التي لديها عرض ساري.', 'الموقع والتطبيق'],
  newest: ['باقي القاعات المنشورة، الأحدث أولًا. يظهر دائمًا عند البحث.', 'الموقع والتطبيق'],
  why: ['نقاط «لماذا الحجز من أنس» التي تكتبها.', 'الموقع والتطبيق'],
  latest: ['آخر القاعات التي نُشرت.', 'الموقع والتطبيق'],
  governorates: ['روابط صفحات المحافظات /halls.', 'الموقع فقط'],
  blog: ['أحدث المقالات المنشورة.', 'الموقع والتطبيق'],
  faq: ['أول الأسئلة الشائعة الظاهرة لكل فئة.', 'الموقع والتطبيق'],
  trust: ['خطوات الحجز الثلاث.', 'الموقع فقط'],
};

const homeLayout = () => state.data.homeLayout || { banner: {}, sections: [] };
const saveHomeLayout = (layout) => api('/api/admin/home-layout', { method: 'PUT', body: layout });

function home() {
  const layout = homeLayout();
  const items = state.data.homeHighlights || [];
  const b = layout.banner || {};
  const sections = layout.sections || [];
  return `${head('أقسام الصفحة الرئيسية', '<a class="btn" href="/" target="_blank" rel="noopener">عرض الموقع</a>')}
    <p class="list-note"><span>رتّب أقسام الصفحة الرئيسية بالأسهم، وأخفِ ما لا تريده، وعدّل العناوين والأعداد. التغيير يظهر في الموقع والتطبيق بعد تحديث الصفحة. الأقسام الفارغة (مثل قاعات بها عروض بلا عروض) لا تظهر حتى لو كانت مفعّلة.</span></p>
    ${panel('البانر أعلى الصفحة', `<ul class="plain-list"><li><strong>السطر الصغير:</strong> ${h(b.eyebrow || '—')}</li><li><strong>العنوان:</strong> ${h(b.title || '—')}</li><li><strong>الوصف:</strong> ${h(b.subtitle || 'النص الافتراضي')}</li></ul><p>${btn('تعديل البانر', 'edit-home-banner')}</p>`)}
    ${panel('الأقسام بالترتيب', table(['#', 'القسم', 'المحتوى', 'يظهر في', 'العدد', 'الحالة', ''], sections.map((s, index) => `<tr>
      <td>${index + 1}</td><td style="white-space:normal"><strong>${h(s.title)}</strong>${s.description ? `<small>${h(s.description)}</small>` : ''}</td>
      <td style="white-space:normal"><small>${h(HOME_SECTION_INFO[s.key]?.[0] || '')}</small></td><td>${h(HOME_SECTION_INFO[s.key]?.[1] || '')}</td>
      <td>${s.limit ? h(String(s.limit)) : '—'}</td><td>${s.visible ? pill('ظاهر', 'ok') : pill('مخفي', 'warn')}</td>
      <td class="actions">${index ? btn('↑', 'move-home-section', { key: s.key, direction: 'up' }) : ''}${index < sections.length - 1 ? btn('↓', 'move-home-section', { key: s.key, direction: 'down' }) : ''}${btn('تعديل', 'edit-home-section', { key: s.key })}${btn(s.visible ? 'إخفاء' : 'إظهار', 'toggle-home-section', { key: s.key })}${s.key === 'why' ? btn('النقاط', 'edit-highlights') : ''}</td></tr>`)))}
    ${panel('نقاط «لماذا الحجز من أنس»', `<div class="highlight-grid">${items.map((item) => `<div class="highlight-card"><span class="highlight-icon">${h(HIGHLIGHT_ICON_LABELS[item.icon] || '')}</span><strong>${h(item.title)}</strong><p>${h(item.text)}</p></div>`).join('') || '<p>لا توجد نقاط.</p>'}</div><p>${btn('تعديل النقاط', 'edit-highlights')}</p>`)}`;
}

function homeSectionDialog(key) {
  const layout = homeLayout();
  const s = layout.sections.find((item) => item.key === key);
  openDialog({
    title: `تعديل قسم «${s.title}»`,
    body: `${field({ name: 'title', label: 'العنوان', value: s.title, required: true })}
      ${field({ name: 'description', label: 'الوصف تحت العنوان (اختياري)', value: s.description })}
      ${field({ name: 'title_en', label: 'العنوان بالإنجليزية (اختياري)', value: s.title_en })}
      ${field({ name: 'description_en', label: 'الوصف بالإنجليزية (اختياري)', value: s.description_en })}
      ${s.limit ? field({ name: 'limit', label: 'عدد العناصر', type: 'number', value: s.limit, min: 1, max: 12, required: true }) : ''}
      <label class="check"><input type="checkbox" name="visible" ${s.visible ? 'checked' : ''} /> <span>القسم ظاهر</span></label>`,
    onOpen: (form) => form.querySelectorAll('input[name$="_en"]').forEach((input) => input.setAttribute('dir', 'ltr')),
    onSubmit: async (form) => {
      const updated = {
        ...s, title: String(form.get('title')).trim(), description: String(form.get('description') || '').trim(),
        title_en: String(form.get('title_en') || '').trim(), description_en: String(form.get('description_en') || '').trim(),
        visible: form.get('visible') === 'on', limit: s.limit ? Number(form.get('limit')) : 0,
      };
      await saveHomeLayout({ ...layout, sections: layout.sections.map((item) => (item.key === key ? updated : item)) });
      toast('تم حفظ القسم.');
    },
  });
}

function homeBannerDialog() {
  const layout = homeLayout();
  const b = layout.banner || {};
  openDialog({
    title: 'البانر أعلى الصفحة الرئيسية',
    body: `${field({ name: 'eyebrow', label: 'السطر الصغير (اختياري)', value: b.eyebrow })}
      ${field({ name: 'title', label: 'العنوان', value: b.title, required: true })}
      ${field({ name: 'subtitle', label: 'الوصف (اتركه فارغًا للنص الافتراضي)', type: 'textarea', rows: 2, value: b.subtitle })}
      <fieldset class="check-group"><legend>بالإنجليزية (اختياري)</legend>
      ${field({ name: 'eyebrow_en', label: 'Eyebrow', value: b.eyebrow_en })}${field({ name: 'title_en', label: 'Title', value: b.title_en })}${field({ name: 'subtitle_en', label: 'Subtitle', value: b.subtitle_en })}</fieldset>`,
    onOpen: (form) => form.querySelectorAll('input[name$="_en"]').forEach((input) => input.setAttribute('dir', 'ltr')),
    onSubmit: async (form) => {
      const banner = Object.fromEntries(['eyebrow', 'title', 'subtitle', 'eyebrow_en', 'title_en', 'subtitle_en'].map((name) => [name, String(form.get(name) || '').trim()]));
      await saveHomeLayout({ ...layout, banner });
      toast('تم حفظ البانر.');
    },
  });
}

function highlightsDialog() {
  const items = state.data.homeHighlights || [];
  const rows = Array.from({ length: 6 }, (_, index) => items[index] || { icon: 'check', title: '', text: '', title_en: '', text_en: '' });
  openDialog({
    title: 'لماذا الحجز من أنس',
    body: `<p class="list-note"><span>حتى ٦ نقاط. اترك العنوان فارغًا لحذف النقطة.</span></p>${rows.map((item, index) => `<fieldset class="highlight-row"><legend>النقطة ${index + 1}</legend>
      <div class="row">${field({ name: `icon_${index}`, label: 'الأيقونة', value: item.icon, options: Object.entries(HIGHLIGHT_ICON_LABELS) })}${field({ name: `title_${index}`, label: 'العنوان', value: item.title })}</div>
      ${field({ name: `text_${index}`, label: 'الوصف', type: 'textarea', rows: 2, value: item.text })}
      <details><summary>بالإنجليزية (اختياري)</summary>${field({ name: `title_en_${index}`, label: 'Title', value: item.title_en || '' })}${field({ name: `text_en_${index}`, label: 'Text', type: 'textarea', rows: 2, value: item.text_en || '' })}</details></fieldset>`).join('')}`,
    onOpen: (form) => form.querySelectorAll('input[name^="title_en_"],textarea[name^="text_en_"]').forEach((input) => input.setAttribute('dir', 'ltr')),
    onSubmit: async (form) => {
      const value = (name) => String(form.get(name) || '').trim();
      const list = rows.map((_, index) => ({ icon: String(form.get(`icon_${index}`)), title: value(`title_${index}`), text: value(`text_${index}`),
        title_en: value(`title_en_${index}`), text_en: value(`text_en_${index}`) }))
        .filter((item) => item.title);
      if (!list.length) throw new Error('أضف نقطة واحدة على الأقل.');
      if (list.some((item) => Boolean(item.title_en) !== Boolean(item.text_en))) throw new Error('اكتب عنوان النقطة ووصفها بالإنجليزية معًا، أو اتركهما فارغين.');
      await api('/api/admin/home-highlights', { method: 'PUT', body: { items: list } });
      toast('تم حفظ النقاط.');
    },
  });
}

function legalDialog(key, lang = 'ar') {
  const english = lang === 'en';
  const sections = (english ? state.data.legalDocuments?.[key]?.sections_en : state.data.legalDocuments?.[key]?.sections) || [];
  const text = sections.map((s) => `# ${s.heading}\n${s.body}`).join('\n\n');
  openDialog({
    title: `${state.data.legalDocuments?.[key]?.title || key} · ${english ? 'English' : 'العربية'}`,
    body: `<p style="color:var(--muted)">اكتب كل بند بعنوان في سطر يبدأ بـ # يليه نص البند.${english ? ' هذه النسخة تظهر لمن اختار اللغة الإنجليزية.' : ''}</p>${field({ name: 'text', label: 'النص', type: 'textarea', value: text, required: true, rows: 16 })}`,
    onOpen: (form) => { if (english) form.querySelector('textarea[name="text"]')?.setAttribute('dir', 'ltr'); },
    onSubmit: async (form) => {
      const parsed = [];
      for (const line of String(form.get('text')).split('\n')) {
        if (line.startsWith('# ')) parsed.push({ heading: line.slice(2).trim(), body: '' });
        else if (parsed.length) parsed[parsed.length - 1].body += `${parsed[parsed.length - 1].body ? '\n' : ''}${line}`;
      }
      const sectionsOut = parsed.map((s) => ({ heading: s.heading, body: s.body.trim() })).filter((s) => s.heading || s.body);
      if (!sectionsOut.length) throw new Error('أضف بندًا واحدًا على الأقل بعنوان يبدأ بـ #.');
      await api(`/api/legal-documents/${key}`, { method: 'PUT', body: { sections: sectionsOut, lang } });
      toast('تم حفظ المستند.');
    },
  });
}

/** The phone rule fields of a market: dialing code, number of digits and the digits a mobile starts with. */
const MARKET_PHONE_FIELDS = (m) => [
  { name: 'phone_dial', label: 'رمز الاتصال الدولي', required: true, maxlength: 4, value: m.phone_dial || '', placeholder: '965' },
  { name: 'phone_length', label: 'عدد أرقام الهاتف بدون الرمز', type: 'number', min: 6, max: 12, required: true, value: m.phone_length || '', placeholder: '8' },
  { name: 'phone_starts', label: 'الأرقام التي يبدأ بها رقم الجوال', required: true, maxlength: 10, value: m.phone_starts || '', placeholder: '569' },
];

const simpleDialog = (title, fields, onSubmit, submit = 'حفظ') => openDialog({
  title, submit, body: fields.map(field).join(''),
  onSubmit: async (form) => { await onSubmit(Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v).trim()]))); toast('تم الحفظ.'); },
});

const confirmDialog = (message, onConfirm, label = 'تأكيد') => openDialog({
  title: 'تأكيد', body: `<p>${h(message)}</p>`, submit: label, onSubmit: async () => { await onConfirm(); toast('تم تنفيذ الإجراء.'); },
});

// ---------- actions ----------

const post = (path, body = {}) => api(path, { method: 'POST', body });

/** A person's account number for a role (C-10001, H-20001, S-30001), from the loaded accounts. */
function codeOf(userId, role) {
  const codes = (state.data.users || []).find((u) => u.id === userId)?.codes || {};
  return role ? codes[role] || '' : codes.customer || codes.owner || codes.provider || '';
}
const codeTag = (userId, role) => {
  const code = codeOf(userId, role);
  return code ? ` <bdi class="account-code">${h(code)}</bdi>` : '';
};
const accountCodes = (u) => Object.values(u.codes || {});

function filteredAccountRows() {
  const d = state.data;
  const q = String(state.filters.accounts || '').trim().toLowerCase();
  const roleFilter = state.filters.accountRole || '';
  const statusFilter = state.filters.accountStatus || '';
  return d.users.filter((u) =>
    (!q || `${u.name} ${u.email} ${u.phone || ''} ${u.role} ${accountCodes(u).join(' ')}`.toLowerCase().includes(q))
    && (!roleFilter || holdsRole(u, roleFilter))
    && (!statusFilter || (statusFilter === 'active' ? u.active : !u.active)));
}

/** Approved roles beyond the primary one; the customer workspace is implied for every account. */
function extraRoles(u) {
  return (u.roles || []).filter((role) => role !== u.role && role !== 'customer');
}

function holdsRole(u, role) {
  return u.role === role || extraRoles(u).includes(role);
}

function accountExportRows() {
  return filteredAccountRows().map((u) => ({
    'الاسم': u.name || '',
    'البريد الإلكتروني': u.email || '',
    'رقم الهاتف': u.phone || '',
    'الفئة': ROLES[u.role] || u.role || '',
    'الدور البرمجي': u.role || '',
    'أدوار إضافية': extraRoles(u).map((role) => ROLES[role]).join('، '),
    'الحالة': u.active ? 'نشط' : 'غير نشط',
    'توثيق البريد': u.email_verified ? 'موثق' : 'غير موثق',
    'توثيق الهاتف': u.phone_verified ? 'موثق' : 'غير موثق',
    'عدد الجلسات': u.session_count || 0,
    'تاريخ إنشاء الحساب': String(u.created_at || '').slice(0, 10),
  }));
}

async function downloadAccountWorkbook(filename, rows) {
  if (!rows.length) throw new Error('لا توجد حسابات مطابقة للتصدير.');
  return downloadWorkbook(filename, [{ sheet: 'المستخدمون', rows }]);
}

/** One sheet per table; an empty table gets none. */
async function downloadWorkbook(filename, sheets) {
  if (!window.writeXlsxFile) throw new Error('تعذر تحميل مكتبة Excel. أعد تحميل الصفحة وحاول مجددًا.');
  const blob = await window.writeXlsxFile(sheets.filter(({ rows }) => rows.length).map(({ sheet, rows }) => {
    const headers = Object.keys(rows[0]);
    return {
      sheet, rightToLeft: true, columns: headers.map(() => ({ width: 22 })),
      data: [
        headers.map((header) => ({ value: header, fontWeight: 'bold' })),
        ...rows.map((row) => headers.map((header) => {
          const value = row[header];
          return typeof value === 'number' ? { value, type: Number } : { value: String(value ?? ''), type: String };
        })),
      ],
    };
  })).toBlob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The browser's print dialog saves the PDF, which shapes Arabic correctly without shipping a PDF library. */
function printDocument(title, subtitle, sections) {
  $('#print-frame')?.remove();
  const frame = document.createElement('iframe');
  frame.id = 'print-frame';
  frame.title = title;
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;top:0;inset-inline-start:0;width:0;height:0;border:0';
  document.body.append(frame);
  const markup = sections.filter(({ rows }) => rows.length).map(({ sheet, rows }) => {
    const headers = Object.keys(rows[0]);
    return `${sheet ? `<h2>${h(sheet)}</h2>` : ''}<table><thead><tr>${headers.map((header) => `<th>${h(header)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((row) => `<tr>${headers.map((header) => `<td>${h(row[header])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }).join('');
  const page = frame.contentDocument;
  page.open();
  page.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${h(title)}</title><style>@page{size:A4 landscape;margin:10mm}body{font-family:Tahoma,Arial,sans-serif;color:#222}h1{font-size:20px}h2{margin:18px 0 6px;font-size:14px;break-after:avoid}table{width:100%;border-collapse:collapse;font-size:10px}thead{display:table-header-group}tr{break-inside:avoid}th,td{border:1px solid #bbb;padding:5px;text-align:right}th{background:#f0ece8}p{color:#666;font-size:11px}</style></head><body><h1>${h(title)}</h1><p>${h(subtitle)}</p>${markup}</body></html>`);
  page.close();
  // Browsers name the saved PDF after the page that asked for it.
  const pageTitle = document.title;
  document.title = title;
  frame.contentWindow.addEventListener('afterprint', () => { document.title = pageTitle; }, { once: true });
  frame.contentWindow.focus();
  frame.contentWindow.print();
}

const handlers = {
  'report-mode': async ({ key }) => {
    state.period.mode = key;
    state.listPages = {};
    await loadReport();
    render();
  },
  'report-show': async () => {
    const chosen = { ...state.period };
    for (const input of document.querySelectorAll('[data-period]')) if (input.value) chosen[input.dataset.period] = input.value;
    const before = state.period;
    state.period = chosen;
    try {
      await loadReport();
    } catch (error) {
      state.period = before;
      throw error;
    }
    state.listPages = {};
    render();
  },
  'report-type': ({ key }) => { state.filters.report = key; state.listPages = {}; render(); },
  'report-excel': () => downloadWorkbook(`ons-report-${state.report.from}_${state.report.to}.xlsx`, reportSheets()),
  'report-pdf': () => printDocument(`تقرير أنس ${periodLabel()}`, state.report.truncated
    ? 'يعرض التقرير أحدث 10000 سجل فقط. اختر مدة أقصر لرؤية الباقي.' : 'كل الأوقات بتوقيت عُمان', reportSheets()),
  'export-users-excel': async () => {
    await downloadAccountWorkbook(`ons-users-${new Date().toISOString().slice(0, 10)}.xlsx`, accountExportRows());
    toast('تم تصدير بيانات الحسابات بصيغة Excel.');
  },
  'export-venues-excel': async () => {
    const rows = venueExportRows();
    if (!rows.length) throw new Error('لا توجد قاعات مطابقة للتصدير.');
    await downloadWorkbook(`ons-venues-${today()}.xlsx`, [{ sheet: 'القاعات', rows }]);
    toast('تم تصدير القاعات بصيغة Excel.');
  },
  'export-venues-pdf': () => {
    const rows = venueExportRows();
    if (!rows.length) throw new Error('لا توجد قاعات مطابقة للتصدير.');
    printDocument('قاعات منصة أنس', exportStamp(rows.length), [{ rows }]);
  },
  'export-providers-excel': async () => {
    const sheets = providerExportSheets();
    if (!sheets[0].rows.length && !sheets[1].rows.length) throw new Error('لا توجد بيانات مطابقة للتصدير.');
    await downloadWorkbook(`ons-providers-${today()}.xlsx`, sheets);
    toast('تم تصدير مقدمي الخدمات وخدماتهم بصيغة Excel.');
  },
  'export-providers-pdf': () => {
    const sheets = providerExportSheets();
    if (!sheets[0].rows.length && !sheets[1].rows.length) throw new Error('لا توجد بيانات مطابقة للتصدير.');
    printDocument('مقدمو الخدمات في منصة أنس', exportStamp(sheets[0].rows.length), sheets);
  },
  'export-users-pdf': () => {
    const rows = accountExportRows();
    if (!rows.length) throw new Error('لا توجد حسابات مطابقة للتصدير.');
    printDocument('بيانات مستخدمي منصة أنس', `تاريخ التصدير: ${new Date().toLocaleDateString('ar-OM')} · عدد السجلات: ${rows.length}`, [{ rows }]);
  },
  nav: async ({ page }) => {
    const [thawani, ompay] = page === 'payments'
      ? await Promise.all([api('/api/admin/thawani/credentials'), api('/api/admin/ompay/credentials')]) : [null, null];
    if (page === 'overview') await loadReport();
    state.page = page;
    if (pageFromHash() !== page) history.pushState(null, '', page === 'overview' ? location.pathname + location.search : `#${page}`);
    state.listPages = {};
    state.thawani = thawani;
    state.ompay = ompay;
    render();
    scrollTo(0, 0);
  },
  'setup-two-factor': () => {
    openDialog({
      title: 'تفعيل التحقق بخطوتين',
      body: field({ name: 'password', label: 'كلمة المرور الحالية', type: 'password', required: true }),
      submit: 'متابعة',
      preventCloseWhileSubmitting: true,
      onSubmit: async (form) => {
        const setup = await post('/api/admin/two-factor/setup', { password: String(form.get('password')) });
        $('#dialog').addEventListener('close', () => {
          openDialog({
            title: 'ربط تطبيق المصادقة',
            body: `<p>امسح الرمز بتطبيق المصادقة أو أدخل المفتاح يدويًا. ينتهي الإعداد بعد عشر دقائق.</p>
              <img src="${h(setup.qr)}" alt="رمز ربط تطبيق المصادقة" width="220" height="220" />
              <p dir="ltr"><code>${h(setup.secret)}</code></p>
              ${field({ name: 'code', label: 'رمز تطبيق المصادقة', required: true })}`,
            submit: 'تفعيل',
            preventCloseWhileSubmitting: true,
            onSubmit: async (verification) => {
              const result = await post('/api/admin/two-factor/enable', { code: String(verification.get('code')) });
              $('#dialog').addEventListener('close', () => {
                openDialog({
                  title: 'احفظ رموز الاسترداد',
                  body: `<p>تظهر هذه الرموز مرة واحدة فقط. احفظها في مكان آمن؛ يستخدم كل رمز مرة واحدة عند فقدان تطبيق المصادقة.</p>
                    <pre dir="ltr">${result.recovery_codes.map(h).join('\n')}</pre>`,
                });
              }, { once: true });
            },
          });
        }, { once: true });
      },
    });
  },
  'disable-two-factor': () => openDialog({
    title: 'إيقاف التحقق بخطوتين',
    body: `${field({ name: 'password', label: 'كلمة المرور الحالية', type: 'password', required: true })}
      ${field({ name: 'code', label: 'رمز المصادقة أو الاسترداد', required: true })}`,
    submit: 'إيقاف التحقق',
    onSubmit: async (form) => post('/api/admin/two-factor/disable', {
      password: String(form.get('password')), code: String(form.get('code')),
    }),
    successMessage: 'تم إيقاف التحقق بخطوتين.',
  }),
  'create-test-data': () => openDialog({
    title: 'إنشاء بيانات تجريبية',
    body: `<p>تُنشأ 10 قاعات و10 خدمات تظهر للعملاء وقبل كل اسم «[تجربة]»، وحسابان تجريبيان تدخل بهما لتجربة صفحات صاحب القاعة ومقدم الخدمة.</p>
      ${field({ name: 'password', label: 'كلمة مرور الحسابين التجريبيين (10 أحرف على الأقل: حرف كبير وصغير ورقم ورمز)', type: 'password', required: true })}`,
    submit: 'إنشاء',
    onSubmit: async (data) => post('/api/admin/test-data', { password: data.get('password') }),
    successMessage: 'أُنشئت البيانات التجريبية.',
  }),
  'remove-test-data': () => confirmDialog('حذف كل القاعات والخدمات التجريبية والحسابين التجريبيين وكل الحجوزات التي سُجلت عليها؟ لا يمكن التراجع.', () =>
    api('/api/admin/test-data', { method: 'DELETE' }), 'حذف'),
  'launch-reset': async () => {
    const info = await api('/api/admin/launch-reset');
    openDialog({
      title: 'تهيئة المنصة للإطلاق',
      submit: 'احذف نهائيًا',
      preventCloseWhileSubmitting: true,
      body: `<p>سيُحذف نهائيًا: <b>${h(String(info.accounts))}</b> حساب، و<b>${h(String(info.venues))}</b> قاعة، و<b>${h(String(info.services))}</b> خدمة، و<b>${h(String(info.bookings))}</b> حجز.</p>
        ${info.paid ? `<p class="form-error" style="display:block">منها ${h(String(info.paid))} حجز مدفوع. إذا كانت مبالغ حقيقية فأرجعها لأصحابها قبل الحذف، فلن يبقى سجلها بعده.</p>` : ''}
        <p>لا يمكن التراجع إلا باسترجاع النسخة الاحتياطية.</p>
        ${field({ name: 'password', label: 'كلمة مرور المدير', type: 'password', required: true })}
        ${field({ name: 'phrase', label: `اكتب «${info.phrase}» للتأكيد`, required: true })}`,
      onSubmit: async (form) => {
        const result = await post('/api/admin/launch-reset', { password: String(form.get('password')), phrase: String(form.get('phrase')).trim() });
        toast(`تمت التهيئة. حُذف ${result.removed.accounts} حساب و${result.removed.venues} قاعة و${result.removed.bookings} حجز. النسخة الاحتياطية: ${result.backup}`);
      },
    });
  },
  'revoke-admin-session': ({ id }) => confirmDialog('هل تريد إنهاء جلسة المدير هذه؟', () =>
    api(`/api/admin/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'إنهاء الجلسة'),
  'owner-application-detail': ({ id }) => ownerApplicationDialog(id),
  'approve-owner-application': ({ id }) => confirmDialog('الموافقة على طلب صاحب القاعة؟', () =>
    post(`/api/admin/owner-applications/${encodeURIComponent(id)}/approve`), 'موافقة'),
  'reject-owner-application': ({ id }) => askReason(
    'رفض طلب صاحب القاعة', 'سبب الرفض (3 أحرف على الأقل)',
    `/api/admin/owner-applications/${encodeURIComponent(id)}/reject`,
  ),
  'test-thawani': () => act(() => post('/api/admin/thawani/test'), 'نجح الاتصال بثواني.'),
  'toggle-thawani': ({ enable }) => {
    const { setting, live } = state.thawani;
    const save = () => api('/api/admin/settings', { method: 'PUT', body: { [setting]: enable === '1' } });
    if (live && enable === '1') return confirmDialog('بعد التفعيل تُخصم أموال حقيقية من بطاقات العملاء. هل تريد المتابعة؟', save, 'تفعيل الدفع الحقيقي');
    return act(save, 'تم تحديث الدفع بالبطاقة.');
  },
  'switch-gateway': ({ gateway }) => confirmDialog(
    `سيدفع العملاء من الآن عبر ${CARD_GATEWAYS[gateway]}. الدفعات السابقة واستردادها تبقى على بوابتها. هل تريد المتابعة؟`,
    () => api('/api/admin/settings', { method: 'PUT', body: { card_gateway: gateway } }), `التحويل إلى ${CARD_GATEWAYS[gateway]}`),
  'test-ompay': () => act(() => post('/api/admin/ompay/test'), 'نجح الاتصال بـ OMPAY.'),
  'ompay-webhook': () => act(() => post('/api/admin/ompay/webhook'), 'رُبطت إشعارات OMPAY بالموقع.'),
  'configure-ompay': async () => {
    const status = await api('/api/admin/ompay/credentials');
    openDialog({
      title: status.live ? 'إعداد مفاتيح OMPAY الحقيقية' : 'إعداد مفاتيح OMPAY التجريبية',
      body: `<p>${status.configured ? 'المفاتيح محفوظة مسبقًا. أدخل المفتاحين لاستبدالهما.' : 'لم تُحفظ المفاتيح بعد.'}</p>
        <p>${status.live ? 'انسخ مفاتيح الإنتاج من لوحة تاجر OMPAY. تُحفظ مشفّرة ولا تُعرض مرة أخرى.' : 'انسخ المفاتيح من لوحة OMPAY التجريبية (sandbox). بعد الحفظ اختبر الاتصال ثم اربط الإشعارات بالموقع.'}</p>
        ${status.encryption_configured ? '' : '<p class="form-error">يجب إعداد مفتاح التشفير على الخادم أولاً.</p>'}
        <label class="field"><span>API Key *</span><input name="api_key" autocomplete="off" required dir="ltr" /></label>
        <label class="field"><span>API Secret *</span><input name="api_secret" type="password" autocomplete="new-password" required dir="ltr" /></label>`,
      successMessage: 'تم حفظ مفاتيح OMPAY.',
      onSubmit: async (form) => {
        await api('/api/admin/ompay/credentials', {
          method: 'PUT',
          body: { api_key: String(form.get('api_key')).trim(), api_secret: String(form.get('api_secret')).trim() },
        });
      },
    });
  },
  'ompay-payee': ({ kind, id, name }) => {
    const current = (state.data.ompayPayees || []).find((item) => item.kind === kind && item.subject_id === id)?.settlement_id || '';
    openDialog({
      title: `حساب OMPAY · ${name}`,
      body: `<p>اكتب رقم حساب التسوية (Settlement Account) كما يظهر في لوحة OMPAY بعد تسجيل ${kind === 'venue' ? 'صاحب القاعة' : 'مقدم الخدمة'} لديهم. يبدأ بـ <code dir="ltr">sba_</code>.</p>
        <p>بعد الحفظ يذهب صافي نصيبه من كل دفعة جديدة إلى هذا الحساب مباشرة، ولا يدخل في ملف بنك مسقط. اترك الحقل فارغًا لإلغاء الربط والعودة للتحويل اليدوي.</p>
        <label class="field"><span>رقم حساب التسوية</span><input name="settlement_id" value="${h(current)}" autocomplete="off" dir="ltr" placeholder="sba_..." pattern="sba_[A-Za-z0-9]{6,80}" /></label>`,
      submit: 'حفظ',
      onSubmit: async (form) => {
        await api(`/api/admin/ompay/payees/${kind}/${encodeURIComponent(id)}`, { method: 'PUT', body: { settlement_id: String(form.get('settlement_id')).trim() } });
        toast('تم حفظ حساب OMPAY.');
      },
    });
  },
  'configure-thawani': async () => {
    const status = await api('/api/admin/thawani/credentials');
    openDialog({
      title: status.live ? 'إعداد مفاتيح ثواني الحقيقية' : 'إعداد مفاتيح ثواني التجريبية',
      body: `<p>${status.configured ? 'المفاتيح محفوظة مسبقًا. أدخل المفتاحين لاستبدالهما.' : 'لم تُحفظ المفاتيح بعد.'}</p>
        <p>${status.live ? 'انسخ مفاتيح الإنتاج من بوابة تاجر ثواني. تُحفظ مشفّرة ولا تُعرض مرة أخرى.' : 'لا تستخدم مفاتيح الإنتاج. بعد الحفظ استخدم اختبار الاتصال ثم فعّل الدفع.'}</p>
        ${status.encryption_configured ? '' : '<p class="form-error">يجب إعداد مفتاح التشفير على الخادم أولاً.</p>'}
        <label class="field"><span>المفتاح العام (Publishable Key) *</span><input name="public_key" autocomplete="off" required /></label>
        <label class="field"><span>المفتاح السري (Secret Key) *</span><input name="secret_key" type="password" autocomplete="new-password" required /></label>`,
      successMessage: 'تم حفظ مفاتيح ثواني.',
      onSubmit: async (form) => {
        await api('/api/admin/thawani/credentials', {
          method: 'PUT',
          body: { public_key: String(form.get('public_key')).trim(), secret_key: String(form.get('secret_key')).trim() },
        });
      },
    });
  },
  'toggle-menu': () => {
    const sidebar = $('.sidebar');
    sidebar.classList.toggle('mobile-open');
    $('.sidebar-backdrop').hidden = !sidebar.classList.contains('mobile-open');
  },
  'close-menu': () => {
    $('.sidebar').classList.remove('mobile-open');
    $('.sidebar-backdrop').hidden = true;
  },
  'filter-venues': ({ key }) => { state.filters.venues = key; state.listPages = {}; render(); },
  'filter-bookings': ({ key }) => { state.filters.bookings = key; state.listPages = {}; render(); },
  'chart-months': ({ key }) => { state.chartMonths = Number(key); render(); },
  'list-page': ({ list, target }) => {
    state.listPages[list] = Number(target);
    render();
    if (list !== 'serviceBookings') scrollTo(0, 0);
  },
  logout: async () => {
    try { await post('/api/auth/logout'); } catch { /* the session may already be gone */ }
    state.user = null;
    state.data = null;
    render();
  },
  'demo-login': async () => {
    try { await post('/api/admin/demo-login'); await refresh(); } catch (error) { toast(error.message, true); }
  },
  'manage-provider-categories': () => {
    const types = state.data.providerCategoryTypes || [];
    openDialog({
      title: 'إدارة تخصصات مقدمي الخدمات',
      body: `${types.map((category) => `<div class="provider-category-row">
        <strong>${h(category.name)}</strong><small>${h(category.key)}</small>
        <strong>${h(category.commission_rate ?? 10)}%</strong>
        <div class="actions">${btn('تعديل', 'edit-provider-category', { key: category.key })}${btn(category.active ? 'تعطيل' : 'تفعيل', 'toggle-provider-category', { key: category.key, active: category.active ? '0' : '1' }, category.active ? 'danger' : 'primary')}${btn('حذف', 'delete-provider-category', { key: category.key }, 'danger')}</div>
      </div>`).join('')}
      <button class="btn primary" type="button" data-action="new-provider-category">إضافة تخصص جديد</button>`,
    });
  },
  'new-provider-category': () => openDialog({
    title: 'إضافة تخصص جديد',
    submit: 'إضافة',
    body: `<div class="row">
      ${field({ name: 'name', label: 'اسم التخصص', required: true })}
      ${field({ name: 'key', label: 'المعرّف التقني (اختياري)', placeholder: 'مثال: decoration' })}
      </div><label class="check"><input type="checkbox" name="active" checked/> التخصص ظاهر ومتاح للاستخدام</label>`,
    onSubmit: async (form) => {
      await post('/api/admin/provider-categories', {
        name: String(form.get('name')).trim(),
        key: String(form.get('key')).trim(),
        active: form.has('active'),
      });
      toast('تمت إضافة التخصص.');
    },
  }),
  'edit-provider-category': ({ key }) => {
    const category = (state.data.providerCategoryTypes || []).find((item) => item.key === key);
    if (!category) return;
    openDialog({
      title: 'تعديل التخصص',
      submit: 'حفظ',
      body: `${field({ name: 'name', label: 'اسم التخصص', value: category.name, required: true })}
        ${field({ name: 'commission_rate', label: 'نسبة عمولة التخصص %', type: 'number', step: '0.01', min: 0, max: 100, value: category.commission_rate ?? 10, required: true })}
        <label class="check"><input type="checkbox" name="active" ${category.active ? 'checked' : ''}/> التخصص ظاهر ومتاح للاستخدام</label>`,
      onSubmit: async (form) => {
        await api(`/api/admin/provider-categories/${encodeURIComponent(key)}`, { method: 'PATCH', body: {
          name: String(form.get('name')).trim(),
          active: form.has('active'),
        } });
        toast('تم تحديث التخصص.');
      },
    });
  },
  'toggle-provider-category': ({ key, active }) => act(
    () => api(`/api/admin/provider-categories/${encodeURIComponent(key)}`, { method: 'PATCH', body: { active: active === '1' } }),
    active === '1' ? 'تم تفعيل التخصص.' : 'تم تعطيل التخصص.'
  ),
  'delete-provider-category': ({ key }) => confirmDialog('حذف هذا التخصص؟', () =>
    api(`/api/admin/provider-categories/${encodeURIComponent(key)}`, { method: 'DELETE' }), 'حذف'),
  'new-provider': () => openDialog({
    title: 'إضافة مقدم خدمة',
    submit: 'إنشاء الحساب',
    body: `<div class="row">
      ${field({ name: 'name', label: 'اسم مقدم الخدمة', required: true })}
      ${field({ name: 'email', label: 'البريد الإلكتروني', type: 'email', required: true })}
      ${field({ name: 'password', label: 'كلمة المرور', type: 'password', required: true })}${PASSWORD_RULES}
      ${field({ name: 'phone', label: 'رقم الهاتف', placeholder: '00000000' })}
      </div><div class="field"><span>التخصصات</span><div class="settings-toggle-grid">
      ${Object.entries(PROVIDER_CATEGORY_LABELS).map(([key,label]) => `<label class="settings-toggle"><input type="checkbox" name="categories" value="${key}"/><span><strong>${h(label)}</strong></span></label>`).join('')}
      </div></div><label class="check"><input type="checkbox" name="active" checked/> الحساب نشط</label>`,
    onSubmit: async (form) => {
      const categories = form.getAll('categories');
      const created = await post('/api/admin/users', {
        name: String(form.get('name')).trim(),
        email: String(form.get('email')).trim(),
        password: String(form.get('password')),
        role: 'provider',
        active: form.has('active'),
      });
      await api(`/api/admin/providers/${created.id}`, { method: 'PATCH', body: {
        categories,
        active: form.has('active'),
      } });
      if (String(form.get('phone')).trim()) {
        await api(`/api/admin/users/${created.id}`, { method: 'PATCH', body: { phone: String(form.get('phone')).trim() } });
      }
      toast('تمت إضافة مقدم الخدمة.');
    },
  }),
  'edit-provider': ({ id }) => {
    const p = state.data.providerCommissions.find((item) => item.id === id);
    if (!p) return;
    const selected = new Set(state.data.providerCategories.filter((item) => item.user_id === id).map((item) => item.category));
    openDialog({
      title: `تعديل مقدم الخدمة ${p.name}`,
      submit: 'حفظ التغييرات',
      body: `<div class="field"><span>التخصصات</span><div class="settings-toggle-grid">
        ${Object.entries(PROVIDER_CATEGORY_LABELS).map(([key,label]) => `<label class="settings-toggle"><input type="checkbox" name="categories" value="${key}" ${selected.has(key) ? 'checked' : ''}/><span><strong>${h(label)}</strong></span></label>`).join('')}
        </div></div>
        <label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}/> الحساب نشط</label>`,
      onSubmit: async (form) => {
        await api(`/api/admin/providers/${id}`, { method: 'PATCH', body: {
          categories: form.getAll('categories'),
          active: form.has('active'),
        } });
        toast('تم تحديث مقدم الخدمة.');
      },
    });
  },
  'toggle-provider': ({ id, active }) => {
    const update = () => api(`/api/admin/providers/${id}`, { method: 'PATCH', body: { active: active === '1' } });
    const account = state.data.users.find((item) => item.id === id);
    if (active !== '1' && (account?.role !== 'provider' || account.roles?.includes('owner'))) {
      return confirmDialog('لهذا الحساب أكثر من دور. سيتوقف الحساب كله، بما فيه مساحة العميل والقاعات. متابعة؟', update, 'تعطيل الحساب');
    }
    return act(update, active === '1' ? 'تم تفعيل مقدم الخدمة.' : 'تم تعطيل مقدم الخدمة.');
  },
  'approve-provider': ({ id }) => act(() => api(`/api/admin/providers/${id}`, { method: 'PATCH', body: { approved: true } }), 'تم اعتماد مقدم الخدمة.'),
  'approve-provider-application': ({ id }) => confirmDialog('الموافقة على طلب مقدم الخدمة؟', () =>
    post(`/api/admin/provider-applications/${encodeURIComponent(id)}/approve`), 'موافقة'),
  'reject-provider-application': ({ id }) => askReason('رفض طلب مقدم الخدمة', 'سبب الرفض (3 أحرف على الأقل)',
    `/api/admin/provider-applications/${encodeURIComponent(id)}/reject`),
  'new-provider-service': ({ id }) => {
    const p = state.data.providerCommissions.find((item) => item.id === id);
    const categories = state.data.providerCategories.filter((item) => item.user_id === id).map((item) => item.category);
    if (!categories.length) {
      toast('أضف تخصصًا لمقدم الخدمة قبل إنشاء خدمة.', true);
      return;
    }
    openDialog({
      title: `إضافة خدمة لـ ${p?.name || 'مقدم الخدمة'}`,
      submit: 'حفظ الخدمة',
      body: `<div class="row">
        ${field({ name: 'category', label: 'التخصص', required: true, options: categories.map((category) => [category, PROVIDER_CATEGORY_LABELS[category] || category]) })}
        ${field({ name: 'name', label: 'اسم الخدمة', required: true })}
        ${field({ name: 'price', label: 'السعر (OMR)', type: 'number', step: '0.01', min: 0.01, required: true })}
        </div>${vehicleFields()}${field({ name: 'description', label: 'الوصف', type: 'textarea', rows: 3 })}
        <div class="row">${field({ name: 'start', label: 'وقت البدء', type: 'time', value: '17:00', required: true })}
        ${field({ name: 'end', label: 'وقت الانتهاء', type: 'time', value: '20:00', required: true })}
        ${field({ name: 'cancellation_policy', label: 'سياسة الإلغاء', options: [['non_refundable','غير قابلة للاسترداد'],['deadline','استرداد قبل مهلة']], value: 'non_refundable' })}
        ${field({ name: 'cancellation_days', label: 'مهلة الإلغاء بالأيام', type: 'number', min: 1, max: 365, value: 1, required: true })}</div>
        <label class="check"><input type="checkbox" name="active" checked/> الخدمة نشطة</label>`,
      onSubmit: async (form) => {
        await api(`/api/admin/providers/${id}/services`, { method: 'POST', body: {
          category: String(form.get('category')),
          name: String(form.get('name')).trim(),
          description: String(form.get('description')).trim(),
          price: Number(form.get('price')),
          start: String(form.get('start')),
          end: String(form.get('end')),
          cancellation_policy: String(form.get('cancellation_policy')),
          cancellation_days: Number(form.get('cancellation_days')),
          active: form.has('active'),
          ...vehicleValues(form),
        } });
        toast('تمت إضافة الخدمة.');
      },
      onOpen: bindVehicleFields,
    });
  },
  'edit-provider-service': ({ provider, service }) => {
    const s = state.data.providerServices.find((item) => item.id === service);
    if (!s) return;
    const categories = state.data.providerCategories.filter((item) => item.user_id === provider).map((item) => item.category);
    openDialog({
      title: `تعديل خدمة ${s.name}`,
      submit: 'حفظ التغييرات',
      body: `<div class="row">
        ${field({ name: 'category', label: 'التخصص', required: true, options: categories.map((category) => [category, PROVIDER_CATEGORY_LABELS[category] || category]), value: s.category })}
        ${field({ name: 'name', label: 'اسم الخدمة', value: s.name, required: true })}
        ${field({ name: 'price', label: 'السعر (OMR)', type: 'number', step: '0.01', min: 0.01, value: s.price, required: true })}
        </div>${vehicleFields(s)}${field({ name: 'description', label: 'الوصف', type: 'textarea', value: s.description, rows: 3 })}
        <div class="row">${field({ name: 'start', label: 'وقت البدء', type: 'time', value: s.start, required: true })}
        ${field({ name: 'end', label: 'وقت الانتهاء', type: 'time', value: s.end, required: true })}
        ${field({ name: 'cancellation_policy', label: 'سياسة الإلغاء', options: [['non_refundable','غير قابلة للاسترداد'],['deadline','استرداد قبل مهلة']], value: s.cancellation_policy })}
        ${field({ name: 'cancellation_days', label: 'مهلة الإلغاء بالأيام', type: 'number', min: 1, max: 365, value: s.cancellation_days, required: true })}</div>
        <label class="check"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}/> الخدمة نشطة</label>`,
      onSubmit: async (form) => {
        await api(`/api/admin/providers/${provider}/services/${service}`, { method: 'PATCH', body: {
          category: String(form.get('category')),
          name: String(form.get('name')).trim(),
          description: String(form.get('description')).trim(),
          price: Number(form.get('price')),
          commission_rate: Number(form.get('commission_rate')),
          start: String(form.get('start')),
          end: String(form.get('end')),
          cancellation_policy: String(form.get('cancellation_policy')),
          cancellation_days: Number(form.get('cancellation_days')),
          active: form.has('active'),
          ...vehicleValues(form),
        } });
        toast('تم تحديث الخدمة.');
      },
      onOpen: bindVehicleFields,
    });
  },
  'approve-venue-video': ({ id }) => act(() => post(`/api/admin/venue-videos/${id}/approve`), 'اعتُمد الفيديو ويظهر الآن للعملاء.'),
  'reject-venue-video': ({ id }) => askReason('رفض فيديو القاعة', 'سبب الرفض، يصل لصاحب القاعة', `/api/admin/venue-videos/${id}/reject`),
  'approve-provider-portfolio': ({ id }) => act(() => post(`/api/admin/provider-portfolio/${id}/approve`), 'تم اعتماد صورة أعمال المقدم.'),
  'reject-provider-portfolio': ({ id }) => askReason('رفض صورة أعمال', 'سبب الرفض', `/api/admin/provider-portfolio/${id}/reject`),
  'review-service': ({ id }) => serviceReviewDialog(id),
  'approve-service': ({ id }) => { $('#dialog').close(); act(() => post(`/api/admin/provider-services/${encodeURIComponent(id)}/review`, { decision: 'approve' }), 'تم الاعتماد وأُبلغ مقدم الخدمة.'); },
  'reject-service': ({ id }) => askReason('رفض طلب الخدمة', 'سبب الرفض، يصل لمقدم الخدمة (3 أحرف على الأقل)',
    `/api/admin/provider-services/${encodeURIComponent(id)}/review`, { decision: 'reject' }),
  'approve-service-review': ({ id }) => act(() => post(`/api/admin/service-reviews/${id}/approve`), 'تم اعتماد التقييم.'),
  'reject-service-review': ({ id }) => askReason('رفض تقييم الخدمة', 'سبب الرفض', `/api/admin/service-reviews/${id}/reject`),
  'toggle-provider-service': async ({ provider, service, active }) => {
    const fromDialog = $('#dialog').open;
    const saved = await act(() => api(`/api/admin/providers/${provider}/services/${service}`, { method: 'PATCH', body: {
      ...state.data.providerServices.find((item) => item.id === service),
      active: active === '1',
    } }),
    active === '1' ? 'تم تفعيل الخدمة.' : 'تم تعطيل الخدمة.');
    if (saved && fromDialog) handlers['provider-services']({ id: provider });
  },
  'delete-provider-service': ({ provider, service }) => confirmDialog('حذف هذه الخدمة نهائيًا؟', () =>
    api(`/api/admin/providers/${provider}/services/${service}`, { method: 'DELETE' }), 'حذف'),
  'provider-services': ({ id }) => {
    const p = state.data.providerCommissions.find((item) => item.id === id);
    const services = state.data.providerServices.filter((item) => item.provider_id === id);
    openDialog({
      title: `خدمات ${p?.name || 'مقدم الخدمة'}`,
      body: `<div class="settings-actions" style="position:static;margin-bottom:12px">${btn('إضافة خدمة', 'new-provider-service', { id }, 'primary')}</div>
      ${servicesTable(services, 'لا توجد خدمات مسجلة لهذا المقدم.')}`,
    });
  },
  'new-user': () => openDialog({
    title: 'إضافة حساب جديد',
    submit: 'إنشاء الحساب',
    body: `<div class="row">
      ${field({ name: 'name', label: 'اسم المستخدم', required: true })}
      ${field({ name: 'email', label: 'البريد الإلكتروني', type: 'email', required: true })}
      ${field({ name: 'password', label: 'كلمة المرور', type: 'password', required: true })}${PASSWORD_RULES}
      ${field({ name: 'role', label: 'الدور والصلاحية', required: true, options: Object.entries(ROLES) })}
      </div><label class="check"><input type="checkbox" name="active" checked /><span>الحساب نشط</span></label>`,
    onSubmit: async (form) => {
      const data = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v).trim()]));
      await post('/api/admin/users', { name: data.name, email: data.email, password: data.password, role: data.role, active: form.get('active') !== null });
      toast('تم إنشاء الحساب.');
    },
  }),
  'edit-user': ({ id }) => {
    const u = state.data.users.find((item) => item.id === id);
    if (!u) return;
    openDialog({
      title: `تعديل حساب ${u.name}`,
      submit: 'حفظ التغييرات',
      body: `<div class="row">
        ${field({ name: 'name', label: 'اسم المستخدم', value: u.name, required: true })}
        ${field({ name: 'email', label: 'البريد الإلكتروني', type: 'email', value: u.email, required: true })}
        ${field({ name: 'role', label: 'الدور والصلاحية', required: true, options: Object.entries(ROLES), value: u.role })}
        </div><div class="settings-toggle-grid">
        <label class="settings-toggle"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}/><span><strong>الحساب نشط</strong></span></label>
        <label class="settings-toggle"><input type="checkbox" name="email_verified" ${u.email_verified ? 'checked' : ''}/><span><strong>البريد الإلكتروني موثق</strong></span></label>
        <label class="settings-toggle"><input type="checkbox" name="phone_verified" ${u.phone_verified ? 'checked' : ''}/><span><strong>رقم الهاتف موثق</strong></span></label>
        </div>`,
      onSubmit: async (form) => {
        await api(`/api/admin/users/${id}`, { method: 'PATCH', body: {
          name: String(form.get('name')).trim(),
          email: String(form.get('email')).trim(),
          role: String(form.get('role')),
          active: form.has('active'),
          email_verified: form.has('email_verified'),
          phone_verified: form.has('phone_verified'),
        } });
        toast('تم تحديث الحساب.');
      },
    });
  },
  'toggle-user': ({ id, active }) => act(
    () => api(`/api/admin/users/${id}`, { method: 'PATCH', body: { active: active === '1' } }),
    active === '1' ? 'تم تفعيل الحساب.' : 'تم تعطيل الحساب وإنهاء جلساته.'
  ),
  'delete-user': ({ id, name }) => confirmDialog(`حذف حساب «${name}» نهائياً؟`, () =>
    api(`/api/admin/users/${id}`, { method: 'DELETE' }), 'حذف الحساب'),
  'revoke-user-sessions': ({ id }) => confirmDialog('إنهاء جميع جلسات هذا الحساب؟', () =>
    api(`/api/admin/users/${id}/sessions`, { method: 'DELETE' }), 'إنهاء الجلسات'),
  'new-venue': () => venueDialog(null),
  'edit-venue': ({ id }) => venueDialog(id),
  'review-venue-edit': ({ id }) => venueEditDialog(id),
  'cancel-venue-edit': ({ id, revision }) => askReason('إلغاء مسودة القاعة', 'سبب الإلغاء', `/api/venues/${encodeURIComponent(id)}/edit/reject`, { revision }),
  'cancel-venue-upload': ({ id }) => confirmDialog('إلغاء عمليات الرفع الجارية أو المتعثرة لهذه القاعة؟', () =>
    api(`/api/venues/${encodeURIComponent(id)}/uploads/cancel`, { method: 'POST', body: {} }), 'إلغاء الرفع'),
  'publish-venue': ({ id }) => act(() => api(`/api/venues/${id}`, { method: 'PATCH', body: { status: 'active' } }), 'تم اعتماد القاعة.'),
  'set-venue-status': ({ id, status }) => act(() => api(`/api/venues/${id}`, { method: 'PATCH', body: { status } }), 'تم تحديث الحالة.'),
  booking: ({ id }) => bookingDialog(id),
  'b-approve': ({ id }) => { $('#dialog').close(); act(() => post(`/api/bookings/${id}/approve`), 'تمت الموافقة على الطلب.'); },
  'b-reject': ({ id }) => askReason('رفض الطلب', 'سبب الرفض (5 أحرف على الأقل)', `/api/bookings/${id}/reject`),
  'b-reschedule-approve': ({ id }) => { $('#dialog').close(); act(() => post(`/api/bookings/${id}/reschedule-approve`), 'تغير موعد الحجز.'); },
  'b-reschedule-reject': ({ id }) => askReason('رفض تغيير الموعد', 'سبب الرفض (5 أحرف على الأقل)', `/api/bookings/${id}/reschedule-reject`),
  'b-verify': ({ id }) => { $('#dialog').close(); act(() => post(`/api/bookings/${id}/verify-payment`), 'تم قبول الإيصال.'); },
  'b-reject-payment': ({ id }) => askReason('رفض الإيصال', 'سبب رفض الإيصال', `/api/bookings/${id}/reject-payment`),
  'b-refund': ({ id }) => {
    const b = state.data.bookings.find((item) => item.id === id);
    const platform = b.transfer_to === 'platform';
    refundDialog({ title: 'استرداد الحجز', amount: b.total, currency: b.currency, path: `/api/bookings/${id}/refund`, online: thawaniPayment(id), bank: b.payment_method === 'bank_transfer' && !platform, transfer: platform, customer: b });
  },
  'b-return-due': ({ id }) => {
    const b = state.data.bookings.find((item) => item.id === id);
    const online = thawaniPayment(id) || true;
    refundDialog({ title: online.gateway === 'ompay' ? 'إرجاع المبلغ للعميل' : 'تسجيل تحويل المبلغ للعميل', amount: b.refund_due, currency: b.currency, path: `/api/bookings/${id}/record-refund`, online, askForReason: false, customer: b });
  },
  'service-refund': ({ id }) => {
    const b = state.data.serviceBookings.find((item) => item.id === id);
    refundDialog({ title: 'استرداد حجز الخدمة', amount: b.refund_status === 'due' ? b.refund_amount : b.price, path: `/api/service-bookings/${id}/refund`, online: thawaniPayment(id), transfer: b.transfer_to === 'platform', customer: b });
  },
  'service-receipt': ({ id }) => serviceReceiptDialog(id),
  'sb-verify': ({ id }) => { $('#dialog').close(); act(() => post(`/api/service-bookings/${id}/verify-payment`), 'تم قبول الإيصال وتأكد حجز الخدمة.'); },
  'sb-reject-payment': ({ id }) => askReason('رفض الإيصال', 'سبب رفض الإيصال', `/api/service-bookings/${id}/reject-payment`),
  'refund-unapplied': ({ id }) => {
    const item = state.data.thawaniPayments.find((payment) => payment.session_id === id);
    const paidFor = [...state.data.bookings, ...(state.data.serviceBookings || [])].find((booking) => booking.id === item.booking_id);
    refundDialog({ title: 'إرجاع دفعة', amount: item.amount, path: '/api/admin/thawani/refund', body: { session_id: id }, online: true, customer: paidFor });
  },
  'b-dispute': ({ id }) => {
    const b = state.data.bookings.find((item) => item.id === id);
    disputeDialog(b, Number(b.total), b.currency, `/api/bookings/${id}/resolve-dispute`);
  },
  'service-dispute': ({ id }) => {
    const b = state.data.serviceBookings.find((item) => item.id === id);
    disputeDialog(b, b.price, 'OMR', `/api/service-bookings/${id}/resolve-dispute`);
  },
  'payout-settings': () => {
    const settings = state.data.platformSettings;
    simpleDialog('إعدادات التحويل', [
      { name: 'payout_hold_days', label: 'مدة احتجاز المستحقات بعد المناسبة (من 2 إلى 60 يومًا)', type: 'number', min: 2, max: 60, value: settings.payout_hold_days ?? 2, required: true },
      { name: 'payout_debit_account', label: 'رقم حساب المنصة الذي يُخصم منه (بنك مسقط)', value: settings.payout_debit_account || '' },
      { name: 'payout_debit_name', label: 'اسم حساب الخصم', value: settings.payout_debit_name || '' },
      { name: 'payout_narration', label: 'وصف التحويل بالإنجليزية (يظهر للمستفيد)', value: settings.payout_narration || 'Ons payout', required: true },
    ], (v) => api('/api/admin/settings', { method: 'PUT', body: {
      payout_hold_days: Number(v.payout_hold_days), payout_debit_account: v.payout_debit_account,
      payout_debit_name: v.payout_debit_name, payout_narration: v.payout_narration,
    } }));
  },
  'bank-file': ({ scope }) => downloadBankFile(scope).catch((error) => toast(error.message, true)),
  'payout-request-approve': ({ id }) => {
    const r = (state.data.payoutAccountRequests || []).find((item) => item.id === id);
    confirmDialog(`اعتماد الحساب الجديد لـ ${r?.provider || ''}؟ ستُحوَّل مستحقاته إليه من الآن.`,
      () => post(`/api/admin/payout-account-requests/${id}/approve`), 'اعتماد');
  },
  'payout-request-reject': ({ id }) => simpleDialog('رفض طلب تغيير الحساب البنكي', [{ name: 'reason', label: 'سبب الرفض (يصل لمقدم الخدمة)', required: true }],
    (v) => post(`/api/admin/payout-account-requests/${id}/reject`, { reason: v.reason }), 'رفض'),
  'provider-payout-account': ({ id }) => {
    const b = state.data.serviceBalances.find((item) => item.provider_id === id) || {};
    simpleDialog(`الحساب البنكي لـ ${b.provider_name || ''}`, [
      { name: 'bank_name', label: 'اسم البنك', value: b.bank_name || '', required: true },
      { name: 'account_name', label: 'اسم صاحب الحساب', value: b.bank_account_name || '', required: true },
      { name: 'account_number', label: 'رقم الحساب', value: b.bank_account_number || '', required: true },
      { name: 'iban', label: 'IBAN (اختياري)', value: b.bank_iban || '' },
    ], (v) => api(`/api/admin/provider-payout-account/${id}`, { method: 'PUT', body: v }));
  },
  'payout-batch': () => {
    const { ready } = bankPayees();
    const total = Math.round(ready.reduce((sum, b) => sum + b.remaining, 0) * 100) / 100;
    simpleDialog(`تأكيد تحويل ${ready.length} مستفيد بمجموع ${total} OMR`, [
      { name: 'reference', label: 'مرجع الدفعة من بنك مسقط', required: true },
      { name: 'transfer_date', label: 'تاريخ التحويل', type: 'date', value: today(), required: true },
    ], (v) => post('/api/admin/payout-batch', {
      reference: v.reference, transfer_date: v.transfer_date,
      items: ready.map((b) => ({ kind: b.kind, id: b.id, amount: b.remaining })),
    }), 'تسجيل الدفعة');
  },
  'export-payouts': () => downloadWorkbook(`ons-payouts-${today()}.xlsx`, [{ sheet: 'التحويلات', rows: payoutStatementRows() }]),
  'b-record-refund': ({ id }) => {
    const b = state.data.bookings.find((item) => item.id === id);
    refundDialog({ title: 'تسجيل تحويل المبلغ للعميل', amount: b.refund_due, currency: b.currency, path: `/api/bookings/${id}/record-refund`, transfer: true, askForReason: false, customer: b });
  },
  'reset-password': ({ id, name }) => simpleDialog(`إعادة تعيين كلمة مرور ${name}`, [{ name: 'password', label: `كلمة المرور الجديدة (${state.data.platformSettings.password_min_length} أحرف على الأقل: حرف كبير وصغير ورقم ورمز)`, type: 'password', required: true }], (v) => post(`/api/admin/users/${id}/password`, { new_password: v.password })),
  'resolve-support': ({ id }) => act(() => post(`/api/support/${id}/resolve`), 'تمت المعالجة.'),
  'reply-support': ({ id }) => supportReplyDialog(id),
  'new-ad': () => adDialog(null),
  'new-facility': () => facilityDialog(null),
  'edit-facility': ({ id }) => facilityDialog(id),
  'move-facility': ({ id, direction }) => act(() => post(`/api/admin/facilities/${id}/move`, { direction }), 'تم الترتيب.'),
  'toggle-facility': ({ id }) => {
    const item = (state.data.facilities || []).find((entry) => entry.id === id);
    return act(() => api(`/api/admin/facilities/${id}`, { method: 'PATCH', body: { active: !item?.active } }), item?.active ? 'أُخفي المرفق عن الملاك.' : 'أصبح المرفق ظاهرًا للملاك.');
  },
  'delete-facility': ({ id }) => {
    const item = (state.data.facilities || []).find((entry) => entry.id === id);
    return confirmDialog(item?.venues ? `حذف «${item.name}»؟ تستخدمه ${item.venues} قاعة، وسيبقى فيها كنص كتبه المالك. لإيقافه دون حذف استخدم «إخفاء».` : `حذف «${item?.name || ''}» نهائيًا؟`,
      () => api(`/api/admin/facilities/${id}`, { method: 'DELETE' }), 'حذف');
  },
  'new-review-criterion': ({ scope }) => reviewCriterionDialog(null, scope),
  'edit-review-criterion': ({ id }) => reviewCriterionDialog(id),
  'move-review-criterion': ({ id, direction }) => act(() => post(`/api/admin/review-criteria/${id}/move`, { direction }), 'تم الترتيب.'),
  'toggle-review-criterion': ({ id }) => {
    const item = (state.data.reviewCriteria || []).find((entry) => entry.id === id);
    return act(() => api(`/api/admin/review-criteria/${id}`, { method: 'PATCH', body: { active: !item?.active } }),
      item?.active ? 'أُخفي البند من التقييمات الجديدة.' : 'أصبح البند ظاهرًا في التقييمات الجديدة.');
  },
  'delete-review-criterion': ({ id }) => {
    const item = (state.data.reviewCriteria || []).find((entry) => entry.id === id);
    return confirmDialog(`حذف «${item?.label || ''}» نهائيًا؟`, () => api(`/api/admin/review-criteria/${id}`, { method: 'DELETE' }), 'حذف');
  },
  'new-faq': () => faqDialog(null),
  'edit-faq': ({ id }) => faqDialog(id),
  'move-faq': ({ id, direction }) => act(() => post(`/api/admin/faqs/${id}/move`, { direction }), 'تم الترتيب.'),
  'delete-faq': ({ id }) => confirmDialog('حذف هذا السؤال نهائيًا؟', () => api(`/api/admin/faqs/${id}`, { method: 'DELETE' }), 'حذف'),
  'new-post': () => postDialog(null),
  'edit-post': ({ id }) => postDialog(id),
  'delete-post': ({ id }) => confirmDialog('حذف هذا المقال نهائيًا؟', () => api(`/api/admin/blog/${id}`, { method: 'DELETE' }), 'حذف'),
  'edit-highlights': () => highlightsDialog(),
  'new-package': () => packageDialog(null),
  'edit-package': ({ id }) => packageDialog(id),
  'toggle-package': ({ id, active }) => act(() => api(`/api/admin/packages/${id}`, { method: 'PATCH', body: { active: active === '1' } }), 'تم التحديث.'),
  'delete-package': ({ id }) => confirmDialog('حذف هذه الباقة؟ إذا سبق طلبها ستُخفى فقط وتبقى طلباتها.', () => api(`/api/admin/packages/${id}`, { method: 'DELETE', body: {} }), 'حذف'),
  'edit-package-settings': () => packageSettingsDialog(),
  'waive-registration': () => waiveRegistrationDialog(),
  'edit-waiver': ({ id }) => editWaiverDialog(id),
  'revoke-waiver': ({ id }) => simpleDialog('إلغاء الإعفاء من رسوم التسجيل', [{ name: 'reason', label: 'السبب (يصل للشريك)', required: true }],
    (v) => post(`/api/admin/package-orders/${id}/stop`, { reason: v.reason }), 'إلغاء الإعفاء'),
  'approve-package-order': ({ id }) => confirmDialog('تأكدت من وصول المبلغ؟ ستتفعّل الباقة فورًا.', () => post(`/api/admin/package-orders/${id}/approve`, {}), 'قبول وتفعيل'),
  'reject-package-order': ({ id }) => simpleDialog('رفض الإيصال', [{ name: 'reason', label: 'السبب (يصل للمالك)', required: true }],
    (v) => post(`/api/admin/package-orders/${id}/reject`, { reason: v.reason }), 'رفض'),
  'stop-package-order': ({ id }) => simpleDialog('إيقاف الباقة', [{ name: 'reason', label: 'السبب (يصل للمالك)', required: true }],
    (v) => post(`/api/admin/package-orders/${id}/stop`, { reason: v.reason }), 'إيقاف'),
  'venue-verified': ({ id, verified }) => act(() => api(`/api/admin/venues/${id}/verified`, { method: 'PUT', body: { verified: verified === '1' } }), verified === '1' ? 'وُثقت القاعة.' : 'أُلغي التوثيق.'),
  'promo-new': () => promoDialog(null),
  'promo-edit': ({ id }) => promoDialog(id),
  'promo-toggle': ({ id, active }) => act(async () => { state.promoCodes = (await api(`/api/admin/promo-codes/${id}`, { method: 'PATCH', body: { active: active === '1' } })).promoCodes; }, 'تم التحديث.'),
  'referral-edit': () => referralDialog(),
  'chat-flags-reload': () => { state.chatFlagData = undefined; render(); },
  'chat-restore': ({ id }) => confirmDialog('إعادة المحادثة لهذا الحساب وتصفير المحاولات؟', async () => { await post(`/api/admin/chat-restrictions/${id}`, {}); state.chatFlagData = undefined; }, 'إعادة'),
  'chat-view': ({ id }) => chatViewDialog(id).catch((error) => toast(error.message, true)),
  'whatsapp-connect': () => whatsappDialog(),
  'whatsapp-webhook': () => whatsappWebhookDialog(),
  'whatsapp-subscribe': async () => {
    const result = await api('/api/admin/whatsapp/webhook/subscribe', { method: 'POST', body: {} });
    toast(result.webhook?.subscribed_at ? 'اشترك حساب الأعمال في التطبيق، وستصل تقارير الرسائل.' : 'لم يكتمل الاشتراك. انظر السبب في الصفحة.', !result.webhook?.subscribed_at);
    await refresh();
  },
  'whatsapp-toggle': ({ enable }) => act(() => api('/api/admin/whatsapp/enabled', { method: 'PUT', body: { enabled: enable === '1' } }), 'تم التحديث.'),
  'whatsapp-test': ({ id }) => simpleDialog('رسالة واتساب تجريبية', [{ name: 'phone', label: 'رقم هاتفك (مثال: 91234567)', required: true }],
    (v) => post('/api/admin/whatsapp/test', { phone: v.phone, template_id: id || 'review' }), 'إرسال'),
  'whatsapp-sync': () => act(() => post('/api/admin/whatsapp/templates/sync'), 'حُدّثت حالة القوالب.'),
  'whatsapp-template-new': ({ purpose }) => whatsappTemplateDialog(null, purpose || 'promotion'),
  'whatsapp-template-edit': ({ id }) => whatsappTemplateDialog(id),
  'whatsapp-template-toggle': ({ id, enable }) => act(() => api(`/api/admin/whatsapp/templates/${id}/enabled`, { method: 'PUT', body: { enabled: enable === '1' } }), 'تم التحديث.'),
  'whatsapp-template-submit': ({ id }) => act(() => post(`/api/admin/whatsapp/templates/${id}/submit`), 'أُرسل القالب إلى Meta. حدّث الحالة بعد اعتماده.'),
  'whatsapp-template-delete': ({ id }) => confirmDialog('حذف القالب؟ (لن يُحذف من حساب Meta)', () => api(`/api/admin/whatsapp/templates/${id}`, { method: 'DELETE', body: {} }), 'حذف'),
  'whatsapp-broadcast': ({ id }) => whatsappBroadcastDialog(id),
  'push-broadcast': () => pushBroadcastDialog(),
  'push-devices': () => pushDevicesDialog(),
  'push-web-config': () => pushWebConfigDialog(),
  'push-web-off': () => confirmDialog('إيقاف إشعارات المتصفح؟ يختفي زر الإشعارات من الموقع، وتبقى إشعارات التطبيق.', () =>
    api('/api/admin/push/web-config', { method: 'DELETE' }), 'إيقاف'),
  'whatsapp-disconnect': () => confirmDialog('إلغاء ربط رقم واتساب؟ تتوقف كل رسائل واتساب، وتُرسل طلبات التقييم بالبريد فقط.', () => api('/api/admin/whatsapp', { method: 'DELETE', body: {} }), 'إلغاء الربط'),
  'edit-ad': ({ id }) => adDialog(id),
  'delete-ad': ({ id }) => confirmDialog('حذف هذا الإعلان؟', () => api(`/api/ads/${id}`, { method: 'DELETE', body: {} }), 'حذف'),
  'owner-payout': ({ id }) => {
    const b = state.data.payoutBalances.find((x) => x.venue_id === id);
    simpleDialog(`تحويل لمالك ${b.venue}`, [
      { name: 'amount', label: `المبلغ (المتاح ${b.remaining})`, type: 'number', step: '0.01', required: true },
      { name: 'transfer_date', label: 'تاريخ التحويل', type: 'date', value: today(), required: true }, { name: 'reference', label: 'مرجع التحويل', required: true },
    ], (v) => post('/api/owner-payouts', { venue_id: id, amount: Number(v.amount), transfer_date: v.transfer_date, reference: v.reference }), 'تسجيل');
  },
  'service-payout': ({ id }) => {
    const b = state.data.serviceBalances.find((x) => x.provider_id === id);
    simpleDialog(`تحويل لمقدم الخدمة ${b.provider_name}`, [
      { name: 'amount', label: `المبلغ (المتاح ${b.remaining})`, type: 'number', step: '0.01', required: true }, { name: 'reference', label: 'مرجع التحويل', required: true },
    ], (v) => post('/api/service-payouts', { provider_id: id, amount: Number(v.amount), reference: v.reference }), 'تسجيل');
  },
  'new-type': () => simpleDialog('نوع جديد', [{ name: 'name', label: 'اسم النوع', required: true }], (v) => post('/api/venue-types', { name: v.name })),
  'rename-type': ({ name }) => simpleDialog('تعديل الاسم', [{ name: 'name', label: 'الاسم', value: name, required: true }], (v) => api('/api/venue-types', { method: 'PATCH', body: { current_name: name, name: v.name } })),
  'toggle-type': ({ name, active }) => act(() => api('/api/venue-types', { method: 'PATCH', body: { current_name: name, active: active === '1' } }), 'تم التحديث.'),
  'delete-type': ({ name }) => confirmDialog(`حذف النوع «${name}»؟`, () => api('/api/venue-types', { method: 'DELETE', body: { name } }), 'حذف'),
  'edit-tax': ({ code }) => {
    const m = state.data.markets.find((x) => x.code === code);
    simpleDialog(`تعديل ${m.name}`, [
      { name: 'tax', label: 'نسبة الضريبة %', type: 'number', step: '0.01', min: 0, max: 50, value: m.tax, required: true },
      ...MARKET_PHONE_FIELDS(m),
    ], (v) => api(`/api/markets/${code}`, { method: 'PATCH', body: { tax: Number(v.tax), phone_dial: v.phone_dial, phone_length: Number(v.phone_length), phone_starts: v.phone_starts } }));
  },
  'add-market': () => simpleDialog('إضافة دولة', [
    { name: 'name', label: 'اسم الدولة', required: true, placeholder: 'دولة الكويت' },
    { name: 'code', label: 'رمز الدولة (حرفان إنجليزيان)', required: true, maxlength: 2, placeholder: 'KW' },
    { name: 'currency_code', label: 'رمز العملة (3 أحرف)', required: true, maxlength: 3, placeholder: 'KWD' },
    { name: 'symbol', label: 'رمز العملة كما يظهر', required: true, maxlength: 10, placeholder: 'د.ك.' },
    { name: 'tax', label: 'نسبة الضريبة %', type: 'number', step: '0.01', min: 0, max: 50, value: 0, required: true },
    { name: 'time_zone', label: 'المنطقة الزمنية', required: true, placeholder: 'Asia/Kuwait' },
    { name: 'cities', label: 'المدن (مدينة في كل سطر)', type: 'textarea', rows: 4, required: true },
    ...MARKET_PHONE_FIELDS({}),
  ], (v) => post('/api/markets', { ...v, tax: Number(v.tax), phone_length: Number(v.phone_length) }), 'إضافة'),
  'toggle-market': ({ code, active }) => act(() => api(`/api/markets/${code}`, { method: 'PATCH', body: { active: active === '1' } }), 'تم التحديث.'),
  'edit-commission': ({ id }) => {
    const p = state.data.providerCommissions.find((x) => x.id === id);
    simpleDialog(`عمولة ${p.name}`, [{ name: 'rate', label: 'النسبة %', type: 'number', step: '0.01', min: 0, max: 100, value: p.rate ?? '', required: true }], (v) => api(`/api/admin/provider-commissions/${id}`, { method: 'PUT', body: { rate: Number(v.rate) } }));
  },
  'new-gateway': () => simpleDialog('بوابة دفع جديدة', [{ name: 'name', label: 'الاسم', required: true }, { name: 'provider', label: 'النوع', options: Object.entries(GATEWAYS) }], (v) => post('/api/payment-gateways', { name: v.name, provider: v.provider, active: false })),
  'toggle-gateway': ({ id, active }) => act(() => api('/api/payment-gateways', { method: 'PATCH', body: { id, active: active === '1' } }), 'تم التحديث.'),
  'delete-gateway': ({ id }) => confirmDialog('حذف هذه البوابة؟', () => api('/api/payment-gateways', { method: 'DELETE', body: { id } }), 'حذف'),
  'edit-legal': ({ key, lang }) => legalDialog(key, lang),
  'new-legal': () => legalSettingsDialog(null),
  'legal-settings': ({ key }) => legalSettingsDialog(key),
  'toggle-legal': ({ key }) => {
    const d = state.data.legalDocuments?.[key];
    return act(() => api(`/api/admin/legal-documents/${key}`, { method: 'PATCH', body: { ...legalMeta(d), active: !d.active } }), d.active ? 'أُخفي المستند.' : 'أصبح المستند ظاهرًا.');
  },
  'move-legal': ({ key, direction }) => act(() => post(`/api/admin/legal-documents/${key}/move`, { direction }), 'تم الترتيب.'),
  'delete-legal': ({ key }) => confirmDialog(`حذف «${state.data.legalDocuments?.[key]?.title || key}» نهائيًا مع نصه؟`, () => api(`/api/admin/legal-documents/${key}`, { method: 'DELETE' }), 'حذف'),
  'new-help': () => helpDialog(null),
  'edit-help': ({ id }) => helpDialog(id),
  'move-help': ({ id, direction }) => act(() => post(`/api/admin/help-articles/${id}/move`, { direction }), 'تم الترتيب.'),
  'delete-help': ({ id }) => confirmDialog('حذف هذا السؤال من مركز المساعدة نهائيًا؟', () => api(`/api/admin/help-articles/${id}`, { method: 'DELETE' }), 'حذف'),
  'edit-contact': () => contactDialog(),
  'toggle-social': ({ key }) => {
    const c = state.data.contactInfo || {};
    const social = (c.social || []).map((item) => (item.key === key ? { ...item, visible: !item.visible } : item));
    return act(() => api('/api/admin/contact-info', { method: 'PUT', body: contactBody(c, social) }), 'تم التحديث.');
  },
  'edit-about': () => aboutDialog(),
  'download-backup': () => act(downloadBackup, 'نُزّلت النسخة الاحتياطية.'),
  'restore-backup': () => restoreDialog(),
  'suggest-content': ({ target }) => confirmDialog(SUGGESTED_PROMPTS[target], () => post('/api/admin/suggested-content', { target }), 'تعبئة'),
  'toggle-about': () => {
    const a = state.data.aboutPage || {};
    return act(() => api('/api/admin/about-page', { method: 'PUT', body: { ...a, active: a.active === false } }), a.active === false ? 'الصفحة ظاهرة الآن.' : 'أُخفيت الصفحة.');
  },
  'edit-home-section': ({ key }) => homeSectionDialog(key),
  'edit-home-banner': () => homeBannerDialog(),
  'toggle-home-section': ({ key }) => {
    const layout = homeLayout();
    const sections = layout.sections.map((item) => (item.key === key ? { ...item, visible: !item.visible } : item));
    return act(() => saveHomeLayout({ ...layout, sections }), 'تم التحديث.');
  },
  'move-home-section': ({ key, direction }) => {
    const layout = homeLayout();
    const sections = [...layout.sections];
    const index = sections.findIndex((item) => item.key === key);
    const target = index + (direction === 'up' ? -1 : 1);
    if (target < 0 || target >= sections.length) return undefined;
    [sections[index], sections[target]] = [sections[target], sections[index]];
    return act(() => saveHomeLayout({ ...layout, sections }), 'تم الترتيب.');
  },
  'add-policy-item': () => policyItemDialog(),
  'edit-policy-item': ({ id }) => policyItemDialog(id),
  'toggle-policy-item': ({ id, active }) => act(() => api(`/api/admin/venue-policy-items/${id}`, { method: 'PATCH', body: { active: active === '1' } }), 'تم التحديث.'),
  'delete-policy-item': ({ id }) => {
    const item = (state.data.venuePolicyItems || []).find((x) => x.id === id);
    confirmDialog(`حذف البند «${item?.label_ar || ''}»؟ تختفي إجابات أصحاب القاعات عنه من صفحات القاعات.`, () => api(`/api/admin/venue-policy-items/${id}`, { method: 'DELETE' }), 'حذف');
  },
};

document.addEventListener('click', (event) => {
  const el = event.target.closest('[data-action]');
  const handler = el && handlers[el.dataset.action];
  if (!handler) return;
  Promise.resolve(handler(el.dataset)).catch((error) => toast(error.message, true));
});

document.addEventListener('change', (event) => {
  if (event.target.matches('[data-language-select]')) setLanguage(event.target.value);
  if (event.target.matches('[data-page-size]')) {
    try { globalThis.localStorage?.setItem(`ons.admin.pageSize.${event.target.dataset.pageSize}`, event.target.value); } catch {}
    state.listPages[event.target.dataset.pageSize] = 1;
    render();
  }
  if (event.target.matches('[data-account-role]')) {
    state.filters.accountRole = event.target.value;
    state.listPages = {};
    render();
  }
  if (event.target.matches('[data-account-status]')) {
    state.filters.accountStatus = event.target.value;
    state.listPages = {};
    render();
  }
});

document.addEventListener('input', (event) => {
  if (event.target.matches('[data-account-search]')) {
    state.filters.accounts = event.target.value;
    state.listPages = {};
    const cursor = event.target.selectionStart;
    render();
    const replacement = $('[data-account-search]');
    replacement?.focus();
    replacement?.setSelectionRange(cursor, cursor);
  }
  if (event.target.matches('[data-list-search]')) {
    const name = event.target.dataset.listSearch;
    state.filters[name] = event.target.value;
    state.listPages = {};
    const cursor = event.target.selectionStart;
    render();
    const replacement = $(`[data-list-search="${name}"]`);
    replacement?.focus();
    replacement?.setSelectionRange(cursor, cursor);
  }
  if (event.target.matches('[data-provider-search]')) {
    state.filters.providerSearch = event.target.value;
    state.listPages = {};
    const cursor = event.target.selectionStart;
    render();
    const replacement = $('[data-provider-search]');
    replacement?.focus();
    replacement?.setSelectionRange(cursor, cursor);
  }
});

document.addEventListener('submit', async (event) => {
  if (event.target.matches('[data-settings-form]')) {
    event.preventDefault();
    const form = new FormData(event.target);
    const body = { ...Object.fromEntries([...form.entries()].filter(([key]) => !['__proto__'].includes(key))) };
    const booleanKeys = [
      'allow_registration','require_email_verification','require_phone_verification','phone_signup','maintenance_mode',
      'auto_approve_venues','auto_approve_bookings','allow_cancellations',
      'service_booking_enabled','notify_admin_new_booking','notify_admin_new_venue','notify_admin_support',
      'notify_owner_booking','notify_customer_status','notify_email',
    ];
    for (const key of booleanKeys) body[key] = form.has(key);
    for (const key of ['cancellation_window_days','owner_response_hours','payment_hours','session_days','login_attempt_limit','password_min_length','max_provider_portfolio_images','max_provider_upload_mb']) {
      body[key] = Number(form.get(key));
    }
    try {
      if (!Number.isInteger(body.password_min_length) || body.password_min_length < 8 || body.password_min_length > 32) {
        throw new Error('يجب أن يكون أقل طول لكلمة المرور من 8 إلى 32 حرفًا.');
      }
      await api('/api/admin/settings', { method: 'PUT', body });
      await refresh();
      toast('تم حفظ إعدادات النظام.');
    } catch (error) {
      toast(error.message, true);
    }
    return;
  }
  if (event.target.id !== 'login-form') return;
  event.preventDefault();
  const form = new FormData(event.target);
  const error = $('#login-error');
  error.hidden = true;
  try {
    const result = await post('/api/admin/login', {
      email: String(form.get('email')).trim(), password: String(form.get('password')),
      two_factor_code: String(form.get('two_factor_code') || '').trim(),
    });
    if (result.two_factor_required) {
      $('#login-factor').hidden = false;
      const input = event.target.elements.two_factor_code;
      input.required = true;
      input.focus();
      error.textContent = translateText('أدخل رمز تطبيق المصادقة أو أحد رموز الاسترداد.');
      error.hidden = false;
      return;
    }
    await refresh();
  } catch (cause) {
    error.textContent = localizedError(cause.message);
    error.hidden = false;
  }
});

// The browser's back and forward buttons move between the pages that were opened.
addEventListener('popstate', () => {
  if (state.user && pageFromHash() !== state.page) handlers.nav({ page: pageFromHash() }).catch((cause) => toast(localizedError(cause.message), true));
});

setInterval(refreshIfChanged, 20_000);
document.addEventListener('visibilitychange', refreshIfChanged);

(async () => {
  document.documentElement.lang = state.language;
  document.documentElement.dir = state.language === 'en' ? 'ltr' : 'rtl';
  document.title = state.language === 'en' ? 'Ons Admin Panel' : 'لوحة إدارة أنس';
  state.page = pageFromHash();
  render();
  try {
    await refresh();
  } catch {
    render();
  }
})();
