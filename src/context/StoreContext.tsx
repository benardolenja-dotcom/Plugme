import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, subscribeToStorefrontFirestore } from '../lib/firebase';
import {
  INITIAL_CATEGORIES,
  INITIAL_DAILY_DEALS,
  INITIAL_DELIVERY_HOURS,
  INITIAL_DELIVERY_ZONES,
  INITIAL_FLASH_SALES,
  INITIAL_PRODUCTS,
  INITIAL_WEBSITE_CONTENT,
} from '../data/initialStoreData';
import type {
  AdminAccountPublic,
  BlogPost,
  CartItem,
  Category,
  DailyDealItem,
  DeliveryHoursConfig,
  DeliveryZone,
  FlashSaleCampaign,
  Product,
  ProductReview,
  PromotionBanner,
  WebsiteContent,
} from '../types';
import { trackStoreEvent } from '../lib/formatters';
import { getAnalyticsConsent, sendVisitorHeartbeat } from '../lib/visitorAnalytics';
import { resolveProductPricing } from '../lib/promotionalPricing';

interface StoreContextValue {
  route: string;
  navigate: (to: string) => void;
  loading: boolean;
  products: Product[];
  categories: Category[];
  promotions: PromotionBanner[];
  dailyDeals: DailyDealItem[];
  flashSales: FlashSaleCampaign[];
  serverClockOffsetMs: number;
  getServerNowMs: () => number;
  blogPosts: BlogPost[];
  deliveryZones: DeliveryZone[];
  deliveryHours: DeliveryHoursConfig;
  slotOccupancy: Record<string, number>;
  reviews: ProductReview[];
  websiteSettings: WebsiteContent;
  mpesaConfigured: boolean;
  refreshStore: () => Promise<void>;

  cart: CartItem[];
  addToCart: (product: Product, quantity?: number, variations?: Record<string, string>) => void;
  updateCartQuantity: (sku: string, variationsKey: string, delta: number) => void;
  removeFromCart: (sku: string, variationsKey: string) => void;
  clearCart: () => void;
  cartCount: number;
  cartSubtotal: number;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;

  wishlist: string[];
  toggleWishlist: (productId: string) => void;
  compareIds: string[];
  toggleCompare: (productId: string) => void;

  customerUser: User | null;
  authReady: boolean;

  adminToken: string | null;
  adminUser: AdminAccountPublic | null;
  setAdminSession: (token: string | null, admin: AdminAccountPublic | null) => void;
  adminLogout: () => Promise<void>;

  toast: string | null;
  showToast: (msg: string) => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export function serializeVariations(vars: Record<string, string>): string {
  return Object.entries(vars)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}:${v}`)
    .join('|');
}

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [route, setRoute] = useState<string>(() => window.location.pathname || '/');
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<Product[]>(INITIAL_PRODUCTS);
  const [categories, setCategories] = useState<Category[]>(INITIAL_CATEGORIES);
  const [promotions, setPromotions] = useState<PromotionBanner[]>([]);
  const [dailyDeals, setDailyDeals] = useState<DailyDealItem[]>(INITIAL_DAILY_DEALS);
  const [flashSales, setFlashSales] = useState<FlashSaleCampaign[]>(INITIAL_FLASH_SALES);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState<number>(0);
  const [blogPosts, setBlogPosts] = useState<BlogPost[]>([]);
  const [deliveryZones, setDeliveryZones] = useState<DeliveryZone[]>(INITIAL_DELIVERY_ZONES);
  const [deliveryHours, setDeliveryHours] = useState<DeliveryHoursConfig>(INITIAL_DELIVERY_HOURS);
  const [slotOccupancy, setSlotOccupancy] = useState<Record<string, number>>({});
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [websiteSettings, setWebsiteSettings] = useState<WebsiteContent>(INITIAL_WEBSITE_CONTENT);
  const [mpesaConfigured, setMpesaConfigured] = useState(false);

  const [rawCart, setRawCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('plugme_cart');
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch {
      return [];
    }
  });
  const [cartOpen, setCartOpen] = useState(false);

  // Tick every 5s so live promo prices auto-update/expire cleanly inside cart and storefront
  const [promoTickMs, setPromoTickMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setPromoTickMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const getServerNowMs = useCallback(() => Date.now() + serverClockOffsetMs, [serverClockOffsetMs]);

  const [wishlist, setWishlist] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('plugme_wishlist');
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [compareIds, setCompareIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('plugme_compare');
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [customerUser, setCustomerUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Admin session token strictly held in React memory (never localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminUser, setAdminUser] = useState<AdminAccountPublic | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const refreshStore = useCallback(async () => {
    try {
      const reqStart = Date.now();
      const res = await fetch('/api/store/bootstrap');
      if (!res.ok) return;
      const data = await res.json();
      if (data.serverNow) {
        const parsedServerMs = new Date(data.serverNow).getTime();
        if (!Number.isNaN(parsedServerMs)) {
          setServerClockOffsetMs(parsedServerMs - Math.round((reqStart + Date.now()) / 2));
        }
      }
      if (data.websiteSettings) setWebsiteSettings(data.websiteSettings);
      if (Array.isArray(data.categories)) setCategories(data.categories);
      if (Array.isArray(data.products)) setProducts(data.products);
      if (Array.isArray(data.promotions)) setPromotions(data.promotions);
      if (Array.isArray(data.dailyDeals)) setDailyDeals(data.dailyDeals);
      if (Array.isArray(data.flashSales)) setFlashSales(data.flashSales);
      if (Array.isArray(data.blogPosts)) setBlogPosts(data.blogPosts);
      if (Array.isArray(data.deliveryZones)) setDeliveryZones(data.deliveryZones);
      if (data.deliveryHours) setDeliveryHours(data.deliveryHours);
      if (data.slotOccupancy && typeof data.slotOccupancy === 'object') setSlotOccupancy(data.slotOccupancy);
      if (Array.isArray(data.reviews)) setReviews(data.reviews);
      setMpesaConfigured(Boolean(data.mpesaConfigured));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshDebounceRef = useRef<number | null>(null);

  const scheduleRefreshStore = useCallback(() => {
    if (refreshDebounceRef.current !== null) {
      window.clearTimeout(refreshDebounceRef.current);
    }
    refreshDebounceRef.current = window.setTimeout(() => {
      refreshDebounceRef.current = null;
      void refreshStore();
    }, 220);
  }, [refreshStore]);

  useEffect(() => {
    void refreshStore();
  }, [refreshStore]);

  // Real-time storefront sync via SSE stream, same-browser BroadcastChannel, and Firestore snapshots
  useEffect(() => {
    let es: EventSource | null = null;
    try {
      if (typeof EventSource !== 'undefined') {
        es = new EventSource('/api/store/stream');
        es.addEventListener('store_updated', () => {
          scheduleRefreshStore();
        });
      }
    } catch {
      // Ignore EventSource errors in restricted environments
    }

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('plugme_store_sync');
        bc.onmessage = () => {
          scheduleRefreshStore();
        };
      }
    } catch {
      // Ignore BroadcastChannel errors
    }

    let unsubFirestore: (() => void) | null = null;
    try {
      unsubFirestore = subscribeToStorefrontFirestore({
        onWebsiteSettings: (partial) => {
          setWebsiteSettings((prev) => {
            const rawUpdated = (partial as { updatedAt?: unknown }).updatedAt;
            const incomingMs =
              typeof (rawUpdated as { toMillis?: () => number } | undefined)?.toMillis === 'function'
                ? (rawUpdated as { toMillis: () => number }).toMillis()
                : typeof rawUpdated === 'string'
                  ? Date.parse(rawUpdated)
                  : NaN;
            const prevMs = prev.updatedAt ? Date.parse(prev.updatedAt) : NaN;
            if (!Number.isNaN(incomingMs) && !Number.isNaN(prevMs) && incomingMs < prevMs) {
              return prev;
            }

            const pickUrl = (incoming: unknown, fallback?: string): string | undefined => {
              if (typeof incoming === 'string' && incoming.trim().length > 0) {
                return incoming.trim();
              }
              return fallback;
            };

            const nextHeroes =
              Array.isArray(partial.heroBanners) && partial.heroBanners.length > 0
                ? partial.heroBanners.map((b, idx) => {
                    const prevSlide = prev.heroBanners[idx];
                    const legacyBanner = b as unknown as {
                      imageUrl?: string;
                      desktopBanner?: string;
                      mobileBanner?: string;
                    };
                    const desktopImg =
                      pickUrl(b.desktopImage) ||
                      pickUrl(legacyBanner.imageUrl) ||
                      pickUrl(legacyBanner.desktopBanner) ||
                      prevSlide?.desktopImage ||
                      '';
                    const mobileImg =
                      pickUrl(b.mobileImage) ||
                      pickUrl(legacyBanner.mobileBanner) ||
                      prevSlide?.mobileImage ||
                      desktopImg;
                    return {
                      ...prevSlide,
                      ...b,
                      desktopImage: desktopImg,
                      mobileImage: mobileImg,
                    };
                  })
                : prev.heroBanners;

            return {
              ...prev,
              ...partial,
              desktopLogoUrl: pickUrl(partial.desktopLogoUrl, prev.desktopLogoUrl),
              mobileLogoUrl: pickUrl(partial.mobileLogoUrl, prev.mobileLogoUrl),
              dailyDealsBannerImage: pickUrl(partial.dailyDealsBannerImage, prev.dailyDealsBannerImage),
              flashSalesBannerImage: pickUrl(partial.flashSalesBannerImage, prev.flashSalesBannerImage),
              bestSellersBannerImage: pickUrl(partial.bestSellersBannerImage, prev.bestSellersBannerImage),
              newArrivalsBannerImage: pickUrl(partial.newArrivalsBannerImage, prev.newArrivalsBannerImage),
              featuredProductsBannerImage: pickUrl(partial.featuredProductsBannerImage, prev.featuredProductsBannerImage),
              aboutPageImage: pickUrl(partial.aboutPageImage, prev.aboutPageImage),
              contactPageImage: pickUrl(partial.contactPageImage, prev.contactPageImage),
              promoPopupBannerImage: pickUrl(partial.promoPopupBannerImage, prev.promoPopupBannerImage),
              announcementBannerImage: pickUrl(partial.announcementBannerImage, prev.announcementBannerImage),
              siteBackgroundImage: pickUrl(partial.siteBackgroundImage, prev.siteBackgroundImage),
              footerPromoBannerImage: pickUrl(partial.footerPromoBannerImage, prev.footerPromoBannerImage),
              heroBanners: nextHeroes,
              updatedAt: !Number.isNaN(incomingMs) ? new Date(incomingMs).toISOString() : prev.updatedAt,
            };
          });
        },
        onProductsChanged: (items) => {
          setProducts((prev) => {
            const byId = new Map(prev.map((p) => [p.id, p]));
            for (const row of items) {
              const existing = byId.get(row.id);
              const legacy = row as Partial<Product> & { image?: string; imageUrl?: string };
              const nextPrimary =
                (typeof row.primaryImage === 'string' && row.primaryImage.trim()) ||
                (typeof legacy.image === 'string' && legacy.image.trim()) ||
                (typeof legacy.imageUrl === 'string' && legacy.imageUrl.trim()) ||
                existing?.primaryImage ||
                '';
              const nextImages =
                Array.isArray(row.images) && row.images.filter((u) => typeof u === 'string' && u.trim()).length > 0
                  ? row.images.filter((u) => typeof u === 'string' && u.trim())
                  : existing?.images || (nextPrimary ? [nextPrimary] : []);
              if (existing) {
                byId.set(row.id, {
                  ...existing,
                  ...row,
                  primaryImage: nextPrimary,
                  images: nextImages,
                } as Product);
              } else if (row.name && nextPrimary) {
                byId.set(row.id, {
                  ...row,
                  primaryImage: nextPrimary,
                  images: nextImages,
                } as Product);
              }
            }
            return Array.from(byId.values());
          });
        },
        onCategoriesChanged: (items) => {
          setCategories((prev) => {
            const bySlug = new Map(prev.map((c) => [c.slug, c]));
            for (const row of items) {
              const existing = bySlug.get(row.slug);
              const legacy = row as Partial<Category> & { bannerImage?: string; iconUrl?: string };
              const nextImageUrl =
                (typeof row.imageUrl === 'string' && row.imageUrl.trim()) ||
                (typeof legacy.bannerImage === 'string' && legacy.bannerImage.trim()) ||
                existing?.imageUrl;
              const nextIconUrl =
                (typeof row.iconImageUrl === 'string' && row.iconImageUrl.trim()) ||
                (typeof legacy.iconUrl === 'string' && legacy.iconUrl.trim()) ||
                existing?.iconImageUrl;
              if (existing) {
                bySlug.set(row.slug, {
                  ...existing,
                  ...row,
                  imageUrl: nextImageUrl,
                  iconImageUrl: nextIconUrl,
                } as Category);
              }
            }
            return Array.from(bySlug.values()).sort((a, b) => a.sortOrder - b.sortOrder);
          });
        },
        onBlogPostsChanged: (items) => {
          setBlogPosts((prev) => {
            const byId = new Map(prev.map((b) => [b.id, b]));
            for (const row of items) {
              const existing = byId.get(row.id);
              const legacy = row as Partial<BlogPost> & { image?: string; imageUrl?: string };
              const nextFeatured =
                (typeof row.featuredImage === 'string' && row.featuredImage.trim()) ||
                (typeof legacy.image === 'string' && legacy.image.trim()) ||
                (typeof legacy.imageUrl === 'string' && legacy.imageUrl.trim()) ||
                existing?.featuredImage ||
                '';
              if (existing) {
                byId.set(row.id, {
                  ...existing,
                  ...row,
                  featuredImage: nextFeatured,
                } as BlogPost);
              }
            }
            return Array.from(byId.values());
          });
        },
      });
    } catch {
      // Firestore listeners optional when offline or local-only
    }

    return () => {
      if (refreshDebounceRef.current !== null) {
        window.clearTimeout(refreshDebounceRef.current);
      }
      es?.close();
      bc?.close();
      unsubFirestore?.();
    };
  }, [scheduleRefreshStore]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCustomerUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const next = window.location.pathname || '/';
      setRoute(next);
      window.scrollTo({ top: 0 });
      if (!next.startsWith('/admin')) {
        trackStoreEvent({ eventName: 'page_view', path: next });
        sendVisitorHeartbeat(next);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Consent-gated initial page view & 45s live visitor heartbeat (storefront only)
  useEffect(() => {
    const initialPath = window.location.pathname || '/';
    if (!initialPath.startsWith('/admin') && getAnalyticsConsent() === 'accepted') {
      trackStoreEvent({ eventName: 'page_view', path: initialPath });
      sendVisitorHeartbeat(initialPath);
    }

    const onConsent = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      const curPath = window.location.pathname || '/';
      if (detail === 'accepted' && !curPath.startsWith('/admin')) {
        sendVisitorHeartbeat(curPath);
      }
    };
    window.addEventListener('plugme-consent-changed', onConsent);

    const hbTimer = window.setInterval(() => {
      const curPath = window.location.pathname || '/';
      if (
        !curPath.startsWith('/admin') &&
        getAnalyticsConsent() === 'accepted' &&
        document.visibilityState !== 'hidden'
      ) {
        sendVisitorHeartbeat(curPath);
      }
    }, 45000);

    return () => {
      window.removeEventListener('plugme-consent-changed', onConsent);
      window.clearInterval(hbTimer);
    };
  }, []);

  const navigate = useCallback((to: string) => {
    if (to === window.location.pathname + window.location.search) return;
    window.history.pushState({}, '', to);
    const cleanPath = to.split('?')[0] || '/';
    setRoute(cleanPath);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (!cleanPath.startsWith('/admin')) {
      trackStoreEvent({ eventName: 'page_view', path: cleanPath });
      sendVisitorHeartbeat(cleanPath);
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('plugme_cart', JSON.stringify(rawCart));
    } catch {}
  }, [rawCart]);

  // Synchronize live cart item prices & stock limits against current catalogue + non-expired promos
  const cart: CartItem[] = useMemo(() => {
    const nowMs = promoTickMs + serverClockOffsetMs;
    return rawCart.map((item) => {
      const prod = products.find((p) => p.id === item.productId || p.sku === item.sku);
      if (!prod) return item;
      const pricing = resolveProductPricing(prod, dailyDeals, flashSales, nowMs);
      return {
        ...item,
        price: pricing.effectivePrice,
        image: prod.primaryImage || item.image,
      };
    });
  }, [rawCart, products, dailyDeals, flashSales, promoTickMs, serverClockOffsetMs]);

  useEffect(() => {
    try {
      localStorage.setItem('plugme_wishlist', JSON.stringify(wishlist));
    } catch {}
  }, [wishlist]);

  useEffect(() => {
    try {
      localStorage.setItem('plugme_compare', JSON.stringify(compareIds));
    } catch {}
  }, [compareIds]);

  // Apply dynamic website theme variables from WebsiteContent
  useEffect(() => {
    const root = document.documentElement;
    const t = websiteSettings.theme;
    root.style.setProperty('--brand-primary', t.primaryColor || '#16A629');
    root.style.setProperty('--brand-forest', t.secondaryColor || '#075C2A');
    root.style.setProperty('--brand-gold', t.accentColor || '#D4AF37');
    root.style.setProperty('--brand-bg', t.backgroundColor || '#F5F7F5');
    root.style.setProperty('--brand-text', t.textColor || '#1F2923');
  }, [websiteSettings.theme]);

  const addToCart = useCallback(
    (product: Product, quantity = 1, variations?: Record<string, string>) => {
      const nowMs = Date.now() + serverClockOffsetMs;
      const pricing = resolveProductPricing(product, dailyDeals, flashSales, nowMs);
      const maxAllowed =
        pricing.promoSource === 'flash_sale' && pricing.promoStockRemaining !== null
          ? Math.min(product.stockQuantity, pricing.promoStockRemaining)
          : product.stockQuantity;

      if (maxAllowed <= 0) {
        showToast(`${product.name} is currently out of stock.`);
        return;
      }

      const chosen: Record<string, string> = variations || {};
      if (!variations && product.variations.length > 0) {
        for (const v of product.variations) {
          if (v.options.length > 0) chosen[v.name] = v.options[0];
        }
      }
      const varKey = serializeVariations(chosen);

      setRawCart((prev) => {
        const existingIdx = prev.findIndex(
          (item) => item.sku === product.sku && serializeVariations(item.selectedVariations) === varKey,
        );
        if (existingIdx !== -1) {
          const next = [...prev];
          const updatedQty = Math.min(maxAllowed, next[existingIdx].quantity + quantity);
          next[existingIdx] = {
            ...next[existingIdx],
            price: pricing.effectivePrice,
            quantity: updatedQty,
          };
          return next;
        }
        return [
          ...prev,
          {
            productId: product.id,
            sku: product.sku,
            name: product.name,
            price: pricing.effectivePrice,
            image: product.primaryImage,
            quantity: Math.min(maxAllowed, quantity),
            selectedVariations: chosen,
          },
        ];
      });
      trackStoreEvent({
        eventName: 'add_to_cart',
        path: window.location.pathname,
        productId: product.id,
        productName: product.name,
        value: pricing.effectivePrice * quantity,
      });
      showToast(`Added ${product.name} to cart (${pricing.promoSource === 'flash_sale' ? 'Flash Price' : pricing.promoSource === 'daily_deal' ? 'Daily Deal' : 'Live Price'})`);
    },
    [dailyDeals, flashSales, serverClockOffsetMs, showToast],
  );

  const updateCartQuantity = useCallback(
    (sku: string, variationsKey: string, delta: number) => {
      const nowMs = Date.now() + serverClockOffsetMs;
      setRawCart((prev) =>
        prev
          .map((item) => {
            if (item.sku === sku && serializeVariations(item.selectedVariations) === variationsKey) {
              const prod = products.find((p) => p.sku === sku || p.id === item.productId);
              const pricing = prod ? resolveProductPricing(prod, dailyDeals, flashSales, nowMs) : null;
              const cap = prod
                ? pricing?.promoSource === 'flash_sale' && pricing.promoStockRemaining !== null
                  ? Math.min(prod.stockQuantity, pricing.promoStockRemaining)
                  : prod.stockQuantity
                : 999;
              const nextQty = Math.min(Math.max(0, cap), item.quantity + delta);
              return nextQty > 0 ? { ...item, quantity: nextQty } : null;
            }
            return item;
          })
          .filter((x): x is CartItem => x !== null),
      );
    },
    [products, dailyDeals, flashSales, serverClockOffsetMs],
  );

  const removeFromCart = useCallback((sku: string, variationsKey: string) => {
    setRawCart((prev) =>
      prev.filter(
        (item) => !(item.sku === sku && serializeVariations(item.selectedVariations) === variationsKey),
      ),
    );
  }, []);

  const clearCart = useCallback(() => setRawCart([]), []);

  const toggleWishlist = useCallback(
    (productId: string) => {
      setWishlist((prev) => {
        const exists = prev.includes(productId);
        showToast(exists ? 'Removed from wishlist' : 'Saved to wishlist');
        return exists ? prev.filter((id) => id !== productId) : [...prev, productId];
      });
    },
    [showToast],
  );

  const toggleCompare = useCallback(
    (productId: string) => {
      setCompareIds((prev) => {
        if (prev.includes(productId)) {
          return prev.filter((id) => id !== productId);
        }
        if (prev.length >= 4) {
          showToast('You can compare up to 4 products at a time');
          return prev;
        }
        showToast('Added to comparison list');
        return [...prev, productId];
      });
    },
    [showToast],
  );

  const setAdminSession = useCallback((token: string | null, admin: AdminAccountPublic | null) => {
    setAdminToken(token);
    setAdminUser(admin);
  }, []);

  const adminLogout = useCallback(async () => {
    if (adminToken) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => {});
    }
    setAdminToken(null);
    setAdminUser(null);
    navigate('/admin-login');
  }, [adminToken, navigate]);

  const cartCount = cart.reduce((acc, i) => acc + i.quantity, 0);
  const cartSubtotal = cart.reduce((acc, i) => acc + i.price * i.quantity, 0);

  return (
    <StoreContext.Provider
      value={{
        route,
        navigate,
        loading,
        products,
        categories,
        promotions,
        dailyDeals,
        flashSales,
        serverClockOffsetMs,
        getServerNowMs,
        blogPosts,
        deliveryZones,
        deliveryHours,
        slotOccupancy,
        reviews,
        websiteSettings,
        mpesaConfigured,
        refreshStore,
        cart,
        addToCart,
        updateCartQuantity,
        removeFromCart,
        clearCart,
        cartCount,
        cartSubtotal,
        cartOpen,
        setCartOpen,
        wishlist,
        toggleWishlist,
        compareIds,
        toggleCompare,
        customerUser,
        authReady,
        adminToken,
        adminUser,
        setAdminSession,
        adminLogout,
        toast,
        showToast,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
};

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
