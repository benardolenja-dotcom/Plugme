import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Boxes,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  FolderTree,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  Palette,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Tag,
  Truck,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatKES } from '../../lib/formatters';
import { PlugMeLogo } from '../../components/PlugMeLogo';
import type {
  ActivityLog,
  AdminAccountPublic,
  AdminProduct,
  BlogPost,
  Category,
  CouponCode,
  CustomerSummary,
  DeliveryZone,
  InventoryMovement,
  Order,
  PaymentRecord,
  PromotionBanner,
  SaleRecord,
  SalesDocumentRecord,
  WebsiteContent,
} from '../../types';
import { CatalogInventorySection } from '../../components/admin/CatalogInventorySection';
import { OrdersPaymentsDeliverySection } from '../../components/admin/OrdersPaymentsDeliverySection';
import { LiveSalesSection } from '../../components/admin/LiveSalesSection';
import { KenyaAnalyticsMap } from '../../components/admin/KenyaAnalyticsMap';
import { WebsiteEditorSection } from '../../components/admin/WebsiteEditorSection';
import { WebsiteMediaManager } from '../../components/admin/WebsiteMediaManager';
import { HeroPromotionManager } from '../../components/admin/HeroPromotionManager';
import { DailyDealsManager } from '../../components/admin/DailyDealsManager';
import { FlashSalesManager } from '../../components/admin/FlashSalesManager';
import { DeliveryHoursManager } from '../../components/admin/DeliveryHoursManager';
import { ReportsUsersSettingsSection } from '../../components/admin/ReportsUsersSettingsSection';
import { OwnerSecuritySection } from '../../components/admin/OwnerSecuritySection';
import { ImageDiagnosticsPanel } from '../../components/admin/ImageDiagnosticsPanel';

type AdminSectionKey =
  | 'overview'
  | 'products'
  | 'categories'
  | 'inventory'
  | 'orders'
  | 'sales'
  | 'payments'
  | 'deliveries'
  | 'delivery-hours'
  | 'customers'
  | 'analytics'
  | 'reports'
  | 'daily-deals'
  | 'flash-sales'
  | 'hero'
  | 'media'
  | 'image-diagnostics'
  | 'website'
  | 'blog'
  | 'users'
  | 'settings'
  | 'security';

interface OverviewStats {
  salesToday: number;
  salesMonth: number;
  totalOrders: number;
  pendingOrders: number;
  confirmedPayments: number;
  totalBuyingCost: number | null;
  grossProfit: number | null;
  pendingDeliveries: number;
  completedDeliveries: number;
  lowStockProducts: number;
  totalCustomers: number;
}

export const AdminDashboardPage: React.FC = () => {
  const { adminToken, adminUser, adminLogout, navigate, refreshStore, deliveryHours } = useStore();
  const [section, setSection] = useState<AdminSectionKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [salesDocuments, setSalesDocuments] = useState<SalesDocumentRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [blogPosts, setBlogPosts] = useState<BlogPost[]>([]);
  const [admins, setAdmins] = useState<AdminAccountPublic[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [websiteDraft, setWebsiteDraft] = useState<WebsiteContent | null>(null);
  const [deliveryZones, setDeliveryZones] = useState<DeliveryZone[]>([]);
  const [coupons, setCoupons] = useState<CouponCode[]>([]);
  const [promotions, setPromotions] = useState<PromotionBanner[]>([]);

  const hasPerm = useCallback(
    (perm?: string) => {
      if (!adminUser) return false;
      if (!perm) return true;
      if (adminUser.role === 'SUPER_ADMIN' || adminUser.permissions.includes('*')) return true;
      return adminUser.permissions.includes(perm);
    },
    [adminUser],
  );

  const loadAll = useCallback(async () => {
    if (!adminToken || !adminUser) return;
    const headers = { Authorization: `Bearer ${adminToken}` };

    const safeGet = async (url: string) => {
      const r = await fetch(url, { headers });
      return r.ok ? r.json() : null;
    };

    const requests: Promise<void>[] = [
      safeGet('/api/admin/overview').then((d) => {
        if (d?.stats) setOverview(d.stats);
      }),
      safeGet('/api/store/bootstrap').then((d) => {
        if (d?.categories) setCategories(d.categories);
      }),
    ];

    if (hasPerm('products:read')) {
      requests.push(
        safeGet('/api/admin/inventory').then((d) => {
          if (d?.products) setProducts(d.products);
          if (d?.movements) setMovements(d.movements);
        }),
      );
    }
    if (hasPerm('orders:read') || hasPerm('deliveries:read')) {
      requests.push(
        safeGet('/api/admin/orders').then((d) => {
          if (d?.orders) setOrders(d.orders);
        }),
      );
    }
    if (hasPerm('sales:read') || hasPerm('reports:read')) {
      requests.push(
        safeGet('/api/admin/sales').then((d) => {
          if (d?.sales) setSales(d.sales);
        }),
        safeGet('/api/admin/sales-documents').then((d) => {
          if (d?.documents) setSalesDocuments(d.documents);
        }),
      );
    }
    if (hasPerm('payments:read') || hasPerm('orders:read')) {
      requests.push(
        safeGet('/api/admin/payments').then((d) => {
          if (d?.payments) setPayments(d.payments);
        }),
      );
    }
    if (hasPerm('customers:read')) {
      requests.push(
        safeGet('/api/admin/customers').then((d) => {
          if (d?.customers) setCustomers(d.customers);
        }),
      );
    }
    if (hasPerm('blog:write') || hasPerm('content:read')) {
      requests.push(
        safeGet('/api/admin/blog').then((d) => {
          if (d?.blogPosts) setBlogPosts(d.blogPosts);
        }),
        safeGet('/api/admin/website').then((d) => {
          if (d?.draft) setWebsiteDraft(d.draft);
          if (d?.deliveryZones) setDeliveryZones(d.deliveryZones);
          if (d?.coupons) setCoupons(d.coupons);
          if (d?.promotions) setPromotions(d.promotions);
        }),
      );
    }
    if (hasPerm('admins:manage')) {
      requests.push(
        safeGet('/api/admin/users').then((d) => {
          if (d?.admins) setAdmins(d.admins);
          if (d?.activityLogs) setActivityLogs(d.activityLogs);
        }),
      );
    }

    await Promise.all(requests);
  }, [adminToken, adminUser, hasPerm]);

  useEffect(() => {
    if (!adminToken || !adminUser) {
      navigate('/admin-login');
      return;
    }
    void loadAll();
  }, [adminToken, adminUser, loadAll, navigate]);

  if (!adminToken || !adminUser) return null;

  const rawNavItems: Array<{ key: AdminSectionKey; label: string; icon: React.ReactNode; perms?: string[] }> = [
    { key: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { key: 'products', label: 'Products', icon: <Package className="w-4 h-4" />, perms: ['products:read'] },
    { key: 'categories', label: 'Categories', icon: <FolderTree className="w-4 h-4" />, perms: ['categories:write'] },
    { key: 'inventory', label: 'Inventory', icon: <Boxes className="w-4 h-4" />, perms: ['products:read'] },
    { key: 'orders', label: 'Orders', icon: <ShoppingBag className="w-4 h-4" />, perms: ['orders:read'] },
    { key: 'sales', label: 'Daily Sales & Docs', icon: <Receipt className="w-4 h-4" />, perms: ['sales:read'] },
    { key: 'payments', label: 'M-Pesa Payments', icon: <CreditCard className="w-4 h-4" />, perms: ['payments:read'] },
    { key: 'deliveries', label: 'Deliveries', icon: <Truck className="w-4 h-4" />, perms: ['deliveries:read'] },
    { key: 'delivery-hours', label: 'Delivery Hours', icon: <Clock className="w-4 h-4" />, perms: ['deliveries:write'] },
    { key: 'customers', label: 'Customers', icon: <Users className="w-4 h-4" />, perms: ['customers:read'] },
    { key: 'analytics', label: 'Visitors & Customer Map', icon: <MapPin className="w-4 h-4" />, perms: ['analytics:read'] },
    { key: 'reports', label: 'Sales Reports', icon: <BarChart3 className="w-4 h-4" />, perms: ['reports:read'] },
    { key: 'daily-deals', label: 'Daily Deals Manager', icon: <Tag className="w-4 h-4" />, perms: ['promotions:write', 'content:write'] },
    { key: 'flash-sales', label: 'Flash Sales Manager', icon: <Zap className="w-4 h-4" />, perms: ['promotions:write', 'content:write'] },
    { key: 'media', label: 'Website Media Manager', icon: <ImageIcon className="w-4 h-4" />, perms: ['content:write', 'products:write'] },
    { key: 'image-diagnostics', label: 'Image Display Diagnostics', icon: <Activity className="w-4 h-4" />, perms: ['content:read', 'products:read'] },
    { key: 'hero', label: 'Banners & Media', icon: <Sparkles className="w-4 h-4" />, perms: ['content:write'] },
    { key: 'website', label: 'Website Editor', icon: <Palette className="w-4 h-4" />, perms: ['content:read'] },
    { key: 'blog', label: 'Blog Manager', icon: <BookOpen className="w-4 h-4" />, perms: ['blog:write'] },
    { key: 'users', label: 'Administrators', icon: <ShieldCheck className="w-4 h-4" />, perms: ['admins:manage'] },
    { key: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" />, perms: ['content:write'] },
    { key: 'security', label: 'Account & 2FA', icon: <KeyRound className="w-4 h-4" /> },
  ];
  const navItems = rawNavItems.filter(
    (item) => !item.perms || item.perms.some((p) => hasPerm(p)),
  );

  return (
    <div className="min-h-screen bg-[#F5F7F5] flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex w-64 flex-col bg-[#075C2A] text-emerald-50 border-r border-[#D4AF37]/40 shrink-0 sticky top-0 h-screen">
        <div className="p-5 border-b border-white/15">
          <PlugMeLogo
            text="PLUG ME ADMIN"
            desktopLogoUrl={websiteDraft?.desktopLogoUrl}
            mobileLogoUrl={websiteDraft?.mobileLogoUrl}
            variant="on-dark"
            compact
          />
          <p className="text-[11px] text-white font-semibold mt-2 truncate">
            {adminUser.displayName || adminUser.username}
          </p>
          <p className="text-[10px] text-[#E8D5A3]">
            @{adminUser.username} • {adminUser.isOwner ? 'OWNER' : adminUser.role}
          </p>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {navItems.map((item) => {
            const active = section === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSection(item.key)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg transition border ${
                  active
                    ? 'bg-[#16A629] text-white border-[#D4AF37] shadow-xs'
                    : 'text-emerald-100/85 border-transparent hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className={active ? 'text-[#E8D5A3]' : 'text-[#D4AF37]/80'}>{item.icon}</span>
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/15 space-y-1.5">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-emerald-100 hover:bg-white/10 rounded-lg"
          >
            <ExternalLink className="w-4 h-4 text-[#E8D5A3]" /> View Live Storefront
          </button>
          <button
            type="button"
            onClick={() => adminLogout()}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-red-200 hover:bg-red-950/40 rounded-lg"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/55" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-64 bg-[#075C2A] text-emerald-50 flex flex-col h-full p-4">
            <div className="flex items-center justify-between mb-4">
              <PlugMeLogo text="PLUG ME ADMIN" variant="on-dark" compact />
              <button type="button" onClick={() => setMobileMenuOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-1">
              {navItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setSection(item.key);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg border ${
                    section === item.key
                      ? 'bg-[#16A629] text-white border-[#D4AF37]'
                      : 'text-emerald-100 border-transparent'
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => adminLogout()}
              className="mt-3 flex items-center gap-2 px-3 py-2 text-xs text-red-200"
            >
              <LogOut className="w-4 h-4" /> Sign Out
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-slate-700 rounded-lg border border-slate-200"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-sm font-bold text-slate-900 capitalize">
              {navItems.find((i) => i.key === section)?.label || 'Overview'}
            </h1>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setSection('security')}
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold transition ${
                adminUser.twoFactorEnabled
                  ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              {adminUser.twoFactorEnabled ? '2FA Active' : 'Enable 2FA'}
            </button>
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 rounded-md font-mono text-slate-700">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              {adminUser.isOwner ? 'SUPER ADMIN / OWNER' : adminUser.role}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {section === 'overview' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Executive Business Overview</h2>
                <p className="text-xs text-slate-500">
                  Real-time metrics calculated directly from database orders, inventory, deliveries, and recorded sales.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Total Sales Today', value: formatKES(overview?.salesToday ?? 0) },
                  { label: 'Total Sales This Month', value: formatKES(overview?.salesMonth ?? 0) },
                  { label: 'Total Orders', value: String(overview?.totalOrders ?? 0) },
                  { label: 'Pending Orders', value: String(overview?.pendingOrders ?? 0) },
                  { label: 'Confirmed M-Pesa Payments', value: String(overview?.confirmedPayments ?? 0) },
                  ...(overview?.totalBuyingCost !== null && overview?.totalBuyingCost !== undefined
                    ? [{ label: 'Total Buying Cost', value: formatKES(overview.totalBuyingCost) }]
                    : []),
                  ...(overview?.grossProfit !== null && overview?.grossProfit !== undefined
                    ? [{ label: 'Total Gross Profit', value: formatKES(overview.grossProfit) }]
                    : []),
                  { label: 'Pending Deliveries', value: String(overview?.pendingDeliveries ?? 0) },
                  { label: 'Completed Deliveries', value: String(overview?.completedDeliveries ?? 0) },
                  { label: 'Low Stock Alerts', value: String(overview?.lowStockProducts ?? 0) },
                  { label: 'Total Customers', value: String(overview?.totalCustomers ?? 0) },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="bg-white border border-slate-200 hover:border-[#D4AF37]/60 rounded-xl p-4 flex flex-col justify-between transition-colors"
                  >
                    <span className="text-[11px] font-semibold text-slate-500 uppercase">{kpi.label}</span>
                    <span className="text-xl font-bold font-mono text-[#075C2A] mt-2">{kpi.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(section === 'products' || section === 'categories' || section === 'inventory') && (
            <CatalogInventorySection
              mode={section}
              adminToken={adminToken}
              products={products}
              categories={categories}
              movements={movements}
              canWriteProducts={hasPerm('products:write')}
              canWriteCategories={hasPerm('categories:write')}
              canWriteInventory={hasPerm('inventory:write')}
              onRefresh={async () => {
                await loadAll();
                await refreshStore();
              }}
            />
          )}

          {(section === 'orders' || section === 'payments' || section === 'deliveries') && (
            <OrdersPaymentsDeliverySection
              mode={section}
              adminToken={adminToken}
              orders={orders}
              payments={payments}
              deliveryHours={deliveryHours}
              canWriteOrders={hasPerm('orders:write')}
              canWriteDeliveries={hasPerm('deliveries:write')}
              onRefresh={loadAll}
            />
          )}

          {section === 'delivery-hours' && (
            <DeliveryHoursManager
              adminToken={adminToken}
              deliveryZones={deliveryZones}
              onPublished={async () => {
                await loadAll();
                await refreshStore();
              }}
            />
          )}

          {section === 'sales' && (
            <LiveSalesSection
              adminToken={adminToken}
              sales={sales}
              salesDocuments={salesDocuments}
              products={products}
              categories={categories}
              canWrite={hasPerm('sales:write')}
              onRefresh={loadAll}
            />
          )}

          {section === 'analytics' && <KenyaAnalyticsMap adminToken={adminToken} />}

          {section === 'daily-deals' && (
            <DailyDealsManager
              adminToken={adminToken}
              products={products}
              onPublished={async () => {
                await loadAll();
                await refreshStore();
              }}
            />
          )}

          {section === 'flash-sales' && (
            <FlashSalesManager
              adminToken={adminToken}
              products={products}
              onPublished={async () => {
                await loadAll();
                await refreshStore();
              }}
            />
          )}

          {section === 'media' && (
            <WebsiteMediaManager
              adminToken={adminToken}
              products={products}
              categories={categories}
              blogPosts={blogPosts}
              onPublished={async () => {
                await loadAll();
                await refreshStore();
              }}
            />
          )}

          {section === 'image-diagnostics' && (
            <ImageDiagnosticsPanel
              adminToken={adminToken}
              onRepaired={async () => {
                await loadAll();
                await refreshStore();
              }}
            />
          )}

          {section === 'hero' && (
            <HeroPromotionManager
              adminToken={adminToken}
              products={products}
              onPublished={async () => {
                await loadAll();
                await refreshStore();
              }}
            />
          )}

          {section === 'website' && (
            <WebsiteEditorSection adminToken={adminToken} onPublished={refreshStore} />
          )}

          {(section === 'customers' ||
            section === 'reports' ||
            section === 'blog' ||
            section === 'users' ||
            section === 'settings') && (
            <ReportsUsersSettingsSection
              mode={section}
              adminToken={adminToken}
              currentAdminId={adminUser.id}
              customers={customers}
              orders={orders}
              products={products}
              sales={sales}
              blogPosts={blogPosts}
              admins={admins}
              activityLogs={activityLogs}
              websiteDraft={websiteDraft}
              deliveryZones={deliveryZones}
              coupons={coupons}
              promotions={promotions}
              onRefresh={loadAll}
              onWebsitePublished={refreshStore}
            />
          )}

          {section === 'security' && <OwnerSecuritySection />}
        </main>
      </div>
    </div>
  );
};
