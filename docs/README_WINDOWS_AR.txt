SaveZone 1.3.0 - التشغيل الأول على Windows + Brave

1. فك ضغط الملف كاملًا في مجلد ثابت (مثلًا C:\SaveZone)، لا من داخل الـ ZIP ولا في Program Files.
2. انقر نقرًا مزدوجًا على launchers/windows/FIRST_RUN_Brave.cmd.
3. سيفتح Brave صفحة brave://extensions ومجلد dist/extension. فعّل Developer mode ثم Load unpacked
   واختر مجلد dist/extension. هذه خطوة يدوية يلزم تنفيذها مرة واحدة.
4. تجهّز النافذة المحرك (في المرة الأولى فقط، وتحتاج إلى إنترنت) وتظهر DONE. بعدها يعمل المحرك في الخلفية بدون نافذة ويبدأ تلقائيًا مع Windows، ويمكنك إغلاقها.
5. حدّث صفحة YouTube وجرّب الصوت.

المتطلبات التي يجب توفرها:
- Windows 10/11 64-bit، ومتصفح Brave، وإنترنت.
- Python 64-bit إصدار 3.10 أو أحدث. إن لم يكن موجودًا فسيفتح الملف صفحة التنزيل،
  وفعّل Add python.exe to PATH أثناء التثبيت.

بعد ذلك: launchers/windows/START_SaveZone.cmd للتشغيل، launchers/windows/STOP_SaveZone.cmd للإيقاف (يفرّغ قائمة التنزيلات المؤقتة
وملفات التنزيل غير المكتملة، لا الملفات الكاملة ولا الإعدادات). لا تنقل المجلد بعد تركيب الإضافة.
launchers/windows/DIAGNOSE_Windows.cmd للفحص، launchers/windows/SAVEZONE_REPORT.cmd لتقرير txt ترسله عند وجود مشكلة (راجعه أولًا).

الصوت في 1.1.0 يعمل من صفحة تابعة للإضافة نفسها حتى لا يمنعه Brave. إن ظهر طلب إذن
للشبكة المحلية، فراجعه قبل الموافقة.

مهم: هذه إضافة متصفح مع محرك Python، وليست EXE. جُرّبت في Linux/Chrome فقط. التشغيل على
Windows وBrave ويوتيوب حقيقي ما زال يحتاج إلى تجربتك. لا تعطّل برنامج الحماية.
الاسم والترخيص للمشروع الأصلي محفوظان. التفاصيل في WINDOWS_CHANGES.md.

الجديد في 1.2.0:
- زر "Browse" في Save Location لاختيار مجلد التنزيل بالماوس (إن فُتحت النافذة خلف المتصفح فانقر عليها من شريط المهام).
- حفظ ترجمة SRT مع التنزيل (من الإعدادات) + زر CC لعرض الترجمة أثناء التشغيل.
- مؤقت نوم في المشغل: من 15 إلى 120 دقيقة أو نهاية الفيديو.

الجديد في 1.3.0:
- التجهيز (مرة واحدة): launchers/windows/FIRST_RUN_Brave.cmd. التشغيل في الخلفية بدون نافذة: launchers/windows/START_SaveZone.cmd.
- إن توقف المحرك، فتشغّله الإضافة تلقائيًا (عند فتح المتصفح أو فتح الإضافة).
- الإيقاف: launchers/windows/STOP_SaveZone.cmd (ويمكن للإضافة تشغيله مجددًا عند الحاجة).
- منع التشغيل التلقائي كليًا: launchers/windows/DISABLE_AutoStart_Completely.cmd.
- اختياري: launchers/windows/ENABLE_StartAtLogin.cmd يشغّله مع Windows، و launchers/windows/DISABLE_StartAtLogin.cmd يلغي ذلك فقط.
- launchers/windows/START_Visible_Debug.cmd: تشغيل في نافذة ظاهرة للتشخيص فقط.
- إن كنت محمّلًا نسخة قديمة من الإضافة: احذفها من brave://extensions ثم Load unpacked لمجلد dist/extension الجديد (رقم الإضافة الثابت تغيّر).
