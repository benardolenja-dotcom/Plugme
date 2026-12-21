export type AdminRole =
  | 'SUPER_ADMIN'
  | 'PRODUCT_MANAGER'
  | 'ORDER_MANAGER'
  | 'SALES_MANAGER'
  | 'CONTENT_MANAGER'
  | 'ANALYTICS_VIEWER';

export type OrderStatus =
  | 'Order Received'
  | 'Payment Pending'
  | 'Payment Confirmed'
  | 'Processing'
  | 'Packed'
  | 'Dispatched'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Cancelled'
  | 'Refunded';

export type PaymentMethod =
  | 'M-Pesa STK Push'
  | 'M-Pesa Paybill'
  | 'M-Pesa Till'
  | 'Card'
  | 'Cash on Delivery';

export type PaymentStatus =
  | 'Awaiting Payment'
  | 'Pending Verification'
  | 'Confirmed'
  | 'Failed'
  | 'Refunded';

export type DeliveryPaymentStatus = 'Paid' | 'Unpaid' | 'Partially Paid';

export type DeliveryCompletionStatus =
  | 'Not Dispatched'
  | 'Dispatched'
  | 'Out for Delivery'
  | 'Delivered';

export type DayOfWeekKey =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export type DeliveryScheduleStatus =
  | 'Scheduled'
  | 'Confirmed'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Failed'
  | 'Cancelled';

export type DeliverySpeedType = 'express' | 'standard' | 'scheduled';

export interface ProductVariation {
  name: string;
  options: string[];
}

export interface ProductSpec {
  label: string;
  value: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  slug: string;
  brand: string;
  modelNumber: string;
  categorySlug: string;
  subcategory: string;
  sellingPrice: number;
  originalPrice?: number;
  stockQuantity: number;
  stockReceived: number;
  stockSold: number;
  lowStockThreshold: number;
  shortDescription: string;
  specs: ProductSpec[];
  warranty: string;
  variations: ProductVariation[];
  compatibleCategories: string[];
  primaryImage: string;
  images: string[];
  isNewArrival: boolean;
  isBestSeller: boolean;
  isFeatured: boolean;
  isSpecialOffer: boolean;
  isTrending: boolean;
  rating: number;
  reviewCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminProduct extends Product {
  buyingPrice: number;
  supplierName: string;
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  description: string;
  subcategories: string[];
  sortOrder: number;
  imageUrl?: string;
  iconImageUrl?: string;
}

export type MediaFolder =
  | 'Logos'
  | 'Banners'
  | 'Products'
  | 'Categories'
  | 'Daily Deals'
  | 'Flash Sales'
  | 'Blog'
  | 'Pages'
  | 'Backgrounds';

export interface MediaAsset {
  id: string;
  folder: MediaFolder;
  title: string;
  originalFilename: string;
  mimeType: string;
  mediaType: 'image' | 'video';
  url: string;
  desktopUrl: string;
  mobileUrl: string;
  width?: number;
  height?: number;
  sizeBytes: number;
  objectPosition?: string;
  uploadedBy: string;
  createdAt: string;
  inUseLocations?: string[];
}

export type HeroCampaignType =
  | 'Daily Deals'
  | 'Weekly Offers'
  | 'Flash Sales'
  | 'New Arrivals'
  | 'Best Sellers'
  | 'Weekend Promotions'
  | 'Clearance Deals'
  | 'Special Product Campaigns';

export interface HeroBanner {
  id: string;
  campaignType?: HeroCampaignType;
  title: string;
  subtitle: string;
  badgeText?: string;
  featuredProductId?: string;
  productImage?: string;
  previousPrice?: number;
  discountedPrice?: number;
  ctaText: string;
  ctaLink: string;
  desktopImage: string;
  mobileImage: string;
  videoUrl: string;
  overlayOpacity: number;
  startDate?: string;
  endDate?: string;
  active: boolean;
  sortOrder: number;
}

export interface DeliveryZone {
  id: string;
  name: string;
  county: string;
  fee: number;
  freeThreshold: number;
  estimatedTime: string;
  pickupAvailable: boolean;
  partnerName: string;
  instructions: string;
  lat: number;
  lng: number;
}

export interface DayDeliveryHours {
  enabled: boolean;
  openTime: string;
  closeTime: string;
  sameDayCutoff: string;
}

export interface SpecialDateHours {
  id: string;
  date: string;
  label: string;
  isPublicHoliday: boolean;
  enabled: boolean;
  openTime: string;
  closeTime: string;
  sameDayCutoff: string;
}

export interface ZoneDeliveryHoursOverride {
  zoneId: string;
  enabled: boolean;
  sameDayAvailable: boolean;
  openTime: string;
  closeTime: string;
  sameDayCutoff: string;
  preparationMinutes: number;
  estimatedWindowText: string;
}

export interface DeliveryServiceOptionConfig {
  enabled: boolean;
  label: string;
  description: string;
  extraFee: number;
  estimatedWindow: string;
}

export interface DeliveryHoursConfig {
  timezone: 'Africa/Nairobi';
  paused: boolean;
  pauseNotice: string;
  closingSoonThresholdMinutes: number;
  preparationMinutes: number;
  slotDurationMinutes: number;
  maxDeliveriesPerSlot: number;
  advanceBookingDays: number;
  weeklyHours: Record<DayOfWeekKey, DayDeliveryHours>;
  publicHolidayHours: DayDeliveryHours;
  specialDates: SpecialDateHours[];
  zoneOverrides: ZoneDeliveryHoursOverride[];
  serviceOptions: {
    express: DeliveryServiceOptionConfig;
    standard: DeliveryServiceOptionConfig;
    scheduled: DeliveryServiceOptionConfig;
  };
  updatedAt: string;
}

export interface CouponCode {
  id: string;
  code: string;
  discountPercent: number;
  minSpend: number;
  active: boolean;
  expiresAt: string;
}

export interface PromotionBanner {
  id: string;
  title: string;
  description: string;
  discountText: string;
  link: string;
  startDate: string;
  endDate: string;
  type: 'flash_sale' | 'special_offer' | 'bundle' | 'referral';
}

export interface DailyDealItem {
  id: string;
  productId: string;
  dailyPrice: number;
  promoImage?: string;
  promoVideoUrl?: string;
  startDate: string;
  endDate: string;
  active: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface FlashSaleProductEntry {
  productId: string;
  flashPrice: number;
  allocatedQty: number;
  soldQty: number;
  sortOrder: number;
}

export interface FlashSaleCampaign {
  id: string;
  title: string;
  subtitle?: string;
  startDate: string;
  endDate: string;
  active: boolean;
  items: FlashSaleProductEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface WebsiteTheme {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  displayFont: string;
  bodyFont: string;
  buttonRadius: 'rounded-lg' | 'rounded-xl' | 'rounded-md';
  productColumns: 3 | 4;
  categoryLayout: 'grid' | 'compact';
  headerStyle: 'forest' | 'white' | 'navy';
  footerStyle: 'forest' | 'slate' | 'navy';
}

export interface WebsiteContent {
  storeName: string;
  slogan: string;
  logoText: string;
  desktopLogoUrl?: string;
  mobileLogoUrl?: string;
  dailyDealsBannerImage?: string;
  flashSalesBannerImage?: string;
  bestSellersBannerImage?: string;
  newArrivalsBannerImage?: string;
  featuredProductsBannerImage?: string;
  aboutPageImage?: string;
  contactPageImage?: string;
  promoPopupBannerImage?: string;
  announcementBannerImage?: string;
  siteBackgroundImage?: string;
  footerPromoBannerImage?: string;
  announcementMessages: string[];
  heroBanners: HeroBanner[];
  aboutHeadline: string;
  aboutBody: string;
  faqs: Array<{ question: string; answer: string }>;
  deliveryPolicyText: string;
  privacyPolicyText: string;
  termsText: string;
  contactPhone: string;
  whatsappNumber: string;
  contactEmail: string;
  locationAddress: string;
  supportHours: string;
  socialLinks: {
    instagram: string;
    facebook: string;
    tiktok: string;
    x: string;
  };
  paymentOptionsEnabled: {
    mpesaStk: boolean;
    mpesaPaybill: boolean;
    mpesaTill: boolean;
    card: boolean;
    cashOnDelivery: boolean;
    manualVerification: boolean;
  };
  mpesaPaybillNumber: string;
  mpesaTillNumber: string;
  theme: WebsiteTheme;
  featuredBrands: string[];
  sectionsVisibility: {
    showHero?: boolean;
    showCategoryGrid: boolean;
    showTrending: boolean;
    showNewArrivals: boolean;
    showBestSellers: boolean;
    showFeaturedBrands: boolean;
    showRecommended: boolean;
    showSpecialOffers: boolean;
    showTestimonials: boolean;
    showBlog: boolean;
    showNewsletter: boolean;
  };
  updatedAt: string;
}

export interface CartItem {
  productId: string;
  sku: string;
  name: string;
  price: number;
  image: string;
  quantity: number;
  selectedVariations: Record<string, string>;
}

export interface OrderItem {
  productId: string;
  sku: string;
  name: string;
  quantity: number;
  sellingPrice: number;
  buyingPrice?: number;
  selectedVariations: Record<string, string>;
  flashSaleCampaignId?: string;
  dailyDealId?: string;
}

export interface OrderTrackingEvent {
  status: OrderStatus;
  note: string;
  timestamp: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerUid: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  county: string;
  town: string;
  deliveryAddress: string;
  deliveryInstructions: string;
  deliveryZoneId: string;
  lat: number;
  lng: number;
  items: OrderItem[];
  subtotal: number;
  deliveryCost: number;
  discount: number;
  couponCode: string;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  mpesaCode: string;
  checkoutRequestId: string;
  orderStatus: OrderStatus;
  deliveryPaymentStatus: DeliveryPaymentStatus;
  deliveryCompletionStatus: DeliveryCompletionStatus;
  assignedRider: string;
  deliveryNotes: string;
  estimatedDelivery: string;
  deliverySpeed?: DeliverySpeedType;
  scheduledDeliveryDate?: string;
  scheduledDeliverySlot?: string;
  deliveryScheduleStatus?: DeliveryScheduleStatus;
  deliverySlotFee?: number;
  trackingHistory: OrderTrackingEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface SaleRecord {
  id: string;
  transactionId?: string;
  orderNumber: string;
  customerName: string;
  contactNumber: string;
  productId: string;
  productName: string;
  productCategory?: string;
  sku: string;
  buyingPrice: number;
  sellingPrice: number;
  quantity: number;
  totalBuyingCost: number;
  totalSales: number;
  grossProfit: number;
  paymentMode: 'M-Pesa' | 'Cash' | 'Card' | 'Bank';
  mpesaCode: string;
  deliveryCost: number;
  deliveryCostPaid: 'Yes' | 'No' | 'Partial';
  deliveryDone: 'Yes' | 'No' | 'In Transit';
  orderStatus: OrderStatus;
  source: 'online' | 'walk_in' | 'document_import';
  attachmentDocId?: string;
  attachmentName?: string;
  attachmentUrl?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SalesDocumentRecord {
  id: string;
  originalName: string;
  storedFilename: string;
  mimeType: string;
  sizeBytes: number;
  fileType: 'excel' | 'csv' | 'pdf' | 'docx' | 'image';
  salesDate: string;
  uploadedBy: string;
  uploadedAt: string;
  extractedCount: number;
  importedCount: number;
  status: 'pending_review' | 'imported' | 'attached_only';
  notes?: string;
}

export interface ExtractedSaleRowDraft {
  tempId: string;
  transactionId: string;
  dateTime: string;
  customerName: string;
  contactNumber: string;
  productId: string;
  productName: string;
  productCategory: string;
  quantity: number;
  buyingPrice: number;
  sellingPrice: number;
  paymentMode: 'M-Pesa' | 'Cash' | 'Card' | 'Bank';
  orderStatus: OrderStatus;
  mpesaCode?: string;
  sourceDocId: string;
  sourceFileName: string;
  isDuplicate: boolean;
  duplicateReason?: string;
  warnings: string[];
  selected: boolean;
}

export interface PaymentRecord {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  method: PaymentMethod;
  mpesaCode: string;
  checkoutRequestId: string;
  status: PaymentStatus;
  resultDesc: string;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryMovement {
  id: string;
  productId: string;
  sku: string;
  productName: string;
  type: 'restock' | 'sale_deduction' | 'adjustment' | 'return';
  quantityChange: number;
  previousStock: number;
  newStock: number;
  reason: string;
  actor: string;
  createdAt: string;
}

export interface BlogPost {
  id: string;
  slug: string;
  title: string;
  category:
    | 'Technology News'
    | 'Gadget Reviews'
    | 'Buying Guides'
    | 'Smartphone Tips'
    | 'Product Comparisons'
    | 'How-To Guides'
    | 'New Product Releases';
  excerpt: string;
  content: string;
  featuredImage: string;
  relatedProductIds: string[];
  seoTitle: string;
  seoDescription: string;
  published: boolean;
  author: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductReview {
  id: string;
  productId: string;
  authorName: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
  createdAt: string;
}

export interface CustomerSummary {
  id: string;
  name: string;
  phone: string;
  email: string;
  county: string;
  town: string;
  totalPurchases: number;
  totalOrders: number;
  outstandingBalance: number;
  registeredAt: string;
  lastOrderAt: string;
}

export interface AdminAccountPublic {
  id: string;
  displayName: string;
  username: string;
  email: string;
  role: AdminRole;
  permissions: string[];
  active: boolean;
  isOwner: boolean;
  twoFactorEnabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface ActivityLog {
  id: string;
  actorUsername: string;
  actorRole: AdminRole;
  action: string;
  details: string;
  createdAt: string;
}

export type AnalyticsEventName =
  | 'page_view'
  | 'session_start'
  | 'product_view'
  | 'view_item'
  | 'add_to_cart'
  | 'begin_checkout'
  | 'purchase'
  | 'whatsapp_click';

export type TrafficSourceCategory =
  | 'Direct'
  | 'Google Search'
  | 'Facebook'
  | 'Instagram'
  | 'TikTok'
  | 'WhatsApp'
  | 'Paid Ads'
  | 'Organic Search'
  | 'Referral';

export interface AnalyticsEvent {
  id: string;
  visitorId?: string;
  sessionId?: string;
  isNewVisitor?: boolean;
  eventName: AnalyticsEventName;
  path: string;
  pageTitle?: string;
  productId?: string;
  productName?: string;
  value?: number;
  deviceType: 'mobile' | 'tablet' | 'desktop' | 'other';
  deviceBrand?: string;
  deviceModel?: string;
  os?: string;
  browser?: string;
  browserVersion?: string;
  screenResolution?: string;
  source: string;
  sourceCategory?: TrafficSourceCategory;
  referrerUrl?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  country?: string;
  countryCode?: string;
  county?: string;
  city?: string;
  lat?: number;
  lng?: number;
  sessionDurationSec?: number;
  createdAt: string;
}

export interface VisitorHeartbeat {
  visitorId: string;
  sessionId: string;
  isNewVisitor: boolean;
  currentPath: string;
  deviceType: 'mobile' | 'tablet' | 'desktop' | 'other';
  os?: string;
  browser?: string;
  sourceCategory?: TrafficSourceCategory;
  country: string;
  countryCode: string;
  county: string;
  city: string;
  lat: number;
  lng: number;
  startedAt: string;
  lastSeenAt: string;
}
