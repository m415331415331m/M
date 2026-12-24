export type AppLang = 'ar' | 'en';

export interface BilingualText {
  ar: string;
  en: string;
}

export interface CurrencyConfig {
  code: string;
  symbolAr: string;
  symbolEn: string;
  decimals: number;
}

export const DEFAULT_CURRENCY: CurrencyConfig = {
  code: 'YER',
  symbolAr: 'ر.ي',
  symbolEn: 'YER',
  decimals: 0,
};

export function formatMoney(
  amount: number | string | null | undefined,
  lang: AppLang,
  currency: string | Partial<CurrencyConfig> = DEFAULT_CURRENCY,
): string {
  const num = Number(amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const cfg: Partial<CurrencyConfig> = typeof currency === 'string' ? { code: currency } : currency;
  const code = (cfg.code || DEFAULT_CURRENCY.code).toUpperCase();
  const decimals = typeof cfg.decimals === 'number' ? cfg.decimals : code === 'YER' ? 0 : 2;
  const formatted = safe.toLocaleString(lang === 'ar' ? 'ar-YE' : 'en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const symbol =
    lang === 'ar'
      ? cfg.symbolAr || (code === 'YER' ? 'ر.ي' : code === 'SAR' ? 'ر.س' : code)
      : cfg.symbolEn || code;
  return `${formatted} ${symbol}`;
}

export const translations = {
  brand: {
    name: { ar: 'وِصَال', en: 'WESAL' },
    tagline: {
      ar: 'منظومة التوصيل والتجارة السريعة القابلة للتخصيص',
      en: 'Enterprise Delivery & Commerce Ecosystem',
    },
    currency: { ar: 'ر.ي', en: 'YER' },
  },
  nav: {
    marketplace: { ar: 'المتاجر', en: 'Stores' },
    customerApp: { ar: 'تطبيق العميل', en: 'Customer App' },
    courierApp: { ar: 'تطبيق المندوب', en: 'Driver App' },
    merchantPortal: { ar: 'بوابة التاجر', en: 'Merchant Portal' },
    adminPortal: { ar: 'الإدارة المركزية', en: 'Operations Admin' },
    systemAdmin: { ar: 'إدارة النظام', en: 'System Admin' },
    corporateSite: { ar: 'الشركة', en: 'Company' },
    desktopApp: { ar: 'تطبيق سطح المكتب', en: 'Desktop Console' },
    services: { ar: 'الخدمات', en: 'Services' },
    about: { ar: 'عن وِصَال', en: 'About' },
    faq: { ar: 'الأسئلة الشائعة', en: 'FAQ' },
    contact: { ar: 'تواصل معنا', en: 'Contact' },
    downloads: { ar: 'التطبيقات', en: 'Downloads' },
    privacy: { ar: 'الخصوصية', en: 'Privacy' },
    terms: { ar: 'الشروط والأحكام', en: 'Terms' },
  },
  auth: {
    signIn: { ar: 'تسجيل الدخول', en: 'Sign In' },
    signOut: { ar: 'تسجيل الخروج', en: 'Sign Out' },
    googleSignIn: { ar: 'الدخول بحساب Google', en: 'Continue with Google' },
    authRequiredTitle: { ar: 'تسجيل الدخول مطلوب لتنفيذ المعاملة', en: 'Sign in required to execute live transactions' },
    authRequiredBody: {
      ar: 'سجّل الدخول عبر حسابك الموثق لحفظ الطلبات، تحديث حالة المتجر، بث موقع المندوب، وإدارة المنصة عبر قاعدة البيانات المركزية.',
      en: 'Sign in with your verified account to persist orders, update merchant states, broadcast courier GPS, and manage platform operations.',
    },
    activeRole: { ar: 'الدور الفعّال', en: 'Active Role' },
    switchRole: { ar: 'تبديل بيئة العمل', en: 'Switch Workspace Role' },
  },
  hero: {
    headline: {
      ar: 'توصيل أسرع للمطاعم والمتاجر والصيدليات في منصة واحدة',
      en: 'Precision delivery for restaurants, groceries, and pharmacies in one ecosystem',
    },
    subtitle: {
      ar: 'منظومة متكاملة تربط تطبيقات الأندرويد للعملاء والمندوبين وبوابة التجار ولوحة الإدارة وتطبيق ويندوز المكتبي بقاعدة بيانات وخادم مركزي واحد.',
      en: 'A unified production ecosystem connecting Android customer and courier apps, merchant portals, super admin controls, and Windows desktop operations on one central backend.',
    },
    searchPlaceholder: {
      ar: 'ابحث عن مطعم، متجر تموينات، صيدلية أو وجبة...',
      en: 'Search restaurants, grocery stores, pharmacies, or dishes...',
    },
    exploreBtn: { ar: 'استعراض المتاجر', en: 'Explore Stores' },
    trackOrderBtn: { ar: 'تتبع طلب حي', en: 'Live Order Track' },
  },
  categories: {
    all: { ar: 'الكل', en: 'All' },
    restaurant: { ar: 'مطاعم', en: 'Restaurants' },
    grocery: { ar: 'تموينات وبقالة', en: 'Grocery' },
    pharmacy: { ar: 'صيدليات', en: 'Pharmacies' },
    retail: { ar: 'متاجر متنوعة', en: 'Retail' },
  },
  store: {
    openNow: { ar: 'مفتوح الآن', en: 'Open Now' },
    closed: { ar: 'مغلق', en: 'Closed' },
    deliveryFee: { ar: 'التوصيل', en: 'Delivery' },
    minOrder: { ar: 'الحد الأدنى', en: 'Min Order' },
    prepTime: { ar: 'وقت التجهيز', en: 'Prep Time' },
    mins: { ar: 'دقيقة', en: 'mins' },
    addToCart: { ar: 'إضافة للسلة', en: 'Add to Cart' },
    customizeItem: { ar: 'تخصيص الصنف', en: 'Customize Item' },
    favorite: { ar: 'مفضلة', en: 'Favorite' },
    backToStores: { ar: 'العودة لجميع المتاجر', en: 'Back to Directory' },
    outOfStock: { ar: 'نفذت الكمية', en: 'Out of Stock' },
    inStock: { ar: 'متوفر', en: 'In Stock' },
  },
  cart: {
    title: { ar: 'سلة المشتريات', en: 'Shopping Cart' },
    empty: { ar: 'السلة فارغة حالياً — اختر أصنافك من أحد المتاجر', en: 'Your cart is empty — pick items from a store' },
    subtotal: { ar: 'المجموع الفرعي', en: 'Subtotal' },
    deliveryFee: { ar: 'رسوم التوصيل', en: 'Delivery Fee' },
    discount: { ar: 'الخصم', en: 'Discount' },
    total: { ar: 'الإجمالي المستحق', en: 'Total Due' },
    couponLabel: { ar: 'كود الخصم (جرّب WESAL15)', en: 'Coupon Code (Try WESAL15)' },
    applyCoupon: { ar: 'تطبيق', en: 'Apply' },
    paymentMethod: { ar: 'طريقة الدفع', en: 'Payment Method' },
    cod: { ar: 'الدفع عند الاستلام (نقدي / شبكة)', en: 'Cash on Delivery (COD)' },
    cardGateway: { ar: 'بوابة الدفع الإلكتروني (تفويض آمن)', en: 'Online Payment Gateway (Authorized)' },
    deliveryAddress: { ar: 'عنوان التوصيل والإحداثيات', en: 'Delivery Address & Coordinates' },
    orderNotes: { ar: 'ملاحظات للمطعم أو المندوب', en: 'Delivery or Kitchen Notes' },
    placeOrder: { ar: 'تأكيد وإرسال الطلب', en: 'Confirm & Place Order' },
  },
  orders: {
    liveTracking: { ar: 'التتبع الحي للطلب والمسار', en: 'Live Order & Route Tracking' },
    orderNumber: { ar: 'رقم الطلب', en: 'Order #' },
    statusHistory: { ar: 'سجل الحالات الزمني', en: 'Timestamped Status Log' },
    courierAssigned: { ar: 'المندوب المعيّن', en: 'Assigned Courier' },
    rateOrder: { ar: 'تقييم الطلب والمندوب', en: 'Rate Store & Courier' },
    submitReview: { ar: 'إرسال التقييم', en: 'Submit Review' },
    noOrders: { ar: 'لا توجد طلبات مسجلة بعد', en: 'No orders recorded yet' },
  },
  merchant: {
    title: { ar: 'لوحة إدارة التاجر والفروع', en: 'Merchant & Branch Operations Portal' },
    incomingOrders: { ar: 'الطلبات الواردة', en: 'Incoming Orders' },
    productsInventory: { ar: 'المنتجات والمخزون', en: 'Products & Inventory' },
    branchesHours: { ar: 'الفروع وساعات العمل', en: 'Branches & Hours' },
    financeReports: { ar: 'التقارير المالية والعمولات', en: 'Financial & Commission Reports' },
    addProduct: { ar: 'إضافة منتج جديد', en: 'Add New Product' },
    grossSales: { ar: 'إجمالي المبيعات', en: 'Gross Sales' },
    platformCommission: { ar: 'عمولة المنصة', en: 'Platform Commission' },
    netPayout: { ar: 'صافي مستحقات التاجر', en: 'Net Merchant Payout' },
    acceptOrder: { ar: 'قبول الطلب', en: 'Accept Order' },
    startPreparing: { ar: 'بدء التحضير', en: 'Start Preparing' },
    markReady: { ar: 'جاهز للاستلام', en: 'Ready for Pickup' },
  },
  courier: {
    title: { ar: 'تطبيق المندوب الميداني', en: 'Courier Field Dispatch App' },
    onlineStatus: { ar: 'متصل لاستقبال الطلبات', en: 'Online for Dispatch' },
    offlineStatus: { ar: 'غير متصل', en: 'Offline' },
    toggleStatus: { ar: 'تغيير حالة التوفر', en: 'Toggle Availability' },
    availableJobs: { ar: 'طلبات جاهزة للاستلام', en: 'Ready Pickup Requests' },
    activeDelivery: { ar: 'المهمة الحالية والتوجيه', en: 'Active Delivery & Navigation' },
    acceptJob: { ar: 'قبول التوصيل', en: 'Accept Delivery' },
    confirmPickup: { ar: 'تأكيد الاستلام من المتجر', en: 'Confirm Store Pickup' },
    startTransit: { ar: 'بدء التوجه للعميل', en: 'Start Transit' },
    confirmDelivered: { ar: 'تأكيد التسليم للعميل', en: 'Confirm Delivered' },
    broadcastGps: { ar: 'تحديث إحداثيات GPS الحية', en: 'Broadcast Live GPS' },
    earningsToday: { ar: 'أرباح التوصيل', en: 'Delivery Earnings' },
  },
  admin: {
    title: { ar: 'مركز القيادة والإدارة العليا', en: 'Super Admin Control Center' },
    overview: { ar: 'نظرة عامة وتحليلات', en: 'Analytics Overview' },
    liveMap: { ar: 'خريطة العمليات الحية', en: 'Live Operations Map' },
    merchantsCouriers: { ar: 'التجار والمندوبون', en: 'Merchants & Couriers' },
    financeLedger: { ar: 'المالية والمدفوعات والعمولات', en: 'Finance, Refunds & Settlements' },
    couponsPromos: { ar: 'الكوبونات والعروض', en: 'Coupons & Promotions' },
    ticketsAudit: { ar: 'الدعم وسجل التدقيق', en: 'Support & Audit Logs' },
    settingsRbac: { ar: 'الإعدادات والصلاحيات', en: 'Settings & RBAC' },
    approve: { ar: 'اعتماد', en: 'Approve' },
    suspend: { ar: 'إيقاف', en: 'Suspend' },
    refund: { ar: 'إصدار استرداد', en: 'Issue Refund' },
  },
  common: {
    save: { ar: 'حفظ التغييرات', en: 'Save Changes' },
    cancel: { ar: 'إلغاء', en: 'Cancel' },
    loading: { ar: 'جاري تحميل البيانات...', en: 'Loading data...' },
    refresh: { ar: 'تحديث', en: 'Refresh' },
    status: { ar: 'الحالة', en: 'Status' },
    actions: { ar: 'الإجراءات', en: 'Actions' },
    submit: { ar: 'إرسال', en: 'Submit' },
  },
} as const;

export function t(entry: BilingualText, lang: AppLang): string {
  return lang === 'ar' ? entry.ar : entry.en;
}

const CITY_EN_MAP: Record<string, string> = {
  'صنعاء': "Sana'a",
  'عدن': 'Aden',
  'تعز': 'Taiz',
  'إب': 'Ibb',
  'اب': 'Ibb',
  'الحديدة': 'Al Hudaydah',
  'المكلا': 'Al Mukalla',
  'حضرموت': 'Hadhramaut',
  'ذمار': 'Dhamar',
  'مأرب': 'Marib',
  'مارب': 'Marib',
  'سيئون': 'Seiyun',
  'صعدة': 'Saada',
  'عمران': 'Amran',
  'لحج': 'Lahj',
  'البيضاء': 'Al Bayda',
  'الرياض': 'Riyadh',
  'جدة': 'Jeddah',
};

export function localizeCityName(city: string | null | undefined, lang: AppLang): string {
  const clean = String(city ?? '').trim();
  if (!clean) return lang === 'ar' ? 'صنعاء' : "Sana'a";
  if (lang === 'ar') return clean;
  return CITY_EN_MAP[clean] ?? clean;
}
