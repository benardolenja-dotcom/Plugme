import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import dotenv from 'dotenv';
import { z } from 'zod';
import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import { extractText as extractPdfText } from 'unpdf';
import {
  INITIAL_BLOG_POSTS,
  INITIAL_CATEGORIES,
  INITIAL_COUPONS,
  INITIAL_DAILY_DEALS,
  INITIAL_DELIVERY_HOURS,
  INITIAL_DELIVERY_ZONES,
  INITIAL_FLASH_SALES,
  INITIAL_PRODUCTS,
  INITIAL_PROMOTIONS,
  INITIAL_WEBSITE_CONTENT,
  ROLE_PERMISSIONS,
} from './src/data/initialStoreData.ts';
import {
  getActiveFlashSales,
  getFlashEntryRemainingStock,
  resolveProductPricing,
} from './src/lib/promotionalPricing.ts';
import {
  buildSlotOccupancyMap,
  formatYmdNice,
  generateAvailableSlotsForDate,
  getBookableDatesSummary,
  getLiveDeliveryStatus,
  getNairobiNow,
} from './src/lib/deliverySchedule.ts';
import type {
  ActivityLog,
  AdminAccountPublic,
  AdminProduct,
  AdminRole,
  AnalyticsEvent,
  BlogPost,
  Category,
  CouponCode,
  CustomerSummary,
  DailyDealItem,
  DeliveryCompletionStatus,
  DeliveryHoursConfig,
  DeliveryPaymentStatus,
  DeliveryScheduleStatus,
  DeliverySpeedType,
  DeliveryZone,
  FlashSaleCampaign,
  FlashSaleProductEntry,
  InventoryMovement,
  MediaAsset,
  MediaFolder,
  Order,
  OrderStatus,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  Product,
  ProductReview,
  PromotionBanner,
  SaleRecord,
  SalesDocumentRecord,
  TrafficSourceCategory,
  VisitorHeartbeat,
  WebsiteContent,
} from './src/types.ts';

dotenv.config();

interface StoredAdminUser {
  id: string;
  displayName?: string;
  username: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  role: AdminRole;
  permissions: string[];
  active: boolean;
  isOwner?: boolean;
  twoFactorEnabled?: boolean;
  twoFactorSecret?: string;
  twoFactorPendingSecret?: string;
  twoFactorBackupCodesHash?: string[];
  createdAt: string;
  lastLoginAt: string | null;
}

interface ResetTokenEntry {
  tokenHash: string;
  adminId: string;
  expiresAt: number;
}

interface BootstrapVerificationEntry {
  codeHash: string;
  email: string;
  expiresAt: number;
}

interface MediaStorageErrorLog {
  id: string;
  stage: string;
  message: string;
  filename?: string;
  actor?: string;
  createdAt: string;
}

interface StoreDatabase {
  products: AdminProduct[];
  categories: Category[];
  deliveryZones: DeliveryZone[];
  deliveryHours: DeliveryHoursConfig;
  coupons: CouponCode[];
  promotions: PromotionBanner[];
  dailyDeals: DailyDealItem[];
  flashSales: FlashSaleCampaign[];
  blogPosts: BlogPost[];
  reviews: ProductReview[];
  orders: Order[];
  sales: SaleRecord[];
  salesDocuments: SalesDocumentRecord[];
  payments: PaymentRecord[];
  inventoryMovements: InventoryMovement[];
  customers: CustomerSummary[];
  newsletterSubscribers: Array<{ email: string; createdAt: string }>;
  websitePublished: WebsiteContent;
  websiteDraft: WebsiteContent;
  websiteVersions: Array<{ id: string; savedAt: string; actor: string; content: WebsiteContent }>;
  admins: StoredAdminUser[];
  activityLogs: ActivityLog[];
  analyticsEvents: AnalyticsEvent[];
  mediaLibrary: MediaAsset[];
  mediaStorageErrors?: MediaStorageErrorLog[];
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'plugme_store.json');
const UPLOADS_DIR = path.resolve(process.cwd(), 'public', 'uploads');
const SALES_DOCS_DIR = path.resolve(DATA_DIR, 'sales_documents');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(SALES_DOCS_DIR, { recursive: true });

const SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.trim().length >= 16
    ? process.env.ADMIN_SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const revokedTokens = new Set<string>();
const resetTokens = new Map<string, ResetTokenEntry>();
const bootstrapVerifications = new Map<string, BootstrapVerificationEntry>();
const loginAttempts = new Map<string, { count: number; lockedUntil: number }>();

function upgradeLegacyTheme(content: WebsiteContent): WebsiteContent {
  if (
    content?.theme?.primaryColor?.toLowerCase() === '#0b1221' &&
    content?.theme?.secondaryColor?.toLowerCase() === '#2563eb'
  ) {
    return {
      ...content,
      theme: {
        ...content.theme,
        primaryColor: '#16A629',
        secondaryColor: '#075C2A',
        accentColor: '#D4AF37',
        backgroundColor: '#F5F7F5',
        textColor: '#1F2923',
        headerStyle: content.theme.headerStyle === 'navy' ? 'forest' : content.theme.headerStyle,
        footerStyle: content.theme.footerStyle === 'navy' ? 'forest' : content.theme.footerStyle,
      },
    };
  }
  return content;
}

function upgradeWebsiteData(content: WebsiteContent): WebsiteContent {
  let next = upgradeLegacyTheme(content);
  const campaignDefaults = ['Daily Deals', 'Best Sellers', 'Weekly Offers', 'New Arrivals', 'Flash Sales'] as const;
  next = {
    ...next,
    heroBanners: (next.heroBanners || []).map((b, idx) => ({
      ...b,
      campaignType: b.campaignType || campaignDefaults[idx % campaignDefaults.length],
    })),
  };
  return next;
}

function ensureRequiredCatalog(dbObj: StoreDatabase): StoreDatabase {
  for (const cat of INITIAL_CATEGORIES) {
    const existing = dbObj.categories.find((c) => c.slug === cat.slug);
    if (!existing) {
      dbObj.categories.push(cat);
    } else if (existing.sortOrder !== cat.sortOrder) {
      existing.sortOrder = cat.sortOrder;
    }
  }
  for (const prod of INITIAL_PRODUCTS) {
    if (!dbObj.products.some((p) => p.id === prod.id || p.sku === prod.sku)) {
      dbObj.products.push(prod);
    }
  }
  return dbObj;
}

function mergeDeliveryHoursDefaults(raw?: Partial<DeliveryHoursConfig>): DeliveryHoursConfig {
  if (!raw) return INITIAL_DELIVERY_HOURS;
  return {
    ...INITIAL_DELIVERY_HOURS,
    ...raw,
    timezone: 'Africa/Nairobi',
    weeklyHours: {
      ...INITIAL_DELIVERY_HOURS.weeklyHours,
      ...(raw.weeklyHours || {}),
    },
    publicHolidayHours: {
      ...INITIAL_DELIVERY_HOURS.publicHolidayHours,
      ...(raw.publicHolidayHours || {}),
    },
    specialDates: Array.isArray(raw.specialDates) ? raw.specialDates : INITIAL_DELIVERY_HOURS.specialDates,
    zoneOverrides: Array.isArray(raw.zoneOverrides) && raw.zoneOverrides.length > 0
      ? raw.zoneOverrides
      : INITIAL_DELIVERY_HOURS.zoneOverrides,
    serviceOptions: {
      express: { ...INITIAL_DELIVERY_HOURS.serviceOptions.express, ...(raw.serviceOptions?.express || {}) },
      standard: { ...INITIAL_DELIVERY_HOURS.serviceOptions.standard, ...(raw.serviceOptions?.standard || {}) },
      scheduled: { ...INITIAL_DELIVERY_HOURS.serviceOptions.scheduled, ...(raw.serviceOptions?.scheduled || {}) },
    },
  };
}

function isServerTransientUrl(val?: string | null): boolean {
  if (!val) return false;
  const lower = String(val).trim().toLowerCase();
  return (
    lower.startsWith('blob:') ||
    lower.startsWith('file:') ||
    lower.startsWith('data:') ||
    lower.includes('fakepath') ||
    /^[a-z]:\\/.test(lower)
  );
}

function isLocalMediaFileReachable(url?: string | null): boolean {
  if (!url) return false;
  const clean = String(url).trim();
  if (!clean || isServerTransientUrl(clean)) return false;
  if (clean.startsWith('/uploads/')) {
    const filename = clean.slice('/uploads/'.length).split('?')[0];
    const resolved = path.resolve(UPLOADS_DIR, filename);
    return resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved);
  }
  if (clean.startsWith('/src/assets/')) {
    const relPath = clean.slice('/src/assets/'.length).split('?')[0];
    const assetsRoot = path.resolve(process.cwd(), 'src', 'assets');
    const resolved = path.resolve(assetsRoot, relPath);
    return resolved.startsWith(assetsRoot + path.sep) && fs.existsSync(resolved);
  }
  return /^https?:\/\//i.test(clean);
}

function normalizeAndRecoverStoreMedia(dbObj: StoreDatabase): { changed: boolean; recoveredItems: string[] } {
  let changed = false;
  const recoveredItems: string[] = [];
  const nowIso = new Date().toISOString();

  // 1. Normalize legacy image field aliases on products, categories, banners, daily deals, blog posts
  for (const prod of dbObj.products) {
    const legacy = prod as AdminProduct & { image?: string; imageUrl?: string };
    const candidate =
      (prod.primaryImage && prod.primaryImage.trim()) ||
      (legacy.image && legacy.image.trim()) ||
      (legacy.imageUrl && legacy.imageUrl.trim()) ||
      '';
    if (candidate && prod.primaryImage !== candidate) {
      prod.primaryImage = candidate;
      changed = true;
    }
    if (!Array.isArray(prod.images) || prod.images.length === 0) {
      if (prod.primaryImage) {
        prod.images = [prod.primaryImage];
        changed = true;
      }
    } else if (prod.primaryImage && !prod.images.includes(prod.primaryImage)) {
      prod.images = [prod.primaryImage, ...prod.images];
      changed = true;
    }
  }

  for (const cat of dbObj.categories) {
    const legacy = cat as Category & { bannerImage?: string; iconUrl?: string };
    if (!cat.imageUrl && legacy.bannerImage) {
      cat.imageUrl = legacy.bannerImage;
      changed = true;
    }
    if (!cat.iconImageUrl && legacy.iconUrl) {
      cat.iconImageUrl = legacy.iconUrl;
      changed = true;
    }
  }

  for (const deal of dbObj.dailyDeals) {
    const legacy = deal as DailyDealItem & { image?: string };
    if (!deal.promoImage && legacy.image) {
      deal.promoImage = legacy.image;
      changed = true;
    }
  }

  for (const post of dbObj.blogPosts) {
    const legacy = post as BlogPost & { image?: string; imageUrl?: string };
    if (!post.featuredImage && (legacy.image || legacy.imageUrl)) {
      post.featuredImage = legacy.image || legacy.imageUrl || '';
      changed = true;
    }
  }

  const normalizeWebsite = (w: WebsiteContent) => {
    w.heroBanners = (w.heroBanners || []).map((b) => {
      const legacy = b as typeof b & { imageUrl?: string; desktopBanner?: string; mobileBanner?: string };
      const nextDesktop =
        (b.desktopImage && b.desktopImage.trim()) ||
        (legacy.imageUrl && legacy.imageUrl.trim()) ||
        (legacy.desktopBanner && legacy.desktopBanner.trim()) ||
        '';
      const nextMobile =
        (b.mobileImage && b.mobileImage.trim()) ||
        (legacy.mobileBanner && legacy.mobileBanner.trim()) ||
        nextDesktop;
      if (nextDesktop !== b.desktopImage || nextMobile !== b.mobileImage) {
        changed = true;
      }
      return {
        ...b,
        desktopImage: nextDesktop,
        mobileImage: nextMobile,
      };
    });
  };
  normalizeWebsite(dbObj.websiteDraft);
  normalizeWebsite(dbObj.websitePublished);

  // 2. Scan UPLOADS_DIR for files missing from mediaLibrary (zero-destructive registration)
  if (fs.existsSync(UPLOADS_DIR)) {
    const knownUrls = new Set<string>();
    for (const m of dbObj.mediaLibrary) {
      if (m.url) knownUrls.add(m.url);
      if (m.desktopUrl) knownUrls.add(m.desktopUrl);
      if (m.mobileUrl) knownUrls.add(m.mobileUrl);
    }
    const filesOnDisk = fs.readdirSync(UPLOADS_DIR).filter((f) => !f.startsWith('.'));
    for (const file of filesOnDisk) {
      if (!/\.(png|jpe?g|webp|svg|mp4|webm)$/i.test(file)) continue;
      if (/_mobile_[0-9]+_[a-f0-9]+\./i.test(file)) continue;
      const relUrl = `/uploads/${file}`;
      if (!knownUrls.has(relUrl)) {
        const stat = fs.statSync(path.join(UPLOADS_DIR, file));
        const ext = path.extname(file).slice(1).toLowerCase();
        const isVideo = ext === 'mp4' || ext === 'webm';
        const inferredFolder: MediaFolder = /logo/i.test(file)
          ? 'Logos'
          : /blog/i.test(file)
            ? 'Blog'
            : /prod/i.test(file)
              ? 'Products'
              : 'Banners';
        const newAsset: MediaAsset = {
          id: `med-rec-${crypto.randomUUID().slice(0, 8)}`,
          folder: inferredFolder,
          title: file.replace(/\.[^.]+$/, '').replace(/_/g, ' ').slice(0, 100),
          originalFilename: file,
          mimeType: isVideo ? `video/${ext}` : ext === 'svg' ? 'image/svg+xml' : `image/${ext === 'jpg' ? 'jpeg' : ext}`,
          mediaType: isVideo ? 'video' : 'image',
          url: relUrl,
          desktopUrl: relUrl,
          mobileUrl: relUrl,
          sizeBytes: stat.size,
          objectPosition: 'center center',
          uploadedBy: 'auto-recovery',
          createdAt: stat.mtime.toISOString(),
        };
        dbObj.mediaLibrary.push(newAsset);
        knownUrls.add(relUrl);
        recoveredItems.push(`Registered unlinked upload ${file} in Media Library`);
        changed = true;
      }
    }
  }

  // 3. Auto-recover existing uploaded brand logos that sit unlinked in mediaLibrary
  const hasValidLogo =
    Boolean(dbObj.websitePublished.desktopLogoUrl && isLocalMediaFileReachable(dbObj.websitePublished.desktopLogoUrl)) ||
    Boolean(dbObj.websiteDraft.desktopLogoUrl && isLocalMediaFileReachable(dbObj.websiteDraft.desktopLogoUrl));

  if (!hasValidLogo) {
    const candidateLogos = dbObj.mediaLibrary
      .filter(
        (m) =>
          (m.folder === 'Logos' || /logo/i.test(m.title) || /logo/i.test(m.originalFilename)) &&
          isLocalMediaFileReachable(m.desktopUrl || m.url),
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    if (candidateLogos.length > 0) {
      const latestLogo = candidateLogos[0];
      const dUrl = latestLogo.desktopUrl || latestLogo.url;
      const mUrl = isLocalMediaFileReachable(latestLogo.mobileUrl) ? latestLogo.mobileUrl : dUrl;
      dbObj.websiteDraft.desktopLogoUrl = dUrl;
      dbObj.websiteDraft.mobileLogoUrl = mUrl;
      dbObj.websiteDraft.updatedAt = nowIso;
      dbObj.websitePublished.desktopLogoUrl = dUrl;
      dbObj.websitePublished.mobileLogoUrl = mUrl;
      dbObj.websitePublished.updatedAt = nowIso;
      recoveredItems.push(`Connected uploaded logo "${latestLogo.title}" (${dUrl}) to live header & footer`);
      changed = true;
    }
  } else if (
    dbObj.websiteDraft.desktopLogoUrl &&
    isLocalMediaFileReachable(dbObj.websiteDraft.desktopLogoUrl) &&
    !dbObj.websitePublished.desktopLogoUrl
  ) {
    dbObj.websitePublished.desktopLogoUrl = dbObj.websiteDraft.desktopLogoUrl;
    dbObj.websitePublished.mobileLogoUrl = dbObj.websiteDraft.mobileLogoUrl || dbObj.websiteDraft.desktopLogoUrl;
    dbObj.websitePublished.updatedAt = nowIso;
    recoveredItems.push('Synced saved draft logo to published storefront');
    changed = true;
  }

  return { changed, recoveredItems };
}

function loadOrCreateDb(): StoreDatabase {
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoreDatabase>;
      const loaded = ensureRequiredCatalog({
        products: parsed.products ?? INITIAL_PRODUCTS,
        categories: parsed.categories ?? INITIAL_CATEGORIES,
        deliveryZones: parsed.deliveryZones ?? INITIAL_DELIVERY_ZONES,
        deliveryHours: mergeDeliveryHoursDefaults(parsed.deliveryHours),
        coupons: parsed.coupons ?? INITIAL_COUPONS,
        promotions: parsed.promotions ?? INITIAL_PROMOTIONS,
        dailyDeals: Array.isArray(parsed.dailyDeals) ? parsed.dailyDeals : INITIAL_DAILY_DEALS,
        flashSales: Array.isArray(parsed.flashSales) ? parsed.flashSales : INITIAL_FLASH_SALES,
        blogPosts: parsed.blogPosts ?? INITIAL_BLOG_POSTS,
        reviews: parsed.reviews ?? [],
        orders: parsed.orders ?? [],
        sales: parsed.sales ?? [],
        salesDocuments: parsed.salesDocuments ?? [],
        payments: parsed.payments ?? [],
        inventoryMovements: parsed.inventoryMovements ?? [],
        customers: parsed.customers ?? [],
        newsletterSubscribers: parsed.newsletterSubscribers ?? [],
        websitePublished: upgradeWebsiteData(parsed.websitePublished ?? INITIAL_WEBSITE_CONTENT),
        websiteDraft: upgradeWebsiteData(parsed.websiteDraft ?? INITIAL_WEBSITE_CONTENT),
        websiteVersions: parsed.websiteVersions ?? [],
        admins: parsed.admins ?? [],
        activityLogs: parsed.activityLogs ?? [],
        analyticsEvents: parsed.analyticsEvents ?? [],
        mediaLibrary: parsed.mediaLibrary ?? [],
        mediaStorageErrors: parsed.mediaStorageErrors ?? [],
      });
      const recovery = normalizeAndRecoverStoreMedia(loaded);
      if (recovery.changed) {
        saveDb(loaded);
      }
      return loaded;
    } catch {
      // Fall through to re-init only if JSON corrupted
    }
  }
  const initial: StoreDatabase = {
    products: INITIAL_PRODUCTS,
    categories: INITIAL_CATEGORIES,
    deliveryZones: INITIAL_DELIVERY_ZONES,
    deliveryHours: INITIAL_DELIVERY_HOURS,
    coupons: INITIAL_COUPONS,
    promotions: INITIAL_PROMOTIONS,
    dailyDeals: INITIAL_DAILY_DEALS,
    flashSales: INITIAL_FLASH_SALES,
    blogPosts: INITIAL_BLOG_POSTS,
    reviews: [],
    orders: [],
    sales: [],
    salesDocuments: [],
    payments: [],
    inventoryMovements: [],
    customers: [],
    newsletterSubscribers: [],
    websitePublished: INITIAL_WEBSITE_CONTENT,
    websiteDraft: INITIAL_WEBSITE_CONTENT,
    websiteVersions: [],
    admins: [],
    activityLogs: [],
    analyticsEvents: [],
    mediaLibrary: [],
    mediaStorageErrors: [],
  };
  saveDb(initial);
  return initial;
}

function saveDb(database: StoreDatabase): void {
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(database, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
}

const db: StoreDatabase = loadOrCreateDb();

function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

function verifyPassword(password: string, storedHash: string, storedSalt: string): boolean {
  const derived = crypto.scryptSync(password, storedSalt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signToken(payload: { adminId: string; role: AdminRole; exp: number; jti: string }): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): { adminId: string; role: AdminRole; exp: number; jti: string } | null {
  if (!token || revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as {
      adminId: string;
      role: AdminRole;
      exp: number;
      jti: string;
    };
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function generateBase32Secret(byteLength = 20): string {
  const bytes = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function computeTotpCode(secretBase32: string, stepCounter: number): string {
  const key = decodeBase32(secretBase32);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(stepCounter));
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

function verifyTotpCode(secretBase32: string, rawCode: string): boolean {
  const clean = rawCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const currentStep = Math.floor(Date.now() / 30000);
  const cleanBuf = Buffer.from(clean);
  for (const offset of [-1, 0, 1]) {
    const candidate = computeTotpCode(secretBase32, currentStep + offset);
    if (crypto.timingSafeEqual(Buffer.from(candidate), cleanBuf)) {
      return true;
    }
  }
  return false;
}

function isStrongPassword(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters long.';
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include uppercase, lowercase, and at least one number.';
  }
  return null;
}

function signChallengeToken(payload: { adminId: string; purpose: '2fa'; exp: number }): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(`chg:${encoded}`).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyChallengeToken(token: string): { adminId: string; purpose: '2fa'; exp: number } | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(`chg:${encoded}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as {
      adminId: string;
      purpose: '2fa';
      exp: number;
    };
    if (parsed.purpose !== '2fa' || !parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function stripBuyingCost(product: AdminProduct): Product {
  const { buyingPrice: _bp, supplierName: _sn, ...publicProduct } = product;
  return publicProduct;
}

function toPublicAdmin(admin: StoredAdminUser): AdminAccountPublic {
  return {
    id: admin.id,
    displayName: admin.displayName || (admin.role === 'SUPER_ADMIN' ? 'Plug Me Accessories Owner' : admin.username),
    username: admin.username,
    email: admin.email,
    role: admin.role,
    permissions: admin.permissions,
    active: admin.active,
    isOwner: Boolean(admin.isOwner || (admin.role === 'SUPER_ADMIN' && db.admins[0]?.id === admin.id)),
    twoFactorEnabled: Boolean(admin.twoFactorEnabled),
    createdAt: admin.createdAt,
    lastLoginAt: admin.lastLoginAt,
  };
}

function logActivity(actorUsername: string, actorRole: AdminRole, action: string, details: string): void {
  const entry: ActivityLog = {
    id: `act-${crypto.randomUUID()}`,
    actorUsername,
    actorRole,
    action,
    details,
    createdAt: new Date().toISOString(),
  };
  db.activityLogs.unshift(entry);
  if (db.activityLogs.length > 500) {
    db.activityLogs = db.activityLogs.slice(0, 500);
  }
}

function hasPermission(admin: StoredAdminUser, required?: string): boolean {
  if (!required) return true;
  if (admin.role === 'SUPER_ADMIN' || admin.permissions.includes('*')) return true;
  return admin.permissions.includes(required);
}

interface AuthedRequest extends Request {
  adminUser?: StoredAdminUser;
  authToken?: string;
}

function requireAdmin(permission?: string | string[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Invalid or expired admin session' });
      return;
    }
    const admin = db.admins.find((a) => a.id === payload.adminId && a.active);
    if (!admin) {
      res.status(401).json({ error: 'Administrator account inactive or not found' });
      return;
    }
    const allowed = Array.isArray(permission)
      ? permission.some((p) => hasPermission(admin, p))
      : hasPermission(admin, permission);
    if (!allowed) {
      res.status(403).json({ error: `Permission denied: requires ${Array.isArray(permission) ? permission.join(' or ') : permission}` });
      return;
    }
    req.adminUser = admin;
    req.authToken = token;
    next();
  };
}

function normalizeKenyanPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('254') && digits.length === 12) return digits;
  if (digits.startsWith('0') && digits.length === 10) return `254${digits.slice(1)}`;
  if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length === 9) return `254${digits}`;
  return digits;
}

function isDarajaConfigured(): boolean {
  return Boolean(
    process.env.MPESA_CONSUMER_KEY?.trim() &&
      process.env.MPESA_CONSUMER_SECRET?.trim() &&
      process.env.MPESA_SHORTCODE?.trim() &&
      process.env.MPESA_PASSKEY?.trim(),
  );
}

function getDarajaBaseUrl(): string {
  return process.env.MPESA_ENV === 'production'
    ? 'https://api.safaricom.co.ke'
    : 'https://sandbox.safaricom.co.ke';
}

async function getDarajaAccessToken(): Promise<string> {
  const key = process.env.MPESA_CONSUMER_KEY!.trim();
  const secret = process.env.MPESA_CONSUMER_SECRET!.trim();
  const auth = Buffer.from(`${key}:${secret}`).toString('base64');
  const res = await fetch(`${getDarajaBaseUrl()}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${auth}` },
  });
  if (!res.ok) {
    throw new Error(`Daraja OAuth failed with HTTP ${res.status}`);
  }
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error('Daraja OAuth did not return an access_token');
  return json.access_token;
}

function deductInventoryForOrder(order: Order, actor: string): void {
  for (const item of order.items) {
    const product = db.products.find((p) => p.id === item.productId || p.sku === item.sku);
    if (!product) continue;
    const prev = product.stockQuantity;
    const next = Math.max(0, prev - item.quantity);
    product.stockQuantity = next;
    product.stockSold += item.quantity;
    product.updatedAt = new Date().toISOString();
    db.inventoryMovements.unshift({
      id: `inv-${crypto.randomUUID()}`,
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      type: 'sale_deduction',
      quantityChange: -item.quantity,
      previousStock: prev,
      newStock: next,
      reason: `Confirmed sale for Order ${order.orderNumber}`,
      actor,
      createdAt: new Date().toISOString(),
    });
  }
}

function syncOrderToSalesRegister(order: Order): void {
  const paymentMode: SaleRecord['paymentMode'] = order.paymentMethod.startsWith('M-Pesa')
    ? 'M-Pesa'
    : order.paymentMethod === 'Card'
      ? 'Card'
      : 'Cash';

  const deliveryCostPaid: SaleRecord['deliveryCostPaid'] =
    order.deliveryPaymentStatus === 'Paid'
      ? 'Yes'
      : order.deliveryPaymentStatus === 'Partially Paid'
        ? 'Partial'
        : 'No';

  const deliveryDone: SaleRecord['deliveryDone'] =
    order.deliveryCompletionStatus === 'Delivered'
      ? 'Yes'
      : order.deliveryCompletionStatus === 'Out for Delivery' ||
          order.deliveryCompletionStatus === 'Dispatched'
        ? 'In Transit'
        : 'No';

  order.items.forEach((item, index) => {
    const uniqueKey = `${order.orderNumber}::${item.sku}::${index}`;
    const existingSale = db.sales.find(
      (s) => s.id === uniqueKey || (s.orderNumber === order.orderNumber && s.sku === item.sku),
    );
    const catalogProd = db.products.find((p) => p.id === item.productId || p.sku === item.sku);
    const buyingPrice = item.buyingPrice ?? catalogProd?.buyingPrice ?? 0;
    const totalBuyingCost = buyingPrice * item.quantity;
    const totalSales = item.sellingPrice * item.quantity;
    const grossProfit = totalSales - totalBuyingCost;
    const now = new Date().toISOString();

    if (existingSale) {
      existingSale.mpesaCode = order.mpesaCode || existingSale.mpesaCode;
      existingSale.deliveryCostPaid = deliveryCostPaid;
      existingSale.deliveryDone = deliveryDone;
      existingSale.orderStatus = order.orderStatus;
      existingSale.updatedAt = now;
    } else {
      db.sales.unshift({
        id: uniqueKey,
        transactionId: order.mpesaCode || order.orderNumber,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        contactNumber: order.customerPhone,
        productId: item.productId,
        productName: item.name,
        productCategory:
          db.categories.find((c) => c.slug === catalogProd?.categorySlug)?.name ||
          catalogProd?.categorySlug ||
          'Electronics',
        sku: item.sku,
        buyingPrice,
        sellingPrice: item.sellingPrice,
        quantity: item.quantity,
        totalBuyingCost,
        totalSales,
        grossProfit,
        paymentMode,
        mpesaCode: order.mpesaCode,
        deliveryCost: index === 0 ? order.deliveryCost : 0,
        deliveryCostPaid,
        deliveryDone,
        orderStatus: order.orderStatus,
        source: 'online',
        createdAt: order.createdAt,
        updatedAt: now,
      });
    }
  });
}

function upsertCustomerFromOrder(order: Order): void {
  const normalized = normalizeKenyanPhone(order.customerPhone);
  const existing = db.customers.find(
    (c) => normalizeKenyanPhone(c.phone) === normalized || (order.customerEmail && c.email === order.customerEmail),
  );
  const now = new Date().toISOString();
  const isPaid = order.paymentStatus === 'Confirmed';
  if (existing) {
    existing.name = order.customerName;
    existing.county = order.county;
    existing.town = order.town;
    existing.totalOrders += 1;
    if (isPaid) {
      existing.totalPurchases += order.totalAmount;
    } else {
      existing.outstandingBalance += order.totalAmount;
    }
    existing.lastOrderAt = now;
  } else {
    db.customers.unshift({
      id: `cust-${crypto.randomUUID()}`,
      name: order.customerName,
      phone: order.customerPhone,
      email: order.customerEmail,
      county: order.county,
      town: order.town,
      totalPurchases: isPaid ? order.totalAmount : 0,
      totalOrders: 1,
      outstandingBalance: isPaid ? 0 : order.totalAmount,
      registeredAt: now,
      lastOrderAt: now,
    });
  }
}

async function createServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '30mb' }));

  const storeStreamClients = new Set<Response>();

  function emitStoreUpdate(scope: string) {
    const payload = `event: store_updated\ndata: ${JSON.stringify({ scope, ts: Date.now() })}\n\n`;
    for (const client of Array.from(storeStreamClients)) {
      try {
        client.write(payload);
      } catch {
        storeStreamClients.delete(client);
      }
    }
  }

  function isTransientMediaUrl(val: string): boolean {
    const lower = val.trim().toLowerCase();
    return (
      lower.startsWith('blob:') ||
      lower.startsWith('file:') ||
      lower.startsWith('data:') ||
      lower.includes('fakepath') ||
      /^[a-z]:\\/.test(lower)
    );
  }

  function findTransientMediaUrl(obj: unknown): string | null {
    if (typeof obj === 'string') {
      return isTransientMediaUrl(obj) ? obj.slice(0, 64) : null;
    }
    if (Array.isArray(obj)) {
      for (const item of obj) {
        const hit = findTransientMediaUrl(item);
        if (hit) return hit;
      }
      return null;
    }
    if (obj && typeof obj === 'object') {
      for (const val of Object.values(obj as Record<string, unknown>)) {
        const hit = findTransientMediaUrl(val);
        if (hit) return hit;
      }
    }
    return null;
  }

  app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
      maxAge: '1d',
      setHeaders: (res) => {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      },
    }),
  );
  // Prevent missing /uploads/* paths from falling through to the SPA index.html
  app.use('/uploads', (_req, res) => {
    res.status(404).json({ error: 'Media asset not found' });
  });

  app.get('/api/store/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);
    storeStreamClients.add(res);
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        storeStreamClients.delete(res);
      }
    }, 25000);
    req.on('close', () => {
      clearInterval(heartbeat);
      storeStreamClients.delete(res);
    });
  });

  // --- SEO Sitemap & Robots.txt ---
  app.get('/robots.txt', (req, res) => {
    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    res.type('text/plain').send(
      `User-agent: *\nAllow: /\nDisallow: /admin-login\nDisallow: /admin\nSitemap: ${baseUrl}/sitemap.xml\n`,
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    const staticPaths = [
      '/',
      '/shop',
      '/new-arrivals',
      '/best-sellers',
      '/special-offers',
      '/track-order',
      '/blog',
      '/about',
      '/contact',
      '/faqs',
      '/delivery-returns',
      '/privacy-policy',
      '/terms',
      ...db.categories.map((c) => `/category/${c.slug}`),
      ...db.products.map((p) => `/product/${p.slug}`),
      ...db.blogPosts.filter((b) => b.published).map((b) => `/blog/${b.slug}`),
    ];
    const urls = staticPaths
      .map(
        (p) =>
          `  <url>\n    <loc>${baseUrl}${p}</loc>\n    <changefreq>daily</changefreq>\n  </url>`,
      )
      .join('\n');
    res.type('application/xml').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`,
    );
  });

  function pruneExpiredPromotions(nowMs: number): boolean {
    let changed = false;
    for (const deal of db.dailyDeals) {
      const endMs = deal.endDate ? new Date(deal.endDate).getTime() : NaN;
      if (deal.active && !Number.isNaN(endMs) && nowMs >= endMs) {
        deal.active = false;
        deal.updatedAt = new Date(nowMs).toISOString();
        changed = true;
      }
    }
    for (const camp of db.flashSales) {
      const endMs = camp.endDate ? new Date(camp.endDate).getTime() : NaN;
      if (camp.active && !Number.isNaN(endMs) && nowMs >= endMs) {
        camp.active = false;
        camp.updatedAt = new Date(nowMs).toISOString();
        changed = true;
      }
    }
    return changed;
  }

  // --- Public Storefront Bootstrap ---
  app.get('/api/store/bootstrap', (_req, res) => {
    const now = Date.now();
    if (pruneExpiredPromotions(now)) {
      saveDb(db);
    }
    const activePromotions = db.promotions.filter((promo) => {
      const start = new Date(promo.startDate).getTime();
      const end = new Date(promo.endDate).getTime();
      return (!Number.isNaN(start) ? now >= start : true) && (!Number.isNaN(end) ? now <= end : true);
    });
    const activeHeroBanners = (db.websitePublished.heroBanners || [])
      .filter((b) => {
        if (!b.active) return false;
        const start = b.startDate ? new Date(b.startDate).getTime() : NaN;
        const end = b.endDate ? new Date(b.endDate).getTime() : NaN;
        if (!Number.isNaN(start) && now < start) return false;
        if (!Number.isNaN(end) && now > end) return false;
        return true;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const visibleDailyDeals = [...db.dailyDeals]
      .filter((d) => {
        if (!d.active) return false;
        const end = d.endDate ? new Date(d.endDate).getTime() : NaN;
        return Number.isNaN(end) || now < end;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const visibleFlashSales = db.flashSales.filter((c) => {
      if (!c.active) return false;
      const end = c.endDate ? new Date(c.endDate).getTime() : NaN;
      return Number.isNaN(end) || now < end;
    });

    res.json({
      serverNow: new Date(now).toISOString(),
      websiteSettings: {
        ...db.websitePublished,
        heroBanners: activeHeroBanners,
      },
      categories: [...db.categories].sort((a, b) => a.sortOrder - b.sortOrder),
      products: db.products.map(stripBuyingCost),
      promotions: activePromotions,
      dailyDeals: visibleDailyDeals,
      flashSales: visibleFlashSales,
      blogPosts: db.blogPosts.filter((b) => b.published),
      deliveryZones: db.deliveryZones,
      deliveryHours: db.deliveryHours,
      slotOccupancy: buildSlotOccupancyMap(db.orders),
      reviews: db.reviews,
      mpesaConfigured: isDarajaConfigured(),
    });
  });

  // --- Public Live Delivery Availability ---
  app.get('/api/store/delivery-availability', (req, res) => {
    const zoneId = typeof req.query.zoneId === 'string' ? req.query.zoneId : undefined;
    const speedRaw = typeof req.query.speed === 'string' ? req.query.speed : 'standard';
    const speed: DeliverySpeedType =
      speedRaw === 'express' || speedRaw === 'scheduled' ? speedRaw : 'standard';
    const occupancyMap = buildSlotOccupancyMap(db.orders);
    const liveStatus = getLiveDeliveryStatus(db.deliveryHours, zoneId);
    const dates = getBookableDatesSummary(db.deliveryHours, {
      zoneId,
      speed,
      occupancyMap,
    });
    res.json({
      deliveryHours: db.deliveryHours,
      slotOccupancy: occupancyMap,
      liveStatus,
      dates,
    });
  });

  // --- Coupon validation ---
  app.post('/api/store/validate-coupon', (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const subtotal = Number(req.body?.subtotal || 0);
    const coupon = db.coupons.find((c) => c.code === code && c.active);
    if (!coupon) {
      res.status(404).json({ error: 'Invalid or inactive coupon code' });
      return;
    }
    if (new Date(coupon.expiresAt).getTime() < Date.now()) {
      res.status(400).json({ error: 'This coupon has expired' });
      return;
    }
    if (subtotal < coupon.minSpend) {
      res.status(400).json({ error: `Minimum spend of KES ${coupon.minSpend.toLocaleString()} required` });
      return;
    }
    const discountAmount = Math.round((subtotal * coupon.discountPercent) / 100);
    res.json({ code: coupon.code, discountPercent: coupon.discountPercent, discountAmount });
  });

  // --- Newsletter ---
  app.post('/api/newsletter/subscribe', (req, res) => {
    const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email address' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    if (!db.newsletterSubscribers.some((s) => s.email === email)) {
      db.newsletterSubscribers.push({ email, createdAt: new Date().toISOString() });
      saveDb(db);
    }
    res.json({ ok: true });
  });

  // --- Product Reviews ---
  app.post('/api/orders/review', (req, res) => {
    const schema = z.object({
      productId: z.string().min(1).max(128),
      authorName: z.string().min(2).max(80),
      rating: z.number().min(1).max(5),
      comment: z.string().min(3).max(1000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid review payload' });
      return;
    }
    const prod = db.products.find((p) => p.id === parsed.data.productId);
    if (!prod) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const review: ProductReview = {
      id: `rev-${crypto.randomUUID()}`,
      productId: prod.id,
      authorName: parsed.data.authorName.trim(),
      rating: parsed.data.rating,
      comment: parsed.data.comment.trim(),
      verifiedPurchase: false,
      createdAt: new Date().toISOString(),
    };
    db.reviews.unshift(review);
    const prodReviews = db.reviews.filter((r) => r.productId === prod.id);
    prod.reviewCount = prodReviews.length;
    prod.rating = Number(
      (prodReviews.reduce((acc, r) => acc + r.rating, 0) / prodReviews.length).toFixed(1),
    );
    saveDb(db);
    res.status(201).json({ review, rating: prod.rating, reviewCount: prod.reviewCount });
  });

  // --- Customer Checkout & Order Creation ---
  app.post('/api/orders', (req, res) => {
    const orderSchema = z.object({
      customerUid: z.string().max(128).optional().default('guest'),
      customerName: z.string().min(2).max(120),
      customerPhone: z.string().min(7).max(24),
      customerEmail: z.string().email().optional().or(z.literal('')).default(''),
      county: z.string().min(2).max(80),
      town: z.string().min(2).max(120),
      deliveryAddress: z.string().min(3).max(250),
      deliveryInstructions: z.string().max(300).optional().default(''),
      deliveryZoneId: z.string().min(1).max(80),
      deliverySpeed: z.enum(['express', 'standard', 'scheduled']).optional().default('standard'),
      scheduledDeliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      scheduledDeliverySlot: z.string().min(3).max(40),
      paymentMethod: z.enum(['M-Pesa STK Push', 'M-Pesa Paybill', 'M-Pesa Till', 'Card', 'Cash on Delivery']),
      couponCode: z.string().max(40).optional().default(''),
      items: z
        .array(
          z.object({
            productId: z.string().min(1),
            quantity: z.number().int().min(1).max(100),
            selectedVariations: z.record(z.string(), z.string()).optional().default({}),
          }),
        )
        .min(1),
    });

    const parsed = orderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please complete all required checkout fields and select a valid delivery date and time slot.',
      });
      return;
    }

    const input = parsed.data;
    const zone = db.deliveryZones.find((zItem) => zItem.id === input.deliveryZoneId) || db.deliveryZones[0];

    // Server-side validation of Delivery Hours, Nairobi EAT date/time, cut-off, and slot capacity
    if (db.deliveryHours.paused) {
      res.status(400).json({
        error: db.deliveryHours.pauseNotice || 'Deliveries are currently paused by store administration.',
      });
      return;
    }
    const speedConfig = db.deliveryHours.serviceOptions[input.deliverySpeed];
    if (!speedConfig || !speedConfig.enabled) {
      res.status(400).json({ error: `The selected delivery option (${input.deliverySpeed}) is currently disabled.` });
      return;
    }

    const occupancyMap = buildSlotOccupancyMap(db.orders);
    const daySlots = generateAvailableSlotsForDate(db.deliveryHours, input.scheduledDeliveryDate, {
      zoneId: zone.id,
      speed: input.deliverySpeed,
      occupancyMap,
    });
    if (!daySlots.dayBookable) {
      res.status(400).json({
        error: daySlots.unavailableReason || 'Selected delivery date is unavailable under the current schedule.',
      });
      return;
    }
    const matchedSlot = daySlots.slots.find((s) => s.label === input.scheduledDeliverySlot);
    if (!matchedSlot) {
      res.status(400).json({ error: 'Selected delivery time slot does not match configured delivery hours.' });
      return;
    }
    if (!matchedSlot.available) {
      const statusCode = matchedSlot.remaining <= 0 ? 409 : 400;
      res.status(statusCode).json({
        error:
          matchedSlot.remaining <= 0
            ? `The ${matchedSlot.label} slot on ${input.scheduledDeliveryDate} is now full. Please select another available slot.`
            : matchedSlot.unavailableReason || 'This delivery slot is no longer available.',
      });
      return;
    }

    const nowMs = Date.now();
    pruneExpiredPromotions(nowMs);

    let subtotal = 0;
    const resolvedItems: Order['items'] = [];
    const flashSaleReservations: Array<{ campaignId: string; productId: string; quantity: number }> = [];

    for (const line of input.items) {
      const product = db.products.find((p) => p.id === line.productId);
      if (!product) {
        res.status(404).json({ error: `Product ${line.productId} no longer exists.` });
        return;
      }
      if (product.stockQuantity < line.quantity) {
        res.status(409).json({
          error: `Insufficient stock for ${product.name}. Only ${product.stockQuantity} left.`,
        });
        return;
      }

      const pricing = resolveProductPricing(product, db.dailyDeals, db.flashSales, nowMs);
      if (pricing.promoSource === 'flash_sale' && pricing.flashSaleCampaignId) {
        const activeCampaigns = getActiveFlashSales(db.flashSales, nowMs);
        const campaign = activeCampaigns.find((c) => c.id === pricing.flashSaleCampaignId);
        const entry = campaign?.items.find((i) => i.productId === product.id);
        if (campaign && entry) {
          const remaining = getFlashEntryRemainingStock(entry, product);
          if (remaining < line.quantity) {
            res.status(409).json({
              error: `Only ${remaining} unit(s) of ${product.name} remain in the "${campaign.title}" Flash Sale.`,
            });
            return;
          }
          flashSaleReservations.push({
            campaignId: campaign.id,
            productId: product.id,
            quantity: line.quantity,
          });
        }
      }

      subtotal += pricing.effectivePrice * line.quantity;
      resolvedItems.push({
        productId: product.id,
        sku: product.sku,
        name: product.name,
        quantity: line.quantity,
        sellingPrice: pricing.effectivePrice,
        buyingPrice: product.buyingPrice,
        selectedVariations: line.selectedVariations,
        flashSaleCampaignId: pricing.flashSaleCampaignId,
        dailyDealId: pricing.dailyDealId,
      });
    }

    // Reserve Flash Sale allocated stock atomically after all lines validate
    for (const reservation of flashSaleReservations) {
      const camp = db.flashSales.find((c) => c.id === reservation.campaignId);
      const entry = camp?.items.find((i) => i.productId === reservation.productId);
      if (entry) {
        entry.soldQty = (entry.soldQty || 0) + reservation.quantity;
      }
    }

    let discount = 0;
    let appliedCoupon = '';
    if (input.couponCode) {
      const coupon = db.coupons.find(
        (c) => c.code === input.couponCode.trim().toUpperCase() && c.active && new Date(c.expiresAt).getTime() >= Date.now(),
      );
      if (coupon && subtotal >= coupon.minSpend) {
        discount = Math.round((subtotal * coupon.discountPercent) / 100);
        appliedCoupon = coupon.code;
      }
    }

    const afterDiscount = Math.max(0, subtotal - discount);
    const baseDeliveryCost = afterDiscount >= zone.freeThreshold ? 0 : zone.fee;
    const slotExtraFee = Math.max(0, speedConfig.extraFee || 0);
    const deliveryCost = baseDeliveryCost + slotExtraFee;
    const totalAmount = afterDiscount + deliveryCost;

    const now = new Date().toISOString();
    const nairobiTodayStamp = getNairobiNow().ymd.replace(/-/g, '');
    const orderNumber = `PM-${nairobiTodayStamp}-${crypto.randomInt(1000, 9999)}`;

    const initialPaymentStatus: PaymentStatus =
      input.paymentMethod === 'Cash on Delivery' ? 'Awaiting Payment' : 'Pending Verification';
    const initialOrderStatus: OrderStatus =
      input.paymentMethod === 'Cash on Delivery' ? 'Order Received' : 'Payment Pending';

    const niceDate = formatYmdNice(input.scheduledDeliveryDate, getNairobiNow().ymd);
    const estimatedDeliveryText = `${niceDate} (${input.scheduledDeliveryDate}), ${matchedSlot.label} EAT · ${speedConfig.label}`;

    const order: Order = {
      id: `ord-${crypto.randomUUID()}`,
      orderNumber,
      customerUid: input.customerUid || 'guest',
      customerName: input.customerName.trim(),
      customerPhone: input.customerPhone.trim(),
      customerEmail: input.customerEmail.trim(),
      county: input.county.trim(),
      town: input.town.trim(),
      deliveryAddress: input.deliveryAddress.trim(),
      deliveryInstructions: input.deliveryInstructions.trim(),
      deliveryZoneId: zone.id,
      lat: zone.lat + (crypto.randomInt(-30, 30) / 10000),
      lng: zone.lng + (crypto.randomInt(-30, 30) / 10000),
      items: resolvedItems,
      subtotal,
      deliveryCost,
      discount,
      couponCode: appliedCoupon,
      totalAmount,
      paymentMethod: input.paymentMethod,
      paymentStatus: initialPaymentStatus,
      mpesaCode: '',
      checkoutRequestId: '',
      orderStatus: initialOrderStatus,
      deliveryPaymentStatus: deliveryCost === 0 ? 'Paid' : 'Unpaid',
      deliveryCompletionStatus: 'Not Dispatched',
      assignedRider: '',
      deliveryNotes: input.deliveryInstructions.trim(),
      estimatedDelivery: estimatedDeliveryText,
      deliverySpeed: input.deliverySpeed,
      scheduledDeliveryDate: input.scheduledDeliveryDate,
      scheduledDeliverySlot: matchedSlot.label,
      deliveryScheduleStatus: 'Scheduled',
      deliverySlotFee: slotExtraFee,
      trackingHistory: [
        {
          status: initialOrderStatus,
          note: `Order ${orderNumber} created via ${input.paymentMethod}. Delivery slot reserved: ${input.scheduledDeliveryDate} ${matchedSlot.label} EAT.`,
          timestamp: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    db.orders.unshift(order);

    const payment: PaymentRecord = {
      id: `pay-${crypto.randomUUID()}`,
      orderNumber,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      amount: order.totalAmount,
      method: order.paymentMethod,
      mpesaCode: '',
      checkoutRequestId: '',
      status: initialPaymentStatus,
      resultDesc:
        input.paymentMethod === 'Cash on Delivery'
          ? 'Cash on Delivery selected'
          : 'Awaiting Daraja / gateway verification',
      createdAt: now,
      updatedAt: now,
    };
    db.payments.unshift(payment);

    syncOrderToSalesRegister(order);
    upsertCustomerFromOrder(order);
    saveDb(db);

    res.status(201).json({ order });
  });

  // --- Public Order Tracking ---
  app.get('/api/orders/track', (req, res) => {
    const orderNumber = String(req.query.orderNumber || '').trim().toUpperCase();
    const phone = normalizeKenyanPhone(String(req.query.phone || '').trim());
    if (!orderNumber || !phone) {
      res.status(400).json({ error: 'Order number and customer phone number are required.' });
      return;
    }
    const order = db.orders.find(
      (o) => o.orderNumber.toUpperCase() === orderNumber && normalizeKenyanPhone(o.customerPhone) === phone,
    );
    if (!order) {
      res.status(404).json({ error: 'No matching order found for that order number and phone number.' });
      return;
    }
    res.json({
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      county: order.county,
      town: order.town,
      items: order.items.map(({ buyingPrice: _bp, ...rest }) => rest),
      subtotal: order.subtotal,
      deliveryCost: order.deliveryCost,
      discount: order.discount,
      totalAmount: order.totalAmount,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      mpesaCode: order.mpesaCode,
      orderStatus: order.orderStatus,
      deliveryCompletionStatus: order.deliveryCompletionStatus,
      estimatedDelivery: order.estimatedDelivery,
      deliverySpeed: order.deliverySpeed,
      scheduledDeliveryDate: order.scheduledDeliveryDate,
      scheduledDeliverySlot: order.scheduledDeliverySlot,
      deliveryScheduleStatus: order.deliveryScheduleStatus,
      trackingHistory: order.trackingHistory,
      createdAt: order.createdAt,
    });
  });

  // --- Safaricom Daraja M-Pesa Endpoints ---
  app.get('/api/mpesa/config-status', (_req, res) => {
    res.json({ configured: isDarajaConfigured(), env: process.env.MPESA_ENV || 'sandbox' });
  });

  app.post('/api/mpesa/stkpush', async (req, res) => {
    const schema = z.object({
      orderNumber: z.string().min(4).max(40),
      phoneNumber: z.string().min(9).max(20),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid order number and Safaricom phone number required.' });
      return;
    }
    const order = db.orders.find((o) => o.orderNumber === parsed.data.orderNumber);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const msisdn = normalizeKenyanPhone(parsed.data.phoneNumber);
    if (!msisdn.startsWith('254') || msisdn.length !== 12) {
      res.status(400).json({ error: 'Enter a valid Kenyan phone number (e.g. 0712345678 or 254712345678).' });
      return;
    }

    if (!isDarajaConfigured()) {
      res.status(503).json({
        configured: false,
        status: 'Payment Pending',
        message:
          'Safaricom Daraja API credentials are not configured on the server yet. Your order is saved as Payment Pending and will not be marked confirmed until Daraja verifies the payment.',
      });
      return;
    }

    try {
      const token = await getDarajaAccessToken();
      const shortcode = process.env.MPESA_SHORTCODE!.trim();
      const passkey = process.env.MPESA_PASSKEY!.trim();
      const timestamp = new Date()
        .toISOString()
        .replace(/[-:T.Z]/g, '')
        .slice(0, 14);
      const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');
      const callbackUrl =
        process.env.MPESA_CALLBACK_URL?.trim() ||
        `${(process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '')}/api/mpesa/callback`;

      const stkRes = await fetch(`${getDarajaBaseUrl()}/mpesa/stkpush/v1/processrequest`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          BusinessShortCode: shortcode,
          Password: password,
          Timestamp: timestamp,
          TransactionType: 'CustomerPayBillOnline',
          Amount: Math.max(1, Math.round(order.totalAmount)),
          PartyA: msisdn,
          PartyB: shortcode,
          PhoneNumber: msisdn,
          CallBackURL: callbackUrl,
          AccountReference: order.orderNumber,
          TransactionDesc: `Plug Me Order ${order.orderNumber}`,
        }),
      });

      const stkJson = (await stkRes.json()) as {
        CheckoutRequestID?: string;
        MerchantRequestID?: string;
        ResponseCode?: string;
        CustomerMessage?: string;
        errorMessage?: string;
      };

      if (!stkRes.ok || stkJson.ResponseCode !== '0' || !stkJson.CheckoutRequestID) {
        res.status(502).json({
          error: stkJson.errorMessage || 'Safaricom Daraja STK Push was declined. Check credentials and phone number.',
        });
        return;
      }

      order.checkoutRequestId = stkJson.CheckoutRequestID;
      order.paymentStatus = 'Pending Verification';
      order.updatedAt = new Date().toISOString();
      const payment = db.payments.find((p) => p.orderNumber === order.orderNumber);
      if (payment) {
        payment.checkoutRequestId = stkJson.CheckoutRequestID;
        payment.status = 'Pending Verification';
        payment.resultDesc = stkJson.CustomerMessage || 'STK Push sent to customer phone';
        payment.updatedAt = order.updatedAt;
      }
      saveDb(db);

      res.json({
        configured: true,
        checkoutRequestId: stkJson.CheckoutRequestID,
        customerMessage: stkJson.CustomerMessage || 'Check your phone and enter your M-Pesa PIN.',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach Safaricom Daraja API',
      });
    }
  });

  app.post('/api/mpesa/callback', (req, res) => {
    const callback = req.body?.Body?.stkCallback as
      | {
          CheckoutRequestID?: string;
          ResultCode?: number;
          ResultDesc?: string;
          CallbackMetadata?: { Item?: Array<{ Name: string; Value?: string | number }> };
        }
      | undefined;

    if (!callback?.CheckoutRequestID) {
      res.status(400).json({ ResultCode: 1, ResultDesc: 'Invalid callback payload' });
      return;
    }

    const order = db.orders.find((o) => o.checkoutRequestId === callback.CheckoutRequestID);
    const payment = db.payments.find((p) => p.checkoutRequestId === callback.CheckoutRequestID);
    const now = new Date().toISOString();

    if (order) {
      if (callback.ResultCode === 0) {
        const items = callback.CallbackMetadata?.Item || [];
        const receipt = String(items.find((i) => i.Name === 'MpesaReceiptNumber')?.Value || '');
        const wasAlreadyConfirmed = order.paymentStatus === 'Confirmed';

        order.paymentStatus = 'Confirmed';
        order.orderStatus = 'Payment Confirmed';
        order.mpesaCode = receipt;
        order.deliveryPaymentStatus = 'Paid';
        order.updatedAt = now;
        order.trackingHistory.push({
          status: 'Payment Confirmed',
          note: `M-Pesa verified via Safaricom Daraja (${receipt || callback.CheckoutRequestID}).`,
          timestamp: now,
        });

        if (!wasAlreadyConfirmed) {
          deductInventoryForOrder(order, 'daraja_callback');
        }
        syncOrderToSalesRegister(order);

        if (payment) {
          payment.status = 'Confirmed';
          payment.mpesaCode = receipt;
          payment.resultDesc = callback.ResultDesc || 'Confirmed';
          payment.updatedAt = now;
        }
      } else {
        order.paymentStatus = 'Failed';
        order.updatedAt = now;
        order.trackingHistory.push({
          status: order.orderStatus,
          note: `M-Pesa payment failed: ${callback.ResultDesc || 'Cancelled by user'}`,
          timestamp: now,
        });
        if (payment) {
          payment.status = 'Failed';
          payment.resultDesc = callback.ResultDesc || 'Failed';
          payment.updatedAt = now;
        }
      }
      saveDb(db);
    }

    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  });

  app.post('/api/mpesa/query', async (req, res) => {
    const checkoutRequestId = String(req.body?.checkoutRequestId || '').trim();
    if (!checkoutRequestId) {
      res.status(400).json({ error: 'checkoutRequestId is required' });
      return;
    }
    const order = db.orders.find((o) => o.checkoutRequestId === checkoutRequestId);
    if (!order) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }
    if (order.paymentStatus === 'Confirmed' || order.paymentStatus === 'Failed') {
      res.json({
        paymentStatus: order.paymentStatus,
        orderStatus: order.orderStatus,
        mpesaCode: order.mpesaCode,
      });
      return;
    }
    if (!isDarajaConfigured()) {
      res.json({ paymentStatus: order.paymentStatus, orderStatus: order.orderStatus, mpesaCode: order.mpesaCode });
      return;
    }
    try {
      const token = await getDarajaAccessToken();
      const shortcode = process.env.MPESA_SHORTCODE!.trim();
      const passkey = process.env.MPESA_PASSKEY!.trim();
      const timestamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
      const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');
      const qRes = await fetch(`${getDarajaBaseUrl()}/mpesa/stkpushquery/v1/query`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          BusinessShortCode: shortcode,
          Password: password,
          Timestamp: timestamp,
          CheckoutRequestID: checkoutRequestId,
        }),
      });
      const qJson = (await qRes.json()) as { ResultCode?: string; ResultDesc?: string };
      res.json({
        paymentStatus: order.paymentStatus,
        orderStatus: order.orderStatus,
        mpesaCode: order.mpesaCode,
        darajaResultDesc: qJson.ResultDesc || '',
      });
    } catch {
      res.json({ paymentStatus: order.paymentStatus, orderStatus: order.orderStatus, mpesaCode: order.mpesaCode });
    }
  });

  // --- Privacy-First Visitor Analytics & Coarse Geolocation (No IPs Stored) ---
  interface CoarseGeoResult {
    country: string;
    countryCode: string;
    county: string;
    city: string;
    lat: number;
    lng: number;
  }

  const KENYA_COUNTY_CENTROIDS: Record<string, { city: string; lat: number; lng: number }> = {
    Nairobi: { city: 'Nairobi', lat: -1.2864, lng: 36.8172 },
    Mombasa: { city: 'Mombasa', lat: -4.0435, lng: 39.6682 },
    Kisumu: { city: 'Kisumu', lat: -0.0917, lng: 34.768 },
    Nakuru: { city: 'Nakuru', lat: -0.3031, lng: 36.08 },
    Kiambu: { city: 'Thika / Kiambu', lat: -1.0332, lng: 37.0693 },
    'Uasin Gishu': { city: 'Eldoret', lat: 0.5143, lng: 35.2698 },
    Machakos: { city: 'Machakos', lat: -1.5177, lng: 37.2634 },
    Kajiado: { city: 'Kitengela / Ongata Rongai', lat: -1.4667, lng: 36.96 },
    Nyeri: { city: 'Nyeri', lat: -0.4169, lng: 36.9511 },
    Meru: { city: 'Meru', lat: 0.0463, lng: 37.6559 },
    Kilifi: { city: 'Kilifi / Malindi', lat: -3.6305, lng: 39.8499 },
    Kisii: { city: 'Kisii', lat: -0.6817, lng: 34.7667 },
    Kakamega: { city: 'Kakamega', lat: 0.2827, lng: 34.7519 },
  };

  const visitorHeartbeats = new Map<string, VisitorHeartbeat>();
  const geoLookupCache = new Map<string, { data: CoarseGeoResult; expiresAt: number }>();
  const recentVisitorEventMap = new Map<string, number>();

  function extractTransientClientIp(req: Request): string {
    const xff = req.headers['x-forwarded-for'];
    const raw = Array.isArray(xff) ? xff[0] : typeof xff === 'string' ? xff.split(',')[0] : req.ip || '';
    return raw.trim().replace(/^::ffff:/, '');
  }

  function isPrivateOrLocalIp(ip: string): boolean {
    if (!ip) return true;
    return (
      ip === '127.0.0.1' ||
      ip === '::1' ||
      ip === 'localhost' ||
      ip.startsWith('10.') ||
      ip.startsWith('192.168.') ||
      ip.startsWith('172.16.') ||
      ip.startsWith('172.17.') ||
      ip.startsWith('172.18.') ||
      ip.startsWith('172.19.') ||
      ip.startsWith('172.2') ||
      ip.startsWith('172.30.') ||
      ip.startsWith('172.31.') ||
      ip.startsWith('fc') ||
      ip.startsWith('fd') ||
      ip.startsWith('fe80')
    );
  }

  async function resolveCoarseVisitorGeo(req: Request, requestedCounty?: string): Promise<CoarseGeoResult> {
    // 1. Check trusted cloud proxy coarse headers (never persists raw IP)
    const headerCountry =
      (req.headers['x-appengine-country'] as string) ||
      (req.headers['cf-ipcountry'] as string) ||
      (req.headers['x-vercel-ip-country'] as string) ||
      '';
    const headerCity =
      (req.headers['x-appengine-city'] as string) ||
      (req.headers['x-vercel-ip-city'] as string) ||
      '';
    const headerRegion =
      (req.headers['x-appengine-region'] as string) ||
      (req.headers['x-vercel-ip-country-region'] as string) ||
      '';
    const appEngineLatLng = (req.headers['x-appengine-citylatlong'] as string) || '';
    const vercelLat = Number(req.headers['x-vercel-ip-latitude']);
    const vercelLng = Number(req.headers['x-vercel-ip-longitude']);

    if (headerCountry && headerCountry !== 'ZZ' && headerCity) {
      let lat = Number.isFinite(vercelLat) ? vercelLat : NaN;
      let lng = Number.isFinite(vercelLng) ? vercelLng : NaN;
      if (appEngineLatLng.includes(',')) {
        const [aLat, aLng] = appEngineLatLng.split(',').map(Number);
        if (Number.isFinite(aLat) && Number.isFinite(aLng)) {
          lat = aLat;
          lng = aLng;
        }
      }
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const code = headerCountry.toUpperCase().slice(0, 2);
        return {
          country: code === 'KE' ? 'Kenya' : code,
          countryCode: code,
          county: headerRegion || headerCity,
          city: headerCity,
          lat,
          lng,
        };
      }
    }

    // 2. Transient server-side IP lookup cached in memory only (IP never persisted or returned)
    const ip = extractTransientClientIp(req);
    if (ip && !isPrivateOrLocalIp(ip)) {
      const cached = geoLookupCache.get(ip);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.data;
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1600);
        const geoRes = await fetch(
          `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,countryCode,regionName,city,lat,lon`,
          { signal: controller.signal },
        );
        clearTimeout(timer);
        if (geoRes.ok) {
          const g = (await geoRes.json()) as {
            status?: string;
            country?: string;
            countryCode?: string;
            regionName?: string;
            city?: string;
            lat?: number;
            lon?: number;
          };
          if (g.status === 'success' && typeof g.lat === 'number' && typeof g.lon === 'number') {
            const resolved: CoarseGeoResult = {
              country: g.country || 'Kenya',
              countryCode: (g.countryCode || 'KE').toUpperCase(),
              county: g.regionName || g.city || 'Nairobi',
              city: g.city || g.regionName || 'Nairobi',
              lat: Number(g.lat.toFixed(2)), // Coarse city-level precision only
              lng: Number(g.lon.toFixed(2)),
            };
            geoLookupCache.set(ip, { data: resolved, expiresAt: Date.now() + 6 * 3600000 });
            if (geoLookupCache.size > 1000) {
              const firstKey = geoLookupCache.keys().next().value;
              if (firstKey) geoLookupCache.delete(firstKey);
            }
            return resolved;
          }
        }
      } catch {
        // Fall through to regional Kenyan default on timeout
      }
    }

    // 3. Fallback coarse Kenyan county centroid (city-level only)
    const fallbackCounty =
      requestedCounty && KENYA_COUNTY_CENTROIDS[requestedCounty] ? requestedCounty : 'Nairobi';
    const centroid = KENYA_COUNTY_CENTROIDS[fallbackCounty];
    return {
      country: 'Kenya',
      countryCode: 'KE',
      county: fallbackCounty,
      city: centroid.city,
      lat: centroid.lat,
      lng: centroid.lng,
    };
  }

  function pruneStaleHeartbeats(nowMs = Date.now()): VisitorHeartbeat[] {
    const active: VisitorHeartbeat[] = [];
    for (const [key, hb] of visitorHeartbeats.entries()) {
      const seenMs = new Date(hb.lastSeenAt).getTime();
      if (Number.isNaN(seenMs) || nowMs - seenMs > 5 * 60 * 1000) {
        visitorHeartbeats.delete(key);
      } else {
        active.push(hb);
      }
    }
    return active.sort((a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime());
  }

  app.post('/api/analytics/event', async (req, res) => {
    const schema = z.object({
      eventName: z.enum([
        'page_view',
        'session_start',
        'product_view',
        'view_item',
        'add_to_cart',
        'begin_checkout',
        'purchase',
        'whatsapp_click',
      ]),
      visitorId: z.string().max(80).optional(),
      sessionId: z.string().max(80).optional(),
      isNewVisitor: z.boolean().optional(),
      sessionDurationSec: z.number().min(0).max(86400).optional(),
      path: z.string().max(200),
      pageTitle: z.string().max(160).optional(),
      productId: z.string().max(128).optional(),
      productName: z.string().max(160).optional(),
      value: z.number().optional(),
      deviceType: z.enum(['mobile', 'tablet', 'desktop', 'other']).optional().default('desktop'),
      deviceBrand: z.string().max(80).optional(),
      deviceModel: z.string().max(120).optional(),
      os: z.string().max(60).optional(),
      browser: z.string().max(60).optional(),
      browserVersion: z.string().max(40).optional(),
      screenResolution: z.string().max(40).optional(),
      source: z.string().max(120).optional().default('direct'),
      sourceCategory: z
        .enum([
          'Direct',
          'Google Search',
          'Facebook',
          'Instagram',
          'TikTok',
          'WhatsApp',
          'Paid Ads',
          'Organic Search',
          'Referral',
        ])
        .optional(),
      referrerUrl: z.string().max(320).optional(),
      utmSource: z.string().max(80).optional(),
      utmMedium: z.string().max(80).optional(),
      utmCampaign: z.string().max(120).optional(),
      county: z.string().max(80).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid analytics event' });
      return;
    }

    // Never record admin dashboard activity into public website visitor tracking
    if (parsed.data.path.startsWith('/admin')) {
      res.status(202).json({ ok: true, ignored: true });
      return;
    }

    const visitorId = parsed.data.visitorId || `vis-${crypto.randomBytes(6).toString('hex')}`;
    const sessionId = parsed.data.sessionId || `ses-${crypto.randomBytes(6).toString('hex')}`;

    // Deduplicate rapid duplicate events
    const dedupeKey = `${visitorId}|${parsed.data.eventName}|${parsed.data.path}|${parsed.data.productId || ''}`;
    const prevTs = recentVisitorEventMap.get(dedupeKey) || 0;
    if (Date.now() - prevTs < 1500) {
      res.status(202).json({ ok: true, deduplicated: true });
      return;
    }
    recentVisitorEventMap.set(dedupeKey, Date.now());
    if (recentVisitorEventMap.size > 2000) {
      recentVisitorEventMap.clear();
    }

    const geo = await resolveCoarseVisitorGeo(req, parsed.data.county);
    const nowIso = new Date().toISOString();

    const ev: AnalyticsEvent = {
      id: `ana-${crypto.randomUUID()}`,
      visitorId,
      sessionId,
      isNewVisitor: parsed.data.isNewVisitor,
      eventName: parsed.data.eventName,
      path: parsed.data.path,
      pageTitle: parsed.data.pageTitle,
      productId: parsed.data.productId,
      productName: parsed.data.productName,
      value: parsed.data.value,
      deviceType: parsed.data.deviceType,
      deviceBrand: parsed.data.deviceBrand,
      deviceModel: parsed.data.deviceModel,
      os: parsed.data.os,
      browser: parsed.data.browser,
      browserVersion: parsed.data.browserVersion,
      screenResolution: parsed.data.screenResolution,
      source: parsed.data.source,
      sourceCategory: parsed.data.sourceCategory || 'Direct',
      referrerUrl: parsed.data.referrerUrl,
      utmSource: parsed.data.utmSource,
      utmMedium: parsed.data.utmMedium,
      utmCampaign: parsed.data.utmCampaign,
      country: geo.country,
      countryCode: geo.countryCode,
      county: parsed.data.county || geo.county,
      city: geo.city,
      lat: geo.lat,
      lng: geo.lng,
      sessionDurationSec: parsed.data.sessionDurationSec,
      createdAt: nowIso,
    };

    db.analyticsEvents.unshift(ev);
    if (db.analyticsEvents.length > 5000) {
      db.analyticsEvents = db.analyticsEvents.slice(0, 5000);
    }
    saveDb(db);

    const existingHb = visitorHeartbeats.get(visitorId);
    visitorHeartbeats.set(visitorId, {
      visitorId,
      sessionId,
      isNewVisitor: Boolean(parsed.data.isNewVisitor),
      currentPath: parsed.data.path,
      deviceType: parsed.data.deviceType,
      os: parsed.data.os,
      browser: parsed.data.browser,
      sourceCategory: (parsed.data.sourceCategory || 'Direct') as TrafficSourceCategory,
      country: geo.country,
      countryCode: geo.countryCode,
      county: parsed.data.county || geo.county,
      city: geo.city,
      lat: geo.lat,
      lng: geo.lng,
      startedAt: existingHb?.startedAt || nowIso,
      lastSeenAt: nowIso,
    });

    const gaId = (process.env.GA4_MEASUREMENT_ID || 'G-SNWDQCG0X2').trim();
    const gaSecret = process.env.GA4_API_SECRET?.trim();
    if (gaId && gaSecret) {
      fetch(
        `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(gaId)}&api_secret=${encodeURIComponent(gaSecret)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_id: visitorId,
            events: [
              {
                name: parsed.data.eventName === 'product_view' ? 'view_item' : parsed.data.eventName,
                params: {
                  page_location: parsed.data.path,
                  currency: 'KES',
                  value: parsed.data.value ?? 0,
                },
              },
            ],
          }),
        },
      ).catch(() => {});
    }

    res.status(202).json({ ok: true });
  });

  app.post('/api/analytics/heartbeat', async (req, res) => {
    const schema = z.object({
      visitorId: z.string().min(3).max(80),
      sessionId: z.string().min(3).max(80),
      isNewVisitor: z.boolean().optional().default(false),
      currentPath: z.string().max(200),
      deviceType: z.enum(['mobile', 'tablet', 'desktop', 'other']).optional().default('desktop'),
      os: z.string().max(60).optional(),
      browser: z.string().max(60).optional(),
      sourceCategory: z
        .enum([
          'Direct',
          'Google Search',
          'Facebook',
          'Instagram',
          'TikTok',
          'WhatsApp',
          'Paid Ads',
          'Organic Search',
          'Referral',
        ])
        .optional()
        .default('Direct'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid heartbeat payload' });
      return;
    }
    if (parsed.data.currentPath.startsWith('/admin')) {
      res.status(202).json({ ok: true, ignored: true });
      return;
    }

    const existing = visitorHeartbeats.get(parsed.data.visitorId);
    const geo = existing
      ? {
          country: existing.country,
          countryCode: existing.countryCode,
          county: existing.county,
          city: existing.city,
          lat: existing.lat,
          lng: existing.lng,
        }
      : await resolveCoarseVisitorGeo(req);

    const nowIso = new Date().toISOString();
    visitorHeartbeats.set(parsed.data.visitorId, {
      visitorId: parsed.data.visitorId,
      sessionId: parsed.data.sessionId,
      isNewVisitor: parsed.data.isNewVisitor,
      currentPath: parsed.data.currentPath,
      deviceType: parsed.data.deviceType,
      os: parsed.data.os,
      browser: parsed.data.browser,
      sourceCategory: parsed.data.sourceCategory as TrafficSourceCategory,
      country: geo.country,
      countryCode: geo.countryCode,
      county: geo.county,
      city: geo.city,
      lat: geo.lat,
      lng: geo.lng,
      startedAt: existing?.startedAt || nowIso,
      lastSeenAt: nowIso,
    });
    pruneStaleHeartbeats();
    res.status(202).json({ ok: true });
  });

  // --- Admin Auth, Initial Owner Setup & 2FA ---
  app.get('/api/admin/bootstrap-status', (_req, res) => {
    const hasSuperAdmin = db.admins.some((a) => a.role === 'SUPER_ADMIN');
    res.json({
      requiresBootstrap: !hasSuperAdmin && db.admins.length === 0,
      hasSuperAdmin,
    });
  });

  app.post('/api/admin/bootstrap/request-verification', (req, res) => {
    if (db.admins.some((a) => a.role === 'SUPER_ADMIN') || db.admins.length > 0) {
      res.status(409).json({ error: 'Primary Super Admin is already initialized.' });
      return;
    }
    const schema = z.object({
      email: z.string().email().max(160),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid business administrator email address.' });
      return;
    }
    const emailLower = parsed.data.email.trim().toLowerCase();
    const rawCode = String(crypto.randomInt(100000, 999999));
    const codeHash = crypto.createHash('sha256').update(rawCode).digest('hex');
    bootstrapVerifications.set(emailLower, {
      codeHash,
      email: emailLower,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    res.json({
      ok: true,
      message: `6-digit setup verification code issued for ${emailLower}. Enter it below to activate the Super Admin account.`,
      setupVerificationCode: process.env.NODE_ENV !== 'production' ? rawCode : undefined,
    });
  });

  app.post('/api/admin/bootstrap', (req, res) => {
    if (db.admins.some((a) => a.role === 'SUPER_ADMIN') || db.admins.length > 0) {
      res.status(409).json({ error: 'Primary Super Admin is already initialized. Duplicate Super Admins are blocked.' });
      return;
    }
    const schema = z.object({
      displayName: z.string().min(2).max(100).optional().default('Plug Me Accessories Owner'),
      username: z.string().min(3).max(40).regex(/^[a-zA-Z0-9_.-]+$/),
      email: z.string().email().max(160),
      password: z.string().min(8).max(128),
      verificationCode: z.string().min(6).max(12),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Admin name, username (3+ chars), valid business email, strong password (8+ chars), and 6-digit verification code are required.',
      });
      return;
    }

    const strengthError = isStrongPassword(parsed.data.password);
    if (strengthError) {
      res.status(400).json({ error: strengthError });
      return;
    }

    const emailLower = parsed.data.email.trim().toLowerCase();
    const verif = bootstrapVerifications.get(emailLower);
    const submittedHash = crypto.createHash('sha256').update(parsed.data.verificationCode.trim()).digest('hex');
    if (!verif || verif.expiresAt < Date.now() || verif.codeHash !== submittedHash) {
      res.status(400).json({ error: 'Invalid or expired account verification code.' });
      return;
    }

    const { hash, salt } = hashPassword(parsed.data.password);
    const now = new Date().toISOString();
    const admin: StoredAdminUser = {
      id: `adm-${crypto.randomUUID()}`,
      displayName: parsed.data.displayName.trim() || 'Plug Me Accessories Owner',
      username: parsed.data.username.trim(),
      email: emailLower,
      passwordHash: hash,
      passwordSalt: salt,
      role: 'SUPER_ADMIN',
      permissions: ROLE_PERMISSIONS.SUPER_ADMIN,
      active: true,
      isOwner: true,
      twoFactorEnabled: false,
      createdAt: now,
      lastLoginAt: now,
    };
    db.admins.push(admin);
    bootstrapVerifications.delete(emailLower);
    logActivity(
      admin.username,
      admin.role,
      'SUPER_ADMIN_ACTIVATED',
      `Primary Owner Super Admin (${admin.email}) verified and activated.`,
    );
    saveDb(db);

    const token = signToken({
      adminId: admin.id,
      role: admin.role,
      exp: Date.now() + 12 * 60 * 60 * 1000,
      jti: crypto.randomUUID(),
    });
    res.status(201).json({ token, admin: toPublicAdmin(admin) });
  });

  app.post('/api/admin/login', (req, res) => {
    const schema = z.object({
      identifier: z.string().min(2).max(160),
      password: z.string().min(1).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Username/email and password are required.' });
      return;
    }

    const attemptKey = `${req.ip}:${parsed.data.identifier.toLowerCase()}`;
    const existingAttempt = loginAttempts.get(attemptKey);
    if (existingAttempt && existingAttempt.lockedUntil > Date.now()) {
      res.status(429).json({ error: 'Too many failed login attempts. Please wait 15 minutes before retrying.' });
      return;
    }

    const idLower = parsed.data.identifier.trim().toLowerCase();
    const envPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();

    if (
      envPasscode &&
      db.admins.length === 0 &&
      (idLower === 'plugmeadmin' || idLower === 'superadmin' || idLower === 'benardolenja@gmail.com')
    ) {
      const expectedBuf = Buffer.from(envPasscode);
      const inputBuf = Buffer.from(parsed.data.password);
      if (expectedBuf.length === inputBuf.length && crypto.timingSafeEqual(expectedBuf, inputBuf)) {
        const { hash, salt } = hashPassword(envPasscode);
        const now = new Date().toISOString();
        const seededSuper: StoredAdminUser = {
          id: `adm-${crypto.randomUUID()}`,
          displayName: 'Plug Me Accessories Owner',
          username: 'plugmeadmin',
          email: 'benardolenja@gmail.com',
          passwordHash: hash,
          passwordSalt: salt,
          role: 'SUPER_ADMIN',
          permissions: ROLE_PERMISSIONS.SUPER_ADMIN,
          active: true,
          isOwner: true,
          twoFactorEnabled: false,
          createdAt: now,
          lastLoginAt: now,
        };
        db.admins.push(seededSuper);
        saveDb(db);
      }
    }

    const admin = db.admins.find(
      (a) => (a.username.toLowerCase() === idLower || a.email.toLowerCase() === idLower) && a.active,
    );

    const passwordMatches = admin
      ? verifyPassword(parsed.data.password, admin.passwordHash, admin.passwordSalt)
      : false;

    if (!admin || !passwordMatches) {
      const nextCount = (existingAttempt?.count || 0) + 1;
      loginAttempts.set(attemptKey, {
        count: nextCount,
        lockedUntil: nextCount >= 5 ? Date.now() + 15 * 60 * 1000 : 0,
      });
      if (admin) {
        logActivity(admin.username, admin.role, 'ADMIN_LOGIN_FAILED', `Failed sign-in attempt from ${req.ip}`);
        saveDb(db);
      }
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    loginAttempts.delete(attemptKey);

    if (admin.twoFactorEnabled && admin.twoFactorSecret) {
      const challengeToken = signChallengeToken({
        adminId: admin.id,
        purpose: '2fa',
        exp: Date.now() + 5 * 60 * 1000,
      });
      res.json({
        requiresTwoFactor: true,
        challengeToken,
        username: admin.username,
      });
      return;
    }

    admin.lastLoginAt = new Date().toISOString();
    logActivity(admin.username, admin.role, 'ADMIN_LOGIN', `Signed into dashboard (${req.ip})`);
    saveDb(db);

    const token = signToken({
      adminId: admin.id,
      role: admin.role,
      exp: Date.now() + 12 * 60 * 60 * 1000,
      jti: crypto.randomUUID(),
    });
    res.json({ token, admin: toPublicAdmin(admin) });
  });

  app.post('/api/admin/login/verify-2fa', (req, res) => {
    const schema = z.object({
      challengeToken: z.string().min(10),
      code: z.string().min(6).max(16),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter your 6-digit authenticator code or backup recovery code.' });
      return;
    }
    const payload = verifyChallengeToken(parsed.data.challengeToken);
    if (!payload) {
      res.status(401).json({ error: '2FA challenge expired. Please sign in again.' });
      return;
    }
    const admin = db.admins.find((a) => a.id === payload.adminId && a.active);
    if (!admin || !admin.twoFactorEnabled || !admin.twoFactorSecret) {
      res.status(401).json({ error: 'Administrator 2FA record unavailable.' });
      return;
    }

    const codeClean = parsed.data.code.trim().toUpperCase();
    const totpOk = verifyTotpCode(admin.twoFactorSecret, codeClean);
    let backupOk = false;
    if (!totpOk && Array.isArray(admin.twoFactorBackupCodesHash)) {
      const hash = crypto.createHash('sha256').update(codeClean).digest('hex');
      const idx = admin.twoFactorBackupCodesHash.indexOf(hash);
      if (idx !== -1) {
        backupOk = true;
        admin.twoFactorBackupCodesHash.splice(idx, 1);
      }
    }

    if (!totpOk && !backupOk) {
      res.status(401).json({ error: 'Invalid 2FA verification code.' });
      return;
    }

    admin.lastLoginAt = new Date().toISOString();
    logActivity(
      admin.username,
      admin.role,
      'ADMIN_LOGIN_2FA',
      backupOk ? 'Signed in using single-use 2FA backup code' : 'Signed in with TOTP 2FA verification',
    );
    saveDb(db);

    const token = signToken({
      adminId: admin.id,
      role: admin.role,
      exp: Date.now() + 12 * 60 * 60 * 1000,
      jti: crypto.randomUUID(),
    });
    res.json({ token, admin: toPublicAdmin(admin) });
  });

  app.post('/api/admin/forgot-password', (req, res) => {
    const identifier = String(req.body?.identifier || '').trim().toLowerCase();
    const admin = db.admins.find(
      (a) => (a.username.toLowerCase() === identifier || a.email.toLowerCase() === identifier) && a.active,
    );
    if (!admin) {
      res.json({ ok: true, message: 'If that administrator account exists, a reset code has been generated.' });
      return;
    }
    const rawCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const tokenHash = crypto.createHash('sha256').update(rawCode).digest('hex');
    resetTokens.set(admin.email, { tokenHash, adminId: admin.id, expiresAt: Date.now() + 15 * 60 * 1000 });
    logActivity(admin.username, admin.role, 'PASSWORD_RESET_REQUESTED', 'Password reset code generated');
    saveDb(db);
    res.json({
      ok: true,
      message: 'Reset code generated. Enter the verification code below to set a new password.',
      previewResetCode: process.env.NODE_ENV !== 'production' ? rawCode : undefined,
    });
  });

  app.post('/api/admin/reset-password', (req, res) => {
    const schema = z.object({
      identifier: z.string().min(2),
      resetCode: z.string().min(4),
      newPassword: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid reset code and new password (8+ chars) required.' });
      return;
    }
    const strengthErr = isStrongPassword(parsed.data.newPassword);
    if (strengthErr) {
      res.status(400).json({ error: strengthErr });
      return;
    }
    const idLower = parsed.data.identifier.trim().toLowerCase();
    const admin = db.admins.find((a) => a.username.toLowerCase() === idLower || a.email.toLowerCase() === idLower);
    if (!admin) {
      res.status(400).json({ error: 'Invalid reset request.' });
      return;
    }
    const entry = resetTokens.get(admin.email);
    const codeHash = crypto.createHash('sha256').update(parsed.data.resetCode.trim().toUpperCase()).digest('hex');
    if (!entry || entry.expiresAt < Date.now() || entry.tokenHash !== codeHash) {
      res.status(400).json({ error: 'Invalid or expired reset code.' });
      return;
    }
    const { hash, salt } = hashPassword(parsed.data.newPassword);
    admin.passwordHash = hash;
    admin.passwordSalt = salt;
    resetTokens.delete(admin.email);
    logActivity(admin.username, admin.role, 'PASSWORD_RESET_COMPLETED', 'Password updated via reset flow');
    saveDb(db);
    res.json({ ok: true });
  });

  app.post('/api/admin/logout', requireAdmin(), (req: AuthedRequest, res) => {
    if (req.authToken) revokedTokens.add(req.authToken);
    if (req.adminUser) {
      logActivity(req.adminUser.username, req.adminUser.role, 'ADMIN_LOGOUT', 'Signed out of dashboard');
      saveDb(db);
    }
    res.json({ ok: true });
  });

  app.get('/api/admin/me', requireAdmin(), (req: AuthedRequest, res) => {
    res.json({ admin: toPublicAdmin(req.adminUser!) });
  });

  // --- Authenticated Admin Self-Service Security (Re-Authentication + 2FA) ---
  app.post('/api/admin/account/update-credentials', requireAdmin(), (req: AuthedRequest, res) => {
    const schema = z.object({
      reauthPassword: z.string().min(1),
      totpCode: z.string().optional().default(''),
      displayName: z.string().min(2).max(100).optional(),
      newUsername: z.string().min(3).max(40).regex(/^[a-zA-Z0-9_.-]+$/).optional(),
      newEmail: z.string().email().max(160).optional(),
      newPassword: z.string().min(8).max(128).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide current password and valid updated account fields.' });
      return;
    }
    const me = req.adminUser!;
    if (!verifyPassword(parsed.data.reauthPassword, me.passwordHash, me.passwordSalt)) {
      res.status(401).json({ error: 'Re-authentication failed: current password is incorrect.' });
      return;
    }
    if (me.twoFactorEnabled && me.twoFactorSecret) {
      if (!verifyTotpCode(me.twoFactorSecret, parsed.data.totpCode || '')) {
        res.status(401).json({ error: 'Valid 6-digit 2FA code required for account credential changes.' });
        return;
      }
    }

    if (parsed.data.newUsername) {
      const uLower = parsed.data.newUsername.trim().toLowerCase();
      if (db.admins.some((a) => a.id !== me.id && a.username.toLowerCase() === uLower)) {
        res.status(409).json({ error: 'That username is already in use.' });
        return;
      }
      me.username = parsed.data.newUsername.trim();
    }
    if (parsed.data.newEmail) {
      const eLower = parsed.data.newEmail.trim().toLowerCase();
      if (db.admins.some((a) => a.id !== me.id && a.email.toLowerCase() === eLower)) {
        res.status(409).json({ error: 'That email address is already in use.' });
        return;
      }
      me.email = eLower;
    }
    if (parsed.data.displayName) {
      me.displayName = parsed.data.displayName.trim();
    }
    if (parsed.data.newPassword) {
      const strengthErr = isStrongPassword(parsed.data.newPassword);
      if (strengthErr) {
        res.status(400).json({ error: strengthErr });
        return;
      }
      const { hash, salt } = hashPassword(parsed.data.newPassword);
      me.passwordHash = hash;
      me.passwordSalt = salt;
    }

    logActivity(me.username, me.role, 'ACCOUNT_CREDENTIALS_UPDATED', 'Updated own account credentials after re-auth');
    saveDb(db);
    res.json({ admin: toPublicAdmin(me) });
  });

  app.post('/api/admin/account/2fa/setup', requireAdmin(), (req: AuthedRequest, res) => {
    const reauthPassword = String(req.body?.reauthPassword || '');
    const me = req.adminUser!;
    if (!verifyPassword(reauthPassword, me.passwordHash, me.passwordSalt)) {
      res.status(401).json({ error: 'Re-authentication failed: enter your current password to configure 2FA.' });
      return;
    }
    const secret = generateBase32Secret(20);
    me.twoFactorPendingSecret = secret;
    saveDb(db);
    const label = encodeURIComponent(`Plug Me Accessories:${me.email}`);
    const issuer = encodeURIComponent('Plug Me Accessories');
    const otpauthUri = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}`;
    res.json({ secret, otpauthUri });
  });

  app.post('/api/admin/account/2fa/enable', requireAdmin(), (req: AuthedRequest, res) => {
    const schema = z.object({
      reauthPassword: z.string().min(1),
      code: z.string().length(6),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Current password and 6-digit authenticator code required.' });
      return;
    }
    const me = req.adminUser!;
    if (!verifyPassword(parsed.data.reauthPassword, me.passwordHash, me.passwordSalt)) {
      res.status(401).json({ error: 'Re-authentication failed: current password is incorrect.' });
      return;
    }
    if (!me.twoFactorPendingSecret || !verifyTotpCode(me.twoFactorPendingSecret, parsed.data.code)) {
      res.status(400).json({ error: 'Invalid 6-digit verification code for pending 2FA secret.' });
      return;
    }
    const backupCodes = Array.from({ length: 6 }, () =>
      crypto.randomBytes(4).toString('hex').toUpperCase(),
    );
    me.twoFactorSecret = me.twoFactorPendingSecret;
    me.twoFactorPendingSecret = undefined;
    me.twoFactorEnabled = true;
    me.twoFactorBackupCodesHash = backupCodes.map((c) =>
      crypto.createHash('sha256').update(c).digest('hex'),
    );
    logActivity(me.username, me.role, 'TWO_FACTOR_ENABLED', 'Enabled RFC 6238 TOTP 2FA');
    saveDb(db);
    res.json({ admin: toPublicAdmin(me), backupCodes });
  });

  app.post('/api/admin/account/2fa/disable', requireAdmin(), (req: AuthedRequest, res) => {
    const schema = z.object({
      reauthPassword: z.string().min(1),
      code: z.string().min(6),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Current password and current 2FA code required to disable 2FA.' });
      return;
    }
    const me = req.adminUser!;
    if (!verifyPassword(parsed.data.reauthPassword, me.passwordHash, me.passwordSalt)) {
      res.status(401).json({ error: 'Re-authentication failed: current password is incorrect.' });
      return;
    }
    if (!me.twoFactorSecret || !verifyTotpCode(me.twoFactorSecret, parsed.data.code)) {
      res.status(401).json({ error: 'Valid 6-digit 2FA code required.' });
      return;
    }
    me.twoFactorEnabled = false;
    me.twoFactorSecret = undefined;
    me.twoFactorBackupCodesHash = undefined;
    logActivity(me.username, me.role, 'TWO_FACTOR_DISABLED', 'Disabled TOTP 2FA after re-auth');
    saveDb(db);
    res.json({ admin: toPublicAdmin(me) });
  });

  // --- Admin Overview & Reports ---
  app.get('/api/admin/overview', requireAdmin(), (req: AuthedRequest, res) => {
    const canViewCosts =
      hasPermission(req.adminUser!, 'sales:read') || hasPermission(req.adminUser!, 'reports:read');
    const todayStr = new Date().toISOString().slice(0, 10);
    const monthStr = new Date().toISOString().slice(0, 7);

    const confirmedSales = db.sales.filter(
      (s) => s.orderStatus !== 'Cancelled' && s.orderStatus !== 'Refunded' && s.orderStatus !== 'Payment Pending',
    );
    const salesToday = confirmedSales
      .filter((s) => s.createdAt.startsWith(todayStr))
      .reduce((acc, s) => acc + s.totalSales, 0);
    const salesMonth = confirmedSales
      .filter((s) => s.createdAt.startsWith(monthStr))
      .reduce((acc, s) => acc + s.totalSales, 0);
    const totalBuyingCost = confirmedSales.reduce((acc, s) => acc + s.totalBuyingCost, 0);
    const totalSalesRevenue = confirmedSales.reduce((acc, s) => acc + s.totalSales, 0);
    const grossProfit = totalSalesRevenue - totalBuyingCost;

    res.json({
      stats: {
        salesToday,
        salesMonth,
        totalOrders: db.orders.length,
        pendingOrders: db.orders.filter(
          (o) => !['Delivered', 'Cancelled', 'Refunded'].includes(o.orderStatus),
        ).length,
        confirmedPayments: db.payments.filter((p) => p.status === 'Confirmed').length,
        totalBuyingCost: canViewCosts ? totalBuyingCost : null,
        grossProfit: canViewCosts ? grossProfit : null,
        pendingDeliveries: db.orders.filter(
          (o) => o.deliveryCompletionStatus !== 'Delivered' && o.orderStatus !== 'Cancelled',
        ).length,
        completedDeliveries: db.orders.filter((o) => o.deliveryCompletionStatus === 'Delivered').length,
        lowStockProducts: db.products.filter((p) => p.stockQuantity <= p.lowStockThreshold).length,
        totalCustomers: db.customers.length,
      },
    });
  });

  // --- Admin Products & Image Upload ---
  app.get('/api/admin/products', requireAdmin('products:read'), (_req, res) => {
    res.json({ products: db.products });
  });

  const VALID_MEDIA_FOLDERS: MediaFolder[] = [
    'Logos',
    'Banners',
    'Products',
    'Categories',
    'Daily Deals',
    'Flash Sales',
    'Blog',
    'Pages',
    'Backgrounds',
  ];

  function sanitizeSvgString(rawSvg: string): string {
    return rawSvg
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
      .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript:/gi, '')
      .trim();
  }

  function writeUploadedDataUrl(
    dataUrl: string,
    prefix: string,
    allowVideo: boolean,
  ): {
    url: string;
    mimeType: string;
    mediaType: 'image' | 'video';
    sizeBytes: number;
  } | { error: string; status: number } {
    const imgMatch = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    const vidMatch = allowVideo
      ? /^data:video\/(mp4|webm|quicktime);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
      : null;

    if (!imgMatch && !vidMatch) {
      return {
        status: 400,
        error: allowVideo
          ? 'Supported formats: PNG, JPG, SVG, WebP images or MP4/WebM videos.'
          : 'Supported image formats: PNG, JPG, SVG, WebP.',
      };
    }

    const rawExt = imgMatch ? imgMatch[1] : vidMatch![1];
    const ext =
      rawExt === 'jpeg'
        ? 'jpg'
        : rawExt === 'svg+xml'
          ? 'svg'
          : rawExt === 'quicktime'
            ? 'mp4'
            : rawExt;
    const base64Body = imgMatch ? imgMatch[2] : vidMatch![2];
    let buf = Buffer.from(base64Body, 'base64');

    const maxSize = vidMatch ? 25 * 1024 * 1024 : 8 * 1024 * 1024;
    if (buf.length > maxSize) {
      return {
        status: 413,
        error: vidMatch ? 'Video file exceeds 25MB limit.' : 'Image size exceeds 8MB limit.',
      };
    }

    if (ext === 'svg') {
      const cleanedSvg = sanitizeSvgString(buf.toString('utf-8'));
      if (!cleanedSvg.toLowerCase().includes('<svg')) {
        return { status: 400, error: 'Invalid SVG graphic file.' };
      }
      buf = Buffer.from(cleanedSvg, 'utf-8');
    }

    const safeStem = path.basename(prefix).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'media';
    const outName = `${safeStem}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.${ext}`;
    const resolved = path.resolve(UPLOADS_DIR, outName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      return { status: 400, error: 'Invalid destination path' };
    }
    fs.writeFileSync(resolved, buf);

    return {
      url: `/uploads/${outName}`,
      mimeType: imgMatch ? `image/${rawExt}` : `video/${rawExt}`,
      mediaType: vidMatch ? 'video' : 'image',
      sizeBytes: buf.length,
    };
  }

  function computeMediaInUseLocations(asset: MediaAsset): string[] {
    const targets = new Set<string>([asset.url, asset.desktopUrl, asset.mobileUrl].filter(Boolean));
    const hits: string[] = [];

    const checkWebsite = (w: WebsiteContent, label: string) => {
      const slots: Array<[string, string | undefined]> = [
        ['Desktop Logo', w.desktopLogoUrl],
        ['Mobile Logo', w.mobileLogoUrl],
        ['Daily Deals Banner', w.dailyDealsBannerImage],
        ['Flash Sales Banner', w.flashSalesBannerImage],
        ['Best Sellers Banner', w.bestSellersBannerImage],
        ['New Arrivals Banner', w.newArrivalsBannerImage],
        ['Featured Products Banner', w.featuredProductsBannerImage],
        ['About Us Image', w.aboutPageImage],
        ['Contact Page Image', w.contactPageImage],
        ['Promotional Pop-Up Banner', w.promoPopupBannerImage],
        ['Announcement Banner', w.announcementBannerImage],
        ['Website Background Image', w.siteBackgroundImage],
        ['Footer Promo Banner', w.footerPromoBannerImage],
      ];
      for (const [slotName, val] of slots) {
        if (val && targets.has(val)) {
          hits.push(`${label}: ${slotName}`);
        }
      }
      (w.heroBanners || []).forEach((b, idx) => {
        if (
          targets.has(b.desktopImage) ||
          targets.has(b.mobileImage) ||
          targets.has(b.productImage || '') ||
          targets.has(b.videoUrl)
        ) {
          hits.push(`${label}: Hero Slide #${idx + 1} (${b.title})`);
        }
      });
    };

    checkWebsite(db.websitePublished, 'Live Website');
    checkWebsite(db.websiteDraft, 'Website Draft');

    for (const p of db.products) {
      if (targets.has(p.primaryImage) || p.images.some((i) => targets.has(i))) {
        hits.push(`Product: ${p.name}`);
      }
    }
    for (const c of db.categories) {
      if ((c.imageUrl && targets.has(c.imageUrl)) || (c.iconImageUrl && targets.has(c.iconImageUrl))) {
        hits.push(`Category: ${c.name}`);
      }
    }
    for (const d of db.dailyDeals) {
      if ((d.promoImage && targets.has(d.promoImage)) || (d.promoVideoUrl && targets.has(d.promoVideoUrl))) {
        const prod = db.products.find((p) => p.id === d.productId);
        hits.push(`Daily Deal: ${prod?.name || d.productId}`);
      }
    }
    for (const post of db.blogPosts) {
      if (targets.has(post.featuredImage)) {
        hits.push(`Blog Post: ${post.title}`);
      }
    }
    return hits;
  }

  function handleAdminMediaUpload(req: AuthedRequest, res: Response, allowVideo: boolean) {
    const schema = z.object({
      filename: z.string().min(1).max(160),
      dataUrl: z.string().min(16).optional(),
      desktopDataUrl: z.string().min(16).optional(),
      mobileDataUrl: z.string().min(16).optional(),
      folder: z.string().optional().default('Banners'),
      title: z.string().max(160).optional(),
      width: z.number().int().positive().optional(),
      height: z.number().int().positive().optional(),
      objectPosition: z.string().max(40).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || (!parsed.data.dataUrl && !parsed.data.desktopDataUrl)) {
      res.status(400).json({ error: 'Invalid media upload payload.' });
      return;
    }

    const folder: MediaFolder = VALID_MEDIA_FOLDERS.includes(parsed.data.folder as MediaFolder)
      ? (parsed.data.folder as MediaFolder)
      : 'Banners';

    const mainDataUrl = parsed.data.desktopDataUrl || parsed.data.dataUrl!;
    const mainRes = writeUploadedDataUrl(mainDataUrl, parsed.data.filename, allowVideo);
    if ('error' in mainRes) {
      res.status(mainRes.status).json({ error: mainRes.error });
      return;
    }

    let mobileUrl = mainRes.url;
    if (parsed.data.mobileDataUrl && parsed.data.mobileDataUrl !== mainDataUrl) {
      const mobRes = writeUploadedDataUrl(parsed.data.mobileDataUrl, `${parsed.data.filename}_mobile`, allowVideo);
      if (!('error' in mobRes)) {
        mobileUrl = mobRes.url;
      }
    }

    const asset: MediaAsset = {
      id: `med-${crypto.randomUUID()}`,
      folder,
      title: (parsed.data.title || path.basename(parsed.data.filename, path.extname(parsed.data.filename))).slice(0, 120),
      originalFilename: parsed.data.filename,
      mimeType: mainRes.mimeType,
      mediaType: mainRes.mediaType,
      url: mainRes.url,
      desktopUrl: mainRes.url,
      mobileUrl,
      width: parsed.data.width,
      height: parsed.data.height,
      sizeBytes: mainRes.sizeBytes,
      objectPosition: parsed.data.objectPosition || 'center center',
      uploadedBy: req.adminUser!.username,
      createdAt: new Date().toISOString(),
    };

    db.mediaLibrary.unshift(asset);
    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      mainRes.mediaType === 'video' ? 'MEDIA_VIDEO_UPLOADED' : 'MEDIA_IMAGE_UPLOADED',
      `[${folder}] ${asset.title}`,
    );
    saveDb(db);
    res.status(201).json({
      url: asset.url,
      desktopUrl: asset.desktopUrl,
      mobileUrl: asset.mobileUrl,
      mediaType: asset.mediaType,
      asset: { ...asset, inUseLocations: computeMediaInUseLocations(asset) },
    });
  }

  app.post(
    '/api/admin/upload-image',
    requireAdmin(['products:write', 'content:write', 'promotions:write', 'categories:write', 'blog:write']),
    (req: AuthedRequest, res) => handleAdminMediaUpload(req, res, false),
  );

  app.post(
    '/api/admin/upload-media',
    requireAdmin(['content:write', 'promotions:write', 'products:write', 'categories:write', 'blog:write']),
    (req: AuthedRequest, res) => handleAdminMediaUpload(req, res, true),
  );

  app.get(
    '/api/admin/media',
    requireAdmin(['content:read', 'products:read', 'promotions:write', 'categories:write', 'blog:write']),
    (_req, res) => {
      const assets = db.mediaLibrary.map((asset) => ({
        ...asset,
        inUseLocations: computeMediaInUseLocations(asset),
      }));
      res.json({ media: assets, folders: VALID_MEDIA_FOLDERS });
    },
  );

  app.post(
    '/api/admin/media/register',
    requireAdmin(['content:write', 'promotions:write', 'products:write', 'categories:write', 'blog:write']),
    (req: AuthedRequest, res) => {
      const schema = z.object({
        filename: z.string().min(1).max(200),
        title: z.string().max(160).optional(),
        folder: z.string().optional().default('Banners'),
        mimeType: z.string().max(80).optional().default('image/webp'),
        mediaType: z.enum(['image', 'video']).optional().default('image'),
        url: z.string().url().max(2000),
        desktopUrl: z.string().url().max(2000).optional(),
        mobileUrl: z.string().url().max(2000).optional(),
        width: z.number().int().positive().optional(),
        height: z.number().int().positive().optional(),
        sizeBytes: z.number().int().nonnegative().optional().default(1024),
        objectPosition: z.string().max(60).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid external media registration payload.' });
        return;
      }
      if (isTransientMediaUrl(parsed.data.url)) {
        res.status(400).json({ error: 'Temporary local or blob URLs cannot be registered.' });
        return;
      }
      const folder: MediaFolder = VALID_MEDIA_FOLDERS.includes(parsed.data.folder as MediaFolder)
        ? (parsed.data.folder as MediaFolder)
        : 'Banners';

      const asset: MediaAsset = {
        id: `med-${crypto.randomUUID()}`,
        folder,
        title: (parsed.data.title || path.basename(parsed.data.filename, path.extname(parsed.data.filename))).slice(0, 120),
        originalFilename: parsed.data.filename,
        mimeType: parsed.data.mimeType,
        mediaType: parsed.data.mediaType,
        url: parsed.data.url,
        desktopUrl: parsed.data.desktopUrl || parsed.data.url,
        mobileUrl: parsed.data.mobileUrl || parsed.data.desktopUrl || parsed.data.url,
        width: parsed.data.width,
        height: parsed.data.height,
        sizeBytes: parsed.data.sizeBytes,
        objectPosition: parsed.data.objectPosition || 'center center',
        uploadedBy: req.adminUser!.username,
        createdAt: new Date().toISOString(),
      };
      db.mediaLibrary.unshift(asset);
      logActivity(req.adminUser!.username, req.adminUser!.role, 'MEDIA_CLOUD_REGISTERED', `[${folder}] ${asset.title}`);
      saveDb(db);
      res.status(201).json({
        url: asset.url,
        desktopUrl: asset.desktopUrl,
        mobileUrl: asset.mobileUrl,
        mediaType: asset.mediaType,
        asset: { ...asset, inUseLocations: computeMediaInUseLocations(asset) },
      });
    },
  );

  function replaceMediaUrlsAcrossStore(oldTargets: Set<string>, nextDesktopUrl: string, nextMobileUrl: string) {
    const swap = (val?: string): string | undefined => {
      if (!val) return val;
      return oldTargets.has(val) ? nextDesktopUrl : val;
    };
    const swapMobile = (val?: string): string | undefined => {
      if (!val) return val;
      return oldTargets.has(val) ? nextMobileUrl : val;
    };

    const updateWebsite = (w: WebsiteContent) => {
      w.desktopLogoUrl = swap(w.desktopLogoUrl);
      w.mobileLogoUrl = swapMobile(w.mobileLogoUrl);
      w.dailyDealsBannerImage = swap(w.dailyDealsBannerImage);
      w.flashSalesBannerImage = swap(w.flashSalesBannerImage);
      w.bestSellersBannerImage = swap(w.bestSellersBannerImage);
      w.newArrivalsBannerImage = swap(w.newArrivalsBannerImage);
      w.featuredProductsBannerImage = swap(w.featuredProductsBannerImage);
      w.aboutPageImage = swap(w.aboutPageImage);
      w.contactPageImage = swap(w.contactPageImage);
      w.promoPopupBannerImage = swap(w.promoPopupBannerImage);
      w.announcementBannerImage = swap(w.announcementBannerImage);
      w.siteBackgroundImage = swap(w.siteBackgroundImage);
      w.footerPromoBannerImage = swap(w.footerPromoBannerImage);
      w.heroBanners = (w.heroBanners || []).map((b) => ({
        ...b,
        desktopImage: oldTargets.has(b.desktopImage) ? nextDesktopUrl : b.desktopImage,
        mobileImage: oldTargets.has(b.mobileImage) ? nextMobileUrl : b.mobileImage,
        productImage: b.productImage && oldTargets.has(b.productImage) ? nextDesktopUrl : b.productImage,
      }));
    };

    updateWebsite(db.websiteDraft);
    updateWebsite(db.websitePublished);

    for (const p of db.products) {
      if (oldTargets.has(p.primaryImage)) p.primaryImage = nextDesktopUrl;
      p.images = p.images.map((img) => (oldTargets.has(img) ? nextDesktopUrl : img));
    }
    for (const c of db.categories) {
      if (c.imageUrl && oldTargets.has(c.imageUrl)) c.imageUrl = nextDesktopUrl;
      if (c.iconImageUrl && oldTargets.has(c.iconImageUrl)) c.iconImageUrl = nextMobileUrl;
    }
    for (const d of db.dailyDeals) {
      if (d.promoImage && oldTargets.has(d.promoImage)) d.promoImage = nextDesktopUrl;
    }
    for (const post of db.blogPosts) {
      if (oldTargets.has(post.featuredImage)) post.featuredImage = nextDesktopUrl;
    }
  }

  app.post(
    '/api/admin/media/:id/replace',
    requireAdmin(['content:write', 'promotions:write', 'products:write', 'categories:write', 'blog:write']),
    (req: AuthedRequest, res) => {
      const asset = db.mediaLibrary.find((m) => m.id === req.params.id);
      if (!asset) {
        res.status(404).json({ error: 'Media item not found.' });
        return;
      }

      const oldUrls = Array.from(new Set([asset.url, asset.desktopUrl, asset.mobileUrl].filter(Boolean)));
      const oldSet = new Set(oldUrls);

      let nextDesktopUrl = '';
      let nextMobileUrl = '';
      let nextMime = asset.mimeType;
      let nextMediaType: 'image' | 'video' = asset.mediaType;
      let nextSize = asset.sizeBytes;

      if (typeof req.body.url === 'string' && req.body.url.trim()) {
        if (isTransientMediaUrl(req.body.url)) {
          res.status(400).json({ error: 'Replacement URL cannot be a blob or temporary file path.' });
          return;
        }
        nextDesktopUrl = String(req.body.desktopUrl || req.body.url).trim();
        nextMobileUrl = String(req.body.mobileUrl || nextDesktopUrl).trim();
        nextMime = typeof req.body.mimeType === 'string' ? req.body.mimeType : asset.mimeType;
        nextMediaType = req.body.mediaType === 'video' ? 'video' : 'image';
        nextSize = typeof req.body.sizeBytes === 'number' ? req.body.sizeBytes : asset.sizeBytes;
      } else if (req.body.desktopDataUrl || req.body.dataUrl) {
        const allowVideo = true;
        const filename = String(req.body.filename || asset.originalFilename || 'replacement.png');
        const mainDataUrl = String(req.body.desktopDataUrl || req.body.dataUrl);
        const mainRes = writeUploadedDataUrl(mainDataUrl, filename, allowVideo);
        if ('error' in mainRes) {
          res.status(mainRes.status).json({ error: mainRes.error });
          return;
        }
        nextDesktopUrl = mainRes.url;
        nextMobileUrl = mainRes.url;
        nextMime = mainRes.mimeType;
        nextMediaType = mainRes.mediaType;
        nextSize = mainRes.sizeBytes;

        if (req.body.mobileDataUrl && req.body.mobileDataUrl !== mainDataUrl) {
          const mobRes = writeUploadedDataUrl(String(req.body.mobileDataUrl), `${filename}_mobile`, allowVideo);
          if (!('error' in mobRes)) {
            nextMobileUrl = mobRes.url;
          }
        }
      } else {
        res.status(400).json({ error: 'Provide replacement image data or permanent URL.' });
        return;
      }

      if (typeof req.body.filename === 'string' && req.body.filename.trim()) {
        asset.originalFilename = req.body.filename.trim().slice(0, 200);
      }
      if (typeof req.body.title === 'string' && req.body.title.trim()) {
        asset.title = req.body.title.trim().slice(0, 120);
      }
      if (typeof req.body.width === 'number') asset.width = req.body.width;
      if (typeof req.body.height === 'number') asset.height = req.body.height;
      asset.url = nextDesktopUrl;
      asset.desktopUrl = nextDesktopUrl;
      asset.mobileUrl = nextMobileUrl;
      asset.mimeType = nextMime;
      asset.mediaType = nextMediaType;
      asset.sizeBytes = nextSize;

      replaceMediaUrlsAcrossStore(oldSet, nextDesktopUrl, nextMobileUrl);

      for (const rel of oldUrls) {
        if (!rel.startsWith('/uploads/') || rel === nextDesktopUrl || rel === nextMobileUrl) continue;
        const stillUsed = db.mediaLibrary.some(
          (m) => m.id !== asset.id && (m.url === rel || m.desktopUrl === rel || m.mobileUrl === rel),
        );
        if (!stillUsed) {
          const resolved = path.resolve(UPLOADS_DIR, rel.slice('/uploads/'.length));
          if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
            try {
              fs.unlinkSync(resolved);
            } catch {}
          }
        }
      }

      logActivity(req.adminUser!.username, req.adminUser!.role, 'MEDIA_REPLACED', asset.title);
      saveDb(db);
      emitStoreUpdate('media');
      res.json({
        url: asset.url,
        desktopUrl: asset.desktopUrl,
        mobileUrl: asset.mobileUrl,
        mediaType: asset.mediaType,
        asset: { ...asset, inUseLocations: computeMediaInUseLocations(asset) },
      });
    },
  );

  app.post(
    '/api/admin/media/:id/assign',
    requireAdmin(['content:write', 'promotions:write', 'products:write', 'categories:write', 'blog:write']),
    (req: AuthedRequest, res) => {
      const asset = db.mediaLibrary.find((m) => m.id === req.params.id);
      if (!asset) {
        res.status(404).json({ error: 'Media item not found.' });
        return;
      }
      const target = String(req.body.target || '').trim();
      const publishImmediately = Boolean(req.body.publishImmediately ?? true);
      if (!target) {
        res.status(400).json({ error: 'Assignment target slot is required.' });
        return;
      }

      const websiteSlotKeys = new Set([
        'desktopLogoUrl',
        'mobileLogoUrl',
        'dailyDealsBannerImage',
        'flashSalesBannerImage',
        'bestSellersBannerImage',
        'newArrivalsBannerImage',
        'featuredProductsBannerImage',
        'aboutPageImage',
        'contactPageImage',
        'promoPopupBannerImage',
        'announcementBannerImage',
        'siteBackgroundImage',
        'footerPromoBannerImage',
      ]);

      let summary = '';
      if (websiteSlotKeys.has(target)) {
        const val = target === 'mobileLogoUrl' ? asset.mobileUrl || asset.url : asset.desktopUrl || asset.url;
        (db.websiteDraft as unknown as Record<string, string>)[target] = val;
        db.websiteDraft.updatedAt = new Date().toISOString();
        if (publishImmediately) {
          (db.websitePublished as unknown as Record<string, string>)[target] = val;
          db.websitePublished.updatedAt = db.websiteDraft.updatedAt;
        }
        summary = `Website slot ${target}`;
      } else if (target.startsWith('hero-desktop:') || target.startsWith('hero-mobile:')) {
        const isMobile = target.startsWith('hero-mobile:');
        const idx = Number(target.split(':')[1]);
        const slide = db.websiteDraft.heroBanners[idx];
        if (!slide) {
          res.status(404).json({ error: 'Hero slide not found.' });
          return;
        }
        if (isMobile) {
          slide.mobileImage = asset.mobileUrl || asset.url;
        } else {
          slide.desktopImage = asset.desktopUrl || asset.url;
          if (!slide.mobileImage) slide.mobileImage = asset.mobileUrl || asset.url;
        }
        if (publishImmediately && db.websitePublished.heroBanners[idx]) {
          if (isMobile) {
            db.websitePublished.heroBanners[idx].mobileImage = slide.mobileImage;
          } else {
            db.websitePublished.heroBanners[idx].desktopImage = slide.desktopImage;
            if (!db.websitePublished.heroBanners[idx].mobileImage) {
              db.websitePublished.heroBanners[idx].mobileImage = slide.mobileImage;
            }
          }
        }
        summary = `Hero slide #${idx + 1} (${isMobile ? 'mobile' : 'desktop'})`;
      } else if (target.startsWith('product:')) {
        const prodId = target.slice('product:'.length);
        const prod = db.products.find((p) => p.id === prodId);
        if (!prod) {
          res.status(404).json({ error: 'Product not found.' });
          return;
        }
        prod.primaryImage = asset.desktopUrl || asset.url;
        if (!prod.images.includes(prod.primaryImage)) {
          prod.images = [prod.primaryImage, ...prod.images];
        }
        prod.updatedAt = new Date().toISOString();
        summary = `Product ${prod.name}`;
      } else if (target.startsWith('category-banner:') || target.startsWith('category-icon:')) {
        const isIcon = target.startsWith('category-icon:');
        const catId = target.split(':')[1];
        const cat = db.categories.find((c) => c.id === catId || c.slug === catId);
        if (!cat) {
          res.status(404).json({ error: 'Category not found.' });
          return;
        }
        if (isIcon) {
          cat.iconImageUrl = asset.mobileUrl || asset.url;
        } else {
          cat.imageUrl = asset.desktopUrl || asset.url;
        }
        summary = `Category ${cat.name} (${isIcon ? 'icon' : 'banner'})`;
      } else if (target.startsWith('blog:')) {
        const postId = target.slice('blog:'.length);
        const post = db.blogPosts.find((b) => b.id === postId);
        if (!post) {
          res.status(404).json({ error: 'Blog post not found.' });
          return;
        }
        post.featuredImage = asset.desktopUrl || asset.url;
        post.updatedAt = new Date().toISOString();
        summary = `Blog post ${post.title}`;
      } else if (target.startsWith('daily-deal:')) {
        const dealId = target.slice('daily-deal:'.length);
        const deal = db.dailyDeals.find((d) => d.id === dealId);
        if (!deal) {
          res.status(404).json({ error: 'Daily deal not found.' });
          return;
        }
        deal.promoImage = asset.desktopUrl || asset.url;
        deal.updatedAt = new Date().toISOString();
        summary = `Daily deal ${deal.id}`;
      } else {
        res.status(400).json({ error: 'Unsupported media assignment target.' });
        return;
      }

      logActivity(req.adminUser!.username, req.adminUser!.role, 'MEDIA_ASSIGNED', `${asset.title} -> ${summary}`);
      saveDb(db);
      emitStoreUpdate('website');
      res.json({
        ok: true,
        summary,
        publishedImmediately: publishImmediately,
        asset: { ...asset, inUseLocations: computeMediaInUseLocations(asset) },
      });
    },
  );

  app.patch(
    '/api/admin/media/:id',
    requireAdmin(['content:write', 'promotions:write', 'products:write']),
    (req: AuthedRequest, res) => {
      const asset = db.mediaLibrary.find((m) => m.id === req.params.id);
      if (!asset) {
        res.status(404).json({ error: 'Media item not found.' });
        return;
      }
      if (typeof req.body.title === 'string' && req.body.title.trim()) {
        asset.title = req.body.title.trim().slice(0, 120);
      }
      if (VALID_MEDIA_FOLDERS.includes(req.body.folder as MediaFolder)) {
        asset.folder = req.body.folder as MediaFolder;
      }
      if (typeof req.body.objectPosition === 'string') {
        asset.objectPosition = req.body.objectPosition.slice(0, 40);
      }
      saveDb(db);
      res.json({ asset: { ...asset, inUseLocations: computeMediaInUseLocations(asset) } });
    },
  );

  app.delete(
    '/api/admin/media/:id',
    requireAdmin(['content:write', 'promotions:write', 'products:write']),
    (req: AuthedRequest, res) => {
      const idx = db.mediaLibrary.findIndex((m) => m.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Media asset not found.' });
        return;
      }
      const asset = db.mediaLibrary[idx];
      const usages = computeMediaInUseLocations(asset);
      if (usages.length > 0 && req.query.force !== 'true') {
        res.status(409).json({
          error: `This image is currently active on the website (${usages.slice(0, 3).join(', ')}). Replace or remove it from those slots before deleting.`,
          inUseLocations: usages,
        });
        return;
      }

      db.mediaLibrary.splice(idx, 1);
      const urlsToCheck = Array.from(new Set([asset.url, asset.desktopUrl, asset.mobileUrl]));
      for (const rel of urlsToCheck) {
        if (!rel.startsWith('/uploads/')) continue;
        const stillReferencedElsewhere = db.mediaLibrary.some(
          (m) => m.url === rel || m.desktopUrl === rel || m.mobileUrl === rel,
        );
        if (!stillReferencedElsewhere) {
          const filename = rel.slice('/uploads/'.length);
          const resolved = path.resolve(UPLOADS_DIR, filename);
          if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
            try {
              fs.unlinkSync(resolved);
            } catch {}
          }
        }
      }
      logActivity(req.adminUser!.username, req.adminUser!.role, 'MEDIA_DELETED', asset.title);
      saveDb(db);
      res.json({ ok: true });
    },
  );

  function buildMediaDiagnosticsPayload() {
    const library = db.mediaLibrary || [];
    const invalidUrls: Array<{ source: string; field: string; url: string }> = [];
    const brokenReferences: Array<{ source: string; field: string; url: string }> = [];
    const missingDbReferences: Array<{ filename: string; url: string; sizeBytes: number; createdAt: string }> = [];

    const trackedLibraryUrls = new Set<string>();
    for (const m of library) {
      if (m.url) trackedLibraryUrls.add(m.url);
      if (m.desktopUrl) trackedLibraryUrls.add(m.desktopUrl);
      if (m.mobileUrl) trackedLibraryUrls.add(m.mobileUrl);
    }

    if (fs.existsSync(UPLOADS_DIR)) {
      const files = fs.readdirSync(UPLOADS_DIR).filter((f) => !f.startsWith('.'));
      for (const file of files) {
        if (!/\.(png|jpe?g|webp|svg|mp4|webm)$/i.test(file)) continue;
        const url = `/uploads/${file}`;
        if (!trackedLibraryUrls.has(url)) {
          const stat = fs.statSync(path.join(UPLOADS_DIR, file));
          missingDbReferences.push({
            filename: file,
            url,
            sizeBytes: stat.size,
            createdAt: stat.mtime.toISOString(),
          });
        }
      }
    }

    const inspectUrl = (source: string, field: string, rawUrl?: string | null) => {
      if (!rawUrl || !rawUrl.trim()) return;
      const clean = rawUrl.trim();
      if (isTransientMediaUrl(clean) || (!clean.startsWith('/') && !/^https?:\/\//i.test(clean))) {
        invalidUrls.push({ source, field, url: clean.slice(0, 140) });
        return;
      }
      if (!isLocalMediaFileReachable(clean)) {
        brokenReferences.push({ source, field, url: clean });
      }
    };

    const inspectWebsite = (w: WebsiteContent, label: string) => {
      const slots: Array<[string, string | undefined]> = [
        ['Desktop Logo', w.desktopLogoUrl],
        ['Mobile Logo', w.mobileLogoUrl],
        ['Daily Deals Banner', w.dailyDealsBannerImage],
        ['Flash Sales Banner', w.flashSalesBannerImage],
        ['Best Sellers Banner', w.bestSellersBannerImage],
        ['New Arrivals Banner', w.newArrivalsBannerImage],
        ['Featured Products Banner', w.featuredProductsBannerImage],
        ['About Us Image', w.aboutPageImage],
        ['Contact Page Image', w.contactPageImage],
        ['Promotional Pop-Up Banner', w.promoPopupBannerImage],
        ['Announcement Banner', w.announcementBannerImage],
        ['Website Background Image', w.siteBackgroundImage],
        ['Footer Promo Banner', w.footerPromoBannerImage],
      ];
      for (const [slotName, val] of slots) {
        inspectUrl(label, slotName, val);
      }
      (w.heroBanners || []).forEach((b, idx) => {
        inspectUrl(label, `Hero Slide #${idx + 1} Desktop`, b.desktopImage);
        inspectUrl(label, `Hero Slide #${idx + 1} Mobile`, b.mobileImage);
        inspectUrl(label, `Hero Slide #${idx + 1} Product`, b.productImage);
      });
    };

    inspectWebsite(db.websitePublished, 'Live Website');
    inspectWebsite(db.websiteDraft, 'Website Draft');

    for (const p of db.products) {
      inspectUrl(`Product: ${p.name}`, 'primaryImage', p.primaryImage);
      (p.images || []).forEach((img, idx) => inspectUrl(`Product: ${p.name}`, `images[${idx}]`, img));
    }
    for (const c of db.categories) {
      inspectUrl(`Category: ${c.name}`, 'imageUrl', c.imageUrl);
      inspectUrl(`Category: ${c.name}`, 'iconImageUrl', c.iconImageUrl);
    }
    for (const d of db.dailyDeals) {
      inspectUrl(`Daily Deal: ${d.id}`, 'promoImage', d.promoImage);
    }
    for (const post of db.blogPosts) {
      inspectUrl(`Blog Post: ${post.title}`, 'featuredImage', post.featuredImage);
    }

    const records = library.map((asset) => {
      const inUseLocations = computeMediaInUseLocations(asset);
      const primaryUrl = asset.desktopUrl || asset.url;
      const validUrl = !isTransientMediaUrl(primaryUrl) && (primaryUrl.startsWith('/') || /^https?:\/\//i.test(primaryUrl));
      const diskExists = isLocalMediaFileReachable(primaryUrl);
      if (!validUrl) {
        invalidUrls.push({ source: `Media Library (${asset.title})`, field: 'url', url: primaryUrl });
      } else if (!diskExists) {
        brokenReferences.push({ source: `Media Library (${asset.title})`, field: 'url', url: primaryUrl });
      }
      return {
        id: asset.id,
        title: asset.title,
        folder: asset.folder,
        originalFilename: asset.originalFilename,
        url: primaryUrl,
        desktopUrl: asset.desktopUrl || asset.url,
        mobileUrl: asset.mobileUrl || asset.desktopUrl || asset.url,
        inUseLocations,
        connected: inUseLocations.length > 0 && validUrl && diskExists,
        validUrl,
        diskExists,
        createdAt: asset.createdAt,
      };
    });

    const connectedImagesCount = records.filter((r) => r.connected).length;
    const unlinkedUploads = records.filter((r) => r.inUseLocations.length === 0);
    const sortedByDate = [...library].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const latestAsset = sortedByDate[0] || null;
    const storageErrors = (db.mediaStorageErrors || []).slice(0, 25);

    return {
      summary: {
        totalUploadedImages: library.length,
        connectedImagesCount,
        unlinkedImagesCount: unlinkedUploads.length,
        missingDbReferencesCount: missingDbReferences.length,
        invalidUrlsCount: invalidUrls.length,
        brokenReferencesCount: brokenReferences.length,
        storageErrorsCount: storageErrors.length,
        lastSuccessfulUpload: latestAsset
          ? {
              id: latestAsset.id,
              title: latestAsset.title,
              filename: latestAsset.originalFilename,
              url: latestAsset.desktopUrl || latestAsset.url,
              createdAt: latestAsset.createdAt,
            }
          : null,
      },
      records,
      missingDbReferences,
      invalidUrls,
      brokenReferences,
      storageErrors,
    };
  }

  app.post(
    '/api/admin/media/diagnostics/report-error',
    requireAdmin(['content:write', 'promotions:write', 'products:write', 'categories:write', 'blog:write']),
    (req: AuthedRequest, res) => {
      const stage = String(req.body?.stage || 'upload').slice(0, 80);
      const message = String(req.body?.message || 'Unknown upload or storage error').slice(0, 400);
      const filename = req.body?.filename ? String(req.body.filename).slice(0, 160) : undefined;
      if (!db.mediaStorageErrors) db.mediaStorageErrors = [];
      db.mediaStorageErrors.unshift({
        id: `merr-${crypto.randomUUID().slice(0, 8)}`,
        stage,
        message,
        filename,
        actor: req.adminUser?.username,
        createdAt: new Date().toISOString(),
      });
      if (db.mediaStorageErrors.length > 50) {
        db.mediaStorageErrors = db.mediaStorageErrors.slice(0, 50);
      }
      saveDb(db);
      res.status(201).json({ ok: true });
    },
  );

  app.get(
    '/api/admin/media/diagnostics',
    requireAdmin(['content:read', 'products:read']),
    (_req, res) => {
      res.json(buildMediaDiagnosticsPayload());
    },
  );

  app.post(
    '/api/admin/media/diagnostics/repair',
    requireAdmin(['content:write', 'products:write', 'promotions:write']),
    (req: AuthedRequest, res) => {
      const repairedActions: string[] = [];
      const recovery = normalizeAndRecoverStoreMedia(db);
      repairedActions.push(...recovery.recoveredItems);

      // Clear any transient/invalid URLs so broken blob/file strings never block rendering
      const cleanSlotIfInvalid = (obj: Record<string, unknown>, key: string, label: string) => {
        const val = obj[key];
        if (typeof val === 'string' && val.trim() && isTransientMediaUrl(val)) {
          obj[key] = '';
          repairedActions.push(`Cleared invalid transient URL from ${label}.${key}`);
        }
      };

      const websiteSlotKeys = [
        'desktopLogoUrl',
        'mobileLogoUrl',
        'dailyDealsBannerImage',
        'flashSalesBannerImage',
        'bestSellersBannerImage',
        'newArrivalsBannerImage',
        'featuredProductsBannerImage',
        'aboutPageImage',
        'contactPageImage',
        'promoPopupBannerImage',
        'announcementBannerImage',
        'siteBackgroundImage',
        'footerPromoBannerImage',
      ];
      for (const k of websiteSlotKeys) {
        cleanSlotIfInvalid(db.websiteDraft as unknown as Record<string, unknown>, k, 'websiteDraft');
        cleanSlotIfInvalid(db.websitePublished as unknown as Record<string, unknown>, k, 'websitePublished');
      }

      // Sync draft slots that are valid to published if published slot is empty
      for (const k of websiteSlotKeys) {
        const draftVal = (db.websiteDraft as unknown as Record<string, string | undefined>)[k];
        const pubVal = (db.websitePublished as unknown as Record<string, string | undefined>)[k];
        if (draftVal && isLocalMediaFileReachable(draftVal) && (!pubVal || !isLocalMediaFileReachable(pubVal))) {
          (db.websitePublished as unknown as Record<string, string | undefined>)[k] = draftVal;
          repairedActions.push(`Published valid ${k} image to live storefront`);
        }
      }

      db.websiteDraft.updatedAt = new Date().toISOString();
      db.websitePublished.updatedAt = db.websiteDraft.updatedAt;

      logActivity(
        req.adminUser!.username,
        req.adminUser!.role,
        'MEDIA_DIAGNOSTICS_REPAIRED',
        repairedActions.length > 0 ? repairedActions.join('; ') : 'Verified all image links and references',
      );
      saveDb(db);
      emitStoreUpdate('website');
      emitStoreUpdate('media');
      emitStoreUpdate('products');
      res.json({
        ok: true,
        repairedActions,
        diagnostics: buildMediaDiagnosticsPayload(),
      });
    },
  );

  app.post('/api/admin/products', requireAdmin('products:write'), (req: AuthedRequest, res) => {
    const schema = z.object({
      sku: z.string().min(2).max(64),
      name: z.string().min(2).max(160),
      brand: z.string().min(1).max(80),
      modelNumber: z.string().max(80).optional().default(''),
      categorySlug: z.string().min(2).max(80),
      subcategory: z.string().max(80).optional().default(''),
      buyingPrice: z.number().min(0),
      sellingPrice: z.number().min(0),
      originalPrice: z.number().min(0).optional(),
      stockQuantity: z.number().int().min(0),
      lowStockThreshold: z.number().int().min(0).optional().default(5),
      supplierName: z.string().max(120).optional().default(''),
      shortDescription: z.string().max(500).optional().default(''),
      warranty: z.string().max(120).optional().default('12 Months Official Warranty'),
      specs: z.array(z.object({ label: z.string(), value: z.string() })).optional().default([]),
      variations: z.array(z.object({ name: z.string(), options: z.array(z.string()) })).optional().default([]),
      compatibleCategories: z.array(z.string()).optional().default([]),
      primaryImage: z.string().min(1).max(2000),
      images: z.array(z.string().max(2000)).optional(),
      isNewArrival: z.boolean().optional().default(true),
      isBestSeller: z.boolean().optional().default(false),
      isFeatured: z.boolean().optional().default(false),
      isSpecialOffer: z.boolean().optional().default(false),
      isTrending: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid product fields' });
      return;
    }
    const badUrl = findTransientMediaUrl([parsed.data.primaryImage, parsed.data.images]);
    if (badUrl) {
      res.status(400).json({ error: 'Please upload images using the media uploader instead of temporary local or blob URLs.' });
      return;
    }
    const now = new Date().toISOString();
    const slug = `${parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${crypto.randomInt(100, 999)}`;
    const product: AdminProduct = {
      id: `prod-${crypto.randomUUID()}`,
      slug,
      ...parsed.data,
      stockReceived: parsed.data.stockQuantity,
      stockSold: 0,
      images: parsed.data.images?.length ? parsed.data.images : [parsed.data.primaryImage],
      rating: 5,
      reviewCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    db.products.unshift(product);
    db.inventoryMovements.unshift({
      id: `inv-${crypto.randomUUID()}`,
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      type: 'restock',
      quantityChange: product.stockQuantity,
      previousStock: 0,
      newStock: product.stockQuantity,
      reason: 'Initial product creation',
      actor: req.adminUser!.username,
      createdAt: now,
    });
    logActivity(req.adminUser!.username, req.adminUser!.role, 'PRODUCT_CREATED', `${product.sku} - ${product.name}`);
    saveDb(db);
    emitStoreUpdate('products');
    res.status(201).json({ product });
  });

  app.put('/api/admin/products/:id', requireAdmin('products:write'), (req: AuthedRequest, res) => {
    const product = db.products.find((p) => p.id === req.params.id);
    if (!product) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const badUrl = findTransientMediaUrl([req.body.primaryImage, req.body.images]);
    if (badUrl) {
      res.status(400).json({ error: 'Temporary local or blob image URLs cannot be saved.' });
      return;
    }
    const prevStock = product.stockQuantity;
    Object.assign(product, req.body, { id: product.id, updatedAt: new Date().toISOString() });
    if (typeof req.body.stockQuantity === 'number' && req.body.stockQuantity !== prevStock) {
      db.inventoryMovements.unshift({
        id: `inv-${crypto.randomUUID()}`,
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        type: 'adjustment',
        quantityChange: req.body.stockQuantity - prevStock,
        previousStock: prevStock,
        newStock: req.body.stockQuantity,
        reason: 'Product editor stock update',
        actor: req.adminUser!.username,
        createdAt: new Date().toISOString(),
      });
    }
    logActivity(req.adminUser!.username, req.adminUser!.role, 'PRODUCT_UPDATED', `${product.sku} - ${product.name}`);
    saveDb(db);
    emitStoreUpdate('products');
    res.json({ product });
  });

  app.delete('/api/admin/products/:id', requireAdmin('products:write'), (req: AuthedRequest, res) => {
    const idx = db.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const [removed] = db.products.splice(idx, 1);
    logActivity(req.adminUser!.username, req.adminUser!.role, 'PRODUCT_DELETED', `${removed.sku} - ${removed.name}`);
    saveDb(db);
    emitStoreUpdate('products');
    res.json({ ok: true });
  });

  app.post('/api/admin/products/bulk', requireAdmin('products:write'), (req: AuthedRequest, res) => {
    const itemSchema = z.object({
      sku: z.string().min(2).max(64),
      name: z.string().min(2).max(160),
      brand: z.string().min(1).max(80).optional().default('Plug Me'),
      modelNumber: z.string().max(80).optional().default(''),
      categorySlug: z.string().min(2).max(80).optional().default('smartphones-accessories'),
      subcategory: z.string().max(80).optional().default(''),
      buyingPrice: z.number().min(0),
      sellingPrice: z.number().min(0),
      originalPrice: z.number().min(0).optional(),
      stockQuantity: z.number().int().min(0).optional().default(0),
      lowStockThreshold: z.number().int().min(0).optional().default(5),
      supplierName: z.string().max(120).optional().default(''),
      shortDescription: z.string().max(500).optional().default(''),
      warranty: z.string().max(120).optional().default('12 Months Official Warranty'),
      primaryImage: z
        .string()
        .max(500)
        .optional()
        .default('/src/assets/images/hero_smartphones_flagship_1797334107300.jpg'),
    });
    const schema = z.object({ products: z.array(itemSchema).min(1).max(200) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide an array of valid product rows (max 200 per upload).' });
      return;
    }
    const now = new Date().toISOString();
    let created = 0;
    let updated = 0;
    for (const row of parsed.data.products) {
      const existing = db.products.find((p) => p.sku.toLowerCase() === row.sku.trim().toLowerCase());
      if (existing) {
        existing.name = row.name.trim();
        existing.brand = row.brand.trim();
        existing.buyingPrice = row.buyingPrice;
        existing.sellingPrice = row.sellingPrice;
        if (row.originalPrice) existing.originalPrice = row.originalPrice;
        existing.stockQuantity = row.stockQuantity;
        existing.updatedAt = now;
        updated += 1;
      } else {
        const slug = `${row.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${crypto.randomInt(100, 999)}`;
        const prod: AdminProduct = {
          id: `prod-${crypto.randomUUID()}`,
          slug,
          sku: row.sku.trim(),
          name: row.name.trim(),
          brand: row.brand.trim(),
          modelNumber: row.modelNumber.trim(),
          categorySlug: row.categorySlug,
          subcategory: row.subcategory,
          buyingPrice: row.buyingPrice,
          sellingPrice: row.sellingPrice,
          originalPrice: row.originalPrice,
          stockQuantity: row.stockQuantity,
          stockReceived: row.stockQuantity,
          stockSold: 0,
          lowStockThreshold: row.lowStockThreshold,
          supplierName: row.supplierName,
          shortDescription: row.shortDescription,
          specs: [],
          warranty: row.warranty,
          variations: [],
          compatibleCategories: [],
          primaryImage: row.primaryImage,
          images: [row.primaryImage],
          isNewArrival: true,
          isBestSeller: false,
          isFeatured: false,
          isSpecialOffer: Boolean(row.originalPrice && row.originalPrice > row.sellingPrice),
          isTrending: false,
          rating: 5,
          reviewCount: 0,
          createdAt: now,
          updatedAt: now,
        };
        db.products.unshift(prod);
        created += 1;
      }
    }
    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'PRODUCTS_BULK_IMPORTED',
      `Created ${created}, updated ${updated} products`,
    );
    saveDb(db);
    emitStoreUpdate('products');
    res.status(201).json({ created, updated });
  });

  // --- Categories Management ---
  app.post('/api/admin/categories', requireAdmin('categories:write'), (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().min(2).max(100),
      description: z.string().max(300).optional().default(''),
      subcategories: z.array(z.string()).max(30).optional().default([]),
      imageUrl: z.string().max(2000).optional(),
      iconImageUrl: z.string().max(2000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid category payload' });
      return;
    }
    if (findTransientMediaUrl([parsed.data.imageUrl, parsed.data.iconImageUrl])) {
      res.status(400).json({ error: 'Temporary local or blob category image URLs cannot be saved.' });
      return;
    }
    const slug = parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const cat: Category = {
      id: `cat-${crypto.randomUUID()}`,
      slug,
      name: parsed.data.name,
      description: parsed.data.description,
      subcategories: parsed.data.subcategories,
      imageUrl: parsed.data.imageUrl?.trim() || undefined,
      iconImageUrl: parsed.data.iconImageUrl?.trim() || undefined,
      sortOrder: db.categories.length + 1,
    };
    db.categories.push(cat);
    logActivity(req.adminUser!.username, req.adminUser!.role, 'CATEGORY_CREATED', cat.name);
    saveDb(db);
    emitStoreUpdate('categories');
    res.status(201).json({ category: cat });
  });

  app.put('/api/admin/categories/:id', requireAdmin('categories:write'), (req: AuthedRequest, res) => {
    const cat = db.categories.find((c) => c.id === req.params.id);
    if (!cat) {
      res.status(404).json({ error: 'Category not found' });
      return;
    }
    if (findTransientMediaUrl([req.body.imageUrl, req.body.iconImageUrl])) {
      res.status(400).json({ error: 'Temporary local or blob category image URLs cannot be saved.' });
      return;
    }
    if (typeof req.body.name === 'string' && req.body.name.trim()) cat.name = req.body.name.trim();
    if (typeof req.body.description === 'string') cat.description = req.body.description;
    if (Array.isArray(req.body.subcategories)) cat.subcategories = req.body.subcategories;
    if (req.body.imageUrl !== undefined) cat.imageUrl = String(req.body.imageUrl || '').trim() || undefined;
    if (req.body.iconImageUrl !== undefined) cat.iconImageUrl = String(req.body.iconImageUrl || '').trim() || undefined;
    logActivity(req.adminUser!.username, req.adminUser!.role, 'CATEGORY_UPDATED', cat.name);
    saveDb(db);
    emitStoreUpdate('categories');
    res.json({ category: cat });
  });

  app.delete('/api/admin/categories/:id', requireAdmin('categories:write'), (req: AuthedRequest, res) => {
    const idx = db.categories.findIndex((c) => c.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Category not found' });
      return;
    }
    const [removed] = db.categories.splice(idx, 1);
    logActivity(req.adminUser!.username, req.adminUser!.role, 'CATEGORY_DELETED', removed.name);
    saveDb(db);
    emitStoreUpdate('categories');
    res.json({ ok: true });
  });

  // --- Inventory ---
  app.get('/api/admin/inventory', requireAdmin('products:read'), (_req, res) => {
    res.json({ products: db.products, movements: db.inventoryMovements });
  });

  app.post('/api/admin/inventory/adjust', requireAdmin('inventory:write'), (req: AuthedRequest, res) => {
    const schema = z.object({
      productId: z.string().min(1),
      quantityChange: z.number().int(),
      type: z.enum(['restock', 'adjustment', 'return']),
      reason: z.string().min(2).max(200),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid stock adjustment request' });
      return;
    }
    const product = db.products.find((p) => p.id === parsed.data.productId);
    if (!product) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const prev = product.stockQuantity;
    const next = Math.max(0, prev + parsed.data.quantityChange);
    product.stockQuantity = next;
    if (parsed.data.type === 'restock' && parsed.data.quantityChange > 0) {
      product.stockReceived += parsed.data.quantityChange;
    }
    product.updatedAt = new Date().toISOString();
    const movement: InventoryMovement = {
      id: `inv-${crypto.randomUUID()}`,
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      type: parsed.data.type,
      quantityChange: next - prev,
      previousStock: prev,
      newStock: next,
      reason: parsed.data.reason,
      actor: req.adminUser!.username,
      createdAt: product.updatedAt,
    };
    db.inventoryMovements.unshift(movement);
    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'INVENTORY_ADJUSTED',
      `${product.sku}: ${prev} -> ${next} (${parsed.data.reason})`,
    );
    saveDb(db);
    res.json({ product, movement });
  });

  // --- Orders & Deliveries ---
  app.get('/api/admin/orders', requireAdmin('orders:read'), (_req, res) => {
    res.json({ orders: db.orders });
  });

  app.patch('/api/admin/orders/:id', requireAdmin('orders:write'), (req: AuthedRequest, res) => {
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const now = new Date().toISOString();
    const prevOrderStatus = order.orderStatus;

    if (req.body.orderStatus) {
      order.orderStatus = req.body.orderStatus as OrderStatus;
      if (order.orderStatus !== prevOrderStatus) {
        order.trackingHistory.push({
          status: order.orderStatus,
          note: req.body.statusNote || `Updated to ${order.orderStatus} by ${req.adminUser!.username}`,
          timestamp: now,
        });
        if (
          (order.orderStatus === 'Cancelled' || order.orderStatus === 'Refunded') &&
          prevOrderStatus !== 'Cancelled' &&
          prevOrderStatus !== 'Refunded'
        ) {
          for (const item of order.items) {
            if (item.flashSaleCampaignId) {
              const camp = db.flashSales.find((c) => c.id === item.flashSaleCampaignId);
              const entry = camp?.items.find((i) => i.productId === item.productId);
              if (entry) {
                entry.soldQty = Math.max(0, (entry.soldQty || 0) - item.quantity);
              }
            }
          }
        }
      }
    }
    if (req.body.deliveryPaymentStatus) {
      order.deliveryPaymentStatus = req.body.deliveryPaymentStatus as DeliveryPaymentStatus;
    }
    if (req.body.deliveryCompletionStatus) {
      order.deliveryCompletionStatus = req.body.deliveryCompletionStatus as DeliveryCompletionStatus;
    }
    if (typeof req.body.assignedRider === 'string') {
      order.assignedRider = req.body.assignedRider;
    }
    if (typeof req.body.deliveryNotes === 'string') {
      order.deliveryNotes = req.body.deliveryNotes;
    }
    if (req.body.paymentStatus) {
      const wasPaid = order.paymentStatus === 'Confirmed';
      order.paymentStatus = req.body.paymentStatus as PaymentStatus;
      if (order.paymentStatus === 'Confirmed' && !wasPaid) {
        deductInventoryForOrder(order, req.adminUser!.username);
      }
      const payRec = db.payments.find((p) => p.orderNumber === order.orderNumber);
      if (payRec) {
        payRec.status = order.paymentStatus;
        payRec.updatedAt = now;
      }
    }
    order.updatedAt = now;
    syncOrderToSalesRegister(order);
    logActivity(req.adminUser!.username, req.adminUser!.role, 'ORDER_UPDATED', `Order ${order.orderNumber}`);
    saveDb(db);
    res.json({ order });
  });

  app.patch('/api/admin/deliveries/:orderId', requireAdmin(['deliveries:write', 'orders:write']), (req: AuthedRequest, res) => {
    const order = db.orders.find((o) => o.id === req.params.orderId);
    if (!order) {
      res.status(404).json({ error: 'Delivery record not found' });
      return;
    }
    const now = new Date().toISOString();
    const notes: string[] = [];

    const nextDate = typeof req.body.scheduledDeliveryDate === 'string'
      ? req.body.scheduledDeliveryDate.trim()
      : order.scheduledDeliveryDate;
    const nextSlot = typeof req.body.scheduledDeliverySlot === 'string'
      ? req.body.scheduledDeliverySlot.trim()
      : order.scheduledDeliverySlot;

    const slotChanged =
      (nextDate && nextDate !== order.scheduledDeliveryDate) ||
      (nextSlot && nextSlot !== order.scheduledDeliverySlot);

    if (slotChanged && nextDate && nextSlot) {
      // Capacity check excluding this order itself
      const otherOrders = db.orders.filter((o) => o.id !== order.id);
      const occupancy = buildSlotOccupancyMap(otherOrders);
      const existingCount = occupancy[`${nextDate}|${nextSlot}`] || 0;
      const cap = Math.max(1, db.deliveryHours.maxDeliveriesPerSlot || 8);
      if (existingCount >= cap && !req.body.forceOverride) {
        res.status(409).json({
          error: `Slot ${nextSlot} on ${nextDate} has reached capacity (${cap}/${cap}). Choose another slot.`,
        });
        return;
      }
      order.scheduledDeliveryDate = nextDate;
      order.scheduledDeliverySlot = nextSlot;
      order.estimatedDelivery = `${formatYmdNice(nextDate, getNairobiNow().ymd)} (${nextDate}), ${nextSlot} EAT`;
      notes.push(`Delivery rescheduled to ${nextDate} (${nextSlot} EAT)`);
    }

    if (req.body.deliveryScheduleStatus) {
      const nextSchedStatus = req.body.deliveryScheduleStatus as DeliveryScheduleStatus;
      order.deliveryScheduleStatus = nextSchedStatus;
      if (nextSchedStatus === 'Out for Delivery') {
        order.deliveryCompletionStatus = 'Out for Delivery';
        order.orderStatus = 'Out for Delivery';
      } else if (nextSchedStatus === 'Delivered') {
        order.deliveryCompletionStatus = 'Delivered';
        order.orderStatus = 'Delivered';
      } else if (nextSchedStatus === 'Confirmed' && order.orderStatus === 'Order Received') {
        order.orderStatus = 'Processing';
      } else if (nextSchedStatus === 'Cancelled') {
        order.deliveryCompletionStatus = 'Not Dispatched';
      }
      notes.push(`Slot status set to ${nextSchedStatus}`);
    }

    if (req.body.deliveryPaymentStatus) {
      order.deliveryPaymentStatus = req.body.deliveryPaymentStatus as DeliveryPaymentStatus;
    }
    if (req.body.deliveryCompletionStatus) {
      order.deliveryCompletionStatus = req.body.deliveryCompletionStatus as DeliveryCompletionStatus;
      if (order.deliveryCompletionStatus === 'Dispatched') order.orderStatus = 'Dispatched';
      if (order.deliveryCompletionStatus === 'Out for Delivery') {
        order.orderStatus = 'Out for Delivery';
        order.deliveryScheduleStatus = 'Out for Delivery';
      }
      if (order.deliveryCompletionStatus === 'Delivered') {
        order.orderStatus = 'Delivered';
        order.deliveryScheduleStatus = 'Delivered';
      }
      notes.push(`Delivery progress: ${order.deliveryCompletionStatus}`);
    }
    if (typeof req.body.assignedRider === 'string') order.assignedRider = req.body.assignedRider;
    if (typeof req.body.deliveryNotes === 'string') order.deliveryNotes = req.body.deliveryNotes;

    if (notes.length > 0) {
      order.trackingHistory.push({
        status: order.orderStatus,
        note: notes.join(' · '),
        timestamp: now,
      });
    }
    order.updatedAt = now;
    syncOrderToSalesRegister(order);
    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'DELIVERY_UPDATED',
      `Order ${order.orderNumber}: ${order.deliveryScheduleStatus || order.deliveryCompletionStatus}`,
    );
    saveDb(db);
    res.json({ order });
  });

  // --- Live Sales & Daily Sales Document Management ---
  function normalizePaymentMode(raw: unknown): SaleRecord['paymentMode'] {
    const s = String(raw || '').trim().toLowerCase();
    if (s.includes('mpesa') || s.includes('m-pesa') || s.includes('till') || s.includes('paybill')) return 'M-Pesa';
    if (s.includes('card') || s.includes('visa') || s.includes('master')) return 'Card';
    if (s.includes('bank') || s.includes('eft') || s.includes('rtgs')) return 'Bank';
    return 'Cash';
  }

  function normalizeOrderStatus(raw: unknown): OrderStatus {
    const s = String(raw || '').trim().toLowerCase();
    if (s.includes('cancel')) return 'Cancelled';
    if (s.includes('refund')) return 'Refunded';
    if (s.includes('pending') && !s.includes('confirm')) return 'Payment Pending';
    if (s.includes('confirm') || s.includes('paid')) return 'Payment Confirmed';
    if (s.includes('process')) return 'Processing';
    if (s.includes('pack')) return 'Packed';
    if (s.includes('dispatch')) return 'Dispatched';
    if (s.includes('transit') || s.includes('out for')) return 'Out for Delivery';
    return 'Delivered';
  }

  function parseCurrencyNumber(raw: unknown): number {
    if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
    const cleaned = String(raw ?? '')
      .replace(/kes|ksh|shs|,/gi, '')
      .trim();
    const num = Number(cleaned);
    return Number.isFinite(num) ? Math.max(0, num) : 0;
  }

  function parseIsoDateOrFallback(raw: unknown, fallbackDate: string): string {
    const s = String(raw ?? '').trim();
    if (s) {
      const d = new Date(s);
      if (!Number.isNaN(d.getTime()) && d.getFullYear() >= 2000 && d.getFullYear() <= 2100) {
        return d.toISOString();
      }
    }
    return new Date(`${fallbackDate}T12:00:00.000Z`).toISOString();
  }

  function matchCatalogProduct(nameOrSku: string): AdminProduct | undefined {
    const q = nameOrSku.trim().toLowerCase();
    if (!q) return undefined;
    return (
      db.products.find((p) => p.sku.toLowerCase() === q) ||
      db.products.find((p) => p.name.toLowerCase() === q) ||
      db.products.find((p) => p.name.toLowerCase().includes(q) || q.includes(p.name.toLowerCase()))
    );
  }

  function getCategoryDisplayName(slugOrName: string): string {
    const found = db.categories.find(
      (c) => c.slug === slugOrName || c.name.toLowerCase() === slugOrName.toLowerCase(),
    );
    return found ? found.name : slugOrName || 'Electronics';
  }

  function checkSaleDuplicate(candidate: {
    transactionId?: string;
    dateTime: string;
    customerName: string;
    productName: string;
    quantity: number;
    sellingPrice: number;
  }): { isDuplicate: boolean; reason?: string } {
    const txnClean = (candidate.transactionId || '').trim().toLowerCase();
    const dateDay = candidate.dateTime.slice(0, 10);
    const custClean = candidate.customerName.trim().toLowerCase();
    const prodClean = candidate.productName.trim().toLowerCase();
    const total = candidate.sellingPrice * candidate.quantity;

    for (const existing of db.sales) {
      if (
        txnClean &&
        ((existing.transactionId && existing.transactionId.toLowerCase() === txnClean) ||
          existing.orderNumber.toLowerCase() === txnClean ||
          (existing.mpesaCode && existing.mpesaCode.toLowerCase() === txnClean))
      ) {
        return { isDuplicate: true, reason: `Matches existing Transaction ID ${existing.transactionId || existing.orderNumber}` };
      }
      if (
        existing.createdAt.slice(0, 10) === dateDay &&
        existing.customerName.trim().toLowerCase() === custClean &&
        existing.productName.trim().toLowerCase() === prodClean &&
        existing.quantity === candidate.quantity &&
        Math.abs(existing.totalSales - total) < 1
      ) {
        return { isDuplicate: true, reason: `Matches existing ${dateDay} sale for ${existing.customerName}` };
      }
    }
    return { isDuplicate: false };
  }

  function buildDraftFromRawRow(
    raw: Record<string, unknown>,
    doc: SalesDocumentRecord,
    fallbackDate: string,
    rowIndex: number,
  ) {
    const getField = (keys: string[]): unknown => {
      for (const k of keys) {
        for (const actualKey of Object.keys(raw)) {
          if (actualKey.toLowerCase().replace(/[^a-z0-9]/g, '') === k.toLowerCase().replace(/[^a-z0-9]/g, '')) {
            if (raw[actualKey] !== undefined && String(raw[actualKey]).trim() !== '') return raw[actualKey];
          }
        }
      }
      return '';
    };

    const txnRaw = String(
      getField(['transactionId', 'txnId', 'txId', 'orderNumber', 'orderNo', 'receiptNo', 'reference', 'ref']) || '',
    ).trim();
    const dateTime = parseIsoDateOrFallback(getField(['dateTime', 'date', 'saleDate', 'createdAt', 'timestamp']), fallbackDate);
    const customerName = String(getField(['customerName', 'customer', 'client', 'buyer', 'name']) || 'Walk-in Customer').trim();
    const contactNumber = String(getField(['contactNumber', 'customerContact', 'phone', 'mobile', 'tel', 'contact']) || '').trim();
    const productRaw = String(getField(['productName', 'product', 'item', 'description', 'sku']) || '').trim();
    const matchedProd = matchCatalogProduct(productRaw);
    const categoryRaw = String(getField(['productCategory', 'category', 'dept']) || '').trim();
    const productCategory = categoryRaw || (matchedProd ? getCategoryDisplayName(matchedProd.categorySlug) : 'Electronics');
    const qtyRaw = Number(getField(['quantitySold', 'quantity', 'qty', 'units']) || 1);
    const quantity = Number.isFinite(qtyRaw) && qtyRaw >= 1 ? Math.round(qtyRaw) : 1;

    let buyingPrice = parseCurrencyNumber(getField(['buyingPrice', 'unitCost', 'costPrice', 'cost']));
    if (buyingPrice === 0 && matchedProd) buyingPrice = matchedProd.buyingPrice;
    const totalBuyingRaw = parseCurrencyNumber(getField(['totalBuyingCost', 'totalCost']));
    if (buyingPrice === 0 && totalBuyingRaw > 0) buyingPrice = Math.round(totalBuyingRaw / quantity);

    let sellingPrice = parseCurrencyNumber(getField(['sellingPrice', 'unitPrice', 'price']));
    const totalSalesRaw = parseCurrencyNumber(getField(['totalSales', 'totalAmount', 'amount', 'total']));
    if (sellingPrice === 0 && totalSalesRaw > 0) sellingPrice = Math.round(totalSalesRaw / quantity);
    if (sellingPrice === 0 && matchedProd) sellingPrice = matchedProd.sellingPrice;

    const paymentMode = normalizePaymentMode(getField(['paymentMethod', 'paymentMode', 'payment', 'mode']));
    const mpesaCode = String(getField(['mpesaCode', 'mpesa', 'mpesaRef']) || '').trim().toUpperCase();
    const orderStatus = normalizeOrderStatus(getField(['orderStatus', 'status']));

    const transactionId = txnRaw || `DOC-${fallbackDate.replace(/-/g, '')}-${String(rowIndex + 1).padStart(3, '0')}`;
    const productName = matchedProd?.name || productRaw;
    const warnings: string[] = [];
    if (!productName) warnings.push('Missing product name — enter or pick a product');
    if (sellingPrice <= 0) warnings.push('Selling price is 0 — verify before importing');
    if (buyingPrice <= 0) warnings.push('Buying price not found — verify cost for accurate gross profit');

    const dup = checkSaleDuplicate({
      transactionId,
      dateTime,
      customerName,
      productName,
      quantity,
      sellingPrice,
    });

    return {
      tempId: `draft-${crypto.randomUUID()}`,
      transactionId,
      dateTime,
      customerName,
      contactNumber,
      productId: matchedProd?.id || '',
      productName,
      productCategory,
      quantity,
      buyingPrice,
      sellingPrice,
      paymentMode,
      orderStatus,
      mpesaCode,
      sourceDocId: doc.id,
      sourceFileName: doc.originalName,
      isDuplicate: dup.isDuplicate,
      duplicateReason: dup.reason,
      warnings,
      selected: Boolean(productName && sellingPrice > 0 && !dup.isDuplicate),
    };
  }

  function extractLineDraftsFromText(text: string, doc: SalesDocumentRecord, fallbackDate: string) {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 3);
    const drafts: ReturnType<typeof buildDraftFromRawRow>[] = [];

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (/^(transaction|date|customer|total|subtotal|summary|report|invoice|plug me)/i.test(line) && !/\d{3,}/.test(line)) {
        continue;
      }
      // Delimited lines (|, tab, semicolon, or CSV-like)
      const cols = line.includes('|')
        ? line.split('|').map((s) => s.trim()).filter(Boolean)
        : line.includes('\t')
          ? line.split('\t').map((s) => s.trim()).filter(Boolean)
          : line.split(',').length >= 4
            ? line.split(',').map((s) => s.trim())
            : null;

      if (cols && cols.length >= 3) {
        const numbers = cols
          .map((c) => (/^(kes|ksh)?\s*[\d,]+(\.\d{1,2})?$/i.test(c) ? parseCurrencyNumber(c) : NaN))
          .filter((n) => !Number.isNaN(n));
        if (numbers.length > 0) {
          const maybeQty = numbers.find((n) => n >= 1 && n <= 99 && Number.isInteger(n)) || 1;
          const prices = numbers.filter((n) => n > 99).sort((a, b) => a - b);
          const sellingPrice = prices.length >= 2 ? prices[prices.length - 1] : prices[0] || 0;
          const buyingPrice = prices.length >= 2 ? prices[0] : 0;
          const txnCol = cols.find((c) => /^(TXN|PM|WI|INV|REC)[-_]?\w+/i.test(c)) || '';
          const phoneCol = cols.find((c) => /(\+?254|07|01)\d{7,9}/.test(c.replace(/\s+/g, ''))) || '';
          const textCols = cols.filter(
            (c) => c !== txnCol && c !== phoneCol && Number.isNaN(Number(c.replace(/kes|ksh|,|\s/gi, ''))),
          );
          const productGuess = textCols.find((c) => matchCatalogProduct(c)) || textCols[1] || textCols[0] || '';
          const customerGuess = textCols[0] !== productGuess ? textCols[0] : 'Walk-in Customer';
          drafts.push(
            buildDraftFromRawRow(
              {
                transactionId: txnCol,
                date: fallbackDate,
                customerName: customerGuess,
                contactNumber: phoneCol,
                productName: productGuess,
                quantity: maybeQty,
                buyingPrice,
                sellingPrice,
                paymentMethod: line,
                orderStatus: line.toLowerCase().includes('cancel') ? 'Cancelled' : 'Delivered',
              },
              doc,
              fallbackDate,
              drafts.length,
            ),
          );
        }
        continue;
      }

      // Free-form line containing price / KES amount and a product match or receipt pattern
      const amountMatch = line.match(/(?:kes|ksh)\s*([\d,]+(?:\.\d{1,2})?)/i);
      if (amountMatch) {
        const amount = parseCurrencyNumber(amountMatch[1]);
        const qtyMatch = line.match(/\b(\d{1,2})\s*[x×]\b|\bqty[:\s]*(\d{1,2})\b/i);
        const qty = qtyMatch ? Math.max(1, Number(qtyMatch[1] || qtyMatch[2])) : 1;
        const unitSell = qty > 1 ? Math.round(amount / qty) : amount;
        const matchedProd = db.products.find((p) => line.toLowerCase().includes(p.name.toLowerCase()) || line.toLowerCase().includes(p.sku.toLowerCase()));
        if (amount > 0 && (matchedProd || line.length > 15)) {
          drafts.push(
            buildDraftFromRawRow(
              {
                date: fallbackDate,
                customerName: 'Walk-in Customer',
                productName: matchedProd?.name || line.replace(amountMatch[0], '').slice(0, 60).trim(),
                quantity: qty,
                buyingPrice: matchedProd?.buyingPrice || 0,
                sellingPrice: unitSell,
                paymentMethod: line,
                orderStatus: 'Delivered',
              },
              doc,
              fallbackDate,
              drafts.length,
            ),
          );
        }
      }
    }

    return drafts;
  }

  app.get('/api/admin/sales', requireAdmin('sales:read'), (_req, res) => {
    res.json({ sales: db.sales });
  });

  app.get('/api/admin/sales-documents', requireAdmin('sales:read'), (_req, res) => {
    res.json({ documents: db.salesDocuments });
  });

  app.get('/api/admin/sales-documents/:id/download', requireAdmin('sales:read'), (req, res) => {
    const doc = db.salesDocuments.find((d) => d.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Uploaded document not found' });
      return;
    }
    const resolved = path.resolve(SALES_DOCS_DIR, doc.storedFilename);
    if (!resolved.startsWith(SALES_DOCS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Stored file missing on disk' });
      return;
    }
    const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${doc.originalName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
    );
    fs.createReadStream(resolved).pipe(res);
  });

  app.delete('/api/admin/sales-documents/:id', requireAdmin('sales:write'), (req: AuthedRequest, res) => {
    const idx = db.salesDocuments.findIndex((d) => d.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    const [removed] = db.salesDocuments.splice(idx, 1);
    const resolved = path.resolve(SALES_DOCS_DIR, removed.storedFilename);
    if (resolved.startsWith(SALES_DOCS_DIR + path.sep) && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
    logActivity(req.adminUser!.username, req.adminUser!.role, 'SALES_DOCUMENT_DELETED', removed.originalName);
    saveDb(db);
    res.json({ ok: true });
  });

  app.post('/api/admin/sales-documents/upload', requireAdmin('sales:write'), async (req: AuthedRequest, res) => {
    const fileSchema = z.object({
      filename: z.string().min(1).max(200),
      mimeType: z.string().max(160).optional().default('application/octet-stream'),
      dataBase64: z.string().min(4),
      salesDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      notes: z.string().max(300).optional().default(''),
    });
    const schema = z.object({
      files: z.array(fileSchema).min(1).max(20),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide 1 to 20 valid sales documents to upload and preview.' });
      return;
    }

    const ALLOWED_EXTS = new Set(['.xlsx', '.xls', '.csv', '.pdf', '.docx', '.jpg', '.jpeg', '.png', '.webp']);
    const createdDocs: SalesDocumentRecord[] = [];
    const allDrafts: ReturnType<typeof buildDraftFromRawRow>[] = [];
    const todayIso = new Date().toISOString().slice(0, 10);

    for (const f of parsed.data.files) {
      const ext = path.extname(f.filename).toLowerCase();
      if (!ALLOWED_EXTS.has(ext)) {
        res.status(400).json({
          error: `Unsupported file type "${ext}". Supported: .xlsx, .xls, .csv, .pdf, .docx, .jpg, .png, .webp`,
        });
        return;
      }
      const cleanB64 = f.dataBase64.includes('base64,') ? f.dataBase64.split('base64,')[1] : f.dataBase64;
      const buf = Buffer.from(cleanB64, 'base64');
      if (buf.length === 0 || buf.length > 15 * 1024 * 1024) {
        res.status(413).json({ error: `File "${f.filename}" must be non-empty and under 15MB.` });
        return;
      }

      const fileType: SalesDocumentRecord['fileType'] =
        ext === '.csv'
          ? 'csv'
          : ext === '.xlsx' || ext === '.xls'
            ? 'excel'
            : ext === '.pdf'
              ? 'pdf'
              : ext === '.docx'
                ? 'docx'
                : 'image';

      const docId = `doc-${crypto.randomUUID()}`;
      const safeStem = path.basename(f.filename, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
      const storedFilename = `${safeStem}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}${ext}`;
      const resolved = path.resolve(SALES_DOCS_DIR, storedFilename);
      if (!resolved.startsWith(SALES_DOCS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid filename path' });
        return;
      }
      fs.writeFileSync(resolved, buf);

      const salesDate = f.salesDate || todayIso;
      const docRecord: SalesDocumentRecord = {
        id: docId,
        originalName: path.basename(f.filename),
        storedFilename,
        mimeType: f.mimeType || 'application/octet-stream',
        sizeBytes: buf.length,
        fileType,
        salesDate,
        uploadedBy: req.adminUser!.username,
        uploadedAt: new Date().toISOString(),
        extractedCount: 0,
        importedCount: 0,
        status: 'pending_review',
        notes: f.notes,
      };

      let docDrafts: ReturnType<typeof buildDraftFromRawRow>[] = [];
      try {
        if (fileType === 'excel' || fileType === 'csv') {
          const wb = XLSX.read(buf, { type: 'buffer', cellDates: true });
          for (const sheetName of wb.SheetNames) {
            const sheet = wb.Sheets[sheetName];
            const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
            for (const row of rows) {
              const hasAnyValue = Object.values(row).some((v) => String(v).trim() !== '');
              if (!hasAnyValue) continue;
              docDrafts.push(buildDraftFromRawRow(row, docRecord, salesDate, docDrafts.length));
            }
          }
        } else if (fileType === 'docx') {
          const htmlRes = await mammoth.convertToHtml({ buffer: buf });
          const html = htmlRes.value || '';
          const tableRows: Record<string, unknown>[] = [];
          const trMatches = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
          if (trMatches.length >= 2) {
            const parseCells = (trHtml: string) =>
              [...trHtml.matchAll(/<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>/gi)].map((m) =>
                m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
              );
            const headers = parseCells(trMatches[0][1]);
            for (let rIdx = 1; rIdx < trMatches.length; rIdx += 1) {
              const cells = parseCells(trMatches[rIdx][1]);
              if (cells.some(Boolean)) {
                const rowObj: Record<string, unknown> = {};
                headers.forEach((h, i) => {
                  if (h) rowObj[h] = cells[i] ?? '';
                });
                tableRows.push(rowObj);
              }
            }
          }
          if (tableRows.length > 0) {
            docDrafts = tableRows.map((row, idx) => buildDraftFromRawRow(row, docRecord, salesDate, idx));
          } else {
            const textRes = await mammoth.extractRawText({ buffer: buf });
            docDrafts = extractLineDraftsFromText(textRes.value || '', docRecord, salesDate);
          }
        } else if (fileType === 'pdf') {
          const pdfRes = await extractPdfText(new Uint8Array(buf), { mergePages: true });
          const text = Array.isArray(pdfRes.text) ? pdfRes.text.join('\n') : String(pdfRes.text || '');
          docDrafts = extractLineDraftsFromText(text, docRecord, salesDate);
        }
      } catch {
        docDrafts = [];
      }

      if (docDrafts.length === 0) {
        docDrafts = [
          {
            tempId: `draft-${crypto.randomUUID()}`,
            transactionId: `DOC-${salesDate.replace(/-/g, '')}-${crypto.randomInt(100, 999)}`,
            dateTime: `${salesDate}T12:00:00.000Z`,
            customerName: 'Walk-in Customer',
            contactNumber: '',
            productId: '',
            productName: '',
            productCategory: 'Electronics',
            quantity: 1,
            buyingPrice: 0,
            sellingPrice: 0,
            paymentMode: 'M-Pesa',
            orderStatus: 'Delivered',
            mpesaCode: '',
            sourceDocId: docRecord.id,
            sourceFileName: docRecord.originalName,
            isDuplicate: false,
            duplicateReason: undefined,
            warnings: [
              fileType === 'image'
                ? 'Receipt/Invoice image stored — enter or verify line item details before importing.'
                : 'No structured rows auto-detected — enter line item details below or keep attached as reference.',
            ],
            selected: false,
          },
        ];
      }

      docRecord.extractedCount = docDrafts.length;
      db.salesDocuments.unshift(docRecord);
      createdDocs.push(docRecord);
      allDrafts.push(...docDrafts);
    }

    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'SALES_DOCUMENTS_UPLOADED',
      `Uploaded ${createdDocs.length} sales document(s) for preview`,
    );
    saveDb(db);
    res.status(201).json({ documents: createdDocs, drafts: allDrafts });
  });

  app.post('/api/admin/sales/import', requireAdmin('sales:write'), (req: AuthedRequest, res) => {
    const rowSchema = z.object({
      transactionId: z.string().min(1).max(80),
      dateTime: z.string().min(4).max(60),
      customerName: z.string().min(1).max(120),
      contactNumber: z.string().max(40).optional().default(''),
      productId: z.string().max(120).optional().default(''),
      productName: z.string().min(1).max(160),
      productCategory: z.string().max(100).optional().default('Electronics'),
      quantity: z.number().int().min(1),
      buyingPrice: z.number().min(0),
      sellingPrice: z.number().min(0),
      paymentMode: z.enum(['M-Pesa', 'Cash', 'Card', 'Bank']),
      orderStatus: z.string().optional().default('Delivered'),
      mpesaCode: z.string().max(40).optional().default(''),
      sourceDocId: z.string().max(120).optional(),
      sourceFileName: z.string().max(200).optional(),
    });
    const schema = z.object({
      rows: z.array(rowSchema).min(1).max(300),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'All selected rows must include Transaction ID, Customer Name, Product Name, Quantity (>=1), Buying Price, and Selling Price.' });
      return;
    }

    const imported: SaleRecord[] = [];
    const skippedDuplicates: Array<{ transactionId: string; reason: string }> = [];
    const now = new Date().toISOString();

    for (const r of parsed.data.rows) {
      const dup = checkSaleDuplicate({
        transactionId: r.transactionId,
        dateTime: r.dateTime,
        customerName: r.customerName,
        productName: r.productName,
        quantity: r.quantity,
        sellingPrice: r.sellingPrice,
      });
      if (dup.isDuplicate) {
        skippedDuplicates.push({ transactionId: r.transactionId, reason: dup.reason || 'Duplicate transaction' });
        continue;
      }

      const catalogProd =
        (r.productId ? db.products.find((p) => p.id === r.productId) : undefined) ||
        matchCatalogProduct(r.productName);
      const totalBuyingCost = r.buyingPrice * r.quantity;
      const totalSales = r.sellingPrice * r.quantity;
      const grossProfit = totalSales - totalBuyingCost;
      const orderStatus = normalizeOrderStatus(r.orderStatus);
      const docRef = r.sourceDocId ? db.salesDocuments.find((d) => d.id === r.sourceDocId) : undefined;

      const sale: SaleRecord = {
        id: `sale-${crypto.randomUUID()}`,
        transactionId: r.transactionId.trim(),
        orderNumber: r.transactionId.trim(),
        customerName: r.customerName.trim(),
        contactNumber: r.contactNumber.trim() || 'Walk-in',
        productId: catalogProd?.id || '',
        productName: catalogProd?.name || r.productName.trim(),
        productCategory: r.productCategory.trim() || (catalogProd ? getCategoryDisplayName(catalogProd.categorySlug) : 'Electronics'),
        sku: catalogProd?.sku || 'DOC-IMPORT',
        buyingPrice: r.buyingPrice,
        sellingPrice: r.sellingPrice,
        quantity: r.quantity,
        totalBuyingCost,
        totalSales,
        grossProfit,
        paymentMode: r.paymentMode,
        mpesaCode: (r.mpesaCode || '').trim().toUpperCase(),
        deliveryCost: 0,
        deliveryCostPaid: 'Yes',
        deliveryDone: orderStatus === 'Delivered' ? 'Yes' : 'No',
        orderStatus,
        source: 'document_import',
        attachmentDocId: docRef?.id,
        attachmentName: docRef?.originalName || r.sourceFileName,
        attachmentUrl: docRef ? `/api/admin/sales-documents/${docRef.id}/download` : undefined,
        createdAt: parseIsoDateOrFallback(r.dateTime, now.slice(0, 10)),
        updatedAt: now,
      };

      const isConfirmed = !['Cancelled', 'Refunded', 'Payment Pending'].includes(orderStatus);
      if (catalogProd && isConfirmed) {
        const prevStock = catalogProd.stockQuantity;
        catalogProd.stockQuantity = Math.max(0, prevStock - r.quantity);
        catalogProd.stockSold += r.quantity;
        catalogProd.updatedAt = now;
        db.inventoryMovements.unshift({
          id: `inv-${crypto.randomUUID()}`,
          productId: catalogProd.id,
          sku: catalogProd.sku,
          productName: catalogProd.name,
          type: 'sale_deduction',
          quantityChange: -r.quantity,
          previousStock: prevStock,
          newStock: catalogProd.stockQuantity,
          reason: `Document Import ${sale.transactionId}`,
          actor: req.adminUser!.username,
          createdAt: now,
        });
      }

      if (docRef) {
        docRef.importedCount += 1;
        docRef.status = 'imported';
      }

      db.sales.unshift(sale);
      imported.push(sale);
    }

    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'SALES_DOCUMENT_IMPORTED',
      `Imported ${imported.length} transaction(s); skipped ${skippedDuplicates.length} duplicate(s)`,
    );
    saveDb(db);
    res.status(201).json({ imported, skippedDuplicates });
  });

  app.post('/api/admin/sales', requireAdmin('sales:write'), (req: AuthedRequest, res) => {
    const schema = z.object({
      customerName: z.string().min(1).max(120),
      contactNumber: z.string().min(3).max(24),
      productId: z.string().min(1),
      buyingPrice: z.number().min(0),
      sellingPrice: z.number().min(0),
      quantity: z.number().int().min(1),
      paymentMode: z.enum(['M-Pesa', 'Cash', 'Card', 'Bank']),
      mpesaCode: z.string().max(40).optional().default(''),
      deliveryCost: z.number().min(0).optional().default(0),
      deliveryCostPaid: z.enum(['Yes', 'No', 'Partial']).optional().default('Yes'),
      deliveryDone: z.enum(['Yes', 'No', 'In Transit']).optional().default('Yes'),
      orderStatus: z.string().optional().default('Delivered'),
      attachmentDocId: z.string().max(120).optional(),
      createdAt: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid sale fields' });
      return;
    }
    const product = db.products.find((p) => p.id === parsed.data.productId);
    if (!product) {
      res.status(404).json({ error: 'Selected product not found in inventory' });
      return;
    }
    if (product.stockQuantity < parsed.data.quantity) {
      res.status(409).json({
        error: `Insufficient stock for ${product.name}. Remaining: ${product.stockQuantity}.`,
      });
      return;
    }

    const totalBuyingCost = parsed.data.buyingPrice * parsed.data.quantity;
    const totalSales = parsed.data.sellingPrice * parsed.data.quantity;
    const grossProfit = totalSales - totalBuyingCost;
    const now = new Date().toISOString();
    const saleTimestamp = parsed.data.createdAt
      ? parseIsoDateOrFallback(parsed.data.createdAt, now.slice(0, 10))
      : now;
    const walkInNumber = `WI-${saleTimestamp.slice(0, 10).replace(/-/g, '')}-${crypto.randomInt(1000, 9999)}`;
    const docRef = parsed.data.attachmentDocId
      ? db.salesDocuments.find((d) => d.id === parsed.data.attachmentDocId)
      : undefined;

    const sale: SaleRecord = {
      id: `sale-${crypto.randomUUID()}`,
      transactionId: parsed.data.mpesaCode.trim().toUpperCase() || walkInNumber,
      orderNumber: walkInNumber,
      customerName: parsed.data.customerName.trim(),
      contactNumber: parsed.data.contactNumber.trim(),
      productId: product.id,
      productName: product.name,
      productCategory: getCategoryDisplayName(product.categorySlug),
      sku: product.sku,
      buyingPrice: parsed.data.buyingPrice,
      sellingPrice: parsed.data.sellingPrice,
      quantity: parsed.data.quantity,
      totalBuyingCost,
      totalSales,
      grossProfit,
      paymentMode: parsed.data.paymentMode,
      mpesaCode: parsed.data.mpesaCode.trim().toUpperCase(),
      deliveryCost: parsed.data.deliveryCost,
      deliveryCostPaid: parsed.data.deliveryCostPaid,
      deliveryDone: parsed.data.deliveryDone,
      orderStatus: parsed.data.orderStatus as OrderStatus,
      source: 'walk_in',
      attachmentDocId: docRef?.id,
      attachmentName: docRef?.originalName,
      attachmentUrl: docRef ? `/api/admin/sales-documents/${docRef.id}/download` : undefined,
      createdAt: saleTimestamp,
      updatedAt: now,
    };

    const prevStock = product.stockQuantity;
    product.stockQuantity = Math.max(0, prevStock - parsed.data.quantity);
    product.stockSold += parsed.data.quantity;
    product.updatedAt = now;

    db.inventoryMovements.unshift({
      id: `inv-${crypto.randomUUID()}`,
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      type: 'sale_deduction',
      quantityChange: -parsed.data.quantity,
      previousStock: prevStock,
      newStock: product.stockQuantity,
      reason: `Walk-in / Manual Sale ${walkInNumber}`,
      actor: req.adminUser!.username,
      createdAt: now,
    });

    db.sales.unshift(sale);
    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'SALE_RECORDED',
      `${walkInNumber} - ${product.name} x${parsed.data.quantity} (KES ${totalSales.toLocaleString()})`,
    );
    saveDb(db);
    res.status(201).json({ sale });
  });

  app.patch('/api/admin/sales/:id', requireAdmin('sales:write'), (req: AuthedRequest, res) => {
    const sale = db.sales.find((s) => s.id === req.params.id);
    if (!sale) {
      res.status(404).json({ error: 'Sale record not found' });
      return;
    }
    if (typeof req.body.transactionId === 'string' && req.body.transactionId.trim()) {
      sale.transactionId = req.body.transactionId.trim();
    }
    if (typeof req.body.createdAt === 'string' && !Number.isNaN(new Date(req.body.createdAt).getTime())) {
      sale.createdAt = new Date(req.body.createdAt).toISOString();
    }
    if (typeof req.body.customerName === 'string' && req.body.customerName.trim()) {
      sale.customerName = req.body.customerName.trim();
    }
    if (typeof req.body.contactNumber === 'string') {
      sale.contactNumber = req.body.contactNumber.trim();
    }
    if (typeof req.body.productName === 'string' && req.body.productName.trim()) {
      sale.productName = req.body.productName.trim();
    }
    if (typeof req.body.productCategory === 'string' && req.body.productCategory.trim()) {
      sale.productCategory = req.body.productCategory.trim();
    }
    if (typeof req.body.sellingPrice === 'number' && req.body.sellingPrice >= 0) {
      sale.sellingPrice = req.body.sellingPrice;
    }
    if (typeof req.body.buyingPrice === 'number' && req.body.buyingPrice >= 0) {
      sale.buyingPrice = req.body.buyingPrice;
    }
    if (typeof req.body.quantity === 'number' && req.body.quantity >= 1) {
      sale.quantity = Math.round(req.body.quantity);
    }
    sale.totalBuyingCost = sale.buyingPrice * sale.quantity;
    sale.totalSales = sale.sellingPrice * sale.quantity;
    sale.grossProfit = sale.totalSales - sale.totalBuyingCost;
    if (req.body.paymentMode && ['M-Pesa', 'Cash', 'Card', 'Bank'].includes(req.body.paymentMode)) {
      sale.paymentMode = req.body.paymentMode;
    }
    if (req.body.deliveryCostPaid) sale.deliveryCostPaid = req.body.deliveryCostPaid;
    if (req.body.deliveryDone) sale.deliveryDone = req.body.deliveryDone;
    if (typeof req.body.deliveryCost === 'number' && req.body.deliveryCost >= 0) {
      sale.deliveryCost = req.body.deliveryCost;
    }
    if (req.body.mpesaCode !== undefined) sale.mpesaCode = String(req.body.mpesaCode).toUpperCase();
    if (req.body.orderStatus) sale.orderStatus = req.body.orderStatus;
    if (typeof req.body.attachmentDocId === 'string') {
      const docRef = db.salesDocuments.find((d) => d.id === req.body.attachmentDocId);
      if (docRef) {
        sale.attachmentDocId = docRef.id;
        sale.attachmentName = docRef.originalName;
        sale.attachmentUrl = `/api/admin/sales-documents/${docRef.id}/download`;
      }
    }
    if (typeof req.body.notes === 'string') sale.notes = req.body.notes;
    sale.updatedAt = new Date().toISOString();

    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'SALE_UPDATED',
      sale.transactionId || sale.orderNumber,
    );
    saveDb(db);
    res.json({ sale });
  });

  app.delete('/api/admin/sales/:id', requireAdmin('sales:write'), (req: AuthedRequest, res) => {
    const idx = db.sales.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Sale record not found' });
      return;
    }
    const [removed] = db.sales.splice(idx, 1);
    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'SALE_DELETED',
      `${removed.transactionId || removed.orderNumber} (${removed.productName})`,
    );
    saveDb(db);
    res.json({ ok: true });
  });

  // --- M-Pesa Payments & Customers & Reports ---
  app.get('/api/admin/payments', requireAdmin('payments:read'), (_req, res) => {
    res.json({ payments: db.payments });
  });

  app.patch('/api/admin/payments/:id', requireAdmin('orders:write'), (req: AuthedRequest, res) => {
    const payment = db.payments.find((p) => p.id === req.params.id);
    if (!payment) {
      res.status(404).json({ error: 'Payment record not found' });
      return;
    }
    const nextStatus = req.body.status as PaymentStatus;
    if (!['Awaiting Payment', 'Pending Verification', 'Confirmed', 'Failed', 'Refunded'].includes(nextStatus)) {
      res.status(400).json({ error: 'Invalid payment status' });
      return;
    }
    const now = new Date().toISOString();
    payment.status = nextStatus;
    if (typeof req.body.mpesaCode === 'string') payment.mpesaCode = req.body.mpesaCode.trim().toUpperCase();
    payment.updatedAt = now;

    const order = db.orders.find((o) => o.orderNumber === payment.orderNumber);
    if (order) {
      const wasPaid = order.paymentStatus === 'Confirmed';
      order.paymentStatus = nextStatus;
      if (payment.mpesaCode) order.mpesaCode = payment.mpesaCode;
      if (nextStatus === 'Confirmed' && !wasPaid) {
        order.orderStatus = 'Payment Confirmed';
        order.deliveryPaymentStatus = 'Paid';
        deductInventoryForOrder(order, req.adminUser!.username);
      } else if (nextStatus === 'Refunded') {
        order.orderStatus = 'Refunded';
      }
      order.updatedAt = now;
      syncOrderToSalesRegister(order);
    }
    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'PAYMENT_STATUS_UPDATED',
      `${payment.orderNumber} -> ${nextStatus}`,
    );
    saveDb(db);
    res.json({ payment });
  });

  app.get('/api/admin/customers', requireAdmin('customers:read'), (_req, res) => {
    res.json({ customers: db.customers, orders: db.orders });
  });

  app.get('/api/admin/reports', requireAdmin('reports:read'), (_req, res) => {
    const confirmedSales = db.sales.filter(
      (s) => s.orderStatus !== 'Cancelled' && s.orderStatus !== 'Refunded' && s.orderStatus !== 'Payment Pending',
    );
    const totalBuyingCost = confirmedSales.reduce((acc, s) => acc + s.totalBuyingCost, 0);
    const totalRevenue = confirmedSales.reduce((acc, s) => acc + s.totalSales, 0);
    const grossProfit = totalRevenue - totalBuyingCost;
    const deliveryRevenue = confirmedSales.reduce(
      (acc, s) => acc + (s.deliveryCostPaid === 'Yes' ? s.deliveryCost : 0),
      0,
    );
    const outstandingDelivery = db.orders
      .filter((o) => o.deliveryPaymentStatus !== 'Paid' && o.orderStatus !== 'Cancelled')
      .reduce((acc, o) => acc + o.deliveryCost, 0);
    const inventoryValuation = db.products.reduce(
      (acc, p) => acc + p.buyingPrice * p.stockQuantity,
      0,
    );
    const retailInventoryValue = db.products.reduce(
      (acc, p) => acc + p.sellingPrice * p.stockQuantity,
      0,
    );

    const paymentBreakdown: Record<string, number> = {};
    for (const s of confirmedSales) {
      paymentBreakdown[s.paymentMode] = (paymentBreakdown[s.paymentMode] || 0) + s.totalSales;
    }

    res.json({
      summary: {
        totalBuyingCost,
        totalRevenue,
        grossProfit,
        deliveryRevenue,
        outstandingDelivery,
        inventoryValuation,
        retailInventoryValue,
        confirmedCount: confirmedSales.length,
      },
      paymentBreakdown,
      sales: confirmedSales,
    });
  });

  // --- Website Editor, Delivery Zones, Coupons & Promotions ---
  app.get('/api/admin/website', requireAdmin('content:read'), (_req, res) => {
    res.json({
      published: db.websitePublished,
      draft: db.websiteDraft,
      versions: db.websiteVersions,
      deliveryZones: db.deliveryZones,
      coupons: db.coupons,
      promotions: db.promotions,
    });
  });

  app.put('/api/admin/website/draft', requireAdmin('content:write'), (req: AuthedRequest, res) => {
    const badUrl = findTransientMediaUrl(req.body);
    if (badUrl) {
      res.status(400).json({ error: 'Temporary local or blob image URLs cannot be saved in website settings.' });
      return;
    }
    db.websiteDraft = {
      ...db.websiteDraft,
      ...req.body,
      updatedAt: new Date().toISOString(),
    };
    logActivity(req.adminUser!.username, req.adminUser!.role, 'WEBSITE_DRAFT_SAVED', 'Updated draft website content');
    saveDb(db);
    res.json({ draft: db.websiteDraft });
  });

  app.post('/api/admin/website/publish', requireAdmin('content:write'), (req: AuthedRequest, res) => {
    const badUrl = findTransientMediaUrl(db.websiteDraft);
    if (badUrl) {
      res.status(400).json({ error: 'Draft contains invalid temporary or blob URLs. Please re-upload affected images before publishing.' });
      return;
    }
    db.websiteVersions.unshift({
      id: `ver-${crypto.randomUUID()}`,
      savedAt: new Date().toISOString(),
      actor: req.adminUser!.username,
      content: JSON.parse(JSON.stringify(db.websitePublished)) as WebsiteContent,
    });
    if (db.websiteVersions.length > 20) {
      db.websiteVersions = db.websiteVersions.slice(0, 20);
    }
    db.websitePublished = {
      ...JSON.parse(JSON.stringify(db.websiteDraft)),
      updatedAt: new Date().toISOString(),
    };
    logActivity(req.adminUser!.username, req.adminUser!.role, 'WEBSITE_PUBLISHED', 'Published draft to live storefront');
    saveDb(db);
    emitStoreUpdate('website');
    res.json({ published: db.websitePublished, versions: db.websiteVersions });
  });

  app.post('/api/admin/website/restore/:versionId', requireAdmin('content:write'), (req: AuthedRequest, res) => {
    const version = db.websiteVersions.find((v) => v.id === req.params.versionId);
    if (!version) {
      res.status(404).json({ error: 'Version snapshot not found' });
      return;
    }
    db.websiteDraft = JSON.parse(JSON.stringify(version.content)) as WebsiteContent;
    db.websitePublished = JSON.parse(JSON.stringify(version.content)) as WebsiteContent;
    logActivity(req.adminUser!.username, req.adminUser!.role, 'WEBSITE_RESTORED', `Restored version ${version.id}`);
    saveDb(db);
    emitStoreUpdate('website');
    res.json({ published: db.websitePublished, draft: db.websiteDraft });
  });

  app.put('/api/admin/delivery-zones', requireAdmin('content:write'), (req: AuthedRequest, res) => {
    if (!Array.isArray(req.body?.zones)) {
      res.status(400).json({ error: 'Zones array required' });
      return;
    }
    db.deliveryZones = req.body.zones;
    logActivity(req.adminUser!.username, req.adminUser!.role, 'DELIVERY_ZONES_UPDATED', 'Updated Kenyan delivery zones');
    saveDb(db);
    emitStoreUpdate('delivery');
    res.json({ deliveryZones: db.deliveryZones });
  });

  app.get('/api/admin/delivery-hours', requireAdmin(['content:read', 'deliveries:read', 'orders:read']), (_req, res) => {
    res.json({
      deliveryHours: db.deliveryHours,
      slotOccupancy: buildSlotOccupancyMap(db.orders),
    });
  });

  app.put('/api/admin/delivery-hours', requireAdmin(['content:write', 'deliveries:write']), (req: AuthedRequest, res) => {
    const timeRegex = /^\d{2}:\d{2}$/;
    const daySchema = z.object({
      enabled: z.boolean(),
      openTime: z.string().regex(timeRegex),
      closeTime: z.string().regex(timeRegex),
      sameDayCutoff: z.string().regex(timeRegex),
    });
    const serviceOptSchema = z.object({
      enabled: z.boolean(),
      label: z.string().min(1).max(80),
      description: z.string().max(240),
      extraFee: z.number().min(0).max(50000),
      estimatedWindow: z.string().max(120),
    });
    const schema = z.object({
      paused: z.boolean(),
      pauseNotice: z.string().max(400),
      closingSoonThresholdMinutes: z.number().int().min(10).max(240),
      preparationMinutes: z.number().int().min(0).max(480),
      slotDurationMinutes: z.number().int().min(30).max(360),
      maxDeliveriesPerSlot: z.number().int().min(1).max(200),
      advanceBookingDays: z.number().int().min(1).max(30),
      weeklyHours: z.object({
        monday: daySchema,
        tuesday: daySchema,
        wednesday: daySchema,
        thursday: daySchema,
        friday: daySchema,
        saturday: daySchema,
        sunday: daySchema,
      }),
      publicHolidayHours: daySchema,
      specialDates: z.array(
        z.object({
          id: z.string().min(1).max(80),
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          label: z.string().min(1).max(120),
          isPublicHoliday: z.boolean(),
          enabled: z.boolean(),
          openTime: z.string().regex(timeRegex),
          closeTime: z.string().regex(timeRegex),
          sameDayCutoff: z.string().regex(timeRegex),
        }),
      ),
      zoneOverrides: z.array(
        z.object({
          zoneId: z.string().min(1).max(80),
          enabled: z.boolean(),
          sameDayAvailable: z.boolean(),
          openTime: z.string().regex(timeRegex),
          closeTime: z.string().regex(timeRegex),
          sameDayCutoff: z.string().regex(timeRegex),
          preparationMinutes: z.number().int().min(0).max(480),
          estimatedWindowText: z.string().max(120),
        }),
      ),
      serviceOptions: z.object({
        express: serviceOptSchema,
        standard: serviceOptSchema,
        scheduled: serviceOptSchema,
      }),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid delivery hours configuration. Check time formats (HH:mm) and numeric bounds.' });
      return;
    }

    db.deliveryHours = {
      ...parsed.data,
      timezone: 'Africa/Nairobi',
      updatedAt: new Date().toISOString(),
    };
    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'DELIVERY_HOURS_UPDATED',
      `Updated custom delivery schedule (paused=${db.deliveryHours.paused}, maxPerSlot=${db.deliveryHours.maxDeliveriesPerSlot})`,
    );
    saveDb(db);
    emitStoreUpdate('delivery');
    res.json({ deliveryHours: db.deliveryHours });
  });

  app.post('/api/admin/promotions', requireAdmin('promotions:write'), (req: AuthedRequest, res) => {
    const promo: PromotionBanner = {
      id: `promo-${crypto.randomUUID()}`,
      title: String(req.body.title || ''),
      description: String(req.body.description || ''),
      discountText: String(req.body.discountText || ''),
      link: String(req.body.link || '/special-offers'),
      startDate: String(req.body.startDate || new Date().toISOString()),
      endDate: String(req.body.endDate || new Date(Date.now() + 7 * 86400000).toISOString()),
      type: req.body.type || 'special_offer',
    };
    db.promotions.unshift(promo);
    logActivity(req.adminUser!.username, req.adminUser!.role, 'PROMOTION_CREATED', promo.title);
    saveDb(db);
    emitStoreUpdate('promotions');
    res.status(201).json({ promotion: promo });
  });

  app.delete('/api/admin/promotions/:id', requireAdmin('promotions:write'), (req: AuthedRequest, res) => {
    db.promotions = db.promotions.filter((p) => p.id !== req.params.id);
    saveDb(db);
    emitStoreUpdate('promotions');
    res.json({ ok: true });
  });

  // --- Daily Deals Management ---
  app.get('/api/admin/daily-deals', requireAdmin(['promotions:write', 'content:write']), (_req, res) => {
    if (pruneExpiredPromotions(Date.now())) {
      saveDb(db);
    }
    res.json({
      dailyDeals: [...db.dailyDeals].sort((a, b) => a.sortOrder - b.sortOrder),
    });
  });

  app.post('/api/admin/daily-deals', requireAdmin(['promotions:write', 'content:write']), (req: AuthedRequest, res) => {
    const schema = z.object({
      productId: z.string().min(1),
      dailyPrice: z.number().positive(),
      promoImage: z.string().max(2000).optional().default(''),
      promoVideoUrl: z.string().max(2000).optional().default(''),
      startDate: z.string().min(4),
      endDate: z.string().min(4),
      active: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide valid product, daily price, and active window dates.' });
      return;
    }
    const input = parsed.data;
    const product = db.products.find((p) => p.id === input.productId);
    if (!product) {
      res.status(404).json({ error: 'Selected catalogue product was not found.' });
      return;
    }
    const compareRef = Math.max(product.originalPrice || 0, product.sellingPrice);
    if (input.dailyPrice >= compareRef) {
      res.status(400).json({
        error: `Daily deal price must be below KES ${compareRef.toLocaleString()}.`,
      });
      return;
    }
    const startMs = new Date(input.startDate).getTime();
    const endMs = new Date(input.endDate).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      res.status(400).json({ error: 'Expiry time must be later than start time.' });
      return;
    }
    if (db.dailyDeals.some((d) => d.productId === input.productId)) {
      res.status(409).json({
        error: `${product.name} is already listed in Daily Deals. Edit or remove the existing entry instead.`,
      });
      return;
    }

    if (findTransientMediaUrl([input.promoImage, input.promoVideoUrl])) {
      res.status(400).json({ error: 'Temporary local or blob media URLs cannot be saved.' });
      return;
    }
    const now = new Date().toISOString();
    const maxSort = db.dailyDeals.reduce((acc, d) => Math.max(acc, d.sortOrder), 0);
    const deal: DailyDealItem = {
      id: `dd-${crypto.randomUUID()}`,
      productId: product.id,
      dailyPrice: Math.round(input.dailyPrice),
      promoImage: input.promoImage.trim() || undefined,
      promoVideoUrl: input.promoVideoUrl.trim() || undefined,
      startDate: new Date(startMs).toISOString(),
      endDate: new Date(endMs).toISOString(),
      active: input.active,
      sortOrder: maxSort + 1,
      createdAt: now,
      updatedAt: now,
    };
    db.dailyDeals.push(deal);
    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'DAILY_DEAL_CREATED',
      `${product.name} -> KES ${deal.dailyPrice.toLocaleString()}`,
    );
    saveDb(db);
    emitStoreUpdate('daily_deals');
    res.status(201).json({ deal });
  });

  app.put('/api/admin/daily-deals/reorder', requireAdmin(['promotions:write', 'content:write']), (req: AuthedRequest, res) => {
    const orderedIds = Array.isArray(req.body?.orderedIds) ? (req.body.orderedIds as string[]) : [];
    orderedIds.forEach((id, idx) => {
      const deal = db.dailyDeals.find((d) => d.id === id);
      if (deal) deal.sortOrder = idx + 1;
    });
    logActivity(req.adminUser!.username, req.adminUser!.role, 'DAILY_DEALS_REORDERED', `Reordered ${orderedIds.length} daily deals`);
    saveDb(db);
    emitStoreUpdate('daily_deals');
    res.json({ dailyDeals: [...db.dailyDeals].sort((a, b) => a.sortOrder - b.sortOrder) });
  });

  app.put('/api/admin/daily-deals/:id', requireAdmin(['promotions:write', 'content:write']), (req: AuthedRequest, res) => {
    const deal = db.dailyDeals.find((d) => d.id === req.params.id);
    if (!deal) {
      res.status(404).json({ error: 'Daily deal not found' });
      return;
    }
    if (findTransientMediaUrl([req.body.promoImage, req.body.promoVideoUrl])) {
      res.status(400).json({ error: 'Temporary local or blob media URLs cannot be saved.' });
      return;
    }
    const nextProductId = typeof req.body.productId === 'string' ? req.body.productId : deal.productId;
    const product = db.products.find((p) => p.id === nextProductId);
    if (!product) {
      res.status(404).json({ error: 'Selected catalogue product was not found.' });
      return;
    }
    const nextPrice = req.body.dailyPrice !== undefined ? Number(req.body.dailyPrice) : deal.dailyPrice;
    const compareRef = Math.max(product.originalPrice || 0, product.sellingPrice);
    if (!Number.isFinite(nextPrice) || nextPrice <= 0 || nextPrice >= compareRef) {
      res.status(400).json({ error: `Daily deal price must be between KES 1 and KES ${(compareRef - 1).toLocaleString()}.` });
      return;
    }
    const nextStart = req.body.startDate ? new Date(req.body.startDate).toISOString() : deal.startDate;
    const nextEnd = req.body.endDate ? new Date(req.body.endDate).toISOString() : deal.endDate;
    if (new Date(nextEnd).getTime() <= new Date(nextStart).getTime()) {
      res.status(400).json({ error: 'Expiry time must be later than start time.' });
      return;
    }

    deal.productId = product.id;
    deal.dailyPrice = Math.round(nextPrice);
    deal.promoImage = req.body.promoImage !== undefined ? (String(req.body.promoImage).trim() || undefined) : deal.promoImage;
    deal.promoVideoUrl = req.body.promoVideoUrl !== undefined ? (String(req.body.promoVideoUrl).trim() || undefined) : deal.promoVideoUrl;
    deal.startDate = nextStart;
    deal.endDate = nextEnd;
    if (typeof req.body.active === 'boolean') deal.active = req.body.active;
    if (typeof req.body.sortOrder === 'number') deal.sortOrder = req.body.sortOrder;
    deal.updatedAt = new Date().toISOString();

    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'DAILY_DEAL_UPDATED',
      `${product.name} -> KES ${deal.dailyPrice.toLocaleString()} (active=${deal.active})`,
    );
    saveDb(db);
    emitStoreUpdate('daily_deals');
    res.json({ deal });
  });

  app.delete('/api/admin/daily-deals/:id', requireAdmin(['promotions:write', 'content:write']), (req: AuthedRequest, res) => {
    const before = db.dailyDeals.length;
    db.dailyDeals = db.dailyDeals.filter((d) => d.id !== req.params.id);
    if (db.dailyDeals.length === before) {
      res.status(404).json({ error: 'Daily deal not found' });
      return;
    }
    logActivity(req.adminUser!.username, req.adminUser!.role, 'DAILY_DEAL_DELETED', req.params.id);
    saveDb(db);
    emitStoreUpdate('daily_deals');
    res.json({ ok: true });
  });

  // --- Flash Sales Campaign Management ---
  app.get('/api/admin/flash-sales', requireAdmin(['promotions:write', 'content:write']), (_req, res) => {
    if (pruneExpiredPromotions(Date.now())) {
      saveDb(db);
    }
    res.json({ flashSales: db.flashSales });
  });

  app.post('/api/admin/flash-sales', requireAdmin(['promotions:write', 'content:write']), (req: AuthedRequest, res) => {
    const itemSchema = z.object({
      productId: z.string().min(1),
      flashPrice: z.number().positive(),
      allocatedQty: z.number().int().min(1),
      sortOrder: z.number().int().optional(),
    });
    const schema = z.object({
      title: z.string().min(2).max(120),
      subtitle: z.string().max(240).optional().default(''),
      startDate: z.string().min(4),
      endDate: z.string().min(4),
      active: z.boolean().optional().default(true),
      items: z.array(itemSchema).min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide campaign title, valid start/end times, and at least one product.' });
      return;
    }
    const input = parsed.data;
    const startMs = new Date(input.startDate).getTime();
    const endMs = new Date(input.endDate).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      res.status(400).json({ error: 'Flash sale end time must be after start time.' });
      return;
    }

    const validatedItems: FlashSaleProductEntry[] = [];
    for (let idx = 0; idx < input.items.length; idx++) {
      const entry = input.items[idx];
      const product = db.products.find((p) => p.id === entry.productId);
      if (!product) {
        res.status(404).json({ error: `Product ${entry.productId} was not found.` });
        return;
      }
      if (validatedItems.some((v) => v.productId === product.id)) {
        res.status(400).json({ error: `${product.name} cannot appear twice in the same flash sale.` });
        return;
      }
      const compareRef = Math.max(product.originalPrice || 0, product.sellingPrice);
      if (entry.flashPrice >= compareRef) {
        res.status(400).json({
          error: `Flash price for ${product.name} must be below KES ${compareRef.toLocaleString()}.`,
        });
        return;
      }
      if (entry.allocatedQty > product.stockQuantity) {
        res.status(400).json({
          error: `Flash allocation for ${product.name} (${entry.allocatedQty}) exceeds catalogue stock (${product.stockQuantity}).`,
        });
        return;
      }
      validatedItems.push({
        productId: product.id,
        flashPrice: Math.round(entry.flashPrice),
        allocatedQty: entry.allocatedQty,
        soldQty: 0,
        sortOrder: entry.sortOrder ?? idx + 1,
      });
    }

    const now = new Date().toISOString();
    const campaign: FlashSaleCampaign = {
      id: `fs-${crypto.randomUUID()}`,
      title: input.title.trim(),
      subtitle: input.subtitle.trim() || undefined,
      startDate: new Date(startMs).toISOString(),
      endDate: new Date(endMs).toISOString(),
      active: input.active,
      items: validatedItems,
      createdAt: now,
      updatedAt: now,
    };
    db.flashSales.unshift(campaign);
    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'FLASH_SALE_CREATED',
      `${campaign.title} (${validatedItems.length} products)`,
    );
    saveDb(db);
    emitStoreUpdate('flash_sales');
    res.status(201).json({ campaign });
  });

  app.put('/api/admin/flash-sales/:id', requireAdmin(['promotions:write', 'content:write']), (req: AuthedRequest, res) => {
    const campaign = db.flashSales.find((c) => c.id === req.params.id);
    if (!campaign) {
      res.status(404).json({ error: 'Flash sale campaign not found' });
      return;
    }

    const nextTitle = typeof req.body.title === 'string' ? req.body.title.trim() : campaign.title;
    if (nextTitle.length < 2) {
      res.status(400).json({ error: 'Campaign title is required.' });
      return;
    }
    const nextStart = req.body.startDate ? new Date(req.body.startDate).toISOString() : campaign.startDate;
    const nextEnd = req.body.endDate ? new Date(req.body.endDate).toISOString() : campaign.endDate;
    if (new Date(nextEnd).getTime() <= new Date(nextStart).getTime()) {
      res.status(400).json({ error: 'Flash sale end time must be after start time.' });
      return;
    }

    if (Array.isArray(req.body.items)) {
      if (req.body.items.length === 0) {
        res.status(400).json({ error: 'A flash sale campaign must include at least one product.' });
        return;
      }
      const nextItems: FlashSaleProductEntry[] = [];
      for (let idx = 0; idx < req.body.items.length; idx++) {
        const rawItem = req.body.items[idx] as Partial<FlashSaleProductEntry>;
        const product = db.products.find((p) => p.id === rawItem.productId);
        if (!product) {
          res.status(404).json({ error: `Product ${rawItem.productId} was not found.` });
          return;
        }
        const flashPrice = Number(rawItem.flashPrice);
        const allocatedQty = Number(rawItem.allocatedQty);
        const existingEntry = campaign.items.find((i) => i.productId === product.id);
        const soldQty = rawItem.soldQty !== undefined ? Math.max(0, Number(rawItem.soldQty)) : (existingEntry?.soldQty || 0);
        const compareRef = Math.max(product.originalPrice || 0, product.sellingPrice);
        if (!Number.isFinite(flashPrice) || flashPrice <= 0 || flashPrice >= compareRef) {
          res.status(400).json({
            error: `Flash price for ${product.name} must be below KES ${compareRef.toLocaleString()}.`,
          });
          return;
        }
        if (!Number.isInteger(allocatedQty) || allocatedQty < soldQty || allocatedQty > product.stockQuantity) {
          res.status(400).json({
            error: `Allocated quantity for ${product.name} must be between sold count (${soldQty}) and stock (${product.stockQuantity}).`,
          });
          return;
        }
        nextItems.push({
          productId: product.id,
          flashPrice: Math.round(flashPrice),
          allocatedQty,
          soldQty,
          sortOrder: rawItem.sortOrder ?? idx + 1,
        });
      }
      campaign.items = nextItems;
    }

    campaign.title = nextTitle;
    if (req.body.subtitle !== undefined) {
      campaign.subtitle = String(req.body.subtitle).trim() || undefined;
    }
    campaign.startDate = nextStart;
    campaign.endDate = nextEnd;
    if (typeof req.body.active === 'boolean') {
      campaign.active = req.body.active;
    }
    campaign.updatedAt = new Date().toISOString();

    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'FLASH_SALE_UPDATED',
      `${campaign.title} (active=${campaign.active})`,
    );
    saveDb(db);
    emitStoreUpdate('flash_sales');
    res.json({ campaign });
  });

  app.post('/api/admin/flash-sales/:id/end', requireAdmin(['promotions:write', 'content:write']), (req: AuthedRequest, res) => {
    const campaign = db.flashSales.find((c) => c.id === req.params.id);
    if (!campaign) {
      res.status(404).json({ error: 'Flash sale campaign not found' });
      return;
    }
    const now = new Date().toISOString();
    campaign.active = false;
    campaign.endDate = now;
    campaign.updatedAt = now;
    logActivity(req.adminUser!.username, req.adminUser!.role, 'FLASH_SALE_ENDED', campaign.title);
    saveDb(db);
    emitStoreUpdate('flash_sales');
    res.json({ campaign });
  });

  app.delete('/api/admin/flash-sales/:id', requireAdmin(['promotions:write', 'content:write']), (req: AuthedRequest, res) => {
    const before = db.flashSales.length;
    db.flashSales = db.flashSales.filter((c) => c.id !== req.params.id);
    if (db.flashSales.length === before) {
      res.status(404).json({ error: 'Flash sale campaign not found' });
      return;
    }
    logActivity(req.adminUser!.username, req.adminUser!.role, 'FLASH_SALE_DELETED', req.params.id);
    saveDb(db);
    emitStoreUpdate('flash_sales');
    res.json({ ok: true });
  });

  app.post('/api/admin/coupons', requireAdmin('promotions:write'), (req: AuthedRequest, res) => {
    const coupon: CouponCode = {
      id: `coup-${crypto.randomUUID()}`,
      code: String(req.body.code || '').trim().toUpperCase(),
      discountPercent: Number(req.body.discountPercent || 10),
      minSpend: Number(req.body.minSpend || 0),
      active: true,
      expiresAt: String(req.body.expiresAt || '2027-12-31T23:59:59.000Z'),
    };
    db.coupons.unshift(coupon);
    saveDb(db);
    res.status(201).json({ coupon });
  });

  app.delete('/api/admin/coupons/:id', requireAdmin('promotions:write'), (req: AuthedRequest, res) => {
    db.coupons = db.coupons.filter((c) => c.id !== req.params.id);
    saveDb(db);
    res.json({ ok: true });
  });

  // --- Blog Management ---
  app.get('/api/admin/blog', requireAdmin('blog:write'), (_req, res) => {
    res.json({ blogPosts: db.blogPosts });
  });

  app.post('/api/admin/blog', requireAdmin('blog:write'), (req: AuthedRequest, res) => {
    if (findTransientMediaUrl([req.body.featuredImage])) {
      res.status(400).json({ error: 'Temporary local or blob featured image URLs cannot be saved.' });
      return;
    }
    const now = new Date().toISOString();
    const title = String(req.body.title || '').trim();
    const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${crypto.randomInt(10, 99)}`;
    const post: BlogPost = {
      id: `blog-${crypto.randomUUID()}`,
      slug,
      title,
      category: req.body.category || 'Technology News',
      excerpt: String(req.body.excerpt || ''),
      content: String(req.body.content || ''),
      featuredImage: String(req.body.featuredImage || '/src/assets/images/hero_smartphones_flagship_1797334107300.jpg'),
      relatedProductIds: Array.isArray(req.body.relatedProductIds) ? req.body.relatedProductIds : [],
      seoTitle: String(req.body.seoTitle || title),
      seoDescription: String(req.body.seoDescription || req.body.excerpt || ''),
      published: Boolean(req.body.published),
      author: req.adminUser!.username,
      createdAt: now,
      updatedAt: now,
    };
    db.blogPosts.unshift(post);
    logActivity(req.adminUser!.username, req.adminUser!.role, 'BLOG_CREATED', post.title);
    saveDb(db);
    emitStoreUpdate('blog');
    res.status(201).json({ post });
  });

  app.put('/api/admin/blog/:id', requireAdmin('blog:write'), (req: AuthedRequest, res) => {
    const post = db.blogPosts.find((p) => p.id === req.params.id);
    if (!post) {
      res.status(404).json({ error: 'Post not found' });
      return;
    }
    if (findTransientMediaUrl([req.body.featuredImage])) {
      res.status(400).json({ error: 'Temporary local or blob featured image URLs cannot be saved.' });
      return;
    }
    Object.assign(post, req.body, { id: post.id, updatedAt: new Date().toISOString() });
    logActivity(req.adminUser!.username, req.adminUser!.role, 'BLOG_UPDATED', post.title);
    saveDb(db);
    emitStoreUpdate('blog');
    res.json({ post });
  });

  app.delete('/api/admin/blog/:id', requireAdmin('blog:write'), (req: AuthedRequest, res) => {
    db.blogPosts = db.blogPosts.filter((p) => p.id !== req.params.id);
    saveDb(db);
    emitStoreUpdate('blog');
    res.json({ ok: true });
  });

  // --- Live Website Visitor Analytics & Geographic Customer Map (Strictly Website Visitors) ---
  app.get('/api/admin/analytics', requireAdmin('analytics:read'), (_req, res) => {
    const activeVisitors = pruneStaleHeartbeats();
    res.json({
      events: db.analyticsEvents,
      activeVisitors,
      ga4MeasurementId: process.env.GA4_MEASUREMENT_ID?.trim() || 'G-SNWDQCG0X2',
      ga4ApiSecretConfigured: Boolean(process.env.GA4_API_SECRET?.trim()),
    });
  });

  // --- Super Admin: Multi-Admin Accounts & Activity Logs ---
  app.get('/api/admin/users', requireAdmin('admins:manage'), (req: AuthedRequest, res) => {
    if (req.adminUser!.role !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'Only the Super Admin can manage administrator accounts.' });
      return;
    }
    res.json({
      admins: db.admins.map(toPublicAdmin),
      activityLogs: db.activityLogs,
      rolePermissions: ROLE_PERMISSIONS,
    });
  });

  app.post('/api/admin/users', requireAdmin('admins:manage'), (req: AuthedRequest, res) => {
    if (req.adminUser!.role !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'Only the Super Admin can create administrator accounts.' });
      return;
    }
    const schema = z.object({
      reauthPassword: z.string().min(1),
      displayName: z.string().min(2).max(100).optional(),
      username: z.string().min(3).max(40).regex(/^[a-zA-Z0-9_.-]+$/),
      email: z.string().email().max(160),
      password: z.string().min(8).max(128),
      role: z.enum([
        'PRODUCT_MANAGER',
        'ORDER_MANAGER',
        'SALES_MANAGER',
        'CONTENT_MANAGER',
        'ANALYTICS_VIEWER',
      ]),
      permissions: z.array(z.string()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Super Admin password confirmation, valid username, email, strong password (8+ chars), and delegated role required.',
      });
      return;
    }
    if (!verifyPassword(parsed.data.reauthPassword, req.adminUser!.passwordHash, req.adminUser!.passwordSalt)) {
      res.status(401).json({ error: 'Re-authentication failed: Super Admin password incorrect.' });
      return;
    }
    const strengthErr = isStrongPassword(parsed.data.password);
    if (strengthErr) {
      res.status(400).json({ error: strengthErr });
      return;
    }
    const emailLower = parsed.data.email.trim().toLowerCase();
    const userLower = parsed.data.username.trim().toLowerCase();
    if (db.admins.some((a) => a.email.toLowerCase() === emailLower || a.username.toLowerCase() === userLower)) {
      res.status(409).json({ error: 'Username or email already exists.' });
      return;
    }
    const { hash, salt } = hashPassword(parsed.data.password);
    const newAdmin: StoredAdminUser = {
      id: `adm-${crypto.randomUUID()}`,
      displayName: (parsed.data.displayName || parsed.data.username).trim(),
      username: parsed.data.username.trim(),
      email: emailLower,
      passwordHash: hash,
      passwordSalt: salt,
      role: parsed.data.role,
      permissions: parsed.data.permissions?.length
        ? parsed.data.permissions
        : ROLE_PERMISSIONS[parsed.data.role] || [],
      active: true,
      isOwner: false,
      twoFactorEnabled: false,
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
    };
    db.admins.push(newAdmin);
    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'ADMIN_CREATED',
      `Created ${newAdmin.username} (${newAdmin.role})`,
    );
    saveDb(db);
    res.status(201).json({ admin: toPublicAdmin(newAdmin) });
  });

  app.patch('/api/admin/users/:id', requireAdmin('admins:manage'), (req: AuthedRequest, res) => {
    if (req.adminUser!.role !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'Only the Super Admin can modify administrator accounts.' });
      return;
    }
    const target = db.admins.find((a) => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Administrator not found' });
      return;
    }
    const isPrimaryOwner = Boolean(target.isOwner || (target.role === 'SUPER_ADMIN' && db.admins[0]?.id === target.id));
    if (isPrimaryOwner && (req.body.active === false || (req.body.role && req.body.role !== 'SUPER_ADMIN'))) {
      res.status(400).json({ error: 'Primary Owner Super Admin authority cannot be suspended or demoted.' });
      return;
    }
    if (req.body.role === 'SUPER_ADMIN' && !isPrimaryOwner) {
      res.status(400).json({ error: 'Duplicate Super Admin accounts are not permitted.' });
      return;
    }

    const requiresReauth = Boolean(req.body.newPassword || req.body.permissions || req.body.role || typeof req.body.active === 'boolean');
    if (requiresReauth) {
      const reauth = String(req.body.reauthPassword || '');
      if (!verifyPassword(reauth, req.adminUser!.passwordHash, req.adminUser!.passwordSalt)) {
        res.status(401).json({ error: 'Re-authentication required: enter your Super Admin password to confirm changes.' });
        return;
      }
    }

    if (req.body.role && !isPrimaryOwner) {
      target.role = req.body.role as AdminRole;
      target.permissions = Array.isArray(req.body.permissions)
        ? req.body.permissions
        : ROLE_PERMISSIONS[target.role] || [];
    } else if (Array.isArray(req.body.permissions) && !isPrimaryOwner) {
      target.permissions = req.body.permissions;
    }
    if (typeof req.body.active === 'boolean' && !isPrimaryOwner) {
      target.active = req.body.active;
    }
    if (typeof req.body.newPassword === 'string' && req.body.newPassword.length > 0) {
      const strengthErr = isStrongPassword(req.body.newPassword);
      if (strengthErr) {
        res.status(400).json({ error: strengthErr });
        return;
      }
      const { hash, salt } = hashPassword(req.body.newPassword);
      target.passwordHash = hash;
      target.passwordSalt = salt;
    }
    logActivity(
      req.adminUser!.username,
      req.adminUser!.role,
      'ADMIN_UPDATED',
      `Updated ${target.username} (${target.role})`,
    );
    saveDb(db);
    res.json({ admin: toPublicAdmin(target) });
  });

  app.delete('/api/admin/users/:id', requireAdmin('admins:manage'), (req: AuthedRequest, res) => {
    if (req.adminUser!.role !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'Only the Super Admin can delete administrator accounts.' });
      return;
    }
    const target = db.admins.find((a) => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Administrator not found' });
      return;
    }
    if (target.id === req.adminUser!.id || target.isOwner || target.role === 'SUPER_ADMIN') {
      res.status(400).json({ error: 'The Primary Owner Super Admin account cannot be deleted.' });
      return;
    }
    const reauth = String(req.body?.reauthPassword || '');
    if (!verifyPassword(reauth, req.adminUser!.passwordHash, req.adminUser!.passwordSalt)) {
      res.status(401).json({ error: 'Re-authentication required: enter your Super Admin password to delete an admin.' });
      return;
    }
    db.admins = db.admins.filter((a) => a.id !== target.id);
    logActivity(req.adminUser!.username, req.adminUser!.role, 'ADMIN_REMOVED', target.username);
    saveDb(db);
    res.json({ ok: true });
  });

  // --- Vite Middleware / Static Dist ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use('/api', (_req, res) => {
      res.status(404).json({ error: 'API endpoint not found' });
    });
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Plug Me Accessories server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
