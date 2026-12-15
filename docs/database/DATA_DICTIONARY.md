# Data dictionary — proposed PostgreSQL schema (R2 baseline + 2026-12-02 additions)

> **Status: proposed design, not an applied database.** No SQL, EF Core migration or database exists in this repository (see [`EVOLUTION.md`](EVOLUTION.md)). Generated from [`baseline-R2-2026-12-01/schema_R2_REFERENCE.json`](baseline-R2-2026-12-01/schema_R2_REFERENCE.json) by keeping the R2 rows verbatim (Arabic descriptions as authored) and appending the rows marked **[+2026-12-02]**. Where an R2 note conflicts with the decisions of 2026-12-02, the decision wins — see [`../decisions/IMPLEMENTATION_ALIGNMENT.md`](../decisions/IMPLEMENTATION_ALIGNMENT.md).

Conventions: money = `bigint` fils; time = `timestamptz` (UTC, displayed in Asia/Amman); coordinates = `geography(Point,4326)`, never (0,0); `Null` column: لا = NOT NULL, نعم = nullable. FKs never cascade into money or history (see [`RELATIONSHIPS_AND_CONSTRAINTS.md`](RELATIONSHIPS_AND_CONSTRAINTS.md)).

**Storage tables:** 32 (R2 count, unchanged — the additions are columns, not tables). **Read models:** 6 (derived queries, not tables). **R2 columns:** 299; **proposed added columns:** 3.

## Contents

1. [`auth.users`](#authusers) — حسابات الدخول المشتركة بين الأدوار
2. [`auth.roles`](#authroles) — أدوار التطبيق
3. [`auth.user_roles`](#authuser_roles) — ربط الحسابات بالأدوار
4. [`auth.user_sessions`](#authuser_sessions) — جلسات الدخول
5. [`auth.refresh_tokens`](#authrefresh_tokens) — توكنات التجديد
6. [`accounts.user_profiles`](#accountsuser_profiles) — الاسم الشخصي للحساب
7. [`reference.governorates`](#referencegovernorates) — المحافظات: الاثنتا عشرة مزروعة في R9 (D-A125)، ويمكن للأدمن إضافة غيرها
8. [`reference.areas`](#referenceareas) — المناطق وتقسيماتها التفصيلية داخل المحافظة
9. [`reference.merchant_categories`](#referencemerchant_categories) — تصنيفات المتاجر
10. [`pricing.merchant_area_prices`](#pricingmerchant_area_prices) — أجرة توصيل مستقلة لكل تاجر ومنطقة
11. [`pricing.merchant_area_coverage`](#pricingmerchant_area_coverage) — مناطق التسليم التي يغطيها التاجر
12. [`accounts.merchants`](#accountsmerchants) — البيانات الأساسية للمتجر
13. [`accounts.merchant_pickup_locations`](#accountsmerchant_pickup_locations) — موقع استلام الطلبات من المتجر
14. [`accounts.captains`](#accountscaptains) — بيانات الكابتن
15. [`tracking.captain_availability`](#trackingcaptain_availability) — إتاحة الكابتن للعمل
16. [`tracking.captain_latest_locations`](#trackingcaptain_latest_locations) — آخر موقع صالح معروف للكابتن
17. [`auth.push_registrations`](#authpush_registrations) — تسجيل قناة تنبيهات تطبيق الكابتن
18. [`finance.commission_settings`](#financecommission_settings) — إعداد العمولة العام
19. [`orders.orders`](#ordersorders) — السجل الأصلي للطلب
20. [`orders.order_assignments`](#ordersorder_assignments) — تاريخ مسؤولية الكابتن عن الطلب
21. [`orders.order_events`](#ordersorder_events) — سجل مراحل وأحداث الطلب
22. [`orders.scheduled_commitments`](#ordersscheduled_commitments) — الالتزامات المستقبلية المؤكدة
23. [`dispatch.settings`](#dispatchsettings) — التحكم العام بالتوزيع
24. [`dispatch.attempts`](#dispatchattempts) — محاولة توزيع تلقائي لطلب
25. [`dispatch.batches`](#dispatchbatches) — الدفعات والنطاقات الفعلية
26. [`dispatch.order_offers`](#dispatchorder_offers) — العرض الموجه لكابتن مؤهل
27. [`finance.wallets`](#financewallets) — محفظة الكابتن
28. [`finance.wallet_recharges`](#financewallet_recharges) — شحن خارجي تحقّق منه الأدمن
29. [`finance.wallet_entries`](#financewallet_entries) — سجل الحركات المالية غير القابل لإعادة الكتابة
30. [`system.idempotency_records`](#systemidempotency_records) — منع تكرار الأوامر عند إعادة المحاولة
31. [`system.outbox_messages`](#systemoutbox_messages) — إرسال أحداث الأعمال بعد حفظ العملية
32. [`system.audit_events`](#systemaudit_events) — تدقيق إجراءات الإدارة والأمان
33. [`readmodels.captain_rating_summary`](#readmodelscaptain_rating_summary) — التقييم الحالي للكابتن
34. [`readmodels.captain_delivery_statistics`](#readmodelscaptain_delivery_statistics) — الإحصاءات منذ بدء عمل الكابتن
35. [`readmodels.captain_completed_deliveries`](#readmodelscaptain_completed_deliveries) — سجل الرحلات وتفاصيل الطلب السابق
36. [`readmodels.merchant_account_status`](#readmodelsmerchant_account_status) — وجود حساب التاجر وحالته — قراءة إدارية
37. [`readmodels.merchant_order_history`](#readmodelsmerchant_order_history) — قائمة طلبات المتجر الحالية والسابقة
38. [`readmodels.merchant_current_order_tracking`](#readmodelsmerchant_current_order_tracking) — متابعة الطلب الجاري وموقع الكابتن المسموح

## auth.users

**حسابات الدخول المشتركة بين الأدوار** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | المعرف الثابت للمستخدم، ومنه ترتبط معلوماته وبقية سجلاته. |
| `username` | `varchar(30)` | لا | مطلوب؛ 4–30 حسب قواعد الدخول السابقة | اسم الدخول الذي ينشئه الأدمن؛ ليس الاسم الكامل. |
| `normalized_username` | `varchar(30)` | لا | UNIQUE؛ صيغة موحدة غير حساسة لحالة الأحرف | المصدر الوحيد لمنع تكرار الاسم بين جميع الأدوار. |
| `password_hash` | `text` | لا | يديره ASP.NET Identity | بصمة كلمة المرور؛ لا تُحفظ كلمة المرور الأصلية. |
| `is_active` | `boolean` | لا | فحصه شرط للوصول؛ القيمة الابتدائية تقررها عملية الإنشاء | نشاط الحساب، مستقل عن إتاحة الكابتن للعمل. |
| `security_stamp` | `text` | نعم | حقل Identity تقني | إدارة التغييرات الأمنية وإبطال الاعتمادات حسب التنفيذ. |
| `concurrency_stamp` | `text` | نعم | حقل Identity تقني | اكتشاف تعارض تحديثات سجل الحساب. |
| `access_failed_count` | `integer` | لا | DEFAULT 0؛ CHECK >= 0 | عدد محاولات الدخول الفاشلة وفق سياسة Identity. |
| `lockout_enabled` | `boolean` | لا | تضبطه سياسة Identity | هل قفل محاولات الدخول مسموح لهذا الحساب. |
| `lockout_end` | `timestamptz` | نعم | NULL عند عدم وجود قفل مؤقت | نهاية القفل المؤقت، ولا تعني نهاية صلاحية الحساب. |
| `created_at` | `timestamptz` | لا | وقت السيرفر | وقت إنشاء الحساب. |
| `updated_at` | `timestamptz` | لا | يحدثه التطبيق عند التعديل | آخر تعديل، ولا يتحدث تلقائياً بمجرد DEFAULT now(). |
| `created_by_user_id` | `uuid` | نعم | FK -> auth.users.id | الأدمن المنشئ؛ NULL يقتصر على تهيئة الأدمن الأول/حدث نظام موثق. |

<details><summary>R2 notes</summary>

- إنشاء حساب Captain أو Merchant عملية Admin فقط داخل Backend؛ الدور القادم من العميل ليس تفويضاً.
- username فريد عالمياً، وahmad وAHMAD يعاملان كاسم واحد. القيد في PostgreSQL لازم حتى مع الفحص المسبق.
- المعرف ثابت ولا يُستخدم Username كمفتاح لربط الطلبات أو المحفظة.
- منع إعادة استعمال اسم بعد الحذف النهائي أو تغيير الاسم لم يُحسم؛ UNIQUE وحده يحمي السجلات الموجودة فقط.
- هذه أسماء ربط مقترحة لنموذج Identity، وليست دعوة لبناء جدول مستخدمين موازٍ له.
- حقول Identity الأخرى، إن ولدتها النسخة المعتمدة، تُراجع في Migrations. لا يعني وجودها اعتماد Email Login أو MFA أو تسجيل اجتماعي.

</details>

## auth.roles

**أدوار التطبيق** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف الدور. |
| `name` | `varchar(50)` | لا | أسماء حالية: Admin / Merchant / Captain | اسم تقني للدور، وليس تصنيف نشاط المتجر. |
| `normalized_name` | `varchar(50)` | لا | UNIQUE | اسم موحد لمنع تكرار الدور. |
| `concurrency_stamp` | `text` | نعم | حقل Identity | إدارة تحديث سجل الدور. |

<details><summary>R2 notes</summary>

- أدوار التطبيق مختلفة عن أدوار PostgreSQL المستخدمة لإدارة الاتصال وصلاحيات قاعدة البيانات.

</details>

## auth.user_roles

**ربط الحسابات بالأدوار** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `user_id` | `uuid` | لا | FK -> auth.users.id؛ جزء من PK مركب | الحساب. |
| `role_id` | `uuid` | لا | FK -> auth.roles.id؛ جزء من PK مركب | الدور المسند له. |

<details><summary>R2 notes</summary>

- PK(user_id, role_id) يمنع تكرار الربط.
- قدرة Identity التقنية على ربط أكثر من دور لا تعتمد تلقائياً سياسة منح مستخدم شهم أدواراً متعددة.
- صلاحيات إنشاء/تغيير الدور وتسجيلها بالتدقيق يتحقق منها السيرفر.

</details>

## auth.user_sessions

**جلسات الدخول** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف الجلسة؛ يمكن حمله في Access Token. |
| `user_id` | `uuid` | لا | FK -> auth.users.id | صاحب الجلسة. |
| `client_type` | `text` | لا | قيم تقنية مقترحة: captain_mobile / merchant_web / admin_web | الواجهة التي أنشأت الجلسة، ولا تمنح بحد ذاتها صلاحية. |
| `created_at` | `timestamptz` | لا | وقت السيرفر | بداية الجلسة. |
| `expires_at` | `timestamptz` | لا | CHECK > created_at | الحد النهائي وفق سياسة العمر التي سيتم حسمها. |
| `revoked_at` | `timestamptz` | نعم | NULL عندما لم تلغ الجلسة | وقت الإلغاء الصريح. |
| `revocation_reason` | `text` | نعم | سبب محدد غير سري | خروج، دخول جديد، إيقاف حساب أو سبب نظام. |

<details><summary>R2 notes</summary>

- للكابتن جلسة جهاز واحدة وفق القاعدة السابقة: دخول جديد يلغي السابقة ولا يلغي الطلب الجاري.
- لا يفترض تطبيق قاعدة الجهاز الواحد على موظفي الويب قبل حسم ذلك.
- Access Token مدته المستهدفة 15 دقيقة. التوكن الشهري ذُكر، لكن 30 يوماً ثابتة أو تمديدها بالنشاط لم يُحسم.
- قاعدة 90 يوماً من عدم النشاط موجودة في وثائق أقدم؛ لا تجمع بين السياسات أو تعتمد قيمة نهائية بصمت.
- فحص التوقيع والصلاحية في JWT لا يكفي وحده للإبطال الفوري؛ تنفيذ الوصول يلتزم بحالة المستخدم والجلسة.
- تفعيل/إلغاء الجلسات عند الدخول المتزامن يحتاج معاملة وتزامناً مضبوطين، وليس فحصاً ثم إدراجاً منفصلاً.

</details>

## auth.refresh_tokens

**توكنات التجديد** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف سجل التوكن. |
| `session_id` | `uuid` | لا | FK -> auth.user_sessions.id | الجلسة المرتبطة. |
| `token_hash` | `text` | لا | UNIQUE | بصمة قيمة عشوائية قوية؛ القيمة الأصلية لا تخزن هنا. |
| `created_at` | `timestamptz` | لا | وقت السيرفر | وقت الإصدار. |
| `expires_at` | `timestamptz` | لا | CHECK > created_at | لا يتجاوز الحد النهائي المقرر للجلسة. |
| `used_at` | `timestamptz` | نعم | يضبط عند تدويره | وقت استهلاكه بالتجديد. |
| `revoked_at` | `timestamptz` | نعم | يضبط عند إبطاله | إلغاء التوكن أو عائلته وفق السياسة. |
| `replaced_by_token_id` | `uuid` | نعم | FK -> auth.refresh_tokens.id | التوكن البديل الذي صدر معه Access Token جديد. |

<details><summary>R2 notes</summary>

- التدوير وتسجيل الاستهلاك وإصدار البديل تتم ذرياً مع منع استهلاك التوكن مرتين.
- يعالج العقد إعادة استخدام توكن مستهلك وتزامن طلبات التجديد، دون تخزين Access/Refresh خام في السجلات.
- انتهاء العمر والتدوير لا يعنيان تلقائياً بدء شهر جديد للجلسة.
- لا يوجد جدول Access Tokens مقترح لكل JWT؛ يبقى قرار آلية الإصدار القياسية ومفاتيح التوقيع جزءاً من تنفيذ Auth.

</details>

## accounts.user_profiles

**الاسم الشخصي للحساب** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `user_id` | `uuid` | لا | PK؛ FK -> auth.users.id | نفس معرف مستخدم Auth دون معرف بديل. |
| `full_name` | `text` | نعم | مطلوب للكابتن؛ إلزامه لمستخدم المتجر لم يُحسم | الاسم الكامل للشخص، وليس اسم النشاط التجاري. |
| `updated_at` | `timestamptz` | لا | وقت السيرفر | وقت آخر تحديث للملف. |

<details><summary>R2 notes</summary>

- اسم الكابتن الكامل مطلوب. Home تعرض أول جزء من الاسم فقط، بينما Profile يبقى بالاسم الكامل.
- اسم الشخص الذي يدير المتجر ذُكر سابقاً ثم غاب عن القائمة الأخيرة؛ السؤال ما زال بلا إجابة.
- اسم المتجر لا يُنسخ إلى full_name كبديل عن اسم شخص غير معروف.
- أطوال الاسم وسياسات تغيير الاسم غير محددة؛ اختيار text هنا تقني مقترح ولا ينشئ حداً تجارياً جديداً.

</details>

## reference.governorates

**المحافظات التي يدخلها الأدمن يدوياً** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف المحافظة. |
| `name_ar` | `text` | لا | اسم غير فارغ | اسم المحافظة بالعربية. |
| `name_en` | `text` | نعم | ترجمة مرجعية عند توفرها | الاسم الإنجليزي عند إدخاله. |
| `is_active` | `boolean` | لا | قيمة إدارة | صلاحية اختيارات جديدة دون مسح التاريخ. |
| `sort_order` **[+R9, 2026-12-14]** | `integer` | نعم | UNIQUE `uq_governorates_sort_order`؛ CHECK `ck_governorates_sort_order_positive` (> 0) | ترتيب العرض للمحافظات الاثنتي عشرة المزروعة (1–12، D-A125)؛ تضعه الهجرة فقط. فارغ لما يضيفه الأدمن لاحقاً، فيُعرض بعدها بالاسم. |

<details><summary>R2 notes</summary>

- الأدمن يدير سجل المحافظات، ثم المناطق والتقسيمات التابعة لها؛ لا قائمة إنتاج وهمية ثابتة.
- المحافظة تحل محل طبقة City في المسودة السابقة وفق قرار صاحب المشروع الأحدث؛ ليست Governorate وCity مترادفتين في الكود القديم.
- تعطيل المحافظة يمنع اختيارات طلب جديدة ضمنها، ولا يحذف السجلات السابقة. المدن ليست طبقة إلزامية إضافية في الإصدار الأول.

</details>

## reference.areas

**المناطق وتقسيماتها التفصيلية داخل المحافظة** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف المنطقة. |
| `governorate_id` | `uuid` | لا | FK -> reference.governorates.id | المحافظة التابعة لها. |
| `parent_area_id` | `uuid` | نعم | FK -> reference.areas.id؛ علاقة مركبة مع governorate_id | NULL للمنطقة الرئيسية؛ معرف المنطقة الأم للتقسيم التفصيلي. |
| `name_ar` | `text` | لا | غير فارغ | اسم المنطقة بالعربية. |
| `name_en` | `text` | نعم | عند توفر ترجمة معتمدة | الاسم الإنجليزي. |
| `is_active` | `boolean` | لا | قيمة إدارة | هل المنطقة مفعلة للاختيار. |
| `aliases` **[+2026-12-02]** | `text[]` | لا | DEFAULT '{}'; normalized for duplicate checks; not the official English name | الأسماء البديلة والتهجئات المستخدمة في البحث ومنع التكرار. |
| `admin_notes` **[+2026-12-02]** | `text` | نعم | Admin-only | ملاحظات داخلية للأدمن ظاهرة في واجهة المناطق. |

<details><summary>R2 notes</summary>

- المحافظة -> منطقة -> تقسيم تفصيلي؛ المنطقة والتقسيم في الجدول نفسه، بلا جدول منفصل لكل مستوى.
- parent_area_id يشير إلى منطقة ضمن المحافظة نفسها؛ يلزم UNIQUE(id, governorate_id) وFK مركبة (parent_area_id, governorate_id) عند التنفيذ.
- ممنوع الإشارة للنفس أو تكوين دورة؛ العمق المعتمد للواجهة هو منطقة وتقسيم تفصيلي، ولا يفترض عدد مستويات غير محدود من تلقاء المخطط.
- تسعير/تغطية التقسيم التفصيلي صريحان للتاجر؛ لا يرث سعر أو تغطية الأم تلقائياً. اختيار أي مستوى كوجهة يحتاج سعره وتغطيته الفعالين.
- تعطيل أصل جغرافي يمنع اختيار فروعه لطلب جديد حتى لو بقيت مفعلة محلياً. الطلب القديم يحتفظ بلقطة الاسم والأجرة.
- لا حاجة إلى Polygon في النسخة الأولى التي تعتمد قوائم يدوية وعنوان منطقة؛ لا شرط احتواء جغرافي لتسجيل موقع المتجر.

</details>

## reference.merchant_categories

**تصنيفات المتاجر** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف التصنيف. |
| `name_ar` | `text` | لا | غير فارغ | اسم التصنيف مثل مطعم أو مقهى؛ الأسماء الفعلية تدخل من الإدارة. |
| `name_en` | `text` | نعم | عند توفر ترجمة معتمدة | عرض التصنيف باللغة الإنجليزية. |
| `is_active` | `boolean` | لا | قيمة إدارة | تعطيل الاختيار الجديد دون حذف المراجع القديمة. |

<details><summary>R2 notes</summary>

- تصنيف النشاط منفصل عن دور الحساب Merchant.
- المطلوب المؤكد هو وجود تصنيف للمتجر. النموذج الحالي يمثل تصنيفاً واحداً؛ السماح بأكثر من تصنيف يحتاج قراراً قبل تثبيت العلاقة النهائية.

</details>

## pricing.merchant_area_prices

**أجرة توصيل مستقلة لكل تاجر ومنطقة** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `merchant_id` | `uuid` | لا | جزء PK؛ FK -> accounts.merchants.id | التاجر صاحب جدول السعر. |
| `area_id` | `uuid` | لا | جزء PK؛ FK -> reference.areas.id | المنطقة المسعرة. |
| `delivery_fee_fils` | `bigint` | لا | CHECK > 0؛ مضاعف 500 وفق القاعدة السابقة | الأجرة الكاملة بالفلس، لا تعتمد على مسافة الخرائط. |
| `is_active` | `boolean` | لا | قيمة إدارة | تفعيل السعر للطلبات الجديدة؛ لا يعيد تسعير الطلبات القديمة. |
| `updated_at` | `timestamptz` | لا | وقت السيرفر | آخر تعديل. |
| `updated_by_user_id` | `uuid` | لا | FK -> auth.users.id | الأدمن الذي اعتمد السعر. |

<details><summary>R2 notes</summary>

- PK(merchant_id, area_id): لا يوجد سعر عام للمنطقة يطبق تلقائياً على كل التجار.
- ثبت هذا التصحيح من نموذج MerchantAreaPrice وصفحة أسعار التجار في فرع Omar-Shaheem.
- تحفظ الأجرة الكاملة على orders كـsnapshot. تغيير السعر لا يغير طلباً سابقاً.
- الأهلية تحتاج منطقة فعالة وتغطية للتاجر وسعراً فعالاً موجباً؛ غياب السعر ليس سعراً صفرياً.
- لا يعتمد السعر على GPS أو مسافة مسار Google. تسعير أزواج مناطق الانطلاق والوصول لم يعتمد.
- قيد مضاعف 500 من التحليل السابق أبقي للمراجعة؛ لا تستنتج قواعد مالية جديدة من شكل الرسم.

</details>

## pricing.merchant_area_coverage

**مناطق التسليم التي يغطيها التاجر** · جدول مقترح لترجمة التغطية المستقلة الظاهرة في نسخة الأدمن · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `merchant_id` | `uuid` | لا | جزء PK؛ FK -> accounts.merchants.id | التاجر الذي يغطي المنطقة. |
| `area_id` | `uuid` | لا | جزء PK؛ FK -> reference.areas.id | منطقة التسليم المخدومة. |
| `enabled_at` | `timestamptz` | لا | وقت السيرفر | تاريخ تفعيل التغطية. |
| `enabled_by_user_id` | `uuid` | لا | FK -> auth.users.id | الأدمن المنفذ؛ تدقيق إجراءات التغطية في audit_events. |

<details><summary>R2 notes</summary>

- PK(merchant_id, area_id). التغطية مستقلة عن السعر؛ يمكن أن تغطي منطقة لم يسعرها الأدمن بعد، ولا يمكن الطلب إليها حتى يتوفر سعر صالح.
- وجود الصف يعني التغطية الحالية في النموذج المقترح؛ سحب التغطية يسجل كإجراء مدقق ولا يمحو الطلبات القديمة.
- لا توضع FK من السعر إلى التغطية: قد يجهز سعر لمنطقة غير مخدومة بعد.
- المرجع: src/domain/types.ts: MerchantCoverage، وsrc/application/queries.ts: resolveZoneFee في فرع Omar-Shaheem.
- هذه إضافة تقنية في مسودة ERD، وليست Migration مطبقة أو اعتماداً لعدد فروع/مستخدمي التاجر.

</details>

## accounts.merchants

**البيانات الأساسية للمتجر** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف الجهة التجارية، مختلف عن معرف المستخدم الذي يديرها. |
| `user_id` | `uuid` | لا | UNIQUE؛ FK -> auth.users.id | حساب Merchant الوحيد لهذا الفرع؛ غير مشترك مع فرع آخر. |
| `store_name` | `text` | لا | غير فارغ | اسم المتجر الكامل. |
| `category_code` **[R2 as implemented]** | `varchar(40)` | نعم | FK -> reference.merchant_categories.code | تصنيف المتجر؛ NULL يعني «يحتاج تصنيف». استُبدل به `category_id` في التصميم. |
| `store_phone_number` | `varchar(10)` | لا | نص أرقام محلية موحدة وفق القاعدة السابقة | هاتف المتجر، وليس هاتف الكابتن أو هاتف مستخدم المتجر الشخصي. |
| `is_active` | `boolean` | لا | قيمة إدارة | تفعيل المتجر تجارياً؛ مستقل عن وجود حساب الدخول وعن auth.users.is_active. |
| `created_at` | `timestamptz` | لا | وقت السيرفر | وقت تسجيل المتجر. |
| `updated_at` | `timestamptz` | لا | وقت السيرفر | وقت آخر تعديل. |
| `created_by_user_id` | `uuid` | لا | FK -> auth.users.id | الأدمن المنشئ. |

<details><summary>R2 notes</summary>

- كل فرع جهة Merchant مستقلة وله حساب مستقل. لا parent_merchant_id ولا رابط بين الفروع في النسخة الأولى.
- user_id فريد وغير NULL: حساب واحد لهذا الفرع وحساب المستخدم لا يرتبط بفرعين. ينشئ الأدمن User + Role + Merchant + PickupLocation في معاملة.
- بيانات الدخول في auth.users فقط؛ لا نسخ Username أو PasswordHash في المتجر.
- أزيل جدول merchant_users من R2 لأن علاقة المستخدمين المتعددين غير مطلوبة. التفويض يقارن هوية الجلسة مع merchants.user_id، لا قيمة MerchantId القادمة من المتصفح وحدها.
- وجود حساب الفرع يثبت بمرجعه؛ نشاط الحساب ونشاط المتجر حالتان منفصلتان يتحكم بهما الأدمن. الحذف الفعلي وسياسة الاحتفاظ لا تستنتجان من is_active.
- التصنيف مطلوب؛ لم يطلب صاحب المشروع تصنيفات متعددة أو تفرد الاسم/الهاتف، فلا نضيف قيوداً مخترعة.

</details>

## accounts.merchant_pickup_locations

**موقع استلام الطلبات من المتجر** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف نقطة الاستلام. |
| `merchant_id` | `uuid` | لا | UNIQUE؛ FK -> accounts.merchants.id | فرع مستقل له نقطة استلام حالية واحدة في تصميم الإصدار الأول. |
| `area_id` | `uuid` | لا | FK -> reference.areas.id | المنطقة المختارة؛ المحافظة تستخرج من المنطقة. |
| `pickup_point` | `geography(Point,4326)` | لا | إحداثيات صحيحة؛ ليست (0,0)؛ بلا شرط احتواء في منطقة توصيل | إحداثيات الاستلام الدقيقة. |
| `is_active` | `boolean` | لا | قيمة إدارة | صلاحية النقطة للاستخدام الجديد. |
| `created_at` | `timestamptz` | لا | وقت السيرفر | إنشاء النقطة. |
| `updated_at` | `timestamptz` | لا | وقت السيرفر | آخر تعديل للإحداثيات. |
| `updated_by_user_id` | `uuid` | لا | FK -> auth.users.id | الأدمن الذي حدد/عدل الموقع وفق القاعدة السابقة. |

<details><summary>R2 notes</summary>

- نقطة استلام واحدة لكل حساب فرع في النسخة الأولى؛ هذا تبسيط تقني متوافق مع فصل الفروع، لا دعم فروع متعددة تحت حساب واحد.
- area_id يحدد المنطقة/التقسيم المختار ومنها المحافظة؛ يمكن إرسال GovernorateId للتحقق دون تكراره كحقيقة مستقلة.
- pickup_point موقع المتجر الدقيق، لا مركز المنطقة ولا GPS العميل. X=Longitude وY=Latitude.
- التسجيل يقبل إحداثيات صحيحة ليست (0,0)، دون قيد احتواء ضمن مناطق التوصيل أو أسعارها.
- التغيير لا يعيد كتابة pickup_point_snapshot للطلبات السابقة. نقطة الاستلام يجب أن تخص Merchant الطلب بقيود مركبة/معاملة.

</details>

## accounts.captains

**بيانات الكابتن** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `user_id` | `uuid` | لا | PK؛ FK -> accounts.user_profiles.user_id | معرف الكابتن نفسه من Users، مع وجود ملفه الشخصي. |
| `phone_number` | `varchar(10)` | لا | نص أرقام محلية موحدة | هاتف الكابتن؛ لا يحفظ كعدد حتى لا يفقد الصفر الأول. |
| `work_governorate_id` | `uuid` | نعم | FK -> reference.governorates.id؛ الإلزام/النطاق يحتاج تأكيداً | محافظة العمل أو نطاقه الأولي إذا تقرر استخدامه. |
| `created_at` | `timestamptz` | لا | وقت السيرفر | وقت إنشاء بيانات الكابتن. |
| `updated_at` | `timestamptz` | لا | وقت السيرفر | آخر تعديل. |
| `admin_rating` | `numeric` | نعم | CHECK finite ضمن 0..5؛ NULL بلا تقييم | قيمة التقييم الحالية التي يحددها الأدمن من صفحة الكباتن. |
| `rated_by_user_id` | `uuid` | نعم | FK -> auth.users.id؛ Admin فقط | الأدمن صاحب آخر تقييم حالي. |
| `rated_at` | `timestamptz` | نعم | وقت السيرفر؛ مقترن بحقول التقييم | وقت آخر اعتماد لقيمة التقييم. |
| `admin_notes` **[+2026-12-02]** | `text` | نعم | Admin-only; never in Captain/Merchant DTOs or audit `changes` | ملاحظات الأدمن الداخلية الظاهرة في واجهة الكباتن الحالية. |
| `captain_number` **[+R8, 2026-12-13]** | `bigint` | لا | UNIQUE؛ CHECK > 0؛ DEFAULT nextval(accounts.captain_number_seq) | رقم تسجيل الكابتن الدائم (D-A120)، يظهر للأدمن بصيغة `KP-0001`. |

<details><summary>R2 notes</summary>

- الاسم الكامل موجود في accounts.user_profiles، وUsername في auth.users؛ لا ينسخان إلى هذا الجدول.
- إكمال الملف شرط أهلية سابق؛ تفاصيل المحافظة/نطاق العمل الإلزامية لا تُخترع من هذا العمود المقترح.
- لا توجد هنا أعمدة balance أو current_order_id أو rating_average باعتبارها مصادر مستقلة؛ مصادرها موضحة في جداولها.
- لم نضف مركبة أو حساباً بنكياً أو وثائق هوية أو تاريخ ميلاد؛ لم تعتمد كمتطلبات لهذا الملف.
- مصدر التقييم في النسخة الأولى الأدمن وحده من صفحة الكباتن. حقل admin_rating قيمة حالية، وليس متوسط آراء تجار أو عملاء.
- لا نضيف جدول تقييمات لكل رحلة؛ وجود تقييم أحدث يستبدل القيمة الحالية ويسجل السابق/الجديد والمنفذ والوقت في audit_events.
- حقول admin_rating/rated_by_user_id/rated_at كلها NULL قبل أول تقييم، وتملأ معاً بعده. صفر تقييم صريح إن اعتمده الأدمن، ولا يحل محل NULL.
- work_governorate_id اختيار نطاق محتمل فقط؛ لا يحول مجرد وجوده إلى منع استقبال طلبات محافظة أخرى دون قرار أهلية.

</details>

## tracking.captain_availability

**إتاحة الكابتن للعمل** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `captain_user_id` | `uuid` | لا | PK؛ FK -> accounts.captains.user_id | الكابتن. |
| `is_available` | `boolean` | لا | DEFAULT false؛ أمر مؤكد من السيرفر | هل أعلن استعداده لاستقبال الطلبات. |
| `changed_at` | `timestamptz` | لا | وقت السيرفر | وقت آخر تغيير مؤكد. |
| `changed_by_user_id` | `uuid` | نعم | FK -> auth.users.id | الكابتن/الأدمن؛ NULL لحدث نظام موثق. |

<details><summary>R2 notes</summary>

- حالة الحساب في Users، والإتاحة هنا، وصلاحية GPS، ووجود طلب جارٍ مفاهيم منفصلة.
- busy يستنتج من الإسناد/الطلب النشط، لا من Boolean ثان قد يتعارض معه.
- إشارات أذونات الجهاز تحتاج عقد تقرير موثوق؛ لم تعتمد أعمدة أذونات كإثبات دائم.
- شرط Push للإتاحة الوارد سابقاً تعارض مع إرشاد Apple 4.5.4، وقراره ما زال يحتاج حسمًا؛ لا يعتمده هذا الملف كحل نهائي.

</details>

## tracking.captain_latest_locations

**آخر موقع صالح معروف للكابتن** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `captain_user_id` | `uuid` | لا | PK؛ FK -> accounts.captains.user_id | صف واحد يحدث لكل كابتن. |
| `session_id` | `uuid` | لا | FK -> auth.user_sessions.id | الجلسة التي أرسلت العينة؛ يتحقق من ملكيتها. |
| `position` | `geography(Point,4326)` | لا | نقطة صحيحة ليست (0,0)؛ فهرس GiST مقترح | إحداثيات الكابتن. |
| `accuracy_m` | `double precision` | لا | قيمة finite غير سالبة | الدقة المبلغ عنها بالأمتار؛ أهلية العرض تتطلب <=100m حسب القاعدة السابقة. |
| `captured_at` | `timestamptz` | لا | وقت التقاط العينة؛ يتحقق من عمرها | زمن الهاتف ليس وحده مصدر الحكم. |
| `received_at` | `timestamptz` | لا | وقت السيرفر، لا يرسله العميل كسلطة | وقت وصول العينة الصالحة. |
| `sequence_number` | `bigint` | نعم | عقد تقني مقترح؛ موجب/متزايد ضمن الجلسة | منع استبدال موقع أحدث بعينة أقدم وصلت متأخرة. |

<details><summary>R2 notes</summary>

- هدف الإرسال السابق: كل 30 ثانية أثناء Available أو وجود توصيل نشط. صلاحية العينة للعروض 90 ثانية، بدقة ضمن 100 متر.
- هذه أهداف تشغيلية مع قيود نظام الهاتف؛ لا ضمان لتوقيت الخلفية.
- إرسال نفس العينة القديمة مع وقت استلام جديد لا يجعلها موقعاً جديداً صالحاً؛ يلزم التحقق من captured_at والعمر والتسلسل.
- فقد الموقع لا يلغي توصيلاً جارياً. الأدمن يرى آخر موقع ووقته مع تنبيه القِدم.
- لا نحتفظ تلقائياً بمسار دائم لكل حركة؛ أخذ عينات التاريخ ومدة الاحتفاظ غير محددين.
- PostGIS اختيار تقني مقترح؛ لا نخزن Latitude/Longitude مستقلين قابلين للتعديل فوق position نفسه.

</details>

## auth.push_registrations

**تسجيل قناة تنبيهات تطبيق الكابتن** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف تسجيل قناة الجهاز. |
| `session_id` | `uuid` | لا | FK -> auth.user_sessions.id | الجلسة صاحبة القناة؛ المستخدم مشتق منها. |
| `platform` | `text` | لا | android / ios | منصة التطبيق. |
| `push_token` | `text` | لا | حفظ محمي ومقيد الوصول؛ ليس Refresh Token | قيمة FCM/APNs اللازمة فعلياً لإرسال التنبيه. |
| `registered_at` | `timestamptz` | لا | وقت السيرفر | بدء التسجيل. |
| `updated_at` | `timestamptz` | لا | وقت السيرفر | آخر تحديث/تدوير لقيمة القناة. |
| `revoked_at` | `timestamptz` | نعم | NULL أثناء صلاحية الربط | إلغاء التسجيل عند انتهاء ملكية الجلسة وفق العقد. |

<details><summary>R2 notes</summary>

- البيانات التشغيلية المطلوبة معتمدة كاتجاه، لكن مزود Push والعقد الفعلي لم يكتمل تحليلهما.
- يمنع ربط نفس القناة النشطة بجلسات/مستخدمين متعارضين؛ ينقل الربط بتفويض وتزامن مناسبين.
- push_token مطلوب للإرسال فلا يعامل مثل بصمة Refresh Token غير القابلة للاسترجاع؛ لا يكتب في logs.
- ليس هناك جدول واجهة Notifications أو سجل إشعارات للمستخدم؛ الشاشة والسجل ألغيا، والتنبيهات التشغيلية بقيت.

</details>

## finance.commission_settings

**إعداد العمولة العام** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `smallint` | لا | PK؛ صف إعداد واحد، القيمة 1 | إعداد عام للنظام. |
| `commission_rate_bps` | `integer` | لا | CHECK 0..10000؛ البداية السابقة 2000 | النسبة بوحدة basis points: 2000 = 20%. |
| `updated_at` | `timestamptz` | لا | وقت السيرفر | وقت التغيير. |
| `updated_by_user_id` | `uuid` | لا | FK -> auth.users.id | الأدمن الذي غيّر النسبة. |

<details><summary>R2 notes</summary>

- نسبة عامة واحدة، وليس لكل كابتن نسبة مستقلة.
- التغيير يؤثر في اللقطات الجديدة فقط؛ النسبة والمبلغ المثبتان على طلب سابق لا يعاد حسابهما.
- تغييرات الإعداد تسجل في سجل التدقيق؛ فترة الاحتفاظ بالتدقيق لم تحدد.

</details>

## orders.orders

**السجل الأصلي للطلب** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف الطلب الثابت عبر مراحله وإعادة إسناده. |
| `merchant_id` | `uuid` | لا | FK -> accounts.merchants.id | المتجر صاحب الطلب. |
| `created_by_user_id` | `uuid` | لا | FK -> auth.users.id | الحساب المخول الذي أنشأ الطلب. |
| `pickup_location_id` | `uuid` | لا | FK -> accounts.merchant_pickup_locations.id | مرجع نقطة استلام المتجر. |
| `destination_area_id` | `uuid` | لا | FK -> reference.areas.id | منطقة العميل المطلوبة؛ لا توجد إحداثيات عميل. |
| `order_kind` | `text` | لا | instant / scheduled | نوع الطلب المعتمد سابقاً. |
| `status` | `text` | لا | مجموعة الحالات المحددة في قسم القواعد | حالة الطلب الحالية؛ مصدرها السيرفر. |
| `merchant_name_snapshot` | `text` | لا | لقطة تاريخية غير فارغة | اسم المتجر كما يلزم عرضه بسجل العملية. |
| `pickup_label_snapshot` | `text` | نعم | لقطة عند توفرها | وصف نقطة الاستلام دون اختراع عنوان مفقود. |
| `pickup_point_snapshot` | `geography(Point,4326)` | لا | موقع صالح عند إنشاء الطلب | لقطة موقع الاستلام؛ لا تستبدل بموقع العميل. |
| `destination_area_name_snapshot` | `text` | لا | لقطة تاريخية | اسم منطقة التسليم المطلوب في التفاصيل والسجل. |
| `customer_name` | `text` | نعم | اختياري؛ الفراغ يعامل كغياب | اسم العميل الذي يدخله المتجر؛ لا ينشئ حساب عميل. |
| `customer_phone` | `varchar(10)` | نعم | اختياري؛ نص موحد | هاتف العميل؛ ليس شرط بدء التوصيل أو إتمامه. |
| `delivery_notes` | `text` | نعم | اختياري | ملاحظات التسليم؛ مستقلة عن تعليمات الاستلام. |
| `pickup_instructions` | `text` | نعم | اختياري | تعليمات استلام الطلب من المتجر. |
| `delivery_fee_fils` | `bigint` | لا | CHECK >=0؛ مضاعف 500 حسب القاعدة السابقة | أجرة التوصيل الكاملة المثبتة عند إنشاء الطلب. |
| `commission_rate_bps_snapshot` | `integer` | نعم | CHECK 0..10000؛ مقترن بمبلغ اللقطة | النسبة المثبتة في نقطة التثبيت المعتمدة، لا قبلها تلقائياً. |
| `commission_amount_fils_snapshot` | `bigint` | نعم | CHECK >=0؛ لا يتجاوز الأجرة | مبلغ العمولة بالفلس بعد التقريب المتفق عليه. |
| `scheduled_pickup_at` | `timestamptz` | نعم | مطلوب إذا كان kind=scheduled | موعد الاستلام المجدول؛ دلالة المنطقة الزمنية تحتاج استكمال العقد. |
| `pickup_arrived_at` | `timestamptz` | نعم | أول وصول مثبت من السيرفر؛ لا يؤخذ من ساعة الجهاز | زر وصلت للمتجر للكابتن؛ وجوده يغلق إلغاء التاجر لهذا الطلب. |
| `created_at` | `timestamptz` | لا | وقت السيرفر | وقت إنشاء الطلب. |
| `updated_at` | `timestamptz` | لا | وقت السيرفر | آخر تغيير. |
| `delivered_at` | `timestamptz` | نعم | مطلوب عند delivered | وقت إتمام التسليم المؤكد. |
| `cancelled_at` | `timestamptz` | نعم | مطلوب عند cancelled | وقت الإلغاء المؤكد. |

<details><summary>R2 notes</summary>

- حالات الطلب السابقة: pending_dispatch, awaiting_captain, offered_privately, accepted, heading_to_pickup, picked_up, on_the_way, delivered, cancelled, dispatch_expired.
- أسماء الحالات أعلاه هي القاعدة الحالية المعروفة؛ لا يغيّر العميل الحالة بـPATCH عام ولا يضيف حالات مخترعة.
- لقطة العمولة: أول توزيع عام للطلب الفوري؛ أو نقطة القبول/الإسناد الخاص المعتمدة؛ أو تأكيد الأدمن لالتزام مجدول. لا تفترض تثبيتها عند إنشاء كل طلب.
- يكون حقلا لقطة العمولة معاً NULL قبل نقطة التثبيت، ومعاً بقيمة بعدها. لا يُحوّل NULL إلى عمولة صفر.
- لا توجد أعمدة PIN/OTP أو محاولات تحقق أو قفل استلام: صاحب المشروع ألغى رمز الاستلام تماماً.
- تم الاستلام يؤكدها السيرفر دون رمز؛ زر بدء التوصيل المنفصل يبقى، ثم إتمام التسليم.
- الطلبات السابقة ليست نسخة في جدول ثان؛ هي قراءات من هذا السجل وإسناداته وأحداثه.
- يحافظ السجل التاريخي على تفاصيل الطلب اللازمة؛ سياسة حذف/تعمية بيانات العميل لم تُحسم ولا يُفهم snapshot على أنه احتفاظ أبدي بالمعلومات الشخصية.
- الإسناد الحالي يستخرج من order_assignments، فلا نضيف captain_id حالياً كمصدر ثان مستقل قد يتعارض.
- قرار R2: إذا غاب هاتف العميل يأخذه الكابتن من المتجر ثم يتواصل خارج النظام في الإصدار الأول. الهاتف يبقى اختيارياً ولا نخترع حساب عميل أو GPS له.
- زر «وصلت للمتجر» مستقل عن «تم الاستلام»: يسجل السيرفر pickup_arrived_at وحدث pickup_arrived مع الإسناد الجاري والمنفذ. لا نضيف حالة Order جديدة لمجرد حفظ الوصول.
- إلغاء Merchant مسموح لطلب فرعه قبل أول وصول فقط: pickup_arrived_at=NULL، ولم يستلم/يسلم الطلب، والطلب غير منتهٍ. الفحص والتحديث في معاملة لمنع السباق مع الوصول.
- لا يملك الكابتن أمر إلغاء. Admin مخول بالإلغاء عبر مراحل الطلب؛ ما بعد الاستلام لا يمنح Merchant استثناءً.
- إلغاء الأدمن لعملية اكتملت وخصمت عمولتها يحتاج سياسة تصحيح/تسوية؛ صلاحية الأدمن لا تحسم مبلغ العكس. لا نمحو delivered_at أو Ledger، ولا نعكس خصماً تلقائياً بلا قرار.
- الإلغاء يسجل الفاعل والسبب/الوقت في order_events، ويسحب العروض وينهي الإسناد/الالتزام مع الحدث وOutbox؛ لا حجز عمولة لفكه.
- تم الاستلام يتطلب الوصول المثبت من الكابتن الجاري؛ لا يدمج الزرين ولا يتيح الاستلام تجاوز خطوة الوصول. معالجة الوصول أو الاستلام الخاطئ للأدمن بإجراء مدقق.
- التحصيل النقدي أو CliQ للوجبة وأجرة التوصيل خارج نطاق الإصدار الأول؛ لا ندعي أن delivery_fee_fils إيصال تحصيل أو قيد شراء وجبة.

</details>

## orders.order_assignments

**تاريخ مسؤولية الكابتن عن الطلب** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف الإسناد؛ يحمل في الأوامر لمنع قبول أمر من إسناد قديم. |
| `order_id` | `uuid` | لا | FK -> orders.orders.id | الطلب. |
| `captain_user_id` | `uuid` | لا | FK -> accounts.captains.user_id | الكابتن المسؤول في هذه الفترة. |
| `started_at` | `timestamptz` | لا | وقت السيرفر | بداية مسؤولية التنفيذ الفعلي. |
| `ended_at` | `timestamptz` | نعم | NULL طالما الإسناد جارٍ | نهاية الإسناد بتسليم/إلغاء/نقل. |
| `start_reason` | `text` | لا | وصف تقني مقترح للقبول أو الإسناد | سبب بداية الإسناد. |
| `end_reason` | `text` | نعم | مطلوب عند إنهاء الإسناد حسب العقد | تسليم، إلغاء أو إعادة إسناد؛ القيم التفصيلية تحتاج تثبيتاً. |
| `actor_user_id` | `uuid` | نعم | FK -> auth.users.id | من أكد القبول/الإسناد؛ NULL لعمل نظام موثق. |

<details><summary>R2 notes</summary>

- إسناد جارٍ واحد للطلب، وتوصيل نشط واحد للكابتن. تفرض بقيود تزامن/فهارس فريدة مناسبة، وليس UI فقط.
- لا تدخل الالتزامات المجدولة المستقبلية في هذا القيد قبل تفعيلها كتوصيل فعلي.
- لا يعاد استخدام إسناد انتهى؛ النقل يغلق السابق وينشئ إسناداً جديداً لنفس order_id في معاملة واحدة.
- الاستعلام عن سجل كابتن والتحقق من ملكيته لا يعتمد على captain_id يرسله العميل بلا تفويض.
- إتمام التسليم ينهي الإسناد ويحفظ حدثاً وخصماً واحداً في نفس المعاملة.
- تتبع التاجر يرتبط بهذا assignment_id، وليس بالكابتن وحده؛ عند النقل يسقط تفويض موقع الكابتن السابق ولا تعرض إحداثياته كأنها للكابتن الجديد.
- للمؤجل ينشأ إسناد التنفيذ عند ضغط الكابتن «بدء الذهاب للاستلام» فقط، لا بمجرد تأكيد الأدمن ولا عند حلول الموعد. الأمر يفحص الكابتن والالتزام وحالة الطلب وعدم وجود توصيل نشط آخر تحت التزامن.

</details>

## orders.order_events

**سجل مراحل وأحداث الطلب** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف الحدث. |
| `order_id` | `uuid` | لا | FK -> orders.orders.id | الطلب. |
| `assignment_id` | `uuid` | نعم | FK -> orders.order_assignments.id | الإسناد المرتبط إن وجد. |
| `actor_user_id` | `uuid` | نعم | FK -> auth.users.id | منفذ الإجراء؛ NULL للنظام. |
| `event_type` | `text` | لا | أسماء تقنية يحددها عقد الأحداث | إنشاء، قبول، استلام، بدء توصيل، تسليم، إلغاء، نقل أو حدث توزيع مهم. |
| `from_status` | `text` | نعم | من حالات الطلب؛ NULL للإنشاء | الحالة السابقة إن كان حدث انتقال. |
| `to_status` | `text` | نعم | من حالات الطلب | الحالة اللاحقة؛ بعض الأحداث لا تغير الحالة. |
| `occurred_at` | `timestamptz` | لا | وقت السيرفر | وقت وقوع الحدث. |
| `reason` | `text` | نعم | سبب مدقق بلا أسرار | توضيح الإلغاء/النقل أو الاستثناء عند الحاجة. |
| `operation_id` | `uuid` | نعم | FK -> system.idempotency_records.id | العملية التي أنتجت الحدث إن كانت أمراً قابلاً لإعادة المحاولة. |

<details><summary>R2 notes</summary>

- سجل تاريخي Append-only. لا يوضع فيه Password أو PIN أو Token أو نسخة عشوائية من كامل الطلب.
- لا يعوض عن Wallet Ledger؛ الأثر المالي له سجل وقيود مستقلة.
- تسوية ما بعد الاستلام/التعويضات تبقى Admin-only؛ نموذج الحادث والتسوية التفصيلي ليس محسوماً في هذا الملف.
- أحداث R2: scheduled_captain_started، وpickup_arrived، وmerchant_cancelled/admin_cancelled أسماء تقنية مقترحة. كل حدث يحمل المنفذ والإسناد والوقت؛ يلزم تحقق الدور والملكية في السيرفر.

</details>

## orders.scheduled_commitments

**الالتزامات المستقبلية المؤكدة** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف الالتزام. |
| `order_id` | `uuid` | لا | FK -> orders.orders.id | الطلب المجدول. |
| `captain_user_id` | `uuid` | لا | FK -> accounts.captains.user_id | الكابتن الذي أكد الأدمن التطوع له. |
| `confirmed_by_user_id` | `uuid` | لا | FK -> auth.users.id | الأدمن الذي أكد الإسناد المستقبلي. |
| `confirmed_at` | `timestamptz` | لا | وقت السيرفر | وقت التأكيد اليدوي. |
| `scheduled_pickup_at_snapshot` | `timestamptz` | لا | لقطة الموعد المعتمد | الموعد عند التأكيد؛ سياسة تعديله تحتاج عقداً. |
| `ended_at` | `timestamptz` | نعم | NULL أثناء سريان الالتزام | وقت إلغائه أو تفعيله/استبداله وفق العقد. |
| `end_reason` | `text` | نعم | قائمة القيم تحتاج استكمالاً | سبب نهاية الالتزام. |
| `activated_assignment_id` | `uuid` | نعم | FK -> orders.order_assignments.id | الإسناد الفعلي عند تفعيل التوصيل. |

<details><summary>R2 notes</summary>

- التاجر ينشئ طلباً مؤجلاً يصل إلى الأدمن. يتواصل الأدمن خارج النظام عبر WhatsApp، ثم يختار الكابتن المتفرغ ويثبت الالتزام.
- لا نحفظ رسائل WhatsApp ولا ننفذ إسناداً تلقائياً اعتماداً على تفاعل خارجي.
- التأكيد يظهر الطلب في قائمة الكابتن المؤجلة وزر «بدء الذهاب للاستلام»؛ لا قبول ثانٍ ولا رحلة نشطة ولا كشف GPS للتاجر قبل ضغط البداية.
- زر البداية يستدعي أمراً idempotent: تحقق هوية الكابتن والالتزام الساري وعدم الإلغاء/التعارض، ثم إنشاء الإسناد وتعبئة activated_assignment_id وتسجيل الحدث ونقل الطلب إلى heading_to_pickup في معاملة واحدة.
- بعد البداية: وصلت للمتجر -> تم الاستلام دون رمز -> بدء التوصيل المنفصل -> تم التسليم.
- الموعد لا يبدأ الرحلة تلقائياً. تغيير الموعد بعد التأكيد وحد البدء المبكر وعدم الحضور/التأخير تبقى تفاصيل سياسة مفتوحة، ولا نعيد اعتماد مؤقتات 30 دقيقة/ساعة كقرار جديد.
- يمنع تفعيل الالتزام مرتين، ولا تمسح الالتزامات القديمة عند الاستبدال/الإلغاء. مستقبل واحد أو أكثر لا يساوي رحلات نشطة متعددة.

</details>

## dispatch.settings

**التحكم العام بالتوزيع** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `smallint` | لا | PK؛ صف واحد، القيمة 1 | إعداد التوزيع العام. |
| `public_dispatch_enabled` | `boolean` | لا | قرار أدمن؛ لا افتراض لقيمته الابتدائية | مفتاح Broadcast ON/OFF. |
| `initial_radius_m` | `integer` | لا | القيمة المطلوبة حالياً 3000 | نصف قطر البداية حول نقطة استلام المتجر. |
| `maximum_radius_m` | `integer` | لا | القيمة المطلوبة حالياً 10000 | الحد الأقصى للتوزيع التلقائي. |
| `batch_size` | `integer` | لا | CHECK >0؛ خط الأساس السابق 3 | عدد الكباتن الجدد في الدفعة. |
| `batch_window_seconds` | `integer` | لا | CHECK >0؛ خط الأساس السابق 60 | زمن انتظار الدفعة، مع فصل سياسة صلاحية العرض نفسه. |
| `policy_revision` | `bigint` | لا | CHECK >0؛ يزيد عند التعديل | منع عامل توزيع قديم من تطبيق سياسة سُحبت. |
| `updated_at` | `timestamptz` | لا | وقت السيرفر | آخر تغيير. |
| `updated_by_user_id` | `uuid` | لا | FK -> auth.users.id | الأدمن المسؤول. |

<details><summary>R2 notes</summary>

- المؤكد الأحدث: البداية 3km، النهاية 10km، دفعات صغيرة، ثم Admin يدوي؛ لا مرحلة لجميع كباتن المحافظة.
- 3 كباتن/60 ثانية خط أساس سابق جرى اقتراح الاحتفاظ به، وليس اعتماداً جديداً لعدد الجولات أو العدد الإجمالي للمستلمين.
- التدرج 3/6/8/10 كان اقتراحاً فقط ولم يؤكده صاحب المشروع؛ لا تثبته في قاعدة البيانات كسياسة نهائية.
- OFF يسحب العروض العامة غير المقبولة ويوقف الدفعات اللاحقة دون مس العمل المقبول. ON لا يعيد تلقائياً الطلبات المنتظرة يدوياً.

</details>

## dispatch.attempts

**محاولة توزيع تلقائي لطلب** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف المحاولة. |
| `order_id` | `uuid` | لا | FK -> orders.orders.id | الطلب الجاري توزيعه. |
| `policy_revision` | `bigint` | لا | نسخة إعداد التشغيل | السياسة التي بدأت بها المحاولة. |
| `status` | `text` | لا | أسماء تقنية مقترحة؛ لا ينشئ حالة طلب جديدة | جارٍ/مقبول/مستنفد/مسحوب؛ القيم النهائية ضمن عقد التنفيذ. |
| `started_at` | `timestamptz` | لا | وقت السيرفر | البداية. |
| `ended_at` | `timestamptz` | نعم | عند الانتهاء | النهاية. |
| `manual_handoff_at` | `timestamptz` | نعم | عند التحويل للأدمن | دخول الطابور اليدوي، وليس إسناد كابتن تلقائياً. |
| `end_reason` | `text` | نعم | سبب التشغيل | قبول، استنفاد أو إيقاف Broadcast مثلاً. |

<details><summary>R2 notes</summary>

- محاولة عاملة واحدة للطلب. استئناف محاولات جديدة لا يحصل بصمت للطلبات التي أصبحت يدوية.
- تحفظ المواعيد/الحالة في PostgreSQL ويستعيد Worker العمل المستحق بعد إعادة التشغيل.
- عدد الدفعات/مدة المحاولة الكلية/سياسة إعادة العرض لم تحسم.

</details>

## dispatch.batches

**الدفعات والنطاقات الفعلية** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف الدفعة. |
| `attempt_id` | `uuid` | لا | FK -> dispatch.attempts.id | محاولة التوزيع. |
| `batch_number` | `integer` | لا | CHECK >0؛ UNIQUE مع attempt_id | ترتيب الدفعة، دون افتراض 3 جولات فقط. |
| `radius_m` | `integer` | لا | موجب ولا يتجاوز 10000 للتوزيع التلقائي | نصف القطر المستخدم فعلياً. |
| `opened_at` | `timestamptz` | لا | وقت السيرفر | بداية إرسال هذه الدفعة. |
| `window_ends_at` | `timestamptz` | لا | CHECK > opened_at | موعد تقدم العامل؛ ليس بالضرورة انتهاء جميع العروض السابقة. |
| `closed_at` | `timestamptz` | نعم | عند إغلاق الدفعة | نهاية عمل الدفعة. |

<details><summary>R2 notes</summary>

- أول نطاق يبدأ 3000m. النطاقات الوسيطة وعدد الدفعات داخل كل نطاق ما زالت مفتوحة.
- عدد المستلمين يضبط حسب batch_size؛ توسيع النطاق لا يعني إرسالاً جماعياً لكل من فيه.
- لا يُعدّ إغلاق نافذة الدفعة قراراً ضمنياً بشأن انتهاء عروض سابقة؛ تلك السياسة تحتاج حسمًا.

</details>

## dispatch.order_offers

**العرض الموجه لكابتن مؤهل** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف العرض الذي يستخدمه أمر القبول. |
| `order_id` | `uuid` | لا | FK -> orders.orders.id | الطلب؛ المتجر المصدر يستخرج من الطلب. |
| `captain_user_id` | `uuid` | لا | FK -> accounts.captains.user_id | الكابتن المستلم. |
| `batch_id` | `uuid` | نعم | FK -> dispatch.batches.id | موجود للعروض العامة؛ قد يغيب للعرض الخاص. |
| `offer_mode` | `text` | لا | public_dispatch / admin_private حالياً | المطعم الذي يختار كابتناً بنفسه ما زال قراراً مفتوحاً. |
| `status` | `text` | لا | قيم تقنية: open/accepted/expired/withdrawn؛ declined للتاريخ المدعوم | حالة العرض التي يقررها السيرفر. |
| `created_at` | `timestamptz` | لا | وقت السيرفر | وقت تقديم العرض. |
| `expires_at` | `timestamptz` | لا | CHECK > created_at | الموعد النهائي الفعلي للقبول حسب السياسة التي ستعتمد. |
| `responded_at` | `timestamptz` | نعم | عند رد مؤكد | وقت القبول أو رفض قديم محفوظ. |
| `withdrawn_at` | `timestamptz` | نعم | عند سحب العرض | قبول شخص آخر أو قرار إيقاف عام. |

<details><summary>R2 notes</summary>

- العرض ليس إسناداً. أول قبول صحيح ذرياً ينشئ/يؤكد الإسناد ويبطل العروض المنافسة.
- فحص الأهلية والانتهاء ووجود طلب جارٍ يعاد عند القبول في السيرفر.
- لا تكرار للعرض نفسه على كابتن داخل محاولة التوزيع؛ مفاتيح منع التكرار النهائية مرتبطة بقرار إعادة المحاولة المفتوح.
- واجهتا Home ونافذة الطلب الجديد بلا زر رفض الآن. السجل القديم أو عقد decline غير المستخدم لا يمحيان تلقائياً.
- إغلاق الورقة أو الضغط على لاحقاً لا ينشئ رفضاً ولا إلغاءً ولا قبولاً.
- العرض الخاص من الأدمن لكابتن واحد مدته السابقة دقيقتان؛ الفشل/الانتهاء يعيده للأدمن دون cascade تلقائي.
- لا نفترض أن المتجر يملك صلاحية اختيار كابتن مباشرة؛ هذا السؤال لم يجب عنه بعد.
- لا تخزن تفاصيل العميل الشخصية في حمولة عامة/Push؛ تعرض للكابتن المعني عبر القراءة المصرح بها.

</details>

## finance.wallets

**محفظة الكابتن** · جدول تخزين مقترح · status: **implemented (R1 storage)**. Finance write operations are planned.

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف المحفظة. |
| `captain_user_id` | `uuid` | لا | UNIQUE؛ FK -> accounts.captains.user_id | محفظة واحدة لكل كابتن. |
| `balance_fils` | `bigint` | لا | قيمة مالية؛ قد تكون سالبة | الرصيد الحالي، مطابق لحركات السجل ضمن نفس المعاملة. |
| `created_at` | `timestamptz` | لا | وقت السيرفر | وقت الإنشاء. |
| `updated_at` | `timestamptz` | لا | وقت السيرفر | وقت آخر حركة. |

<details><summary>R2 notes</summary>

- لا حقول held_balance أو reserved_commission أو available_after_hold؛ حجز العمولة أُلغي نهائياً.
- يبقى `balance_fils` حقلًا موقّعًا. يمكن للشحن والرصيد الناتج تجاوز 5,000 فلس. يمكن للخصم الإداري خفض الرصيد تحت الصفر وتحت −1,000 (D-A109).
- يتحقق الخادم من `balance_fils > -1000` لأهلية العمل الجديد. يبقى حفظ أي رصيد موقّع قابل للتمثيل مسموحًا. لا يضاف حقل حجز أو عمود أهلية مخزّن.
- الرصيد الحالي ملخص يحفظ متسقاً مع Ledger؛ لا يحسب داخل Flutter ولا يقص إلى حدود العرض.
- الرصيد الابتدائي لا ينشأ من قيمة Demo؛ أي رصيد افتتاحي حقيقي يحتاج قيداً مالياً موثقاً.

</details>

## finance.wallet_recharges

**شحن خارجي تحقّق منه الأدمن** · جدول تخزين مقترح · status: **proposed (R2); implemented in R5 (local/test, 2026-12-09) — see [Implemented R5](#implemented-r5-financewalletr5--wallet-recharges-and-ledger)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف إثبات الشحن المؤكد. |
| `wallet_id` | `uuid` | لا | FK -> finance.wallets.id | المحفظة المستفيدة. |
| `amount_fils` | `bigint` | لا | CHECK >0 | قيمة الشحن بالفلس. يسمح بتجاوز 5,000 في الشحن نفسه وفي الرصيد الناتج (D-A109). |
| `transfer_method` | `text` | لا | نوع وسيلة التحويل الخارجي المعتمدة | CliQ/بنك/محفظة خارجية وفق التنفيذ. |
| `external_reference` | `text` | نعم | صيغة/تفرد المرجع يحتاجان استكمالاً | المرجع الخارجي الذي تحقق منه الأدمن. |
| `confirmed_by_user_id` | `uuid` | لا | FK -> auth.users.id | الأدمن الذي أكد الاستلام. |
| `confirmed_at` | `timestamptz` | لا | وقت السيرفر | وقت اعتماد الشحن. |

<details><summary>R2 notes</summary>

- لا يوجد طلب شحن أو دفع من واجهة الكابتن؛ هذا سجل Admin بعد التحقق الخارجي.
- ينشئ السجل وقيد recharge_credit ويحدّث الرصيد في معاملة واحدة، مع منع تكرار نفس العملية.
- مثال D-A109: رصيد 4,000 + شحن 6,000 = 10,000 فلس. الشحن الموثق يضاف في المعاملة نفسها مع قيده.
- منع تسجيل الحوالة الخارجية نفسها كعمليتين مختلفتين يحتاج مرجعاً خارجياً وقاعدة تفرد موثوقة؛ المفتاح العشوائي وحده لا يثبت عدم تكرار الحوالة.
- وجود السجل في القاعدة لا يعيد سجل الشحن إلى واجهة الكابتن التي تعرض الخصومات فقط.

</details>

## finance.wallet_entries

**سجل الحركات المالية غير القابل لإعادة الكتابة** · جدول تخزين مقترح · status: **proposed (R2); implemented in R5 (local/test, 2026-12-09) — see [Implemented R5](#implemented-r5-financewalletr5--wallet-recharges-and-ledger)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف الحركة المالية. |
| `wallet_id` | `uuid` | لا | FK -> finance.wallets.id | المحفظة. |
| `entry_type` | `text` | لا | recharge_credit / commission_debit / manual_adjustment | نوع الحركة؛ لا نوع حجز عمولة جديد. |
| `delta_fils` | `bigint` | لا | شحن >0؛ عمولة <=0؛ تعديل يدوي !=0 | التغير في الرصيد بالفلس؛ لا نحول عمولة صفر إلى خصم غير صفري. |
| `order_id` | `uuid` | نعم | FK -> orders.orders.id | مطلوب لعمولة إتمام طلب. |
| `recharge_id` | `uuid` | نعم | FK -> finance.wallet_recharges.id | مطلوب لقيد الشحن المؤكد. |
| `financial_effect_id` | `uuid` | لا | UNIQUE | هوية مالية ثابتة لمنع تكرار الأثر. |
| `actor_user_id` | `uuid` | نعم | FK -> auth.users.id | الأدمن/المنفذ؛ NULL لخصم النظام المؤكد. |
| `created_at` | `timestamptz` | لا | وقت السيرفر | وقت القيد. |
| `reason` | `text` | نعم | مطلوب للتعديل اليدوي وفق العقد | يوثق سبب التسوية المدققة. الخصم الإداري العادي يستخدم `manual_adjustment` بدل نوع عمولة، مع `delta_fils < 0` وبدون مرجع طلب أو شحن. |

<details><summary>R2 notes</summary>

- السجل إلحاقي. الخصم الإداري قيد `manual_adjustment` جديد موثق بالمنفذ والوقت. يستبعد من عمولة شهم وصافي أرباح التوصيل. التصحيحات المالية المستقبلية لها نطاقها المستقل.
- يمنع تكرار commission_debit لنفس order_id بقيد فريد مشروط مناسب إضافةً إلى financial_effect_id.
- عمولة التسليم تساوي سالب commission_amount_fils_snapshot؛ لا يحسبها التطبيق من نسبة حية.
- إذا كان مبلغ العمولة المثبت صفراً، يسمح التمثيل المقترح بأثر صفري دون إنقاص الرصيد؛ يراجع عقد سجل العرض ولا نخترع خصماً أدنى.
- ينفذ الخصم مرة عند إتمام التسليم فقط؛ القبول والاستلام وبدء التوصيل لا تخصم.
- على إعادة الإسناد يشحن فقط حساب الكابتن الذي أكمل التسليم، وتسويات الأدمن منفصلة ومدققة.
- القيد recharge_credit يرتبط بسجل شحن واحد، مع قيد يمنع قيدي شحن لنفس recharge_id.
- واجهة الخصومات تقرأ commission_debit للكابتن، ضمن نافذة العرض السابقة 7 أيام؛ القاعدة لا تحذف السجلات الأقدم.
- استعلام السجل يربط الطلب للحصول على اسم المتجر والمنطقة، دون إعادة نسخهما في كل قيد إلا إذا أثبت تصميم التاريخ الحاجة.

</details>

## system.idempotency_records

**منع تكرار الأوامر عند إعادة المحاولة** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف سجل العملية. |
| `actor_user_id` | `uuid` | لا | FK -> auth.users.id | المستخدم الذي أرسل الأمر. |
| `operation_key` | `text` | لا | UNIQUE مع actor_user_id وcommand_type | المفتاح الذي يعاد نفسه لنفس محاولة العمل، وصيغته النهائية ضمن العقد. |
| `command_type` | `text` | لا | نوع أمر أعمال محدد | قبول/استلام/بدء/تسليم/شحن/تعديل، حسب العقد. |
| `target_order_id` | `uuid` | نعم | FK -> orders.orders.id | الطلب إن كانت العملية تخص طلباً. |
| `request_fingerprint` | `text` | لا | بصمة مدخلات مطبعة لا تحوي كلمة مرور | رفض استخدام نفس المفتاح مع مدخلات مختلفة. |
| `processing_state` | `text` | لا | processing / completed قيم تقنية مقترحة | حالة المعالجة، لا حالة الطلب. |
| `created_at` | `timestamptz` | لا | وقت السيرفر | بدء العملية. |
| `completed_at` | `timestamptz` | نعم | عند حسم نتيجة الأمر | وقت حسم التنفيذ. |
| `response_code` | `smallint` | نعم | كود استجابة عند الحسم | إعادة النتيجة المناسبة للعميل. |
| `response_payload` | `jsonb` | نعم | نتيجة أعمال محدودة فقط | مثل معرف إيصال التسليم؛ لا Password/Token/نسخة ملف عميل. |

<details><summary>R2 notes</summary>

- UNIQUE(actor_user_id, command_type, operation_key) مع فحص fingerprint وتنفيذ ذري تحت التزامن.
- انقطاع الرد لا يعني فشل الأثر ولا نجاحه؛ lookup/إعادة المحاولة بالمفتاح نفسه يصالحان النتيجة.
- مدة الاحتفاظ والتنظيف تحتاج عقداً؛ لا يجوز تنظيف سجل العملية بما يسمح بإعادة خصم تاريخي، لذلك قيد الأثر المالي مستقل ودائم وفق سياسة السجل.
- لا تستعمل هذه الآلية لتخزين ردود Auth المحتوية على توكنات خام.

</details>

## system.outbox_messages

**إرسال أحداث الأعمال بعد حفظ العملية** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف الحدث الثابت. |
| `event_type` | `text` | لا | عقد أحداث يحدد لاحقاً | نوع تغيير أعمال مؤكد. |
| `aggregate_id` | `uuid` | لا | مرجع منطقي حسب event_type، وليس FK عاماً وهمياً | الطلب/المحفظة/الحساب المعني. |
| `payload` | `jsonb` | لا | حمولة محدودة ومصرح بها | بيانات إرسال التنبيه أو invalidation وفق العقد. |
| `created_at` | `timestamptz` | لا | وقت السيرفر | يسجل داخل نفس معاملة العملية الأصلية. |
| `next_attempt_at` | `timestamptz` | لا | موعد المحاولة المستحقة | خدمة خلفية تستعيد العمل بعد إعادة التشغيل. |
| `attempt_count` | `integer` | لا | DEFAULT 0؛ CHECK >=0 | عدد محاولات الإرسال. |
| `processed_at` | `timestamptz` | نعم | عند نجاح التسليم للوجهة المقصودة | ليس إثبات أن المستخدم شاهد Push. |
| `lease_until` | `timestamptz` | نعم | اختيار تقني للعامل؛ عقد القفل يحدد بالتنفيذ | منع عاملين من معالجة نفس الصف دون تنسيق. |
| `last_error_code` | `text` | نعم | كود منقح بلا بيانات شخصية/أسرار | التشخيص دون تخزين استجابة حساسة. |

<details><summary>R2 notes</summary>

- للأحداث المهمة مثل الإسناد والتسليم والعمولة/الإدارة، وليس لكل عينة GPS.
- التنفيذ قد يعيد الإرسال؛ المستهلكون يتعاملون مع التكرار. لا يدعي النظام ضمان مشاهدة الإشعار.
- معلومات العميل الشخصية لا تدخل Push. SignalR/Push لا يستبدلان قراءة حالة الطلب من السيرفر.
- لا ينشئ Outbox شاشة سجل إشعارات ألغيت.

</details>

## system.audit_events

**تدقيق إجراءات الإدارة والأمان** · جدول تخزين مقترح · status: **proposed (R2)**

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | معرف حدث التدقيق. |
| `actor_user_id` | `uuid` | نعم | FK -> auth.users.id | منفذ الإجراء؛ قد يكون NULL لحدث نظام/محاولة دخول مجهولة. |
| `subject_user_id` | `uuid` | نعم | FK -> auth.users.id | الحساب المتأثر إن وجد. |
| `session_id` | `uuid` | نعم | FK -> auth.user_sessions.id | الجلسة المرتبطة إن وجدت. |
| `event_type` | `text` | لا | عقد رموز يراجع لاحقاً | إنشاء/إيقاف حساب، تعديل صلاحية، إعداد عمولة أو إجراء إداري. |
| `resource_type` | `text` | نعم | اسم نوع المورد | مورد غير مستخدم مثل إعداد عام. |
| `resource_id` | `text` | نعم | مرجع منطقي بحسب النوع | لا ينشئ FK يشير لجداول مختلفة حسب القيمة. |
| `outcome` | `text` | لا | نجاح/رفض/فشل وفق العقد | النتيجة المدققة. |
| `occurred_at` | `timestamptz` | لا | وقت السيرفر | وقت الحدث. |
| `reason` | `text` | نعم | نص محدود ومنقح | سبب الإجراء دون أسرار أو نسخ بيانات شخصية. |
| `changes` | `jsonb` | نعم | حقول مسموحة محدودة بلا أسرار | قبل/بعد تعديلات الإدارة مثل admin_rating؛ لا كلمات مرور أو توكنات أو محتوى WhatsApp. |

<details><summary>R2 notes</summary>

- هذا هو سجل التدقيق المشترك المقترح، بدلاً من تكرار جدول AuthAudit وآخر AdminAudit بلا حاجة.
- لا يخزن Password أو PasswordHash أو Access/Refresh Token أو كامل تفاصيل العميل.
- ليس بديلاً عن أحداث الطلب أو Wallet Ledger. سياسة الاحتفاظ/التعمية وتعارضها مع حذف الحساب تحتاج حسمًا.
- تعديل تقييم الأدمن يسجل captain_user_id كمرجع منطقي إلى الحساب، والمنفذ، والوقت، وchanges بقيمتي before/after. سجل التدقيق لا يصبح API عاماً للتاجر.

</details>

## readmodels.captain_rating_summary

**التقييم الحالي للكابتن** · نموذج قراءة مشتق من تقييم الأدمن الحالي · status: **proposed (R2)** · read model (derived, no storage)

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `captain_user_id` | `uuid` | لا | مرجع -> accounts.captains.user_id | صاحب التقييم. |
| `rating_value` | `numeric` | نعم | مرجع -> accounts.captains.admin_rating | تقييم الأدمن الحالي من خمسة؛ NULL بلا تقييم. |
| `rated_at` | `timestamptz` | نعم | مرجع -> accounts.captains.rated_at | آخر تقييم؛ لا يعرض هوية الأدمن للتاجر/الكابتن. |

<details><summary>R2 notes</summary>

- المصدر accounts.captains.admin_rating؛ لا average_rating أو ratings_count أو تجميع آراء في النسخة الأولى.
- الكابتن يرى النجوم والقيمة من خمسة، ويظهر غياب التقييم بوضوح. العرض لا يحسب قيمة مختلفة عن السيرفر.
- تغيير التقييم للأدمن وحده مع التدقيق. سجل التقييمات من audit_events عند حاجة الإدارة؛ لا جدول حقائق خاماً جديداً بلا حاجة.

</details>

## readmodels.captain_delivery_statistics

**الإحصاءات منذ بدء عمل الكابتن** · نموذج قراءة مشتق؛ ليس جدول حقائق مستقلاً · status: **proposed (R2)** · read model (derived, no storage)

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `captain_user_id` | `uuid` | لا | مرجع -> accounts.captains.user_id | الكابتن. |
| `delivered_orders_count` | `bigint` | لا | >=0؛ ناتج تجميع موثوق | جميع الطلبات المسلمة التي أكملها منذ بدء العمل. |
| `earnings_fils` | `bigint` | نعم | صافي أجور الطلبات المسلمة ناقص عمولتها المثبتة؛ NULL إذا نقصت لقطات لازمة | مجموع delivery_fee_fils - commission_amount_fils_snapshot للطلبات التي أتمها الكابتن. |

<details><summary>R2 notes</summary>

- إجمالي منذ بدء العمل: delivered_orders_count لطلبات الكابتن التي أتمها، وearnings_fils صافي أجور التوصيل بعد العمولة المثبتة لكل طلب.
- تربط الطلبات بإسناد الكابتن الذي أتم التسليم؛ لا يحتسب طلب أعيد إسناده لكابتن لم يكمله، ولا تجمع الإسنادات المتعددة فتكرر الطلب.
- لا تستخدم نسبة العمولة الحالية لإعادة حساب طلب قديم. snapshot=NULL ليست عمولة صفر؛ يعاد الصافي غير متاح عند نقص بيانات لازمة حتى معالجة المصدر.
- الصافي هنا بعد عمولة شهم، وليس بعد الوقود والمصاريف الشخصية. الشحن ليس ربحاً، وثمن الوجبة الذي يمر بيد الكابتن ليس أجرة توصيل.
- لا تحصر الملخص بنافذة سجل الخصومات. معالجة إلغاء عملية مكتملة/عكسها المالي ما زالت تحتاج سياسة صريحة.

</details>

## readmodels.captain_completed_deliveries

**سجل الرحلات وتفاصيل الطلب السابق** · نموذج قراءة مشتق من الطلبات والإسنادات · status: **proposed (R2)** · read model (derived, no storage)

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `order_id` | `uuid` | لا | مرجع -> orders.orders.id | الطلب المسلم. |
| `assignment_id` | `uuid` | لا | مرجع -> orders.order_assignments.id | إسناد الكابتن الذي أتم التسليم. |
| `captain_user_id` | `uuid` | لا | مرجع -> accounts.captains.user_id | صاحب سجل الإكمال المصرح به. |
| `merchant_name` | `text` | لا | من لقطة الطلب | اسم المتجر التاريخي. |
| `destination_area_name` | `text` | لا | من لقطة الطلب | منطقة العميل. |
| `customer_name` | `text` | نعم | من الطلب؛ حسب سياسة الإتاحة/الاحتفاظ | اسم العميل الاختياري. |
| `customer_phone` | `varchar(10)` | نعم | من الطلب؛ حسب سياسة الإتاحة/الاحتفاظ | هاتف العميل الاختياري. |
| `delivery_notes` | `text` | نعم | من الطلب | ملاحظات التسليم الاختيارية. |
| `delivery_fee_fils` | `bigint` | لا | من لقطة الطلب | أجرة التوصيل الكاملة، لا مبلغ الخصم. |
| `delivered_at` | `timestamptz` | لا | من الطلب المؤكد | وقت الإتمام. |

<details><summary>R2 notes</summary>

- READ MODEL/استعلام مقترح من الجداول الأصلية؛ لا جدول PreviousOrders ينسخ الطلب عند التسليم.
- صفحة تفاصيل كل طلب سابق تقرأ السجل الصحيح الخاص بالكابتن. فراغ الحقول الاختيارية يخفي صفوفها.
- لا تثبت إتاحة تاريخية غير محدودة لبيانات العميل؛ مدة الاحتفاظ/التعمية لا تزال مفتوحة.
- القراءة المرقمة/بالمؤشر تمنع تنزيل كل السجل دفعة واحدة، ولا تستدعي API تفاصيل لكل صف تلقائياً.

</details>

## readmodels.merchant_account_status

**وجود حساب التاجر وحالته — قراءة إدارية** · نموذج قراءة إداري مشتق؛ لا جدول has_account مستقل · status: **proposed (R2)** · read model (derived, no storage)

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `merchant_id` | `uuid` | لا | مرجع -> accounts.merchants.id | الفرع المستقل. |
| `user_id` | `uuid` | لا | مرجع -> accounts.merchants.user_id | حساب الفرع الوحيد. |
| `merchant_is_active` | `boolean` | لا | مرجع -> accounts.merchants.is_active | تفعيل الجهة التجارية. |
| `login_is_active` | `boolean` | لا | مرجع -> auth.users.is_active | تفعيل حساب الدخول؛ لا يضمن وحده صلاحية الجلسة أو غياب القفل. |
| `created_at` | `timestamptz` | لا | مرجع -> accounts.merchants.created_at | وقت إنشاء الفرع. |
| `updated_at` | `timestamptz` | لا | مرجع -> accounts.merchants.updated_at | تعديل بيانات الفرع؛ ليس توقيتاً جامعاً لكل Auth. |

<details><summary>R2 notes</summary>

- قراءة إدارية لحساب واحد لكل فرع. أزيلت linked_accounts_count/has_login_account لأن وجود مرجع حساب غير NULL شرط إنشاء الفرع الناجح.
- التعطيل لا يعني أن الحساب غير موجود. الأدمن يدير نشاط الحساب والمتجر والجلسات؛ الحذف الفعلي يحتاج سياسة احتفاظ مستقلة.
- لا تعاد كلمة مرور أو Hash أو Token للإدارة أو التاجر.

</details>

## readmodels.merchant_order_history

**قائمة طلبات المتجر الحالية والسابقة** · نموذج قراءة من orders والإسنادات؛ لا جدول سجل طلبات مكرر · status: **proposed (R2)** · read model (derived, no storage)

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `order_id` | `uuid` | لا | مرجع -> orders.orders.id | معرف الطلب الأصلي دون إنشاء MerchantOrderId جديد. |
| `merchant_id` | `uuid` | لا | مرجع -> orders.orders.merchant_id | أساس فلترة الملكية في السيرفر. |
| `order_kind` | `text` | لا | مرجع -> orders.orders.order_kind | فوري أو مؤجل؛ ليس حالة نجاح/فشل. |
| `status` | `text` | لا | مرجع -> orders.orders.status | الحالة الحالية ضمن الحالات المعتمدة. |
| `destination_area_id` | `uuid` | لا | مرجع -> orders.orders.destination_area_id | منطقة التسليم. |
| `destination_area_name` | `text` | لا | مرجع -> orders.orders.destination_area_name_snapshot | الاسم المحفوظ للطلب تاريخياً. |
| `delivery_fee_fils` | `bigint` | لا | مرجع -> orders.orders.delivery_fee_fils | الأجرة الكاملة دون خصم عمولة من قيمة التوصيل. |
| `scheduled_pickup_at` | `timestamptz` | نعم | مرجع -> orders.orders.scheduled_pickup_at | موعد الطلب المؤجل، NULL للفوري. |
| `created_at` | `timestamptz` | لا | مرجع -> orders.orders.created_at | الإنشاء؛ مع order_id لترتيب الصفحات بثبات. |
| `updated_at` | `timestamptz` | لا | مرجع -> orders.orders.updated_at | آخر تعديل للطلب. |
| `delivered_at` | `timestamptz` | نعم | مرجع -> orders.orders.delivered_at | التسليم الفعلي إذا تم. |
| `cancelled_at` | `timestamptz` | نعم | مرجع -> orders.orders.cancelled_at | الإلغاء إذا تم. |
| `current_assignment_id` | `uuid` | نعم | مرجع -> orders.order_assignments.id | الإسناد الجاري فقط؛ NULL بعد إقفاله أو قبل وجوده. |
| `current_captain_first_name` | `text` | نعم | مشتق من الإسناد الجاري وuser_profiles | الاسم الأول للكابتن الجاري فقط وفق السياسة نفسها، ولا يظهر الهاتف أو GPS في سجل التاجر. |

<details><summary>R2 notes</summary>

- نفس المصدر يخدم تبويبات الفوري والمؤجل والجاري والسابق بفلاتر مناسبة، ولا توجد نسخة للطلب في كل تبويب.
- السجل يشمل الطلبات المسلمة والملغاة والمنتهية دون قبول عند طلبها بالفلاتر، وليس المسلمة فقط.
- الكابتن الذي أتم طلباً سابقاً يستخرج من الإسناد النهائي المرتبط بحدث التسليم، لا من current_assignment_id الذي يصبح NULL بعد النهاية. لا يعرض كابتن مجدول مستقبلي على أنه كابتن تنفيذ جارٍ.
- تفاصيل طلب واحد تستكمل من orders: اسم/هاتف العميل والملاحظات الاختيارية، منطقة التسليم، الأجرة، لقطة المتجر/الاستلام والمراحل المسموح عرضها؛ لا نجلب هذه التفاصيل لكل صف مقدماً.
- ترقيم Keyset مقترح بالزوج (created_at, order_id) وبحد حجم صفحة؛ لا شرط COUNT شامل مع كل تحديث ولا تحميل كل السجل مرة واحدة.
- يحتوي اسم العميل/هاتفه في التفاصيل بحسب سياسة الاحتفاظ والتفويض؛ لا تعرض أسباب تدقيق داخلية أو أثر محفظة الكابتن للتاجر.
- سياسة تقليل بيانات الكابتن تطبق على كل واجهات Merchant، وليس صفحة الخريطة وحدها: اسم أول فقط، لا هاتف ولا اسم كامل ولا GPS في تفاصيل طلب مكتمل أو سجل الطلبات.

</details>

## readmodels.merchant_current_order_tracking

**متابعة الطلب الجاري وموقع الكابتن المسموح** · نموذج قراءة/بث محدود بالتفويض؛ لا أرشيف مسارات GPS · status: **proposed (R2)** · read model (derived, no storage)

| Column | Type | Null | Keys / constraints | Description |
|---|---|---|---|---|
| `order_id` | `uuid` | لا | مرجع -> orders.orders.id | الطلب الذي يملكه المتجر المخول. |
| `merchant_id` | `uuid` | لا | مرجع -> orders.orders.merchant_id | تفويض الملكية؛ لا يؤخذ كدليل من المتصفح وحده. |
| `order_kind` | `text` | لا | مرجع -> orders.orders.order_kind | فوري/مؤجل. |
| `order_status` | `text` | لا | مرجع -> orders.orders.status | الحالة الحالية، مستقلة عن صلاحية إشارة GPS. |
| `assignment_id` | `uuid` | نعم | مرجع -> orders.order_assignments.id | الإسناد الجاري؛ لا يملأ من التزام مؤجل لم يفعل بعد. |
| `captain_first_name` | `text` | نعم | مشتق من user_profiles وفق تفويض العرض | الاسم الأول للكابتن المخول فقط؛ لا اسم كامل أو هاتف في واجهة التاجر. |
| `pickup_point` | `geography(Point,4326)` | لا | مرجع -> orders.orders.pickup_point_snapshot | موقع المتجر الذي أنشئ عليه هذا الطلب. |
| `destination_area_name` | `text` | لا | مرجع -> orders.orders.destination_area_name_snapshot | المنطقة، وليست نقطة GPS للعميل. |
| `captain_position` | `geography(Point,4326)` | نعم | مشتق من tracking.captain_latest_locations.position | آخر موقع معروف مسموح عرضه؛ لا نسخة جديدة تحفظ لكل تاجر أو طلب. |
| `accuracy_m` | `double precision` | نعم | مشتق؛ finite >=0 | دقة العينة المعروضة؛ لا يختلق رقم عند غيابها. |
| `location_captured_at` | `timestamptz` | نعم | مشتق من captured_at | وقت أخذ GPS من الجهاز. |
| `location_received_at` | `timestamptz` | نعم | مشتق من received_at | وقت قبول السيرفر للعينة، ولا يتجدد بمجرد فتح الخريطة. |
| `location_revision` | `text` | نعم | مؤشر مشتق مبهم للعينة والإسناد | منع تكرار/خلط تحديثات الموقع؛ ليس SessionId أو Token أو عموداً مادياً معتمداً. |
| `is_location_stale` | `boolean` | نعم | مشتق وقت القراءة حسب نافذة الصلاحية | NULL مع عدم وجود عينة؛ true إذا تقادمت؛ لا يحفظ كحقيقة دائمة. |
| `tracking_state` | `text` | لا | قيم عرض مقترحة؛ ليست حالات Order جديدة | waiting_assignment / not_started / live / stale / unavailable / hidden_after_pickup / finished. |
| `snapshot_at` | `timestamptz` | لا | وقت تجميع استجابة السيرفر | مرجع حساب العمر؛ لا يعني أن الموقع نفسه حديث. |

<details><summary>R2 notes</summary>

- سياسة خصوصية R2 بتفويض صاحب المشروع: التاجر يرى طلب فرعه فقط، والاسم الأول للكابتن المسؤول، وحالة الطلب.
- الموقع الدقيق متاح فقط أثناء رحلة الاستلام: إسناد فعلي جارٍ وطلب accepted/heading_to_pickup، بما فيها فترة الوصول قبل تم الاستلام. لا موقع لمجرد الالتزام المؤجل.
- عند تم الاستلام picked_up يوقف اشتراك موقع التاجر وتصبح جميع حقول الموقع والدقة والأوقات والمؤشر والتقادم NULL. تستمر حالات بدء التوصيل والتسليم دون GPS العميل/الكابتن للتاجر.
- عند الإلغاء أو التسليم أو إعادة الإسناد أو تعطيل الحساب/سحب التفويض يوقف البث القديم فوراً، ويتحقق السيرفر من صلاحية الإرسال؛ اسم Group ليس إذناً.
- هاتف الكابتن ومعرف جلسة Auth ومحفظته وتحركاته الأخرى غير موجودة في Merchant response. التواصل عند الحاجة عبر الإدارة في النسخة الأولى؛ لا نضيف خدمة أرقام وسيطة مدفوعة.
- إعادة الاتصال تعيد فحص التفويض وSnapshot حديثاً؛ أي رسالة لإسناد قديم تهمل. لا يعاد عرض موقع سبق حجبه من cache قديم.
- المصدر: merchants.user_id -> orders -> الإسناد الجاري -> captain_latest_locations. الموقع يقبل مرة واحدة ويعاد استخدامه؛ لا حفظ لكل تاجر ولا polling كل ثانية.
- الإتاحة/التتبع للأدمن موضوع تفويض مستقل؛ هذا المنع يخص التاجر ولا يوقف GPS اللازم للرحلة. لا أرشيف مسارات كامل في الإصدار الأول.

</details>

## Implemented R1 (`AuthIdentityR1`) — differences from the design

Generated from the migrated database's catalog on 2026-12-04. Tables not listed here were implemented exactly as described above.

### Deferred columns

| Table.column | Why deferred | Added when |
|---|---|---|
| `accounts.captains.work_governorate_id` | `reference.governorates` does not exist yet (Catalogue) | The Catalogue migration (with backfill/NOT NULL decision) |
| `system.idempotency_records.target_order_id` | `orders.orders` does not exist yet | The Orders migration |

### `auth.username_reservations` — **new, proposed (D-P45)**

حجز دائم لاسم المستخدم حتى لا يُعاد استخدامه

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `normalized_username` | `varchar(30)` | NO | PK `pk_username_reservations`; CHECK `ck_username_reservations_normalized` (= lower(value)) | The lower-cased username, reserved forever |
| `user_id` | `uuid` | NO | FK `fk_username_reservations_user` → `auth.users.id` RESTRICT; index `ix_username_reservations_user` | The account that first took the name |
| `reserved_at` | `timestamptz` | NO | — | Server time of provisioning |

Written in the same transaction as the account. No API deletes or updates it. Provisioning rejects a reserved name with `409 username_unavailable`, even if no live user still holds it.

### ASP.NET Identity framework tables (not business tables)

| Table | Columns | Note |
|---|---|---|
| `auth.user_claims` | `id int identity` PK, `user_id uuid` FK RESTRICT, `claim_type text`, `claim_value text` | Unused in R1 |
| `auth.user_logins` | `login_provider text` + `provider_key text` PK, `provider_display_name text`, `user_id uuid` FK RESTRICT | Unused: no external logins |
| `auth.user_tokens` | `user_id uuid` + `login_provider text` + `name text` PK, `value text` | Unused: our refresh tokens live in `auth.refresh_tokens` |
| `auth.role_claims` | `id int identity` PK, `role_id uuid` FK RESTRICT, `claim_type text`, `claim_value text` | Unused |

### Implementation notes on designed columns

| Column | Implemented as |
|---|---|
| `auth.users.username`, `normalized_username` | `varchar(30)`. CHECK length 4–30, and `normalized_username = lower(username)` |
| `auth.users.password_hash` | Identity v3 hash (PBKDF2). Never returned or logged |
| `auth.roles.normalized_name` | Lower-case (`admin`, `merchant`, `captain`) because of the custom lookup normalizer. The seed uses fixed IDs |
| `auth.user_sessions.client_type` | CHECK `admin_web`/`merchant_web`/`captain_mobile` |
| `auth.user_sessions.revocation_reason` | `varchar(40)`: `logout`, `password_reset`, `account_suspended`, `replaced_by_new_device`, `refresh_reuse`, …; set together with `revoked_at` (CHECK) |
| `auth.refresh_tokens.token_hash` | `varchar(64)`, lowercase hex SHA-256 of the opaque token, unique |
| `system.idempotency_records.request_fingerprint` | `varchar(64)` HMAC-SHA256 under `Auth:IdempotencyFingerprintKey`, so a password is never stored even as a plain hash |
| `system.idempotency_records.response_payload`, `system.audit_events.changes` | `jsonb`. Audit `changes` never contains passwords, hashes, tokens or notes text |
| `accounts.user_profiles.full_name` | `varchar(100)` |


## Implemented R2 (`CatalogueMerchantsPricingR2`) — differences from the design

Generated from the migrated database's catalog on 2026-12-05 (migration `20261205130632_CatalogueMerchantsPricingR2`). Columns not listed here are implemented as designed above. Every table in this migration has explicit constraint names; see [`RELATIONSHIPS_AND_CONSTRAINTS.md` → Implemented R2](RELATIONSHIPS_AND_CONSTRAINTS.md#implemented-r2-cataloguemerchantspricingr2).

### Deferred columns (still)

| Table.column | Status after R2 |
|---|---|
| `accounts.captains.work_governorate_id` | **Still deferred, guarded.** `reference.governorates` now exists, but no approved rule says who sets the value, whether it is required, or what it restricts (dispatch, eligibility). Adding the column needs that decision; see the task record [`../changes/2026-12-05-backend-implementation-r2.md`](../changes/2026-12-05-backend-implementation-r2.md) |
| `system.idempotency_records.target_order_id` | Still deferred until `orders.orders` exists |

### `reference.merchant_categories` — changed shape

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `code` | `varchar(40)` | NO | PK `pk_merchant_categories`; CHECK `ck_merchant_categories_code` (`^[a-z][a-z0-9_]*$`) | Stable code, replaces the designed `id uuid` |
| `name_ar` | `varchar(100)` | NO | — | Arabic label shown in the Admin form |
| `sort_order` | `integer` | NO | UNIQUE `uq_merchant_categories_sort_order` | Display order |
| `is_selectable` | `boolean` | NO | — | Replaces the designed `is_active`. Only selectable codes may be chosen for a new value |

No `name_en` (no approved translation). Seeded idempotently by the migration (`INSERT … ON CONFLICT DO NOTHING`, so re-running neither duplicates nor overwrites):

| sort_order | code | name_ar | Selectable |
|---|---|---|---|
| 1 | `restaurant` | مطاعم | yes |
| 2 | `sweets_shop` | محل حلويات | yes |
| 3 | `online_company` | شركات أون لاين | yes |
| 4 | `online_page` | صفحات أون لاين | yes |
| 101–106 | `cafe`, `retail`, `grocery`, `pharmacy`, `bakery`, `other` | مقهى، متجر / محل تجاري، بقالة / سوبر ماركت، صيدلية، مخبز، أخرى | no (legacy) |

Source of the four selectable codes: owner, 2026-11-27, as recorded in `web_frontend/src/domain/types.ts`. The approvals register has no entry for this list; the discrepancy is recorded in [`../decisions/OPEN_QUESTIONS.md`](../decisions/OPEN_QUESTIONS.md) without a decision ID. Categories have no effect on pricing, dispatch or eligibility. Category create/edit is design-only (no endpoint).

### Implementation notes on designed columns

| Column | Implemented as |
|---|---|
| `reference.governorates.name_ar`, `name_en`; `reference.areas.name_ar`, `name_en` | `varchar(100)`; `name_ar` CHECK not blank (`ck_governorates_name_not_blank`, `ck_areas_name_not_blank`) |
| `reference.areas.normalized_name` (**new**) | `text`, stored generated: `reference.normalize_area_name(name_ar)` (R4.1 normalization: trim, ICU lowercase, أ/إ/آ→ا, ة→ه, ى→ي, collapse spaces; diacritics kept, E2 open). Backs the sibling-scoped unique index. Not writable by the API |
| `reference.areas.aliases` | `text[] NOT NULL DEFAULT '{}'`, at most 20 entries, each ≤ 100 characters; normalized and checked against sibling names and aliases by the application under the governorate lock (not a DB constraint) |
| `reference.areas.admin_notes` | `varchar(1000)`. Admin-only; audit records "notes changed" without the text |
| `reference.areas.parent_area_id` | One child level only: trigger `trg_areas_single_level` (named check `ck_areas_single_level`); governorate and parent are immutable after creation |
| `reference.*.created_at`, `updated_at` (**new**) | `timestamptz NOT NULL`, server time |
| `accounts.merchants.category_id` → `category_code` | `varchar(40)` **NULL**able FK to `merchant_categories.code`. NULL and legacy codes from existing data are preserved when an edit leaves the field unchanged; any new value must be selectable; clearing it is refused (`category_required`) |
| `accounts.merchants.store_name` | `varchar(100)`, CHECK not blank |
| `accounts.merchants.store_phone_number` | `varchar(10)`, CHECK `^[0-9]{10}$` |
| `accounts.merchant_pickup_locations.pickup_point` | `geography(Point,4326)` (PostGIS 3.6). X = longitude, Y = latitude. CHECK range and not (0,0). Read back by projecting the point (PostGIS has no `ST_X` for geography) |
| `pricing.merchant_area_prices.delivery_fee_fils` | `bigint`, CHECK `> 0` and multiple of 500; no upper cap |

## Implemented R3 (`CaptainRegistrationR3`) — new table

Generated from the migrated database's catalog on 2026-12-06 (migration `20261206092118_CaptainRegistrationR3`, D-A103). The table is new: it is not part of the R2 baseline or the R3 design drawing.

### `accounts.captain_registration_requests`

**طلب تسجيل كابتن** · implemented (local/test) · one row per applicant

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK `pk_captain_registration_requests` | Request id returned to the applicant and shown to Admin |
| `user_id` | `uuid` | لا | FK `fk_captain_registration_user` → `auth.users.id` (RESTRICT); UNIQUE `uq_captain_registration_user` | The applicant's identity, created inactive with no role or profile. One request per identity |
| `full_name` | `varchar(100)` | لا | `ck_captain_registration_full_name` (not blank) | Full name as submitted (trimmed); copied to `accounts.user_profiles` on approval |
| `phone_number` | `varchar(10)` | لا | `ck_captain_registration_phone` (`^[0-9]{10}$`) | Normalized 10-digit phone; copied to `accounts.captains` on approval |
| `status` | `varchar(16)` | لا | `ck_captain_registration_status` ∈ `pending`, `approved`, `rejected` | `pending` until one Admin decision; both decisions are terminal |
| `submitted_at` | `timestamptz` | لا | server time | Submission time; queue order |
| `reviewed_by_user_id` | `uuid` | نعم | FK `fk_captain_registration_reviewer` → `auth.users.id` (RESTRICT); indexed | The Admin whose decision stands. NULL while pending |
| `decided_at` | `timestamptz` | نعم | `ck_captain_registration_decision` | Decision time. NULL ⇔ pending; set ⇔ reviewer set and `decided_at ≥ submitted_at` |
| `submission_operation_id` | `uuid` | لا | UNIQUE `uq_captain_registration_operation` | The client's `Idempotency-Key` for the submission; a retry with the same id and proof replays the receipt |
| `submission_fingerprint` | `varchar(64)` | لا | `ck_captain_registration_digests` (64 lowercase hex) | HMAC-SHA-256 of the canonical submission (password included only inside the HMAC input). Detects a different body under the same operation id. Never returned |
| `proof_digest` | `varchar(64)` | لا | `ck_captain_registration_digests` (64 lowercase hex) | SHA-256 of the applicant's random proof (header `X-Shahm-Registration-Proof`). The proof itself is never stored or logged; status reads compare digests in constant time. Never returned |

Not stored here, by design: the password or its hash (Identity keeps the hash in `auth.users`), documents, vehicle data, ID number, email, OTP — none is collected (D-A103). The username lives in `auth.users` and `auth.username_reservations` (reserved at submission, kept after rejection).

## Implemented R4 (`OrdersR4`) — orders subset, quotes, assignments, display numbers

Generated from the migrated database's catalog on 2026-12-06 (migration `20261206170449_OrdersR4`; owner decisions D-A104–D-A106, task record [`../changes/2026-12-06-merchant-slice-b.md`](../changes/2026-12-06-merchant-slice-b.md)). Sequences: `orders.order_number_seq` (starts 10001) and `auth.user_number_seq` (starts 1001). Display formats `SH-n` / `U-n` are applied only in the API (`OrderReferences`) and are provisional; the database stores plain numbers.

### `auth.users.user_number` — **new column (D-A106)**

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `user_number` | `bigint` | لا | default `nextval('auth.user_number_seq')`; UNIQUE `uq_users_user_number` | Stable display number, separate from `id`. Existing users were numbered by (`created_at`, `id`) from 1001 during the migration; the sequence continues after the maximum. Shown only in the user's own account view (`userNumber` = `U-n`). Never used for authorization |

### `orders.delivery_quotes` — **new table (D-A104)**

**عرض رسوم التوصيل** · implemented (local/test). Not in the R2/R3 design.

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK `pk_delivery_quotes` | Quote id returned to the Merchant and sent back with the order |
| `merchant_id` | `uuid` | لا | FK `fk_delivery_quotes_merchant` → `accounts.merchants.id` | The branch the quote is bound to; another branch cannot use it |
| `destination_area_id` | `uuid` | لا | FK `fk_delivery_quotes_destination_area` → `reference.areas.id` | The destination the quote is bound to |
| `delivery_fee_fils` | `bigint` | لا | `ck_delivery_quotes_fee_positive` (> 0), `ck_delivery_quotes_fee_step` (multiple of 500) | The Merchant + area price at quote time; becomes the order's fee snapshot |
| `created_by_user_id` | `uuid` | لا | FK `fk_delivery_quotes_created_by` → `auth.users.id` | The Merchant user who asked |
| `created_at` | `timestamptz` | لا | server time | — |
| `expires_at` | `timestamptz` | لا | `ck_delivery_quotes_expiry` (> `created_at`) | `created_at` + `Orders:QuoteLifetimeMinutes` (15, provisional). At or after it the order is refused `quote_expired` |

A quote serves one order (`uq_orders_quote_id`). Rows are kept; no cleanup job yet (retention D-P50).

### `orders.orders` — **implemented subset** of the designed table above

| Column | Type | Null | Keys / constraints | Meaning / difference from the design |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK `pk_orders` | as designed |
| `order_number` | `bigint` | لا | default `nextval('orders.order_number_seq')`; UNIQUE `uq_orders_order_number`; `ck_orders_order_number_positive` | **New (D-A106).** Display number `SH-n`; lookups by number are still filtered by owner |
| `merchant_id` | `uuid` | لا | FK `fk_orders_merchant` | as designed |
| `created_by_user_id` | `uuid` | لا | FK `fk_orders_created_by` | as designed |
| `pickup_location_id` | `uuid` | لا | FK `fk_orders_pickup_location` | as designed |
| `destination_area_id` | `uuid` | لا | FK `fk_orders_destination_area` | as designed |
| `quote_id` | `uuid` | لا | FK `fk_orders_quote` → `orders.delivery_quotes.id`; UNIQUE `uq_orders_quote_id` | **New (D-A104).** The honored quote |
| `order_kind` | `varchar(20)` | لا | `ck_orders_kind` ∈ `instant`, `scheduled` | as designed; Slice B writes `instant` only |
| `status` | `varchar(30)` | لا | `ck_orders_status` (the 10 designed statuses) | as designed; Slice B writes `pending_dispatch` only (no transitions yet) |
| `merchant_name_snapshot` | `varchar(100)` | لا | `ck_orders_merchant_name_not_blank` | as designed |
| `pickup_point_snapshot` | `geography(Point,4326)` | لا | — | as designed |
| `destination_label_snapshot` | `text` | لا | — | Design name `destination_area_name_snapshot`; holds the destination label shown to the Merchant (area, or area – subdivision) |
| `customer_name` | `varchar(100)` | نعم | `ck_orders_customer_name_not_blank` | Optional; blank stored as NULL |
| `customer_phone` | `varchar(10)` | نعم | `ck_orders_customer_phone` (`^07[0-9]{8}$`) | Optional; blank stored as NULL |
| `delivery_notes` | `varchar(500)` | نعم | `ck_orders_delivery_notes_not_blank` | Optional; not pickup instructions |
| `delivery_fee_fils` | `bigint` | لا | `ck_orders_fee_positive`, `ck_orders_fee_step` | Fee snapshot = the honored quote's fee (D-A104), never a client value |
| `goods_amount_fils` | `bigint` | نعم | `ck_orders_goods_amount_range` (0–99,999,999) | **New (D-A105).** «مجموع الطلب» exactly as entered in fils: NULL = not entered, 0 = explicit zero. Shown to the assigned Captain as the amount to collect; never feeds fee, commission, earnings or wallet |
| `created_at`, `updated_at` | `timestamptz` | لا | server time | as designed |

Designed columns **not yet created** (they need dispatch, transitions or open decisions): `pickup_label_snapshot`, `pickup_instructions`, `commission_rate_bps_snapshot`, `commission_amount_fils_snapshot` (D-P47), `scheduled_pickup_at` (D-P49), `pickup_arrived_at`, `delivered_at`, `cancelled_at`.

### `orders.order_assignments` — **implemented subset**

| Column | Type | Null | Keys / constraints | Meaning / difference from the design |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK `pk_order_assignments` | as designed |
| `order_id` | `uuid` | لا | FK `fk_order_assignments_order`; UNIQUE `uq_order_assignments_active_order` `WHERE ended_at IS NULL` | One active assignment per order |
| `captain_user_id` | `uuid` | لا | FK `fk_order_assignments_captain` → `accounts.captains.user_id`; index `ix_order_assignments_captain_active` (captain, ended_at) | The Captain allowed to read the order (`GET /captain/orders/{orderRef}`) while active |
| `assigned_at` | `timestamptz` | لا | — | Design name `started_at` |
| `ended_at` | `timestamptz` | نعم | `ck_order_assignments_ended_after_assigned` | NULL while active |

Not created in R4: `start_reason`, `end_reason`, `actor_user_id`. C1 (2026-12-11) adds `start_reason`, `actor_user_id` and `offer_id`, and accepting a private offer writes the assignment (see the C1/C2/R7 section). `end_reason` is still missing. The one-active-delivery-per-Captain rule is not yet a constraint; the suspension guard reads unended assignments on non-terminal orders.

## Implemented C1/C2/R7 (`DispatchPrivateOfferC1`, `OrderArrivalCancellationC2`, `OrdersAdminExternalR7`) — 2026-12-11, local/test

Read from the SQL generated for each migration and checked against the catalogue of a scratch database migrated to R7 (32 tables, 236 columns, 64 FKs, all RESTRICT). [Task record](../changes/2026-12-11-slice-c-r7-implementation.md).

**`dispatch.order_offers`** (C1, D-A117): one row for each private Admin offer.

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK `pk_order_offers` | Offer id |
| `order_id` | `uuid` | لا | FK → `orders.orders` RESTRICT; partial unique `uq_order_offers_open_order` WHERE `status = 'open'`; index (`order_id`, `created_at`) | At most one open offer per order |
| `captain_user_id` | `uuid` | لا | FK → `accounts.captains` RESTRICT; index (`captain_user_id`, `status`) | The Captain the offer is for |
| `offer_mode` | `varchar(20)` | لا | `ck_order_offers_mode` ∈ `admin_private` | Only private Admin offers exist so far |
| `status` | `varchar(20)` | لا | `ck_order_offers_status` ∈ `open`, `accepted`, `expired`, `withdrawn` | An open row past `expires_at` is treated as expired when read |
| `created_by_user_id` | `uuid` | لا | FK → `auth.users` RESTRICT | The Admin who sent the offer |
| `created_at` / `expires_at` | `timestamptz` | لا | `ck_order_offers_expiry` (`expires_at > created_at`) | Server times |
| `responded_at` | `timestamptz` | نعم | `ck_order_offers_responded`: set exactly when the status is `accepted` or `expired` | |
| `withdrawn_at` | `timestamptz` | نعم | `ck_order_offers_withdrawn`: set exactly when the status is `withdrawn` | |

**`orders.order_events`** (C1, widened in C2): order history. Rows are only inserted, never updated or deleted (application rule).

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK | |
| `order_id` | `uuid` | لا | FK → `orders.orders` RESTRICT; index (`order_id`, `occurred_at`) | |
| `event_type` | `varchar(40)` | لا | `ck_order_events_type` ∈ `offered_privately`, `offer_expired`, `offer_accepted`, `pickup_arrived`, `order_cancelled` (the last two added by C2) | |
| `actor_user_id` | `uuid` | نعم | FK → `auth.users` RESTRICT | NULL for system events, such as expiry |
| `offer_id` | `uuid` | نعم | FK → `dispatch.order_offers` RESTRICT | |
| `assignment_id` | `uuid` | نعم | FK → `orders.order_assignments` RESTRICT | |
| `occurred_at` | `timestamptz` | لا | — | Server time |

**`tracking.captain_latest_locations`** (C1): the last accepted location for each Captain, used for eligibility.

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `captain_user_id` | `uuid` | لا | PK; FK → `accounts.captains` RESTRICT | |
| `session_id` | `uuid` | لا | FK → `auth.user_sessions` RESTRICT | The session that sent the report |
| `point` | `geography(Point,4326)` | لا | — | |
| `accuracy_m` | `double precision` | لا | `ck_captain_latest_locations_accuracy` (> 0) | |
| `captured_at` / `received_at` | `timestamptz` | لا | — | Device time and server time |

**`orders.order_assignments`** (C1): adds `offer_id` (`uuid`, nullable; FK → `dispatch.order_offers`; unique `uq_order_assignments_offer`), `start_reason` (`varchar`, nullable; `ck_order_assignments_start_reason` ∈ `private_offer`) and `actor_user_id` (`uuid`, nullable; FK → `auth.users`). The partial unique index `uq_order_assignments_active_captain` (`captain_user_id`) WHERE `ended_at IS NULL` now enforces one active delivery per Captain. `end_reason` is still not created.

**`orders.orders`**:
- C2 adds `pickup_arrived_at` and `cancelled_at` (`timestamptz`, nullable), with these checks:
  - `ck_orders_cancelled_at`: the status is `cancelled` if and only if `cancelled_at` is set;
  - `ck_orders_cancel_before_arrival`: arrival and cancellation are never both set;
  - `ck_orders_arrival_after_created` and `ck_orders_cancelled_after_created`.
- R7 adds the six columns in the planned table below, exactly as planned. `ck_orders_admin_external_shape` counts characters with `char_length` (code points), and the server counts the same way.

## Implemented R11 and R12 (`OrderWriteGuardR11`, `OrderWriteGuardHardeningR12`) — 2026-12-15, local/test

**No table or column changes.** Two functions in `system` (`shahm_database_is_synthetic()`,
`shahm_refuse_order_work_unless_synthetic()`) and four triggers. Meaning for the existing columns on a database not marked
synthetic (since R12):

| Columns | Writable without the synthetic marker |
|---|---|
| `orders.orders.status`, `updated_at`, `cancelled_at` | only by a cancellation (before `pickup_arrived_at`, from a cancellable status; `cancelled_at` set once) or an expiry |
| every other `orders.orders` column, including `pickup_arrived_at` | never changed |
| `dispatch.order_offers.status`, `responded_at`, `withdrawn_at` | only `open → expired` (with `responded_at`) or `open → withdrawn` (with `withdrawn_at`) |
| every other `dispatch.order_offers` column | never changed |
| `orders.order_assignments.ended_at` | null → time, once |
| every other `orders.order_assignments` column | never changed |
| `orders.order_events` (all columns) | append-only: no update, no delete; progress event types need the marker |

Rules and tests: [constraints](RELATIONSHIPS_AND_CONSTRAINTS.md#implemented-r12-orderwriteguardhardeningr12-2026-12-15-localtest). [Task record](../changes/2026-12-15-r11-database-write-guard-hardening.md).

## Implemented R10 (`PickupSourceR10`) — 2026-12-15, local/test

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `accounts.merchant_pickup_locations.source` | `text` | NO | CHECK `ck_merchant_pickups_source` (`source IN ('google_places', 'google_map_tap', 'openstreetmap', 'photon', 'manual', 'legacy_unknown')`); no default | Where the pickup coordinates came from, as declared by the Admin who set them (D-A128): `google_places` (Google Places result), `google_map_tap` (tap on a Google basemap; its classification is part of D-P65), `openstreetmap` (tap on an OpenStreetMap basemap), `photon` (Photon search result), `manual` (typed or pasted). `legacy_unknown` = stored before R10; never accepted from a client. The API refuses both Google values while D-P65 is open. The author of each declaration is the audit actor of the create or pickup event |

## Implemented R9 (`GovernorateCatalogueR9`) — 2026-12-14, local/test

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `reference.governorates.sort_order` | `integer` | YES | UNIQUE `uq_governorates_sort_order`; CHECK `ck_governorates_sort_order_positive` (`sort_order IS NULL OR sort_order > 0`) | Position of the twelve seeded governorates, 1–12 (D-A125). Set only by the migration, never by the API. NULL for a governorate an Admin adds later; lists show those after the twelve, by Arabic name |

**Seed (D-A125):** the twelve governorates عمّان، إربد، الزرقاء، البلقاء، مادبا، جرش، عجلون، المفرق، الكرك، الطفيلة، معان، العقبة, active, `name_en` NULL, fixed IDs `5e3d0000-0000-4000-8000-0000000000NN` (NN = 01–0c) for new rows. An existing row with the same name (`normalize_area_name` after removing Arabic diacritics and tatweel) keeps its ID, name and status. Two matching rows, or a position held by another row, stop the migration. [Task record](../changes/2026-12-14-delivery-areas-governorates-live-integration.md).

## Implemented R8 (`CaptainNumberR8`) — 2026-12-13, local/test

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `accounts.captains.captain_number` | `bigint` | NO | UNIQUE `uq_captains_captain_number`; CHECK `ck_captains_captain_number_positive`; default from sequence `accounts.captain_number_seq` | Permanent Captain registration number (D-A120). The database keeps the plain number; the API formats it as `KP-0001`. Issued on insert, never updated. Separate from `auth.users.user_number` |

## Planned R7 (`OrdersAdminExternalR7`) — Admin external captain request (D-A114)

**Implemented locally on 2026-12-11** (see above); the text below is kept as the plan. **Planned under D-A116.** New columns on the implemented R4 `orders.orders`. Existing rows get `origin = 'merchant_portal'` and NULLs, so no separate backfill is needed. [Feature spec](../project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md).

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `origin` | `varchar(20)` | لا | default `'merchant_portal'`; `ck_orders_origin` ∈ `merchant_portal`, `admin_external`; index `ix_orders_origin_created_at` (`origin`, `created_at` DESC) | Who created the order: the branch in its portal, or an Admin on its behalf. Text like `order_kind`/`status` (Omar proposed a smallint) |
| `destination_point` | `geography(Point,4326)` | نعم | required when `origin = 'admin_external'`; NULL otherwise | Exact customer point from a search result or map tap; never guessed. Merchant orders stay area-only (D-A88) |
| `destination_address_text` | `varchar(500)` | نعم | `ck_orders_destination_address_not_blank` | Place-search address or the map's reverse-geocoded text (display; no raw Google payload) |
| `destination_building_details` | `varchar(500)` | نعم | `ck_orders_destination_building_not_blank` | Building, floor, landmark |
| `destination_place_id` | `varchar(300)` | نعم | — | Optional Google Place ID |
| `zone_review_confirmed_at` | `timestamptz` | نعم | required when `origin = 'admin_external'` | Server time of the Admin's zone-review confirmation; the reviewer is `created_by_user_id` |

**Check `ck_orders_admin_external_shape`:** either `origin = 'merchant_portal'` and all five destination/review columns are NULL, or `origin = 'admin_external'`, `destination_point` and `zone_review_confirmed_at` are NOT NULL, at least one of address/building is present, and `char_length(coalesce(address,'')) + char_length(coalesce(building,'')) <= 500` after normalization (D-A116). External orders are immediate. Count the stored fields consistently across web, server and PostgreSQL.

**Reused columns:** `merchant_id`, `created_by_user_id` (the Admin), `pickup_location_id`, `pickup_point_snapshot`, `merchant_name_snapshot`, `destination_area_id`, `destination_label_snapshot`, `quote_id` (same issuer and authorized channel, branch and area), `customer_phone`, `delivery_notes` (500, D-A116), `delivery_fee_fils` (= quote fee), `order_number`, `order_kind = 'instant'`, `status = 'pending_dispatch'`. `customer_name` and `goods_amount_fils` stay NULL from this route in the initial version. D-P59 remains open for who pays and who receives the delivery fee. The exact destination and address can be returned to the currently assigned Captain after pickup. Document the source and retention of provider-derived destination fields before storing them with real orders.

## Implemented R5 (`FinanceWalletR5`) — wallet recharges and ledger

Generated from the migrated database's catalog on 2026-12-09 (migration `20261209122231_FinanceWalletR5`; owner decision D-A109, task record [`../changes/2026-12-09-captain-wallet-policy.md`](../changes/2026-12-09-captain-wallet-policy.md)). Applied only to disposable local/test databases. `finance.wallets` is unchanged: `balance_fils bigint` is signed and has **no** CHECK, so zero, positive and negative balances are valid; the application keeps it within ±(2^53 − 1).

### `finance.wallet_recharges` — implemented as designed, with these choices

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK `pk_wallet_recharges` | Recharge id; returned as `rechargeId` |
| `wallet_id` | `uuid` | لا | FK `fk_wallet_recharges_wallet` → `finance.wallets.id` | Credited wallet |
| `amount_fils` | `bigint` | لا | `ck_wallet_recharges_amount_positive` (> 0) | No 5,000-fils ceiling (D-A109); the API limits it to 2^53 − 1 |
| `transfer_method` | `varchar(32)` | نعم (R6) | `ck_wallet_recharges_transfer_method` (NULL or `cliq`, `bank_transfer`, `e_wallet`) | Optional since D-A110 / `FinanceRechargeMethodOptionalR6`: NULL when the Admin records the amount only. R5 rows keep their stored value |
| `external_reference` | `varchar(100)` | نعم | `ck_wallet_recharges_reference_length` (NULL or 1–100) | Trimmed; blank is stored as NULL. **Not unique**: duplicate-transfer detection stays open |
| `confirmed_by_user_id` | `uuid` | لا | FK `fk_wallet_recharges_confirmed_by` → `auth.users.id` | The Admin who confirmed |
| `confirmed_at` | `timestamptz` | لا | server time | — |

### `finance.wallet_entries` — implemented as designed, with these choices

| Column | Type | Null | Keys / constraints | Meaning |
|---|---|---|---|---|
| `id` | `uuid` | لا | PK `pk_wallet_entries` | Returned as `entryId` |
| `wallet_id` | `uuid` | لا | FK `fk_wallet_entries_wallet` | — |
| `entry_type` | `varchar(32)` | لا | `ck_wallet_entries_type` | `recharge_credit`, `commission_debit` (no writer yet), `manual_adjustment` |
| `delta_fils` | `bigint` | لا | shape checks below | Signed change; an Admin debit is negative |
| `order_id` | `uuid` | نعم | FK `fk_wallet_entries_order` → `orders.orders.id` | Commission only |
| `recharge_id` | `uuid` | نعم | FK `fk_wallet_entries_recharge`; partial unique `uq_wallet_entries_recharge` | Recharge credit only; one entry per recharge |
| `financial_effect_id` | `uuid` | لا | UNIQUE `uq_wallet_entries_financial_effect` | A new id per Admin command (the idempotency runner prevents a second command effect); commission will use a stable per-order id |
| `actor_user_id` | `uuid` | نعم | FK `fk_wallet_entries_actor` | Required for recharge and manual adjustment |
| `reason` | `varchar(500)` | نعم | `ck_wallet_entries_reason_length` (NULL or 1–500) | Required for `manual_adjustment` |
| `created_at` | `timestamptz` | لا | server time; index `ix_wallet_entries_wallet_created` (`wallet_id`, `created_at DESC`) | — |

Shape checks: `ck_wallet_entries_recharge_shape` (delta > 0, recharge set, no order, actor set), `ck_wallet_entries_commission_shape` (delta ≤ 0, order set, no recharge), `ck_wallet_entries_adjustment_shape` (delta ≠ 0, actor and reason set, no order or recharge). The design's planned before/after balance values are **not columns**: they are returned in the receipt and recorded in the audit event's `changes`. The runtime login gets only `SELECT, INSERT` on both tables (append-only; `backend/deploy/staging/runtime-grants.sql`).
