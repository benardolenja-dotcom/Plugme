import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Plus,
  Search,
  Shield,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatKES } from '../../lib/formatters';
import { syncBlogPostToFirestore, syncWebsiteSettingsToFirestore } from '../../lib/firebase';
import {
  ALLOWED_IMAGE_ACCEPT,
  broadcastStoreSync,
  isInvalidTransientUrl,
  uploadSingleFile,
} from '../../lib/mediaUpload';
import { MediaPickerModal } from './MediaPickerModal';
import { ResilientImage } from '../ResilientImage';
import type {
  ActivityLog,
  AdminAccountPublic,
  AdminProduct,
  AdminRole,
  BlogPost,
  CouponCode,
  CustomerSummary,
  DeliveryZone,
  Order,
  PromotionBanner,
  SaleRecord,
  WebsiteContent,
} from '../../types';

const BLOG_CATEGORIES: BlogPost['category'][] = [
  'Technology News',
  'Gadget Reviews',
  'Buying Guides',
  'Smartphone Tips',
  'Product Comparisons',
  'How-To Guides',
  'New Product Releases',
];

const ALL_ROLES: AdminRole[] = [
  'PRODUCT_MANAGER',
  'ORDER_MANAGER',
  'SALES_MANAGER',
  'CONTENT_MANAGER',
  'ANALYTICS_VIEWER',
];

const PERMISSION_OPTIONS = [
  'products:read',
  'products:write',
  'categories:write',
  'inventory:write',
  'orders:read',
  'orders:write',
  'sales:read',
  'sales:write',
  'payments:read',
  'deliveries:read',
  'deliveries:write',
  'customers:read',
  'analytics:read',
  'reports:read',
  'content:read',
  'content:write',
  'blog:write',
  'promotions:write',
];

const DEFAULT_ROLE_PERMS: Record<string, string[]> = {
  PRODUCT_MANAGER: ['products:read', 'products:write', 'categories:write', 'inventory:write'],
  ORDER_MANAGER: ['orders:read', 'orders:write', 'deliveries:read', 'deliveries:write', 'customers:read'],
  SALES_MANAGER: ['sales:read', 'sales:write', 'deliveries:read', 'deliveries:write', 'reports:read', 'payments:read'],
  CONTENT_MANAGER: ['content:read', 'content:write', 'blog:write', 'promotions:write'],
  ANALYTICS_VIEWER: ['analytics:read', 'reports:read'],
};

export const ReportsUsersSettingsSection: React.FC<{
  mode: 'customers' | 'reports' | 'blog' | 'users' | 'settings';
  adminToken: string;
  currentAdminId: string;
  customers: CustomerSummary[];
  orders: Order[];
  products: AdminProduct[];
  sales: SaleRecord[];
  blogPosts: BlogPost[];
  admins: AdminAccountPublic[];
  activityLogs: ActivityLog[];
  websiteDraft: WebsiteContent | null;
  deliveryZones: DeliveryZone[];
  coupons: CouponCode[];
  promotions: PromotionBanner[];
  onRefresh: () => Promise<void>;
  onWebsitePublished: () => Promise<void>;
}> = ({
  mode,
  adminToken,
  currentAdminId,
  customers,
  orders,
  products,
  sales,
  blogPosts,
  admins,
  activityLogs,
  websiteDraft,
  deliveryZones,
  coupons,
  promotions,
  onRefresh,
  onWebsitePublished,
}) => {
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'annual'>('monthly');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Blog modal state
  const [blogModalOpen, setBlogModalOpen] = useState(false);
  const [editingBlogId, setEditingBlogId] = useState<string | null>(null);
  const [blogForm, setBlogForm] = useState({
    title: '',
    category: 'Technology News' as BlogPost['category'],
    excerpt: '',
    content: '',
    featuredImage: '/src/assets/images/hero_smartphones_flagship_1797334107300.jpg',
    relatedProductIds: [] as string[],
    seoTitle: '',
    seoDescription: '',
    published: true,
  });
  const [blogMediaPickerOpen, setBlogMediaPickerOpen] = useState(false);

  // Admin modal & re-auth state
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [adminForm, setAdminForm] = useState({
    displayName: '',
    username: '',
    email: '',
    password: '',
    role: 'SALES_MANAGER' as AdminRole,
    permissions: DEFAULT_ROLE_PERMS.SALES_MANAGER,
    reauthPassword: '',
  });
  const [editingAdminTarget, setEditingAdminTarget] = useState<AdminAccountPublic | null>(null);
  const [editAdminRole, setEditAdminRole] = useState<AdminRole>('SALES_MANAGER');
  const [editAdminPerms, setEditAdminPerms] = useState<string[]>([]);
  const [editAdminResetPassword, setEditAdminResetPassword] = useState('');
  const [editReauthPassword, setEditReauthPassword] = useState('');
  const [actionConfirmModal, setActionConfirmModal] = useState<{
    type: 'toggle' | 'delete';
    admin: AdminAccountPublic;
  } | null>(null);
  const [actionReauth, setActionReauth] = useState('');
  const [logFilter, setLogFilter] = useState<'all' | 'login'>('all');

  // Settings drafts
  const [zonesDraft, setZonesDraft] = useState<DeliveryZone[]>(deliveryZones);
  const [settingsForm, setSettingsForm] = useState({
    contactPhone: websiteDraft?.contactPhone || '',
    whatsappNumber: websiteDraft?.whatsappNumber || '',
    contactEmail: websiteDraft?.contactEmail || '',
    locationAddress: websiteDraft?.locationAddress || '',
    supportHours: websiteDraft?.supportHours || '',
    mpesaPaybillNumber: websiteDraft?.mpesaPaybillNumber || '',
    mpesaTillNumber: websiteDraft?.mpesaTillNumber || '',
    instagram: websiteDraft?.socialLinks.instagram || '',
    facebook: websiteDraft?.socialLinks.facebook || '',
    tiktok: websiteDraft?.socialLinks.tiktok || '',
    x: websiteDraft?.socialLinks.x || '',
    mpesaStk: websiteDraft?.paymentOptionsEnabled.mpesaStk ?? true,
    mpesaPaybill: websiteDraft?.paymentOptionsEnabled.mpesaPaybill ?? true,
    mpesaTill: websiteDraft?.paymentOptionsEnabled.mpesaTill ?? true,
    card: websiteDraft?.paymentOptionsEnabled.card ?? true,
    cashOnDelivery: websiteDraft?.paymentOptionsEnabled.cashOnDelivery ?? true,
  });
  const [newCoupon, setNewCoupon] = useState({ code: '', discountPercent: 10, minSpend: 1000 });
  const [newPromo, setNewPromo] = useState({
    title: '',
    description: '',
    discountText: '',
    link: '/special-offers',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    type: 'special_offer' as PromotionBanner['type'],
  });

  // --- CUSTOMERS ---
  if (mode === 'customers') {
    const q = search.trim().toLowerCase();
    const filtered = customers.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.county.toLowerCase().includes(q),
    );

    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Customers ({customers.length})</h2>
          <p className="text-xs text-slate-500">
            Real customers synced from completed and pending orders with total spend and county breakdown.
          </p>
        </div>

        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer name, phone, email, county..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#075C2A] text-[#F5F7F5]">
              <tr>
                <th className="px-3 py-3">Customer</th>
                <th className="px-3 py-3">Phone / Email</th>
                <th className="px-3 py-3">County / Town</th>
                <th className="px-3 py-3 text-right">Orders</th>
                <th className="px-3 py-3 text-right">Paid Purchases</th>
                <th className="px-3 py-3 text-right">Outstanding</th>
                <th className="px-3 py-3">Last Order</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No customer records recorded yet.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-semibold text-slate-900">{c.name}</td>
                    <td className="px-3 py-2.5">
                      <p className="font-mono text-slate-700">{c.phone}</p>
                      <p className="text-[11px] text-slate-500">{c.email || '—'}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      {c.town}, {c.county}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{c.totalOrders}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700">
                      {formatKES(c.totalPurchases)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-amber-700">
                      {formatKES(c.outstandingBalance)}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-500">
                      {new Date(c.lastOrderAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // --- SALES REPORTS ---
  if (mode === 'reports') {
    const now = Date.now();
    const cutoff =
      period === 'daily'
        ? now - 86400000
        : period === 'weekly'
          ? now - 7 * 86400000
          : period === 'monthly'
            ? now - 30 * 86400000
            : now - 365 * 86400000;

    const validSales = sales.filter(
      (s) =>
        s.orderStatus !== 'Cancelled' &&
        s.orderStatus !== 'Refunded' &&
        s.orderStatus !== 'Payment Pending' &&
        new Date(s.createdAt).getTime() >= cutoff,
    );

    const totalBuyingCost = validSales.reduce((a, s) => a + s.totalBuyingCost, 0);
    const totalSalesRev = validSales.reduce((a, s) => a + s.totalSales, 0);
    const grossProfit = totalSalesRev - totalBuyingCost;
    const deliveryRevenue = validSales.reduce(
      (a, s) => a + (s.deliveryCostPaid === 'Yes' ? s.deliveryCost : 0),
      0,
    );
    const outstandingDelivery = orders
      .filter((o) => o.deliveryPaymentStatus !== 'Paid' && o.orderStatus !== 'Cancelled')
      .reduce((a, o) => a + o.deliveryCost, 0);
    const invCostVal = products.reduce((a, p) => a + p.buyingPrice * p.stockQuantity, 0);

    const chartData = Object.entries(
      validSales.reduce<Record<string, { name: string; sales: number; profit: number }>>((acc, s) => {
        const day = s.createdAt.slice(0, 10);
        if (!acc[day]) acc[day] = { name: day, sales: 0, profit: 0 };
        acc[day].sales += s.totalSales;
        acc[day].profit += s.grossProfit;
        return acc;
      }, {}),
    )
      .map(([, v]) => v)
      .sort((a, b) => a.name.localeCompare(b.name));

    const exportExcelReport = () => {
      const rows = validSales.map((s) => ({
        Date: new Date(s.createdAt).toLocaleString(),
        Order_Number: s.orderNumber,
        Customer: s.customerName,
        Product: s.productName,
        SKU: s.sku,
        Quantity: s.quantity,
        Buying_Price_KES: s.buyingPrice,
        Selling_Price_KES: s.sellingPrice,
        Total_Buying_Cost_KES: s.totalBuyingCost,
        Total_Sales_KES: s.totalSales,
        Gross_Profit_KES: s.grossProfit,
        Payment_Mode: s.paymentMode,
        Delivery_Cost_KES: s.deliveryCost,
        Delivery_Paid: s.deliveryCostPaid,
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Sales_Report');
      XLSX.writeFile(wb, `PlugMe_Sales_Report_${period}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    };

    const exportPdfReport = () => {
      const doc = new jsPDF({ orientation: 'landscape' });
      doc.setFontSize(14);
      doc.text(`Plug Me Accessories — ${period.toUpperCase()} Financial Report`, 14, 16);
      doc.setFontSize(10);
      doc.text(
        `Revenue: ${formatKES(totalSalesRev)} | Buying Cost: ${formatKES(totalBuyingCost)} | Gross Profit: ${formatKES(grossProfit)} | Inventory Valuation: ${formatKES(invCostVal)}`,
        14,
        24,
      );
      autoTable(doc, {
        startY: 30,
        head: [['Date', 'Order #', 'Customer', 'Product', 'Qty', 'Cost (KES)', 'Sales (KES)', 'Profit (KES)', 'Mode']],
        body: validSales.map((s) => [
          s.createdAt.slice(0, 10),
          s.orderNumber,
          s.customerName,
          s.productName,
          String(s.quantity),
          s.totalBuyingCost.toLocaleString(),
          s.totalSales.toLocaleString(),
          s.grossProfit.toLocaleString(),
          s.paymentMode,
        ]),
      });
      doc.save(`PlugMe_Report_${period}_${new Date().toISOString().slice(0, 10)}.pdf`);
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Sales & Financial Reports</h2>
            <p className="text-xs text-slate-500">
              Calculated directly from recorded transactions (`Total Sales − Total Buying Cost = Gross Profit`).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(['daily', 'weekly', 'monthly', 'annual'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize ${
                  period === p
                    ? 'bg-[#075C2A] text-[#E8D5A3] border border-[#D4AF37]'
                    : 'bg-white border border-slate-200 text-slate-700'
                }`}
              >
                {p}
              </button>
            ))}
            <button
              type="button"
              onClick={exportExcelReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#16A629] hover:bg-[#075C2A] text-white rounded-lg"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
            </button>
            <button
              type="button"
              onClick={exportPdfReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#075C2A] text-[#E8D5A3] border border-[#D4AF37]/60 rounded-lg"
            >
              <FileText className="w-3.5 h-3.5" /> PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          {[
            { label: 'Total Sales Revenue', val: formatKES(totalSalesRev), tone: 'text-slate-900' },
            { label: 'Total Buying Cost', val: formatKES(totalBuyingCost), tone: 'text-slate-700' },
            { label: 'Gross Profit', val: formatKES(grossProfit), tone: 'text-[#16A629]' },
            { label: 'Delivery Revenue Paid', val: formatKES(deliveryRevenue), tone: 'text-[#075C2A]' },
            { label: 'Outstanding Delivery', val: formatKES(outstandingDelivery), tone: 'text-amber-700' },
            { label: 'Inventory Valuation', val: formatKES(invCostVal), tone: 'text-slate-900' },
          ].map((k) => (
            <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">{k.label}</p>
              <p className={`text-lg font-bold font-mono mt-1 ${k.tone}`}>{k.val}</p>
            </div>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-4">Revenue & Profit Trend (Recorded Sales)</h3>
          {chartData.length === 0 ? (
            <p className="text-xs text-slate-500 py-10 text-center">
              No confirmed sales recorded in this period yet. Record a sale in Live Sales or complete a checkout to see real trends.
            </p>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="sales" name="Sales (KES)" fill="#075C2A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="profit" name="Gross Profit (KES)" fill="#D4AF37" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- BLOG MANAGEMENT ---
  if (mode === 'blog') {
    const openNewBlog = () => {
      setEditingBlogId(null);
      setBlogForm({
        title: '',
        category: 'Technology News',
        excerpt: '',
        content: '',
        featuredImage: '/src/assets/images/hero_smartphones_flagship_1797334107300.jpg',
        relatedProductIds: [],
        seoTitle: '',
        seoDescription: '',
        published: true,
      });
      setBlogModalOpen(true);
    };

    const openEditBlog = (post: BlogPost) => {
      setEditingBlogId(post.id);
      setBlogForm({
        title: post.title,
        category: post.category,
        excerpt: post.excerpt,
        content: post.content,
        featuredImage: post.featuredImage,
        relatedProductIds: post.relatedProductIds,
        seoTitle: post.seoTitle,
        seoDescription: post.seoDescription,
        published: post.published,
      });
      setBlogModalOpen(true);
    };

    const handleBlogImageUpload = async (file: File) => {
      setBusy(true);
      setStatusMsg('');
      try {
        const uploaded = await uploadSingleFile({
          file,
          adminToken,
          folder: 'Blog',
        });
        setBlogForm((p) => ({ ...p, featuredImage: uploaded.desktopUrl || uploaded.url }));
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : 'Blog cover upload failed');
      } finally {
        setBusy(false);
      }
    };

    const saveBlog = async (e: React.FormEvent) => {
      e.preventDefault();
      if (isInvalidTransientUrl(blogForm.featuredImage)) {
        setStatusMsg('Blog image contains a temporary browser blob or local path. Upload again first.');
        return;
      }
      setBusy(true);
      setStatusMsg('');
      try {
        const url = editingBlogId ? `/api/admin/blog/${editingBlogId}` : '/api/admin/blog';
        const method = editingBlogId ? 'PUT' : 'POST';
        const res = await fetch(url, {
          method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(blogForm),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setStatusMsg(data.error || 'Could not save blog article');
          return;
        }
        if (data.post) {
          await syncBlogPostToFirestore(data.post as BlogPost).catch(() => {});
        }
        broadcastStoreSync('blog');
        setBlogModalOpen(false);
        await onRefresh();
        await onWebsitePublished();
      } finally {
        setBusy(false);
      }
    };

    const deleteBlog = async (id: string) => {
      const res = await fetch(`/api/admin/blog/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        broadcastStoreSync('blog');
        await onRefresh();
        await onWebsitePublished();
      }
    };

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Blog & Technology News ({blogPosts.length})</h2>
            <p className="text-xs text-slate-500">
              Publish gadget reviews, Nairobi buying guides, comparisons, and product launches with SEO tags.
            </p>
          </div>
          <button
            type="button"
            onClick={openNewBlog}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold green-cta rounded-lg"
          >
            <Plus className="w-4 h-4 text-[#E8D5A3]" /> Write Article
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {blogPosts.map((post) => (
            <div key={post.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <ResilientImage src={post.featuredImage} alt={post.title} showAdminError className="w-full h-40 object-cover bg-slate-100" />
              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="font-semibold text-[#075C2A]">{post.category}</span>
                    <span className={post.published ? 'text-emerald-700 font-semibold' : 'text-amber-700'}>
                      {post.published ? 'Published' : 'Draft'}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900">{post.title}</h3>
                  <p className="text-xs text-slate-500 mt-1 line-clamp-2">{post.excerpt}</p>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <span className="text-[11px] text-slate-400 font-mono">
                    {new Date(post.updatedAt).toLocaleDateString()}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditBlog(post)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 rounded"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteBlog(post.id)}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {blogModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form
              onSubmit={saveBlog}
              className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  {editingBlogId ? 'Edit Article' : 'Publish New Article'}
                </h3>
                <button type="button" onClick={() => setBlogModalOpen(false)}>
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Article Title</label>
                  <input
                    type="text"
                    required
                    value={blogForm.title}
                    onChange={(e) => setBlogForm({ ...blogForm, title: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={blogForm.category}
                    onChange={(e) =>
                      setBlogForm({ ...blogForm, category: e.target.value as BlogPost['category'] })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {BLOG_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Featured Image</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={blogForm.featuredImage}
                    onChange={(e) => setBlogForm({ ...blogForm, featuredImage: e.target.value })}
                    className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <label className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold bg-slate-100 rounded-lg cursor-pointer hover:bg-slate-200">
                    <Upload className="w-3.5 h-3.5" /> Upload
                    <input
                      type="file"
                      accept={ALLOWED_IMAGE_ACCEPT}
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleBlogImageUpload(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setBlogMediaPickerOpen(true)}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold bg-[#075C2A] text-white rounded-lg hover:bg-[#16A629]"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#E8D5A3]" /> Library
                  </button>
                </div>
                {blogForm.featuredImage && (
                  <ResilientImage
                    src={blogForm.featuredImage}
                    alt="Article preview"
                    showAdminError
                    className="mt-2 h-24 w-40 object-cover rounded-lg border border-slate-200"
                  />
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Excerpt</label>
                <textarea
                  rows={2}
                  required
                  value={blogForm.excerpt}
                  onChange={(e) => setBlogForm({ ...blogForm, excerpt: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Article Content</label>
                <textarea
                  rows={6}
                  required
                  value={blogForm.content}
                  onChange={(e) => setBlogForm({ ...blogForm, content: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">SEO Title</label>
                  <input
                    type="text"
                    value={blogForm.seoTitle}
                    onChange={(e) => setBlogForm({ ...blogForm, seoTitle: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">SEO Meta Description</label>
                  <input
                    type="text"
                    value={blogForm.seoDescription}
                    onChange={(e) => setBlogForm({ ...blogForm, seoDescription: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={blogForm.published}
                  onChange={(e) => setBlogForm({ ...blogForm, published: e.target.checked })}
                />
                Publish immediately to Storefront Blog
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBlogModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-xs font-semibold green-cta rounded-lg"
                >
                  Save Article
                </button>
              </div>
            </form>
          </div>
        )}

        <MediaPickerModal
          open={blogMediaPickerOpen}
          adminToken={adminToken}
          defaultFolder="Blog"
          title="Select or Upload Blog Cover Image"
          initialCropUrl={blogForm.featuredImage}
          onClose={() => setBlogMediaPickerOpen(false)}
          onSelect={(res) => {
            setBlogForm((p) => ({ ...p, featuredImage: res.desktopUrl || res.url }));
            setBlogMediaPickerOpen(false);
          }}
        />
      </div>
    );
  }

  // --- ADMINISTRATOR MANAGEMENT (SUPER ADMIN) ---
  if (mode === 'users') {
    const createAdmin = async (e: React.FormEvent) => {
      e.preventDefault();
      setBusy(true);
      setStatusMsg('');
      try {
        const res = await fetch('/api/admin/users', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(adminForm),
        });
        const data = await res.json();
        if (!res.ok) {
          setStatusMsg(data.error || 'Could not create admin');
          return;
        }
        setAdminModalOpen(false);
        setAdminForm({
          displayName: '',
          username: '',
          email: '',
          password: '',
          role: 'SALES_MANAGER',
          permissions: DEFAULT_ROLE_PERMS.SALES_MANAGER,
          reauthPassword: '',
        });
        await onRefresh();
      } finally {
        setBusy(false);
      }
    };

    const saveAdminUpdates = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!editingAdminTarget) return;
      setBusy(true);
      setStatusMsg('');
      try {
        const res = await fetch(`/api/admin/users/${editingAdminTarget.id}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            reauthPassword: editReauthPassword,
            role: editAdminRole,
            permissions: editAdminPerms,
            newPassword: editAdminResetPassword.trim() || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setStatusMsg(data.error || 'Could not update administrator');
          return;
        }
        setEditingAdminTarget(null);
        setEditAdminResetPassword('');
        setEditReauthPassword('');
        await onRefresh();
      } finally {
        setBusy(false);
      }
    };

    const submitSensitiveAction = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!actionConfirmModal) return;
      setBusy(true);
      setStatusMsg('');
      try {
        const { type, admin } = actionConfirmModal;
        const res =
          type === 'toggle'
            ? await fetch(`/api/admin/users/${admin.id}`, {
                method: 'PATCH',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({ active: !admin.active, reauthPassword: actionReauth }),
              })
            : await fetch(`/api/admin/users/${admin.id}`, {
                method: 'DELETE',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({ reauthPassword: actionReauth }),
              });
        const data = await res.json();
        if (!res.ok) {
          setStatusMsg(data.error || 'Action failed');
          return;
        }
        setActionConfirmModal(null);
        setActionReauth('');
        await onRefresh();
      } finally {
        setBusy(false);
      }
    };

    const filteredLogs = activityLogs.filter((l) =>
      logFilter === 'login'
        ? l.action.includes('LOGIN') || l.action.includes('LOGOUT') || l.action.includes('PASSWORD') || l.action.includes('TWO_FACTOR')
        : true,
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Administrator Management</h2>
            <p className="text-xs text-slate-500">
              Primary Super Admin holds permanent authority. Assign delegated roles, custom permissions, reset passwords, suspend, or audit login history.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setStatusMsg('');
              setAdminModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold green-cta rounded-lg"
          >
            <UserPlus className="w-4 h-4 text-[#E8D5A3]" /> Add Administrator
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#075C2A] text-[#F5F7F5]">
              <tr>
                <th className="px-3 py-3">Admin Name / Username</th>
                <th className="px-3 py-3">Email</th>
                <th className="px-3 py-3">Role &amp; Permissions</th>
                <th className="px-3 py-3">2FA</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Last Login</th>
                <th className="px-3 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {admins.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-[#d4af37]" />
                      {a.displayName}
                    </div>
                    <p className="text-[11px] font-mono text-slate-500">{a.username}</p>
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{a.email}</td>
                  <td className="px-3 py-2.5">
                    <span className="font-semibold text-slate-900">
                      {a.isOwner ? 'SUPER ADMIN / OWNER' : a.role}
                    </span>
                    <p className="text-[11px] text-slate-400">
                      {a.permissions.includes('*') ? 'Unrestricted (*)' : `${a.permissions.length} permissions`}
                    </p>
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`px-2 py-0.5 rounded font-semibold ${
                        a.twoFactorEnabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {a.twoFactorEnabled ? 'Enabled' : 'Off'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    {a.isOwner ? (
                      <span className="px-2 py-0.5 rounded font-semibold bg-amber-50 text-amber-800">
                        Permanent Owner
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setStatusMsg('');
                          setActionReauth('');
                          setActionConfirmModal({ type: 'toggle', admin: a });
                        }}
                        className={`px-2 py-0.5 rounded font-semibold ${
                          a.active ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {a.active ? 'Active' : 'Suspended'}
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-500">
                    {a.lastLoginAt ? new Date(a.lastLoginAt).toLocaleString() : 'Never'}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    {!a.isOwner && a.id !== currentAdminId && (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setStatusMsg('');
                            setEditingAdminTarget(a);
                            setEditAdminRole(a.role);
                            setEditAdminPerms(a.permissions);
                            setEditAdminResetPassword('');
                            setEditReauthPassword('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded font-semibold"
                        >
                          <Edit3 className="w-3 h-3" /> Permissions / Reset
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStatusMsg('');
                            setActionReauth('');
                            setActionConfirmModal({ type: 'delete', admin: a });
                          }}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-bold text-slate-900">Login &amp; Administrative Activity Logs</h3>
            <div className="flex gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setLogFilter('all')}
                className={`px-3 py-1 rounded-lg font-semibold ${
                  logFilter === 'all' ? 'bg-[#075C2A] text-[#E8D5A3] border border-[#D4AF37]' : 'bg-slate-100 text-slate-600'
                }`}
              >
                All Activity
              </button>
              <button
                type="button"
                onClick={() => setLogFilter('login')}
                className={`px-3 py-1 rounded-lg font-semibold ${
                  logFilter === 'login' ? 'bg-[#075C2A] text-[#E8D5A3] border border-[#D4AF37]' : 'bg-slate-100 text-slate-600'
                }`}
              >
                Login &amp; Auth Events
              </button>
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
            {filteredLogs.slice(0, 60).map((log) => (
              <div key={log.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-900">{log.actorUsername}</span>{' '}
                  <span className="text-slate-400">({log.actorRole})</span>{' '}
                  <span className="font-mono text-[#075C2A] font-semibold">{log.action}</span> —{' '}
                  <span className="text-slate-600">{log.details}</span>
                </div>
                <span className="font-mono text-[11px] text-slate-400">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>

        {adminModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form
              onSubmit={createAdmin}
              className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">Create Secondary Administrator</h3>
                <button type="button" onClick={() => setAdminModalOpen(false)}>
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              {statusMsg && <p className="text-xs text-red-600">{statusMsg}</p>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Full / Admin Name</label>
                  <input
                    type="text"
                    required
                    value={adminForm.displayName}
                    onChange={(e) => setAdminForm({ ...adminForm, displayName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
                  <input
                    type="text"
                    required
                    value={adminForm.username}
                    onChange={(e) => setAdminForm({ ...adminForm, username: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={adminForm.email}
                    onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Strong Password</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={adminForm.password}
                    onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Delegated Role</label>
                <select
                  value={adminForm.role}
                  onChange={(e) => {
                    const r = e.target.value as AdminRole;
                    setAdminForm({
                      ...adminForm,
                      role: r,
                      permissions: DEFAULT_ROLE_PERMS[r] || [],
                    });
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Granular Permissions</label>
                <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto border border-slate-200 rounded-lg p-2.5 text-[11px]">
                  {PERMISSION_OPTIONS.map((perm) => (
                    <label key={perm} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={adminForm.permissions.includes(perm)}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...adminForm.permissions, perm]
                            : adminForm.permissions.filter((p) => p !== perm);
                          setAdminForm({ ...adminForm, permissions: next });
                        }}
                      />
                      <span className="font-mono">{perm}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-amber-900 mb-1">
                  Confirm Super Admin Password (Re-authentication)
                </label>
                <input
                  type="password"
                  required
                  value={adminForm.reauthPassword}
                  onChange={(e) => setAdminForm({ ...adminForm, reauthPassword: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-amber-300 bg-amber-50 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAdminModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-xs font-semibold green-cta rounded-lg"
                >
                  Create Administrator
                </button>
              </div>
            </form>
          </div>
        )}

        {editingAdminTarget && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form
              onSubmit={saveAdminUpdates}
              className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  Manage {editingAdminTarget.username}
                </h3>
                <button type="button" onClick={() => setEditingAdminTarget(null)}>
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              {statusMsg && <p className="text-xs text-red-600">{statusMsg}</p>}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
                <select
                  value={editAdminRole}
                  onChange={(e) => {
                    const r = e.target.value as AdminRole;
                    setEditAdminRole(r);
                    setEditAdminPerms(DEFAULT_ROLE_PERMS[r] || []);
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Permissions</label>
                <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto border border-slate-200 rounded-lg p-2.5 text-[11px]">
                  {PERMISSION_OPTIONS.map((perm) => (
                    <label key={perm} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editAdminPerms.includes(perm)}
                        onChange={(e) =>
                          setEditAdminPerms(
                            e.target.checked
                              ? [...editAdminPerms, perm]
                              : editAdminPerms.filter((p) => p !== perm),
                          )
                        }
                      />
                      <span className="font-mono">{perm}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Reset Password (leave blank to keep unchanged)
                </label>
                <input
                  type="password"
                  value={editAdminResetPassword}
                  onChange={(e) => setEditAdminResetPassword(e.target.value)}
                  placeholder="8+ chars, upper/lower/number"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-amber-900 mb-1">
                  Confirm Super Admin Password (Re-authentication)
                </label>
                <input
                  type="password"
                  required
                  value={editReauthPassword}
                  onChange={(e) => setEditReauthPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-amber-300 bg-amber-50 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingAdminTarget(null)}
                  className="px-4 py-2 text-xs font-semibold bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-xs font-semibold green-cta rounded-lg"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        )}

        {actionConfirmModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form onSubmit={submitSensitiveAction} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  {actionConfirmModal.type === 'delete'
                    ? `Delete ${actionConfirmModal.admin.username}?`
                    : `${actionConfirmModal.admin.active ? 'Suspend' : 'Reactivate'} ${actionConfirmModal.admin.username}?`}
                </h3>
                <button type="button" onClick={() => setActionConfirmModal(null)}>
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              {statusMsg && <p className="text-xs text-red-600">{statusMsg}</p>}
              <div>
                <label className="block text-xs font-semibold text-amber-900 mb-1">
                  Enter Super Admin Password to Confirm
                </label>
                <input
                  type="password"
                  required
                  value={actionReauth}
                  onChange={(e) => setActionReauth(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-amber-300 bg-amber-50 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActionConfirmModal(null)}
                  className="px-4 py-2 text-xs font-semibold bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-xs font-semibold bg-red-600 text-white rounded-lg"
                >
                  Confirm Action
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // --- STORE SETTINGS, DELIVERY ZONES, COUPONS & PROMOTIONS ---
  const saveStoreSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!websiteDraft) return;
    setBusy(true);
    setStatusMsg('');
    try {
      const freshRes = await fetch('/api/admin/website', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const freshData = freshRes.ok ? await freshRes.json().catch(() => ({})) : {};
      const baseDraft: WebsiteContent = freshData.draft || websiteDraft;

      const updated: WebsiteContent = {
        ...baseDraft,
        contactPhone: settingsForm.contactPhone.trim(),
        whatsappNumber: settingsForm.whatsappNumber.trim(),
        contactEmail: settingsForm.contactEmail.trim(),
        locationAddress: settingsForm.locationAddress.trim(),
        supportHours: settingsForm.supportHours.trim(),
        mpesaPaybillNumber: settingsForm.mpesaPaybillNumber.trim(),
        mpesaTillNumber: settingsForm.mpesaTillNumber.trim(),
        socialLinks: {
          instagram: settingsForm.instagram.trim(),
          facebook: settingsForm.facebook.trim(),
          tiktok: settingsForm.tiktok.trim(),
          x: settingsForm.x.trim(),
        },
        paymentOptionsEnabled: {
          ...baseDraft.paymentOptionsEnabled,
          mpesaStk: settingsForm.mpesaStk,
          mpesaPaybill: settingsForm.mpesaPaybill,
          mpesaTill: settingsForm.mpesaTill,
          card: settingsForm.card,
          cashOnDelivery: settingsForm.cashOnDelivery,
        },
      };
      await fetch('/api/admin/website/draft', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(updated),
      });
      const pubRes = await fetch('/api/admin/website/publish', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (pubRes.ok) {
        const pubData = await pubRes.json().catch(() => ({}));
        if (pubData.published) {
          await syncWebsiteSettingsToFirestore(pubData.published as WebsiteContent).catch(() => {});
        }
      }
      broadcastStoreSync('website');
      setStatusMsg('Store settings saved and published live.');
      await onRefresh();
      await onWebsitePublished();
    } finally {
      setBusy(false);
    }
  };

  const saveDeliveryZones = async () => {
    setBusy(true);
    try {
      await fetch('/api/admin/delivery-zones', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ zones: zonesDraft }),
      });
      broadcastStoreSync('delivery_zones');
      setStatusMsg('Delivery zones updated.');
      await onRefresh();
      await onWebsitePublished();
    } finally {
      setBusy(false);
    }
  };

  const addCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetch('/api/admin/coupons', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(newCoupon),
    });
    setNewCoupon({ code: '', discountPercent: 10, minSpend: 1000 });
    await onRefresh();
  };

  const addPromotion = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetch('/api/admin/promotions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(newPromo),
    });
    setNewPromo({ ...newPromo, title: '', description: '', discountText: '' });
    await onRefresh();
    await onWebsitePublished();
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Store Settings, Kenyan Zones & Promotions</h2>
        <p className="text-xs text-slate-500">
          Configure official phone/WhatsApp support numbers, M-Pesa Paybill/Till details, delivery zones, coupons, and scheduled banners.
        </p>
      </div>

      {statusMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl">
          {statusMsg}
        </div>
      )}

      <form onSubmit={saveStoreSettings} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-bold text-slate-900">Business Contact, WhatsApp & Payment Channels</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
            <input
              type="text"
              value={settingsForm.contactPhone}
              onChange={(e) => setSettingsForm({ ...settingsForm, contactPhone: e.target.value })}
              placeholder="+2547..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              WhatsApp Ordering Number (254...)
            </label>
            <input
              type="text"
              value={settingsForm.whatsappNumber}
              onChange={(e) => setSettingsForm({ ...settingsForm, whatsappNumber: e.target.value })}
              placeholder="254712345678"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Support Email</label>
            <input
              type="email"
              value={settingsForm.contactEmail}
              onChange={(e) => setSettingsForm({ ...settingsForm, contactEmail: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nairobi Store Address</label>
            <input
              type="text"
              value={settingsForm.locationAddress}
              onChange={(e) => setSettingsForm({ ...settingsForm, locationAddress: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Support Hours</label>
            <input
              type="text"
              value={settingsForm.supportHours}
              onChange={(e) => setSettingsForm({ ...settingsForm, supportHours: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">M-Pesa Paybill Number</label>
            <input
              type="text"
              value={settingsForm.mpesaPaybillNumber}
              onChange={(e) => setSettingsForm({ ...settingsForm, mpesaPaybillNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">M-Pesa Buy Goods Till Number</label>
            <input
              type="text"
              value={settingsForm.mpesaTillNumber}
              onChange={(e) => setSettingsForm({ ...settingsForm, mpesaTillNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-4 text-xs font-medium text-slate-700">
          {(
            [
              ['mpesaStk', 'M-Pesa STK Push'],
              ['mpesaPaybill', 'M-Pesa Paybill'],
              ['mpesaTill', 'M-Pesa Till'],
              ['card', 'Card Payments'],
              ['cashOnDelivery', 'Cash on Delivery'],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={settingsForm[k]}
                onChange={(e) => setSettingsForm({ ...settingsForm, [k]: e.target.checked })}
              />
              {label}
            </label>
          ))}
        </div>
        <button
          type="submit"
          disabled={busy}
          className="px-5 py-2.5 text-xs font-semibold green-cta rounded-lg"
        >
          Save & Publish Store Settings
        </button>
      </form>

      {/* Delivery Zones */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">Kenya Delivery Zones & Fees</h3>
          <button
            type="button"
            onClick={saveDeliveryZones}
            disabled={busy}
            className="px-4 py-1.5 text-xs font-semibold bg-[#075C2A] text-[#E8D5A3] border border-[#D4AF37]/60 hover:bg-[#05441F] rounded-lg"
          >
            Save Zones
          </button>
        </div>
        <div className="space-y-2">
          {zonesDraft.map((z, idx) => (
            <div key={z.id} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center border border-slate-100 p-2.5 rounded-lg">
              <input
                type="text"
                value={z.name}
                onChange={(e) => {
                  const next = [...zonesDraft];
                  next[idx] = { ...z, name: e.target.value };
                  setZonesDraft(next);
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded"
              />
              <input
                type="number"
                value={z.fee}
                onChange={(e) => {
                  const next = [...zonesDraft];
                  next[idx] = { ...z, fee: Number(e.target.value) };
                  setZonesDraft(next);
                }}
                className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded"
              />
              <input
                type="number"
                value={z.freeThreshold}
                onChange={(e) => {
                  const next = [...zonesDraft];
                  next[idx] = { ...z, freeThreshold: Number(e.target.value) };
                  setZonesDraft(next);
                }}
                className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded"
              />
              <input
                type="text"
                value={z.estimatedTime}
                onChange={(e) => {
                  const next = [...zonesDraft];
                  next[idx] = { ...z, estimatedTime: e.target.value };
                  setZonesDraft(next);
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded"
              />
            </div>
          ))}
        </div>
      </div>

      {/* Coupons & Promotions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Coupon Codes</h3>
          <form onSubmit={addCoupon} className="flex gap-2">
            <input
              type="text"
              required
              placeholder="CODE"
              value={newCoupon.code}
              onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value.toUpperCase() })}
              className="flex-1 px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded uppercase"
            />
            <input
              type="number"
              min={1}
              max={90}
              value={newCoupon.discountPercent}
              onChange={(e) => setNewCoupon({ ...newCoupon, discountPercent: Number(e.target.value) })}
              className="w-16 px-2 py-1.5 text-xs font-mono border border-slate-200 rounded"
            />
            <button type="submit" className="px-3 py-1.5 text-xs font-semibold bg-[#075C2A] hover:bg-[#05441F] text-white rounded">
              Add
            </button>
          </form>
          <div className="divide-y divide-slate-100 text-xs">
            {coupons.map((c) => (
              <div key={c.id} className="py-2 flex items-center justify-between">
                <span>
                  <strong className="font-mono">{c.code}</strong> ({c.discountPercent}% off, min{' '}
                  {formatKES(c.minSpend)})
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await fetch(`/api/admin/coupons/${c.id}`, {
                      method: 'DELETE',
                      headers: { Authorization: `Bearer ${adminToken}` },
                    });
                    await onRefresh();
                  }}
                  className="text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Scheduled Promotional Campaigns</h3>
          <form onSubmit={addPromotion} className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                placeholder="Campaign Title"
                value={newPromo.title}
                onChange={(e) => setNewPromo({ ...newPromo, title: e.target.value })}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded"
              />
              <input
                type="text"
                required
                placeholder="Discount Label (e.g. Up to 20% Off)"
                value={newPromo.discountText}
                onChange={(e) => setNewPromo({ ...newPromo, discountText: e.target.value })}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded"
              />
            </div>
            <button type="submit" className="px-3 py-1.5 text-xs font-semibold bg-[#075C2A] hover:bg-[#05441F] text-white rounded">
              Schedule Campaign
            </button>
          </form>
          <div className="divide-y divide-slate-100 text-xs">
            {promotions.map((p) => (
              <div key={p.id} className="py-2 flex items-center justify-between">
                <div>
                  <p className="font-semibold">{p.title}</p>
                  <p className="text-[11px] text-slate-500">{p.discountText}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await fetch(`/api/admin/promotions/${p.id}`, {
                      method: 'DELETE',
                      headers: { Authorization: `Bearer ${adminToken}` },
                    });
                    await onRefresh();
                    await onWebsitePublished();
                  }}
                  className="text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
