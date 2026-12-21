import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { formatKES } from '../../lib/formatters';
import type {
  AdminProduct,
  Category,
  ExtractedSaleRowDraft,
  OrderStatus,
  SaleRecord,
  SalesDocumentRecord,
} from '../../types';

type DatePreset = 'today' | 'yesterday' | 'last7' | 'month' | 'all' | 'custom';

const ORDER_STATUS_OPTIONS: OrderStatus[] = [
  'Order Received',
  'Payment Pending',
  'Payment Confirmed',
  'Processing',
  'Packed',
  'Dispatched',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
  'Refunded',
];

function toLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isConfirmedSale(status: OrderStatus): boolean {
  return status !== 'Cancelled' && status !== 'Refunded' && status !== 'Payment Pending';
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const LiveSalesSection: React.FC<{
  adminToken: string;
  sales: SaleRecord[];
  salesDocuments: SalesDocumentRecord[];
  products: AdminProduct[];
  categories: Category[];
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}> = ({ adminToken, sales, salesDocuments, products, categories, canWrite, onRefresh }) => {
  // Dashboard & table filters
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [customStart, setCustomStart] = useState(() => toLocalYmd(new Date(Date.now() - 6 * 86400000)));
  const [customEnd, setCustomEnd] = useState(() => toLocalYmd(new Date()));
  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Upload & extraction staging state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadSalesDate, setUploadSalesDate] = useState(() => toLocalYmd(new Date()));
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [stagedDrafts, setStagedDrafts] = useState<ExtractedSaleRowDraft[]>([]);
  const [importing, setImporting] = useState(false);

  // Document preview modal (authenticated Blob URL)
  const [docPreview, setDocPreview] = useState<{
    name: string;
    mimeType: string;
    objectUrl: string;
  } | null>(null);

  // Record New Sale modal
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState(products[0]?.id || '');
  const [customerName, setCustomerName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [buyingPrice, setBuyingPrice] = useState(products[0]?.buyingPrice || 0);
  const [sellingPrice, setSellingPrice] = useState(products[0]?.sellingPrice || 0);
  const [quantity, setQuantity] = useState(1);
  const [paymentMode, setPaymentMode] = useState<SaleRecord['paymentMode']>('M-Pesa');
  const [mpesaCode, setMpesaCode] = useState('');
  const [deliveryCost, setDeliveryCost] = useState(0);
  const [deliveryCostPaid, setDeliveryCostPaid] = useState<SaleRecord['deliveryCostPaid']>('Yes');
  const [deliveryDone, setDeliveryDone] = useState<SaleRecord['deliveryDone']>('Yes');
  const [orderStatus, setOrderStatus] = useState<OrderStatus>('Delivered');
  const [saleCreatedAt, setSaleCreatedAt] = useState(() => toLocalYmd(new Date()));
  const [attachmentDocId, setAttachmentDocId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Edit existing sale modal
  const [editingSale, setEditingSale] = useState<SaleRecord | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const todayYmd = useMemo(() => toLocalYmd(new Date()), []);
  const yesterdayYmd = useMemo(() => toLocalYmd(new Date(Date.now() - 86400000)), []);

  // Sales matching date preset
  const dateFilteredSales = useMemo(() => {
    const now = new Date();
    const monthPrefix = todayYmd.slice(0, 7);
    const sevenDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();

    return sales.filter((s) => {
      const d = new Date(s.createdAt);
      if (Number.isNaN(d.getTime())) return true;
      const ymd = toLocalYmd(d);

      if (datePreset === 'today') return ymd === todayYmd;
      if (datePreset === 'yesterday') return ymd === yesterdayYmd;
      if (datePreset === 'last7') return d.getTime() >= sevenDaysAgo;
      if (datePreset === 'month') return ymd.startsWith(monthPrefix);
      if (datePreset === 'custom') {
        if (customStart && ymd < customStart) return false;
        if (customEnd && ymd > customEnd) return false;
        return true;
      }
      return true;
    });
  }, [sales, datePreset, customStart, customEnd, todayYmd, yesterdayYmd]);

  // Real-time Dashboard KPIs
  const dashboardStats = useMemo(() => {
    const todayConfirmed = sales.filter(
      (s) => toLocalYmd(new Date(s.createdAt)) === todayYmd && isConfirmedSale(s.orderStatus),
    );
    const todaySalesTotal = todayConfirmed.reduce((acc, s) => acc + s.totalSales, 0);

    const confirmed = dateFilteredSales.filter((s) => isConfirmedSale(s.orderStatus));
    const pending = dateFilteredSales.filter((s) => s.orderStatus === 'Payment Pending');
    const cancelled = dateFilteredSales.filter(
      (s) => s.orderStatus === 'Cancelled' || s.orderStatus === 'Refunded',
    );

    const periodSales = confirmed.reduce((acc, s) => acc + s.totalSales, 0);
    const totalBuyingCost = confirmed.reduce((acc, s) => acc + s.totalBuyingCost, 0);
    const grossProfit = periodSales - totalBuyingCost;
    const totalProductsSold = confirmed.reduce((acc, s) => acc + s.quantity, 0);

    const mpesaSales = confirmed
      .filter((s) => s.paymentMode === 'M-Pesa')
      .reduce((acc, s) => acc + s.totalSales, 0);
    const cashSales = confirmed
      .filter((s) => s.paymentMode === 'Cash')
      .reduce((acc, s) => acc + s.totalSales, 0);
    const cardSales = confirmed
      .filter((s) => s.paymentMode === 'Card')
      .reduce((acc, s) => acc + s.totalSales, 0);
    const bankSales = confirmed
      .filter((s) => s.paymentMode === 'Bank')
      .reduce((acc, s) => acc + s.totalSales, 0);

    const pendingAmount = pending.reduce((acc, s) => acc + s.totalSales, 0);
    const cancelledAmount = cancelled.reduce((acc, s) => acc + s.totalSales, 0);

    const prodMap = new Map<string, { name: string; qty: number; revenue: number; profit: number }>();
    for (const s of confirmed) {
      const key = s.productName || 'Unknown Product';
      const cur = prodMap.get(key) || { name: key, qty: 0, revenue: 0, profit: 0 };
      cur.qty += s.quantity;
      cur.revenue += s.totalSales;
      cur.profit += s.grossProfit;
      prodMap.set(key, cur);
    }
    const bestSellers = Array.from(prodMap.values())
      .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
      .slice(0, 5);

    return {
      todaySalesTotal,
      periodSales,
      transactionCount: confirmed.length,
      totalProductsSold,
      totalBuyingCost,
      grossProfit,
      mpesaSales,
      cashSales,
      cardSales,
      bankSales,
      pendingCount: pending.length,
      pendingAmount,
      cancelledCount: cancelled.length,
      cancelledAmount,
      bestSellers,
    };
  }, [sales, dateFilteredSales, todayYmd]);

  // Filtered table rows
  const filteredSales = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dateFilteredSales.filter((s) => {
      if (paymentFilter !== 'ALL' && s.paymentMode !== paymentFilter) return false;
      if (statusFilter !== 'ALL' && s.orderStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        (s.transactionId || '').toLowerCase().includes(q) ||
        s.orderNumber.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        s.contactNumber.toLowerCase().includes(q) ||
        s.productName.toLowerCase().includes(q) ||
        (s.productCategory || '').toLowerCase().includes(q) ||
        s.sku.toLowerCase().includes(q) ||
        s.mpesaCode.toLowerCase().includes(q)
      );
    });
  }, [dateFilteredSales, search, paymentFilter, statusFilter]);

  const handleDocumentFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    setUploadNotice(null);
    try {
      const files = await Promise.all(
        Array.from(fileList).slice(0, 20).map(async (f) => ({
          filename: f.name,
          mimeType: f.type || 'application/octet-stream',
          dataBase64: await readFileAsBase64(f),
          salesDate: uploadSalesDate,
          notes: uploadNotes.trim(),
        })),
      );
      const res = await fetch('/api/admin/sales-documents/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ files }),
      });
      const data = await res.json();
      if (!res.ok) {
        setUploadNotice({ type: 'err', text: data.error || 'Could not process uploaded document(s).' });
        return;
      }
      const returnedDrafts: ExtractedSaleRowDraft[] = Array.isArray(data.drafts) ? data.drafts : [];
      setStagedDrafts((prev) => [...returnedDrafts, ...prev]);
      setUploadNotice({
        type: 'ok',
        text: `Uploaded ${data.documents?.length || files.length} document(s) and prepared ${returnedDrafts.length} preview row(s). Review and verify below before importing.`,
      });
      setUploadNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await onRefresh();
    } catch (err) {
      setUploadNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Upload failed',
      });
    } finally {
      setUploading(false);
    }
  };

  const updateDraft = (tempId: string, patch: Partial<ExtractedSaleRowDraft>) => {
    setStagedDrafts((prev) => prev.map((d) => (d.tempId === tempId ? { ...d, ...patch } : d)));
  };

  const addBlankDraftRow = (doc?: SalesDocumentRecord) => {
    const refDoc = doc || salesDocuments[0];
    setStagedDrafts((prev) => [
      {
        tempId: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        transactionId: `MAN-${uploadSalesDate.replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`,
        dateTime: `${uploadSalesDate}T12:00:00.000Z`,
        customerName: 'Walk-in Customer',
        contactNumber: '',
        productId: products[0]?.id || '',
        productName: products[0]?.name || '',
        productCategory: categories[0]?.name || 'Electronics',
        quantity: 1,
        buyingPrice: products[0]?.buyingPrice || 0,
        sellingPrice: products[0]?.sellingPrice || 0,
        paymentMode: 'M-Pesa',
        orderStatus: 'Delivered',
        mpesaCode: '',
        sourceDocId: refDoc?.id || '',
        sourceFileName: refDoc?.originalName || 'Manual Entry',
        isDuplicate: false,
        warnings: [],
        selected: true,
      },
      ...prev,
    ]);
  };

  const handleImportSelected = async () => {
    const chosen = stagedDrafts.filter((d) => d.selected);
    if (chosen.length === 0) {
      setUploadNotice({ type: 'err', text: 'Select at least one non-duplicate row to import.' });
      return;
    }
    const invalid = chosen.find((d) => !d.productName.trim() || d.quantity < 1 || d.sellingPrice <= 0);
    if (invalid) {
      setUploadNotice({
        type: 'err',
        text: `Complete Product Name, Quantity (>=1), and Selling Price (>0) on transaction "${invalid.transactionId}" before importing.`,
      });
      return;
    }

    setImporting(true);
    setUploadNotice(null);
    try {
      const res = await fetch('/api/admin/sales/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          rows: chosen.map((d) => ({
            transactionId: d.transactionId.trim(),
            dateTime: d.dateTime,
            customerName: d.customerName.trim() || 'Walk-in Customer',
            contactNumber: d.contactNumber.trim(),
            productId: d.productId,
            productName: d.productName.trim(),
            productCategory: d.productCategory.trim() || 'Electronics',
            quantity: Number(d.quantity),
            buyingPrice: Number(d.buyingPrice),
            sellingPrice: Number(d.sellingPrice),
            paymentMode: d.paymentMode,
            orderStatus: d.orderStatus,
            mpesaCode: d.mpesaCode || '',
            sourceDocId: d.sourceDocId || undefined,
            sourceFileName: d.sourceFileName || undefined,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setUploadNotice({ type: 'err', text: data.error || 'Import failed' });
        return;
      }
      const importedCount = Array.isArray(data.imported) ? data.imported.length : 0;
      const skippedCount = Array.isArray(data.skippedDuplicates) ? data.skippedDuplicates.length : 0;
      setStagedDrafts((prev) => prev.filter((d) => !d.selected));
      setUploadNotice({
        type: 'ok',
        text: `Imported ${importedCount} verified transaction(s) and updated live inventory.${
          skippedCount > 0 ? ` Skipped ${skippedCount} duplicate(s).` : ''
        }`,
      });
      await onRefresh();
    } finally {
      setImporting(false);
    }
  };

  const fetchDocumentBlob = async (docId: string, inline = false) => {
    const url = `/api/admin/sales-documents/${docId}/download${inline ? '?inline=1' : ''}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (!res.ok) throw new Error('Could not fetch document');
    const blob = await res.blob();
    return blob;
  };

  const handleDownloadDoc = async (docId: string, filename: string) => {
    try {
      const blob = await fetchDocumentBlob(docId, false);
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename || 'sales-document';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch {
      setUploadNotice({ type: 'err', text: 'Failed to download attached file.' });
    }
  };

  const handlePreviewDoc = async (docId: string, filename: string, mimeType: string) => {
    try {
      const blob = await fetchDocumentBlob(docId, true);
      const objectUrl = URL.createObjectURL(blob);
      setDocPreview({ name: filename, mimeType: mimeType || blob.type, objectUrl });
    } catch {
      setUploadNotice({ type: 'err', text: 'Could not preview document.' });
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    const res = await fetch(`/api/admin/sales-documents/${docId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (res.ok) {
      setStagedDrafts((prev) => prev.filter((d) => d.sourceDocId !== docId));
      await onRefresh();
    }
  };

  const openModalWithFirst = () => {
    const first = products[0];
    if (first) {
      setSelectedProductId(first.id);
      setBuyingPrice(first.buyingPrice);
      setSellingPrice(first.sellingPrice);
    }
    setCustomerName('');
    setContactNumber('');
    setQuantity(1);
    setMpesaCode('');
    setDeliveryCost(0);
    setSaleCreatedAt(toLocalYmd(new Date()));
    setAttachmentDocId('');
    setError('');
    setModalOpen(true);
  };

  const handleProductPick = (prodId: string) => {
    setSelectedProductId(prodId);
    const prod = products.find((p) => p.id === prodId);
    if (prod) {
      setBuyingPrice(prod.buyingPrice);
      setSellingPrice(prod.sellingPrice);
    }
  };

  const totalBuyingCostModal = buyingPrice * quantity;
  const totalSalesModal = sellingPrice * quantity;
  const grossProfitModal = totalSalesModal - totalBuyingCostModal;

  const handleRecordSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await fetch('/api/admin/sales', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          customerName,
          contactNumber,
          productId: selectedProductId,
          buyingPrice: Number(buyingPrice),
          sellingPrice: Number(sellingPrice),
          quantity: Number(quantity),
          paymentMode,
          mpesaCode,
          deliveryCost: Number(deliveryCost),
          deliveryCostPaid,
          deliveryDone,
          orderStatus,
          createdAt: saleCreatedAt ? `${saleCreatedAt}T12:00:00.000Z` : undefined,
          attachmentDocId: attachmentDocId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not record sale');
        return;
      }
      setModalOpen(false);
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEditSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSale) return;
    setEditSaving(true);
    try {
      const res = await fetch(`/api/admin/sales/${editingSale.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          transactionId: editingSale.transactionId || editingSale.orderNumber,
          createdAt: editingSale.createdAt,
          customerName: editingSale.customerName,
          contactNumber: editingSale.contactNumber,
          productName: editingSale.productName,
          productCategory: editingSale.productCategory || 'Electronics',
          quantity: Number(editingSale.quantity),
          buyingPrice: Number(editingSale.buyingPrice),
          sellingPrice: Number(editingSale.sellingPrice),
          paymentMode: editingSale.paymentMode,
          mpesaCode: editingSale.mpesaCode,
          orderStatus: editingSale.orderStatus,
          attachmentDocId: editingSale.attachmentDocId || undefined,
        }),
      });
      if (res.ok) {
        setEditingSale(null);
        await onRefresh();
      }
    } finally {
      setEditSaving(false);
    }
  };

  const handleDeleteSale = async (saleId: string) => {
    const res = await fetch(`/api/admin/sales/${saleId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (res.ok) await onRefresh();
  };

  const exportFilteredExcel = () => {
    const rows = filteredSales.map((s) => ({
      'Transaction ID': s.transactionId || s.orderNumber,
      'Date & Time': new Date(s.createdAt).toLocaleString(),
      'Customer Name': s.customerName,
      'Customer Contact': s.contactNumber,
      'Product Name': s.productName,
      'Product Category': s.productCategory || 'Electronics',
      'Quantity Sold': s.quantity,
      'Buying Price (KES)': s.buyingPrice,
      'Selling Price (KES)': s.sellingPrice,
      'Total Sales (KES)': s.totalSales,
      'Total Buying Cost (KES)': s.totalBuyingCost,
      'Gross Profit (KES)': s.grossProfit,
      'Payment Method': s.paymentMode,
      'M-Pesa Code': s.mpesaCode || '',
      'Order Status': s.orderStatus,
      Attachment: s.attachmentName || '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Daily Sales');
    XLSX.writeFile(wb, `plug-me-daily-sales-${todayYmd}.xlsx`);
  };

  const renderDocIcon = (fileType: SalesDocumentRecord['fileType']) => {
    if (fileType === 'excel' || fileType === 'csv') return <FileSpreadsheet className="w-4 h-4 text-[#16A629]" />;
    if (fileType === 'image') return <ImageIcon className="w-4 h-4 text-[#D4AF37]" />;
    return <FileText className="w-4 h-4 text-[#075C2A]" />;
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#075C2A]">DAILY SALES &amp; DOCUMENT MANAGEMENT</h2>
          <p className="text-xs text-slate-600">
            Real-time sales analytics, daily document uploads (.xlsx, .xls, .csv, .pdf, .docx, receipts), and 15-column transaction ledger.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportFilteredExcel}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg"
          >
            <Download className="w-3.5 h-3.5 text-[#075C2A]" />
            <span>Export Excel</span>
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={openModalWithFirst}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold green-cta rounded-lg shadow-xs"
            >
              <Plus className="w-4 h-4 text-[#E8D5A3]" />
              <span>+ RECORD NEW SALE</span>
            </button>
          )}
        </div>
      </div>

      {/* PART 2: REAL-TIME SALES DASHBOARD */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-bold text-[#075C2A] uppercase tracking-wide">
              Real-Time Sales Dashboard
            </h3>
            <p className="text-[11px] text-slate-500">
              Confirmed sales exclude Cancelled, Refunded, and Payment Pending transactions. Gross Profit = Total Sales − Total Buying Cost (before operating expenses).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['last7', 'Last 7 Days'],
                ['month', 'This Month'],
                ['all', 'All Dates'],
                ['custom', 'Custom Range'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDatePreset(key)}
                className={`px-3 py-1.5 rounded-lg font-semibold border transition-colors ${
                  datePreset === key
                    ? 'bg-[#075C2A] text-[#E8D5A3] border-[#D4AF37]'
                    : 'bg-[#F5F7F5] text-slate-700 border-slate-200 hover:border-[#16A629]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {datePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 p-3 bg-[#F5F7F5] rounded-xl text-xs">
            <Calendar className="w-4 h-4 text-[#075C2A]" />
            <label className="font-semibold text-slate-700">From:</label>
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
            <label className="font-semibold text-slate-700">To:</label>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
          </div>
        )}

        {/* Primary KPI Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="p-3.5 rounded-xl bg-[#075C2A] text-white border border-[#D4AF37]/60">
            <span className="text-[11px] font-semibold text-[#E8D5A3] uppercase">Today&apos;s Total Sales</span>
            <p className="text-lg font-bold font-mono tabular-nums mt-1">{formatKES(dashboardStats.todaySalesTotal)}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F5F7F5] border border-slate-200">
            <span className="text-[11px] font-semibold text-slate-500 uppercase">Filtered Sales</span>
            <p className="text-lg font-bold font-mono tabular-nums text-[#075C2A] mt-1">
              {formatKES(dashboardStats.periodSales)}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F5F7F5] border border-slate-200">
            <span className="text-[11px] font-semibold text-slate-500 uppercase">Transactions / Units</span>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
              {dashboardStats.transactionCount} tx · {dashboardStats.totalProductsSold} pcs
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F5F7F5] border border-slate-200">
            <span className="text-[11px] font-semibold text-slate-500 uppercase">Total Buying Cost</span>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
              {formatKES(dashboardStats.totalBuyingCost)}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-[#16A629]/40">
            <span className="text-[11px] font-semibold text-[#075C2A] uppercase">
              Gross Profit (Excl. OpEx)
            </span>
            <p className="text-lg font-bold font-mono tabular-nums text-[#16A629] mt-1">
              {formatKES(dashboardStats.grossProfit)}
            </p>
          </div>
        </div>

        {/* Channel Breakdown + Pending/Cancelled + Best Sellers */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-xl border border-slate-200">
              <span className="text-slate-500 font-medium">M-Pesa Sales</span>
              <p className="font-bold text-sm text-[#075C2A] font-mono tabular-nums mt-0.5">
                {formatKES(dashboardStats.mpesaSales)}
              </p>
            </div>
            <div className="p-3 rounded-xl border border-slate-200">
              <span className="text-slate-500 font-medium">Cash Sales</span>
              <p className="font-bold text-sm text-slate-900 font-mono tabular-nums mt-0.5">
                {formatKES(dashboardStats.cashSales)}
              </p>
            </div>
            <div className="p-3 rounded-xl border border-slate-200">
              <span className="text-slate-500 font-medium">Card / Bank</span>
              <p className="font-bold text-sm text-slate-900 font-mono tabular-nums mt-0.5">
                {formatKES(dashboardStats.cardSales + dashboardStats.bankSales)}
              </p>
            </div>
            <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/50">
              <span className="text-amber-800 font-medium">Pending Payments ({dashboardStats.pendingCount})</span>
              <p className="font-bold text-sm text-amber-900 font-mono tabular-nums mt-0.5">
                {formatKES(dashboardStats.pendingAmount)}
              </p>
            </div>
            <div className="p-3 rounded-xl border border-red-200 bg-red-50/40 sm:col-span-2">
              <span className="text-red-700 font-medium">
                Cancelled / Refunded Orders ({dashboardStats.cancelledCount})
              </span>
              <p className="font-bold text-sm text-red-800 font-mono tabular-nums mt-0.5">
                {formatKES(dashboardStats.cancelledAmount)}
              </p>
            </div>
          </div>

          <div className="lg:col-span-5 p-3.5 rounded-xl border border-slate-200 bg-[#F5F7F5]">
            <p className="text-xs font-bold text-[#075C2A] mb-2">Best-Selling Products (Filtered Period)</p>
            {dashboardStats.bestSellers.length === 0 ? (
              <p className="text-xs text-slate-500">No confirmed product sales in this period.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {dashboardStats.bestSellers.map((bp, idx) => (
                  <li key={bp.name} className="flex items-center justify-between gap-2">
                    <span className="truncate text-slate-800 font-medium">
                      {idx + 1}. {bp.name}
                    </span>
                    <span className="font-mono tabular-nums text-[#075C2A] font-semibold shrink-0">
                      {bp.qty} sold · {formatKES(bp.revenue)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* PART 1: DAILY SALES DOCUMENT UPLOAD CENTRE */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#075C2A] uppercase tracking-wide">
              Daily Sales Document Upload Centre
            </h3>
            <p className="text-xs text-slate-500">
              Bulk upload Excel (.xlsx, .xls), CSV (.csv), PDF reports (.pdf), Word (.docx), or receipt/invoice photos (.jpg, .png, .webp) from desktop or phone.
            </p>
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={() => addBlankDraftRow()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#16A629] text-[#075C2A] rounded-lg hover:bg-emerald-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Manual Staging Row</span>
            </button>
          )}
        </div>

        {canWrite && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end p-4 rounded-xl bg-[#F5F7F5] border border-dashed border-[#16A629]/50">
            <div className="lg:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sales Date</label>
              <input
                type="date"
                value={uploadSalesDate}
                onChange={(e) => setUploadSalesDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div className="lg:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Batch Notes (Optional)</label>
              <input
                type="text"
                value={uploadNotes}
                onChange={(e) => setUploadNotes(e.target.value)}
                placeholder="e.g. CBD Counter Shift / Till Sheet"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div className="lg:col-span-5 flex flex-wrap items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".xlsx,.xls,.csv,.pdf,.docx,.jpg,.jpeg,.png,.webp,image/*,application/pdf"
                onChange={(e) => void handleDocumentFiles(e.target.files)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold green-cta rounded-lg w-full sm:w-auto justify-center"
              >
                <Upload className="w-4 h-4 text-[#E8D5A3]" />
                <span>{uploading ? 'Extracting & Storing...' : 'Select Sales Documents / Receipts'}</span>
              </button>
              <span className="text-[11px] text-slate-500">Up to 20 files · Max 15MB each</span>
            </div>
          </div>
        )}

        {uploadNotice && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
              uploadNotice.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {uploadNotice.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A629]" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
            )}
            <span>{uploadNotice.text}</span>
          </div>
        )}

        {/* Preview & Manual Correction Staging Table */}
        {stagedDrafts.length > 0 && (
          <div className="border-2 border-[#D4AF37]/80 rounded-xl overflow-hidden bg-white">
            <div className="px-4 py-3 bg-[#075C2A] text-white flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold text-[#E8D5A3] uppercase">
                  Document Preview &amp; Verification ({stagedDrafts.length} extracted row(s))
                </h4>
                <p className="text-[11px] text-emerald-100">
                  Correct any prices, customer details, or products before confirming import. Potential duplicates are unchecked automatically.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStagedDrafts([])}
                  className="px-3 py-1.5 text-xs font-semibold border border-white/25 rounded-lg hover:bg-white/10"
                >
                  Discard Preview
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleImportSelected()}
                  className="px-4 py-1.5 text-xs font-bold bg-[#16A629] border border-[#D4AF37] rounded-lg hover:bg-[#138f23]"
                >
                  {importing
                    ? 'Importing...'
                    : `Confirm & Import (${stagedDrafts.filter((d) => d.selected).length})`}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left whitespace-nowrap">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="px-2.5 py-2">Import</th>
                    <th className="px-2.5 py-2">Transaction ID</th>
                    <th className="px-2.5 py-2">Date</th>
                    <th className="px-2.5 py-2">Customer</th>
                    <th className="px-2.5 py-2">Contact</th>
                    <th className="px-2.5 py-2">Product Name</th>
                    <th className="px-2.5 py-2">Category</th>
                    <th className="px-2.5 py-2">Qty</th>
                    <th className="px-2.5 py-2">Buying</th>
                    <th className="px-2.5 py-2">Selling</th>
                    <th className="px-2.5 py-2">Payment</th>
                    <th className="px-2.5 py-2">Status</th>
                    <th className="px-2.5 py-2">Warnings / Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stagedDrafts.map((d) => (
                    <tr key={d.tempId} className={d.isDuplicate ? 'bg-amber-50/70' : ''}>
                      <td className="px-2.5 py-2">
                        <input
                          type="checkbox"
                          checked={d.selected}
                          onChange={(e) => updateDraft(d.tempId, { selected: e.target.checked })}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={d.transactionId}
                          onChange={(e) => updateDraft(d.tempId, { transactionId: e.target.value })}
                          className="w-32 px-2 py-1 border border-slate-200 rounded font-mono"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="date"
                          value={d.dateTime.slice(0, 10)}
                          onChange={(e) => updateDraft(d.tempId, { dateTime: `${e.target.value}T12:00:00.000Z` })}
                          className="px-2 py-1 border border-slate-200 rounded"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={d.customerName}
                          onChange={(e) => updateDraft(d.tempId, { customerName: e.target.value })}
                          className="w-32 px-2 py-1 border border-slate-200 rounded"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={d.contactNumber}
                          onChange={(e) => updateDraft(d.tempId, { contactNumber: e.target.value })}
                          placeholder="07..."
                          className="w-28 px-2 py-1 border border-slate-200 rounded font-mono"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={d.productName}
                          onChange={(e) => updateDraft(d.tempId, { productName: e.target.value })}
                          placeholder="Product name"
                          className="w-44 px-2 py-1 border border-slate-200 rounded"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={d.productCategory}
                          onChange={(e) => updateDraft(d.tempId, { productCategory: e.target.value })}
                          className="w-32 px-2 py-1 border border-slate-200 rounded"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          min={1}
                          value={d.quantity}
                          onChange={(e) => updateDraft(d.tempId, { quantity: Math.max(1, Number(e.target.value)) })}
                          className="w-16 px-2 py-1 border border-slate-200 rounded tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          min={0}
                          value={d.buyingPrice}
                          onChange={(e) => updateDraft(d.tempId, { buyingPrice: Math.max(0, Number(e.target.value)) })}
                          className="w-24 px-2 py-1 border border-slate-200 rounded tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          min={0}
                          value={d.sellingPrice}
                          onChange={(e) => updateDraft(d.tempId, { sellingPrice: Math.max(0, Number(e.target.value)) })}
                          className="w-24 px-2 py-1 border border-slate-200 rounded tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <select
                          value={d.paymentMode}
                          onChange={(e) =>
                            updateDraft(d.tempId, {
                              paymentMode: e.target.value as ExtractedSaleRowDraft['paymentMode'],
                            })
                          }
                          className="px-2 py-1 border border-slate-200 rounded bg-white"
                        >
                          <option value="M-Pesa">M-Pesa</option>
                          <option value="Cash">Cash</option>
                          <option value="Card">Card</option>
                          <option value="Bank">Bank</option>
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <select
                          value={d.orderStatus}
                          onChange={(e) => updateDraft(d.tempId, { orderStatus: e.target.value as OrderStatus })}
                          className="px-2 py-1 border border-slate-200 rounded bg-white"
                        >
                          {ORDER_STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2.5 py-2 max-w-[260px] whitespace-normal">
                        <p className="text-[11px] font-medium text-slate-600">{d.sourceFileName}</p>
                        {d.isDuplicate && (
                          <p className="text-[11px] font-bold text-amber-700">{d.duplicateReason || 'Duplicate row'}</p>
                        )}
                        {d.warnings.map((w, idx) => (
                          <p key={idx} className="text-[10px] text-amber-700">
                            {w}
                          </p>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Upload History */}
        <div>
          <h4 className="text-xs font-bold text-slate-800 mb-2">
            Upload History &amp; Attached Daily Documents ({salesDocuments.length})
          </h4>
          {salesDocuments.length === 0 ? (
            <p className="text-xs text-slate-500 p-4 border border-slate-100 rounded-xl bg-slate-50">
              No sales documents uploaded yet. Uploaded spreadsheets, PDFs, Word docs, and receipt images appear here linked to their sales dates.
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left whitespace-nowrap">
                <thead className="bg-[#F5F7F5] text-slate-700">
                  <tr>
                    <th className="px-3 py-2.5">File Name</th>
                    <th className="px-3 py-2.5">Sales Date</th>
                    <th className="px-3 py-2.5">Type / Size</th>
                    <th className="px-3 py-2.5">Extracted / Imported</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Uploaded By</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {salesDocuments.map((doc) => (
                    <tr key={doc.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        <span className="inline-flex items-center gap-2">
                          {renderDocIcon(doc.fileType)}
                          <span className="max-w-[220px] truncate">{doc.originalName}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-700">{doc.salesDate}</td>
                      <td className="px-3 py-2 text-slate-500 uppercase">
                        {doc.fileType} · {formatFileSize(doc.sizeBytes)}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {doc.extractedCount} found / <span className="font-bold text-[#075C2A]">{doc.importedCount} imported</span>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            doc.status === 'imported'
                              ? 'bg-emerald-50 text-[#075C2A]'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {doc.status === 'imported' ? 'Imported' : doc.status === 'pending_review' ? 'Pending Review' : 'Attached'}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-600">{doc.uploadedBy}</td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {(doc.fileType === 'image' || doc.fileType === 'pdf') && (
                            <button
                              type="button"
                              onClick={() => void handlePreviewDoc(doc.id, doc.originalName, doc.mimeType)}
                              className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 rounded hover:bg-slate-100"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Preview</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDownloadDoc(doc.id, doc.originalName)}
                            className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 rounded hover:bg-slate-100 text-[#075C2A] font-medium"
                          >
                            <Download className="w-3 h-3" />
                            <span>Download</span>
                          </button>
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteDoc(doc.id)}
                              className="p-1 text-red-600 hover:bg-red-50 rounded"
                              aria-label="Delete document"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Search & Status Filters for 15-Column Daily Sales Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap gap-3 items-center justify-between">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search transaction ID, customer, phone, product, category, or M-Pesa code..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg"
          />
        </div>
        <select
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
        >
          <option value="ALL">All Payment Methods</option>
          <option value="M-Pesa">M-Pesa</option>
          <option value="Cash">Cash</option>
          <option value="Card">Card</option>
          <option value="Bank">Bank</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
        >
          <option value="ALL">All Order Statuses</option>
          {ORDER_STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      {/* 15-Column Structured Daily Sales Management Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
        <table className="w-full text-xs text-left whitespace-nowrap">
          <thead className="bg-[#075C2A] text-[#F5F7F5]">
            <tr>
              <th className="px-3 py-3">1. Transaction ID</th>
              <th className="px-3 py-3">2. Date &amp; Time</th>
              <th className="px-3 py-3">3. Customer Name</th>
              <th className="px-3 py-3">4. Customer Contact</th>
              <th className="px-3 py-3">5. Product Name</th>
              <th className="px-3 py-3">6. Category</th>
              <th className="px-3 py-3 text-right">7. Qty Sold</th>
              <th className="px-3 py-3 text-right">8. Buying Price</th>
              <th className="px-3 py-3 text-right">9. Selling Price</th>
              <th className="px-3 py-3 text-right">10. Total Sales</th>
              <th className="px-3 py-3 text-right">11. Total Cost</th>
              <th className="px-3 py-3 text-right">12. Gross Profit</th>
              <th className="px-3 py-3">13. Payment Method</th>
              <th className="px-3 py-3">14. Order Status</th>
              <th className="px-3 py-3">15. Receipt / Invoice</th>
              {canWrite && <th className="px-3 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredSales.length === 0 ? (
              <tr>
                <td colSpan={canWrite ? 16 : 15} className="px-4 py-10 text-center text-slate-500">
                  No sales transactions match your current filters.
                </td>
              </tr>
            ) : (
              filteredSales.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2.5 font-mono font-semibold text-[#075C2A]">
                    {s.transactionId || s.orderNumber}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-500">
                    {new Date(s.createdAt).toLocaleString()}
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-slate-900">{s.customerName}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-600">{s.contactNumber}</td>
                  <td className="px-3 py-2.5 text-slate-900 max-w-[190px] truncate">{s.productName}</td>
                  <td className="px-3 py-2.5 text-slate-600">{s.productCategory || 'Electronics'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{s.quantity}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatKES(s.buyingPrice)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatKES(s.sellingPrice)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-bold text-slate-900">
                    {formatKES(s.totalSales)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatKES(s.totalBuyingCost)}</td>
                  <td
                    className={`px-3 py-2.5 text-right tabular-nums font-bold ${
                      s.grossProfit >= 0 ? 'text-[#16A629]' : 'text-red-600'
                    }`}
                  >
                    {formatKES(s.grossProfit)}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="font-medium">{s.paymentMode}</span>
                    {s.mpesaCode && <span className="block text-[10px] font-mono text-slate-500">{s.mpesaCode}</span>}
                  </td>
                  <td className="px-3 py-2.5 font-medium text-slate-800">{s.orderStatus}</td>
                  <td className="px-3 py-2.5">
                    {s.attachmentDocId ? (
                      <button
                        type="button"
                        onClick={() => void handleDownloadDoc(s.attachmentDocId!, s.attachmentName || 'receipt')}
                        className="inline-flex items-center gap-1 px-2 py-1 bg-[#F5F7F5] border border-slate-200 rounded text-[#075C2A] hover:border-[#16A629] font-medium"
                      >
                        <Paperclip className="w-3 h-3 text-[#D4AF37]" />
                        <span className="max-w-[110px] truncate">{s.attachmentName || 'Download'}</span>
                      </button>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  {canWrite && (
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setEditingSale({ ...s })}
                          className="p-1.5 border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                          aria-label="Edit sale"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSale(s.id)}
                          className="p-1.5 border border-slate-200 rounded hover:bg-red-50 text-red-600"
                          aria-label="Delete sale"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Document Preview Modal */}
      {docPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-3xl rounded-2xl overflow-hidden shadow-2xl border border-[#D4AF37]">
            <div className="px-5 py-3 bg-[#075C2A] text-white flex items-center justify-between">
              <span className="text-xs font-bold text-[#E8D5A3] truncate">{docPreview.name}</span>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(docPreview.objectUrl);
                  setDocPreview(null);
                }}
                className="p-1 hover:bg-white/10 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-100 max-h-[80vh] overflow-auto flex justify-center">
              {docPreview.mimeType.includes('pdf') ? (
                <iframe src={docPreview.objectUrl} title={docPreview.name} className="w-full h-[70vh] rounded bg-white" />
              ) : (
                <img src={docPreview.objectUrl} alt={docPreview.name} className="max-h-[70vh] object-contain rounded" />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Sale Modal */}
      {editingSale && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 bg-[#075C2A] text-white border-b border-[#D4AF37]/50 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#E8D5A3]">EDIT SALES RECORD</h3>
              <button type="button" onClick={() => setEditingSale(null)} className="p-1 hover:bg-white/10 rounded">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditSale} className="p-6 space-y-4 overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Transaction ID</label>
                  <input
                    type="text"
                    required
                    value={editingSale.transactionId || editingSale.orderNumber}
                    onChange={(e) => setEditingSale({ ...editingSale, transactionId: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    value={editingSale.createdAt.slice(0, 10)}
                    onChange={(e) =>
                      setEditingSale({ ...editingSale, createdAt: `${e.target.value}T12:00:00.000Z` })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Customer Name</label>
                  <input
                    type="text"
                    required
                    value={editingSale.customerName}
                    onChange={(e) => setEditingSale({ ...editingSale, customerName: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Customer Contact</label>
                  <input
                    type="text"
                    value={editingSale.contactNumber}
                    onChange={(e) => setEditingSale({ ...editingSale, contactNumber: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Product Name</label>
                  <input
                    type="text"
                    required
                    value={editingSale.productName}
                    onChange={(e) => setEditingSale({ ...editingSale, productName: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Product Category</label>
                  <input
                    type="text"
                    value={editingSale.productCategory || ''}
                    onChange={(e) => setEditingSale({ ...editingSale, productCategory: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Buying Price</label>
                  <input
                    type="number"
                    min={0}
                    value={editingSale.buyingPrice}
                    onChange={(e) => setEditingSale({ ...editingSale, buyingPrice: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Selling Price</label>
                  <input
                    type="number"
                    min={0}
                    value={editingSale.sellingPrice}
                    onChange={(e) => setEditingSale({ ...editingSale, sellingPrice: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Quantity</label>
                  <input
                    type="number"
                    min={1}
                    value={editingSale.quantity}
                    onChange={(e) => setEditingSale({ ...editingSale, quantity: Math.max(1, Number(e.target.value)) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Payment Method</label>
                  <select
                    value={editingSale.paymentMode}
                    onChange={(e) =>
                      setEditingSale({
                        ...editingSale,
                        paymentMode: e.target.value as SaleRecord['paymentMode'],
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="M-Pesa">M-Pesa</option>
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="Bank">Bank</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Order Status</label>
                  <select
                    value={editingSale.orderStatus}
                    onChange={(e) => setEditingSale({ ...editingSale, orderStatus: e.target.value as OrderStatus })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {ORDER_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Attach Uploaded Receipt</label>
                  <select
                    value={editingSale.attachmentDocId || ''}
                    onChange={(e) => setEditingSale({ ...editingSale, attachmentDocId: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">None</option>
                    {salesDocuments.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.salesDate} · {doc.originalName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingSale(null)}
                  className="px-4 py-2 font-semibold border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button type="submit" disabled={editSaving} className="px-5 py-2 font-bold green-cta rounded-lg">
                  {editSaving ? 'Saving...' : 'Update Transaction'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record New Sale Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 bg-[#075C2A] text-white border-b border-[#D4AF37]/50 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#E8D5A3]">+ RECORD NEW SALE</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 hover:bg-white/10 rounded">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleRecordSale} className="p-6 space-y-4 overflow-y-auto text-sm">
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg">{error}</div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Customer Name *</label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Number *</label>
                  <input
                    type="tel"
                    required
                    value={contactNumber}
                    onChange={(e) => setContactNumber(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Sales Date</label>
                  <input
                    type="date"
                    value={saleCreatedAt}
                    onChange={(e) => setSaleCreatedAt(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Product from Inventory *
                </label>
                <select
                  value={selectedProductId}
                  onChange={(e) => handleProductPick(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.sku}) — Stock: {p.stockQuantity}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Buying Price</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={buyingPrice}
                    onChange={(e) => setBuyingPrice(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Selling Price</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Quantity</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Mode of Payment</label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as SaleRecord['paymentMode'])}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="M-Pesa">M-Pesa</option>
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="Bank">Bank</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">M-Pesa Code</label>
                  <input
                    type="text"
                    value={mpesaCode}
                    onChange={(e) => setMpesaCode(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Order Status</label>
                  <select
                    value={orderStatus}
                    onChange={(e) => setOrderStatus(e.target.value as OrderStatus)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {ORDER_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Delivery Cost</label>
                  <input
                    type="number"
                    min={0}
                    value={deliveryCost}
                    onChange={(e) => setDeliveryCost(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Delivery Paid</label>
                  <select
                    value={deliveryCostPaid}
                    onChange={(e) => setDeliveryCostPaid(e.target.value as SaleRecord['deliveryCostPaid'])}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Yes">Yes</option>
                    <option value="No">No</option>
                    <option value="Partial">Partial</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Attach Receipt</label>
                  <select
                    value={attachmentDocId}
                    onChange={(e) => setAttachmentDocId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">None</option>
                    {salesDocuments.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.salesDate} · {doc.originalName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 grid grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-slate-500">Total Buying Cost</span>
                  <p className="font-bold text-slate-900 tabular-nums">{formatKES(totalBuyingCostModal)}</p>
                </div>
                <div>
                  <span className="text-slate-500">Total Selling Amount</span>
                  <p className="font-bold text-slate-900 tabular-nums">{formatKES(totalSalesModal)}</p>
                </div>
                <div>
                  <span className="text-slate-500">Gross Profit</span>
                  <p className={`font-bold tabular-nums ${grossProfitModal >= 0 ? 'text-[#16A629]' : 'text-red-600'}`}>
                    {formatKES(grossProfitModal)}
                  </p>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 text-xs font-bold green-cta rounded-lg">
                  {saving ? 'Recording...' : 'Save Transaction'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
