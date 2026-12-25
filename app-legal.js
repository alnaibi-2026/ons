// Policies and agreements. Loaded before app.js and uses its helpers.

const LEGAL_DESCRIPTIONS = {
  'privacy-policy': 'البيانات التي نجمعها، كيفية استخدامها، وحقوق أصحاب البيانات.',
  terms: 'قواعد التسجيل والبحث والحجز والدفع والإلغاء للعملاء.',
  'owner-terms': 'التزامات إدراج القاعات وإدارة الحجوزات والتعامل مع العملاء.',
  disclaimer: 'حدود دور المنصة، ودقة المعلومات، وطريقة الدفع.',
};

/**
 * The legal documents this account sees, in the admin's order. The server already leaves out hidden
 * documents and those meant for other groups; a placement keeps only those linked from that place
 * (signup, settings, footer or booking).
 */
function legalEntries(placement = '') {
  return Object.entries(state.data?.legalDocuments || {})
    .filter(([, documentItem]) => documentItem.active !== false && (!placement || (documentItem.placements || []).includes(placement)))
    .sort(([, a], [, b]) => (a.position ?? 0) - (b.position ?? 0));
}

function legalTitle(key, documentItem) {
  const english = window.onsI18n?.getLocale?.().startsWith('en');
  if (english) return documentItem?.title_en || LEGAL_TITLES_EN[key] || documentItem?.title || key;
  return documentItem?.title || getPolicyDefaults(key)?.title || key;
}

/** The built-in draft for the four first documents; an added document starts empty. */
function policyDefaultsFor(kind, documentItem = state.data?.legalDocuments?.[kind]) {
  return getPolicyDefaults(kind) || (documentItem ? { title: documentItem.title || kind, sections: [] } : null);
}

/** Links under the sign-up form, from the documents the admin placed there. */
function authPolicyLinks() {
  const documents = Array.isArray(state.signupDocuments) ? state.signupDocuments
    : [{ key: 'privacy-policy', title: 'سياسة الخصوصية' }, { key: 'terms', title: 'الشروط والأحكام للمستخدم' }];
  if (!documents.length) return '';
  const links = documents.map((item) => `<button type="button" data-action="legal-document" data-document="${h(item.key)}">${h(legalTitle(item.key, item))}</button>`);
  return `بالمتابعة، اطلع على ${links.length > 1 ? `${links.slice(0, -1).join('، ')} و${links[links.length - 1]}` : links[0]}.`;
}

/** Settings rows for the documents placed in the settings. */
function legalSettingsRows() {
  return legalEntries('settings').map(([key, documentItem]) => `<button class="settings-row" data-action="legal-document" data-document="${h(key)}"><span><strong>${h(legalTitle(key, documentItem))}</strong><small>${h(LEGAL_DESCRIPTIONS[key] || 'اقرأ المستند')}</small></span><b>←</b></button>`).join('');
}

function renderLegalDocuments() {
  const labels = { visitor: 'الزوار', customer: 'العملاء', owner: 'أصحاب القاعات', provider: 'مقدمو الخدمات' };
  const documents = legalEntries().concat(Object.entries(state.data.legalDocuments || {}).filter(([, item]) => item.active === false));
  return `${heading('المستندات القانونية', 'السياسات والاتفاقيات', 'حرّر البنود واحفظها لتظهر النسخ المحدّثة. إضافة المستندات وإخفاؤها وتحديد من يراها من لوحة الإدارة.')}<section class="legal-documents-grid">${documents.map(([key, documentItem]) => {
    const updatedAt = documentItem.updated_at;
    const updateLabel = updatedAt ? `آخر تعديل: ${h(new Date(updatedAt).toLocaleDateString(window.onsI18n.getLocale()))}` : 'مسودة أولية';
    const audience = (documentItem.audience || []).map((item) => labels[item] || item).join('، ');
    return `<article class="panel legal-document-card"><span class="activity-icon gold">§</span><div><h2>${h(legalTitle(key, documentItem))}</h2><p>${h(LEGAL_DESCRIPTIONS[key] || `يظهر لـ: ${audience}`)}</p><small>${updateLabel}${documentItem.active === false ? ' · مخفي' : ''} · تحتاج مراجعة واعتمادًا قانونيًا</small></div><div class="legal-document-actions"><button class="button button-soft button-small" data-action="legal-document" data-document="${h(key)}">عرض</button><button class="button button-primary button-small" data-action="edit-legal-document" data-document="${h(key)}">تحرير</button></div></article>`;
  }).join('') || '<p class="empty-state">لا توجد مستندات.</p>'}</section>`;
}

function getPolicyDefaults(kind) {
  const titles = {
    'privacy-policy': 'سياسة الخصوصية',
    terms: 'الشروط والأحكام للمستخدم',
    'owner-terms': 'الشروط والأحكام لأصحاب القاعات',
    disclaimer: 'إخلاء المسؤولية',
  };
  const title = titles[kind];
  if (!title) return null;
  const sections = kind === 'privacy-policy' ? [
    ['1. الجهة المسؤولة والتواصل', `<p>الجهة المسؤولة عن بياناتك هي <strong>[الاسم القانوني للجهة المشغلة لأنس]</strong>، وعنوانها <strong>[العنوان الرسمي]</strong>. للاستفسارات أو الطلبات المتعلقة بالخصوصية، تواصل عبر <strong>[بريد الخصوصية]</strong>.</p>`],
    ['2. البيانات التي نعالجها', `<ul><li>بيانات الحساب: الاسم، البريد الإلكتروني، رقم الهاتف، نوع الحساب، وبيانات التحقق.</li><li>بيانات الحجز: القاعة والتاريخ والوقت وعدد الضيوف وملاحظات الطلب وحالته.</li><li>المراسلات والتقييمات وطلبات الدعم والإشعارات المرتبطة بالحساب.</li><li>لصاحب القاعه: بيانات القاعة وبيانات الحساب البنكي التي يضيفها لاستلام التحويلات.</li><li>عند التحويل البنكي: صورة إيصال التحويل التي يرفعها العميل.</li><li>بيانات تقنية لازمة لتشغيل الجلسة وحمايتها، مثل ملفات تعريف ارتباط الجلسة ورمز حماية الطلب. تُحفظ بعض التفضيلات والمقارنات في متصفحك.</li><li>إذا فعّلت الإشعارات على جوالك أو متصفحك: رمز الإشعارات الذي تصدره Google Firebase لجهازك، ونوع الجهاز، بعد موافقتك.</li></ul>`],
    ['3. لماذا نستخدم البيانات؟', `<p>لإنشاء الحساب والتحقق منه، وإدارة القاعات والحجوزات والمدفوعات أو مراجعة الإيصالات، وتمكين التواصل والتقييمات والدعم، وحماية الخدمة ومنع إساءة الاستخدام، والوفاء بالالتزامات النظامية. لا نستخدم بياناتك لغرض غير متوافق مع هذه الأغراض إلا بعد إبلاغك أو الحصول على الموافقة اللازمة.</p>`],
    ['4. من يمكنه الاطلاع عليها؟', `<p>نشارك الحد اللازم من بيانات الحجز مع صاحب القاعه المعنية لإدارة الطلب، وقد نشارك بيانات القاعة ووسيلة التواصل اللازمة مع العميل. يطّلع موظفو الإدارة المخولون على البيانات عند الحاجة للدعم أو مراجعة الدفع. لا نبيع البيانات الشخصية.</p><p>قد نعتمد على مزودي استضافة ورسائل تحقق عبر واتساب من Meta وإشعارات مثل Google Firebase، ومزودي تسجيل الدخول أو الدفع عند تفعيلهم. يتلقون فقط البيانات اللازمة لتقديم خدمتهم، وتخضع المعالجة لشروطهم وإعدادات التكامل.</p>`],
    ['5. المدفوعات والإيصالات', `<p>تُدخل بيانات البطاقة في صفحة الدفع الآمنة لدى بوابة الدفع المعتمدة (ثواني أو OMPAY)، ولا يطّلع أنس على رقم البطاقة ولا يحفظه. نرسل إلى البوابة رقم الحجز ومبلغه واسمك وبريدك وهاتفك لإتمام العملية ومطابقتها، وتخضع معالجتها لسياسات البوابة. إذا ظهر أن الدفع تجريبي فلا يُخصم أي مبلغ حقيقي. تُحفظ صورة إيصال التحويل في الخادم وتتاح للمخولين لمراجعتها.</p>`],
    ['6. الاحتفاظ والحذف', `<p>نحتفظ بالبيانات ما دامت لازمة لتشغيل الحساب والحجوزات والدعم، أو للوفاء بالتزامات نظامية وحل النزاعات وحماية الحقوق. يمكنك طلب حذف الحساب من الإعدادات؛ يؤدي ذلك في التطبيق الحالي إلى تعطيل تسجيل الدخول وإخفاء بيانات الملف، وقد تبقى سجلات الحجز والمراسلات والسجلات اللازمة للمعاملات أو الالتزامات النظامية.</p>`],
    ['7. حقوقك وطلباتك', `<p>وفقًا للقوانين السارية، بما فيها قانون حماية البيانات الشخصية في سلطنة عُمان الصادر بالمرسوم السلطاني رقم 6/2022 عند انطباقه، يمكنك طلب الاطلاع على بياناتك أو نسخة منها، أو تصحيحها أو تحديثها أو حجبها، أو سحب موافقتك، أو طلب نقلها أو محوها، مع مراعاة الاستثناءات والالتزامات النظامية. قد نطلب معلومات للتحقق من هويتك قبل تنفيذ الطلب. استخدم [بريد الخصوصية] لتقديم طلب أو شكوى.</p>`],
    ['8. الأمان ومكان المعالجة', `<p>نطبق إجراءات حماية تشغيلية وتقنية مناسبة، لكن لا يمكن ضمان أمان مطلق لأي اتصال أو نظام. قد يعالج مزودو الخدمة بيانات خارج سلطنة عُمان بحسب مكان استضافتهم؛ وعند تفعيل ذلك، يجب استيفاء متطلبات النقل والحماية النظامية قبل الإطلاق.</p>`],
    ['9. إشعارات المتصفح والتفضيلات', `<p>إشعارات المتصفح اختيارية وتتطلب إذنًا من المتصفح، ويمكنك إيقافها من إعداداته. يمكنك كذلك تعديل التفضيلات المحلية أو حذف بيانات الموقع من المتصفح، مع ملاحظة أن ذلك قد ينهي جلستك أو يمحو المقارنات المحفوظة محليًا.</p>`],
    ['10. بيانات الأطفال والتعديلات', `<p>الخدمة ليست موجهة للأطفال. لا تُدخل بيانات طفل إلا إذا كنت مخولًا بذلك واستوفيت الموافقات التي يتطلبها القانون. قد نحدّث هذه السياسة عند تغير الخدمة أو المتطلبات النظامية، وسنبيّن تاريخ النسخة المعتمدة وأي تغييرات جوهرية.</p>`],
  ] : kind === 'terms' ? [
    ['1. الأطراف ونطاق الخدمة', `<p>تقدم <strong>[الاسم القانوني للجهة المشغلة لأنس]</strong> منصة أنس لعرض القاعات ومقارنتها وإرسال طلبات الحجز والتواصل مع أصحابها. تنظم هذه الشروط استخدام العميل للمنصة، ولا تحل محل شروط أصحاب القاعات المنفصلة.</p>`],
    ['2. الحساب والاستخدام', `<p>باستخدام الخدمة، تقر بأنك مؤهل قانونًا لإبرام هذه الشروط، وأن البيانات التي تقدمها صحيحة ومحدثة. حافظ على سرية بيانات الدخول ورموز التحقق، وأبلغنا فورًا عن أي استخدام غير مصرح به. لا يجوز إنشاء حساب بهوية منتحلة أو استخدام المنصة للإضرار بالآخرين أو مخالفة الأنظمة.</p>`],
    ['3. التزامات المستخدم', `<p>قدّم بيانات الحجز بدقة، وراجع وصف القاعة والسعر والتاريخ والخدمات وشروطها قبل إرسال الطلب. لا ترسل معلومات مضللة أو إيصال تحويل غير صحيح، ولا تستخدم المراسلات للإساءة أو التحايل. أنت مسؤول عن حفظ بيانات دخولك ورموز التحقق.</p>`],
    ['4. طلب الحجز وتأكيده', `<p>إرسال الطلب لا يعني تأكيد الحجز. يبقى الطلب بانتظار قرار صاحب القاعه، ثم بانتظار الدفع إذا وافق عليه. لا يعد الحجز مؤكدًا إلا بعد تسجيل نجاح الدفع أو اعتماد إيصال التحويل من الجهة المخولة. تعتمد المواعيد والتفاصيل على الطلب المعروض في حسابك.</p>`],
    ['5. الأسعار والعمولات والدفع', `<p>تظهر للعميل قيمة الطلب والضرائب المطبقة قبل الدفع. تُحدد عمولة المنصة المستحقة من صاحب القاعه وفق النسبة المحددة لكل قاعة من الإدارة، وتظهر في لوحة المالك. تظهر طريقة الدفع والمزود والمبلغ قبل إتمام العملية. إذا ظهر أن الدفع تجريبي فلا يُخصم أي مبلغ حقيقي.</p>`],
    ['6. التحويلات والإيصالات', `<p>عند تفعيل التحويل البنكي، يجب استخدام بيانات الحساب الظاهرة للحجز المعني ورفع إيصال حقيقي وواضح. يظل التحويل بانتظار المراجعة، ولا يؤكد الحجز رفع الإيصال وحده. يجوز رفض الإيصال غير الصحيح مع بيان السبب، ويجب اتباع تعليمات إعادة الرفع أو التواصل مع الدعم.</p>`],
    ['7. الإلغاء والاسترداد', `<p>تخضع طلبات الإلغاء والاسترداد لحالة الحجز وسياسة القاعة وشروط الدفع المعروضة وأحكام القانون. لا تفترض أن إرسال طلب الإلغاء يؤدي تلقائيًا إلى استرداد المبلغ؛ قد يتطلب الأمر مراجعة الإدارة أو مزود الدفع. تواصل مع الدعم عند وجود نزاع أو تأخير.</p>`],
    ['8. التقييمات والمحتوى', `<p>لا يُسمح بتقييم القاعة إلا بعد حجز مؤكد ومدفوع. أنت مسؤول عن الرسائل والتقييمات والصور والمعلومات التي ترفعها، وتتعهد بامتلاك حق استخدامها وألا تتضمن بيانات الغير دون مسوغ. تمنح أنس إذنًا محدودًا لعرض المحتوى اللازم لتشغيل المنصة، مع احتفاظك بحقوقك فيه.</p>`],
    ['9. التوفر وتعليق الحساب', `<p>نبذل جهدًا لتشغيل المنصة وصحة بياناتها، لكن قد يحدث توقف أو خطأ أو تأخر خارج سيطرتنا. يجوز تقييد الحساب أو تعليق استخدامه عند الاشتباه باحتيال أو مخالفة هذه الشروط أو متطلبات السلامة، مع مراعاة حقوق المستخدم والإجراءات النظامية.</p>`],
    ['10. التغييرات والتواصل والنظام المطبق', `<p>قد نحدّث الخدمة أو هذه الشروط، ويُعرض تاريخ اعتماد النسخة الجديدة قبل سريان التغييرات الجوهرية. تخضع هذه الشروط للقوانين المعمول بها في سلطنة عُمان، دون الانتقاص من أي حقوق آمرة للمستخدم. للاستفسارات أو الشكاوى: [بريد الدعم]، [العنوان الرسمي].</p>`],
  ] : kind === 'owner-terms' ? [
    ['1. نطاق العلاقة', `<p>تحدد هذه الشروط مشاركة صاحب القاعه في منصة أنس لعرض قاعاته واستقبال طلبات الحجز. أنس منصة تقنية وسيطة، ولا تصبح طرفًا في عقد الخدمة بين صاحب القاعه والعميل لمجرد استخدام المنصة.</p>`],
    ['2. الحساب والأهلية', `<p>تتعهد بأنك مخول بإدارة الحساب والقاعات، وأن بيانات الهوية والتواصل والتراخيص والتصاريح التي تقدمها صحيحة وسارية. حافظ على سرية بيانات الدخول، وحدّث بياناتك عند تغيرها.</p>`],
    ['3. بيانات القاعة والعروض', `<p>أنت مسؤول عن دقة صور القاعة ووصفها وموقعها وسعتها ومرافقها وأسعارها وباقاتها وعروضها وبيانات الحساب البنكي. لا تنشر معلومات مضللة أو صورًا لا تملك حق استخدامها، والتزم بالتراخيص ومتطلبات السلامة والأنظمة المطبقة.</p>`],
    ['4. التوفر وإدارة الطلبات', `<p>حدّث التقويم والتواريخ غير المتاحة، وراجع الطلبات والرسائل في الوقت المناسب. الموافقة على الطلب تتيح للعميل متابعة الدفع ولا تؤكد الحجز وحدها؛ لا تعتبر الحجز مؤكدًا حتى يظهر تأكيد الدفع أو اعتماد الإيصال بحسب آلية المنصة.</p>`],
    ['5. تنفيذ الحجز وخدمة العميل', `<p>بعد تأكيد الحجز، قدم الخدمة المتفق عليها في الموعد وبالمواصفات المعروضة، وأبلغ العميل عن أي تغيير جوهري، وتعامل مع الشكاوى والإلغاءات وفق الشروط المعروضة والقانون. أنت مسؤول عن العاملين والموردين والخدمات التي تقدمها في القاعة.</p>`],
    ['6. العمولة والتسويات', `<p>تحدد إدارة أنس نسبة العمولة لكل قاعة، وتُعرض النسبة والمبالغ التوضيحية في لوحة صاحب القاعه. قد تتغير النسبة بإشعار أو اتفاق مناسب قبل تطبيقها على الحجوزات اللاحقة. تحوّل الإدارة المستحقات إلى الحساب البنكي المسجل ثم توثّق التحويل في لوحة المالك. المبالغ التي يحوّلها العميل مباشرة إلى حساب القاعة لا تدخل في مستحقات المنصة للمالك.</p>`],
    ['7. بيانات العملاء والخصوصية', `<p>استخدم بيانات العميل فقط لإدارة الحجز والتواصل بشأنه، ولا تجمعها أو تشاركها أو تحتفظ بها خارج ما يلزم لتنفيذ الخدمة أو ما يوجبه القانون. اتخذ تدابير معقولة لحمايتها، وأبلغ إدارة أنس عن أي كشف أو استخدام غير مصرح به.</p>`],
    ['8. التقييمات والمحتوى', `<p>لا تنشر محتوى ينتهك حقوق الغير أو يسيء إليهم. تمنح أنس إذنًا محدودًا وغير حصري لعرض مواد القاعة على المنصة والترويج لها ضمن الخدمة؛ وتبقى مسؤولًا عن امتلاك الحقوق والتراخيص اللازمة.</p>`],
    ['9. المخالفات وتعليق الحساب', `<p>يجوز تقييد عرض القاعة أو تعليق الحساب عند الاشتباه ببيانات غير صحيحة أو احتيال أو إخلال متكرر بالحجوزات أو مخالفة هذه الشروط، مع مراعاة الإشعار والإجراءات النظامية وحقوق الأطراف.</p>`],
    ['10. التواصل والنظام المطبق', `<p>تخضع هذه الشروط للقوانين المعمول بها في سلطنة عُمان، دون الانتقاص من الحقوق الآمرة. للاستفسارات أو الاعتراضات تواصل عبر [بريد الدعم] أو [العنوان الرسمي].</p>`],
  ] : [
    ['1. دور المنصة', `<p>توفر أنس أدوات إلكترونية لعرض القاعات وإرسال طلبات الحجز والتواصل. لا تملك أنس القاعات ولا تديرها ولا تقدم خدمات المناسبات نيابة عن أصحابها، إلا إذا نص اتفاق مكتوب على خلاف ذلك.</p>`],
    ['2. معلومات القاعات', `<p>تُقدَّم تفاصيل القاعات والأسعار والصور والتوفر من أصحاب القاعات أو مصادر مرتبطة بها. نبذل جهدًا معقولًا لعرضها، لكن قد تتغير أو تحتوي على أخطاء؛ تحقّق من التفاصيل مباشرة قبل الالتزام، ولا يصبح الطلب حجزًا مؤكدًا إلا بعد اكتمال خطوات الموافقة والدفع.</p>`],
    ['3. مسؤولية تنفيذ الخدمة', `<p>صاحب القاعه مسؤول عن التراخيص والسلامة وجودة الخدمات وتنفيذ ما اتفق عليه مع العميل. أنس ليست طرفًا في هذه الخدمات، لكنها قد تساعد في إيصال البلاغات ومتابعة النزاعات دون ضمان نتيجة معينة.</p>`],
    ['4. الدفع', `<p>تعالج بوابة الدفع المعتمدة الدفع بالبطاقة، وقد يتأثر بأعطال المزود أو البنك. لا يتأكد الحجز إلا بعد ظهور تأكيد الدفع في حسابك. إذا ظهر أن الدفع تجريبي فلا يُخصم أي مبلغ حقيقي ولا يُعد إثباتًا لتحويل.</p>`],
    ['5. التوفر والأعطال والخدمات الخارجية', `<p>قد يتأثر الوصول إلى الخدمة بالصيانة أو انقطاع الشبكة أو أعطال مزودي الاستضافة والرسائل والدفع. لا نضمن عملًا متواصلًا بلا انقطاع، وسنسعى لمعالجة المشكلات ضمن حدود الإمكانات المتاحة.</p>`],
    ['6. حدود الإخلاء', `<p>لا يهدف هذا الإخلاء إلى استبعاد أو تقييد مسؤولية لا يسمح القانون باستبعادها، ولا ينتقص من حقوق المستخدم المقررة نظامًا. تخضع أي مسؤولية لشروط الاستخدام والقوانين السارية والوقائع الخاصة بكل حالة.</p>`],
    ['7. معلومات التواصل', `<p>للاستفسارات أو الإبلاغ عن مشكلة، تواصل عبر [بريد الدعم] أو [العنوان الرسمي].</p>`],
  ];
  return { title, sections };
}

function policyTextFromHtml(markup) {
  const container = document.createElement('div');
  container.innerHTML = markup;
  const textFromNode = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const children = [...node.childNodes].map(textFromNode);
    if (node.tagName === 'LI') return `• ${children.join('').trim()}`;
    if (node.tagName === 'P' || node.tagName === 'UL') return children.join(node.tagName === 'UL' ? '\n' : '\n\n');
    return children.join('');
  };
  return [...container.childNodes].map(textFromNode).join('\n\n').trim();
}

function renderPolicySections(sections) {
  return sections.map((section) => {
    const headingText = Array.isArray(section) ? section[0] : section.heading;
    const body = Array.isArray(section) ? section[1] : section.body;
    const content = Array.isArray(section) ? body : `<p>${h(body).replace(/\n/g, '<br>')}</p>`;
    return `<section><h3>${h(headingText)}</h3>${content}</section>`;
  }).join('');
}

// The admin's saved text in the language the user chose; English falls back to Arabic,
// and Arabic to the built-in draft (which carries the "needs completing" notice).
function legalSections(saved, defaults) {
  const english = window.onsI18n?.getLocale?.().startsWith('en');
  if (english && saved?.sections_en?.length) return { sections: saved.sections_en, draft: false, english: true };
  if (saved?.sections?.length) return { sections: saved.sections, draft: false, english: false };
  return { sections: defaults.sections, draft: true, english: false };
}

const LEGAL_TITLES_EN = {
  'privacy-policy': 'Privacy Policy',
  terms: 'Terms and Conditions',
  'owner-terms': 'Terms for Venue Owners',
  disclaimer: 'Disclaimer',
};

/** The documents the admin placed in the booking form (the disclaimer at first), in full. */
function renderBookingDisclaimer() {
  return legalEntries('booking').map(([key, documentItem]) => {
    const { sections, draft, english } = legalSections(documentItem, policyDefaultsFor(key, documentItem));
    if (!sections.length) return '';
    const notice = draft ? '<p class="policy-notice"><strong>مسودة تحتاج استكمالًا:</strong> استبدل الحقول بين [ ] ببيانات الجهة المشغلة ووسائل التواصل، وراجع النص مع مستشار قانوني قبل اعتماده أو استقبال حجوزات فعلية.</p>' : '';
    return `<section class="booking-disclaimer form-field full"${english ? ' dir="ltr" lang="en"' : ''}><h3>${h(legalTitle(key, documentItem))}</h3><div class="policy-copy">${notice}${renderPolicySections(sections)}</div></section>`;
  }).join('');
}

async function openPolicyPage(kind) {
  let saved = state.data?.legalDocuments?.[kind];
  if (!saved?.sections?.length && !saved?.sections_en?.length) saved = (await api('/api/legal-documents')).documents?.[kind] || saved;
  const defaults = policyDefaultsFor(kind, saved);
  if (!defaults) return toast('المستند المطلوب غير موجود.', true);
  const { sections, draft, english } = legalSections(saved, defaults);
  const notice = !sections.length ? '<p class="policy-notice">لم يُكتب نص هذا المستند بعد.</p>'
    : draft ? '<p class="policy-notice"><strong>مسودة تحتاج استكمالًا:</strong> استبدل الحقول بين [ ] ببيانات الجهة المشغلة ووسائل التواصل، وراجع النص مع مستشار قانوني قبل اعتماده أو استقبال حجوزات فعلية.</p>' : '';
  const buttons = [{ label: 'إغلاق', action: 'close' }];
  if (state.user?.role === 'admin') buttons.unshift({ label: 'تحرير المستند', className: 'button-primary', action: `edit-legal-document:${kind}` });
  openDialog({
    title: legalTitle(kind, saved || defaults),
    eyebrow: draft ? 'أنس · مسودة للمراجعة والاعتماد' : 'أنس',
    body: `<div class="policy-copy"${english ? ' dir="ltr" lang="en"' : ''}>${notice}${renderPolicySections(sections)}</div>`,
    buttons,
    wide: true,
  });
}

function readLegalEditorSections() {
  const form = document.getElementById('dialog-form');
  const count = Number(new FormData(form).get('section_count'));
  return Array.from({ length: count }, (_, index) => ({
    heading: String(new FormData(form).get(`heading-${index}`) || ''),
    body: String(new FormData(form).get(`body-${index}`) || ''),
  }));
}

function openLegalDocumentEditor(kind, sections = null) {
  if (state.user?.role !== 'admin') return toast('تحرير المستندات متاح لمدير النظام فقط.', true);
  const defaults = policyDefaultsFor(kind);
  if (!defaults) return toast('المستند المطلوب غير موجود.', true);
  const drafted = defaults.sections.map(([headingText, body]) => ({ heading: headingText, body: policyTextFromHtml(body) }));
  const savedSections = sections || (state.data.legalDocuments?.[kind]?.sections?.length ? state.data.legalDocuments[kind].sections : null)
    || (drafted.length ? drafted : [{ heading: '', body: '' }]);
  const sectionFields = savedSections.map((section, index) => `
    <section class="legal-editor-section">
      <div class="legal-editor-section-heading"><strong>البند ${index + 1}</strong><button class="button button-danger button-small" type="button" data-action="remove-legal-section" data-document="${kind}" data-index="${index}" ${savedSections.length === 1 ? 'disabled' : ''}>حذف البند</button></div>
      <label class="form-field"><span>عنوان البند <b>*</b></span><input name="heading-${index}" maxlength="160" required value="${h(section.heading)}" /></label>
      <label class="form-field"><span>نص البند <b>*</b></span><textarea name="body-${index}" maxlength="5000" rows="5" required>${h(section.body)}</textarea></label>
    </section>`).join('');
  openDialog({
    title: `تحرير ${defaults.title}`,
    eyebrow: 'التعديلات تحفظ وتظهر في نسخ المستندات',
    body: `<p class="help-text">يمكنك تعديل العناوين والنصوص وإضافة البنود. استخدم أسطرًا جديدة للتنسيق؛ يُعرض المحتوى كنص آمن دون تشغيل تعليمات HTML.</p><input type="hidden" name="section_count" value="${savedSections.length}" /><div class="legal-editor-sections">${sectionFields}</div><button class="button button-soft" type="button" data-action="add-legal-section" data-document="${kind}" ${savedSections.length >= 30 ? 'disabled' : ''}>＋ إضافة بند</button>`,
    buttons: [{ label: 'إلغاء', action: 'close' }, { label: 'حفظ المستند', className: 'button-primary', submit: true, action: 'submit' }],
    wide: true,
    onSubmit: async (form) => {
      const count = Number(form.get('section_count'));
      const updatedSections = Array.from({ length: count }, (_, index) => ({
        heading: String(form.get(`heading-${index}`) || '').trim(),
        body: String(form.get(`body-${index}`) || '').trim(),
      }));
      if (updatedSections.some((section) => !section.heading || !section.body)) throw new Error('أكمل عنوان ونص كل بند قبل الحفظ.');
      await api(`/api/legal-documents/${encodeURIComponent(kind)}`, { method: 'PUT', body: { sections: updatedSections } });
      closeDialog();
      await refresh({ keepPage: true, message: 'حُفظت تعديلات المستند.' });
    },
  });
}
