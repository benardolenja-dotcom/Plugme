import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Edit3,
  FolderOpen,
  FolderPlus,
  PackagePlus,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { formatKES } from '../../lib/formatters';
import { syncCategoryToFirestore, syncProductToFirestore } from '../../lib/firebase';
import {
  ALLOWED_IMAGE_ACCEPT,
  broadcastStoreSync,
  isInvalidTransientUrl,
  uploadSingleFile,
} from '../../lib/mediaUpload';
import { MediaPickerModal } from './MediaPickerModal';
import { ResilientImage } from '../ResilientImage';
import type { AdminProduct, Category, InventoryMovement } from '../../types';

export const CatalogInventorySection: React.FC<{
  mode: 'products' | 'categories' | 'inventory';
  adminToken: string;
  products: AdminProduct[];
  categories: Category[];
  movements: InventoryMovement[];
  canWriteProducts: boolean;
  canWriteCategories: boolean;
  canWriteInventory: boolean;
  onRefresh: () => Promise<void>;
}> = ({
  mode,
  adminToken,
  products,
  categories,
  movements,
  canWriteProducts,
  canWriteCategories,
  canWriteInventory,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [error, setError] = useState('');
  const [bulkStatus, setBulkStatus] = useState('');
  const [busy, setBusy] = useState(false);

  // Product modal state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [pForm, setPForm] = useState({
    sku: '',
    name: '',
    brand: '',
    modelNumber: '',
    categorySlug: categories[0]?.slug || 'smartphones-accessories',
    subcategory: categories[0]?.subcategories[0] || '',
    buyingPrice: 0,
    sellingPrice: 0,
    originalPrice: 0,
    stockQuantity: 10,
    lowStockThreshold: 5,
    supplierName: '',
    shortDescription: '',
    warranty: '12 Months Official Warranty',
    primaryImage: '/src/assets/images/hero_smartphones_flagship_1797334107300.jpg',
    extraImagesText: '',
    specsText: '',
    variationsText: '',
    compatibleCategories: [] as string[],
    isNewArrival: true,
    isBestSeller: false,
    isFeatured: false,
    isSpecialOffer: false,
    isTrending: false,
  });

  // Category modal state
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catSubsText, setCatSubsText] = useState('');
  const [catImageUrl, setCatImageUrl] = useState('');
  const [catIconImageUrl, setCatIconImageUrl] = useState('');

  const [mediaPickerFor, setMediaPickerFor] = useState<
    null | 'product-primary' | 'product-gallery' | 'cat-banner' | 'cat-icon'
  >(null);

  // Inventory adjust modal state
  const [adjustProduct, setAdjustProduct] = useState<AdminProduct | null>(null);
  const [adjustType, setAdjustType] = useState<'restock' | 'adjustment' | 'return'>('restock');
  const [adjustQty, setAdjustQty] = useState(5);
  const [adjustReason, setAdjustReason] = useState('Supplier stock replenishment');

  const openCreateProduct = () => {
    const firstCat = categories[0];
    setEditingProductId(null);
    setPForm({
      sku: `PM-${Math.floor(1000 + Math.random() * 9000)}`,
      name: '',
      brand: '',
      modelNumber: '',
      categorySlug: firstCat?.slug || 'smartphones-accessories',
      subcategory: firstCat?.subcategories[0] || '',
      buyingPrice: 0,
      sellingPrice: 0,
      originalPrice: 0,
      stockQuantity: 10,
      lowStockThreshold: 5,
      supplierName: '',
      shortDescription: '',
      warranty: '12 Months Official Warranty',
      primaryImage: '/src/assets/images/hero_smartphones_flagship_1797334107300.jpg',
      extraImagesText: '',
      specsText: 'Connectivity: USB-C\nCondition: Brand New Sealed',
      variationsText: 'Color: Midnight Black, Titanium Silver',
      compatibleCategories: [],
      isNewArrival: true,
      isBestSeller: false,
      isFeatured: false,
      isSpecialOffer: false,
      isTrending: false,
    });
    setError('');
    setProductModalOpen(true);
  };

  const openEditProduct = (prod: AdminProduct) => {
    setEditingProductId(prod.id);
    setPForm({
      sku: prod.sku,
      name: prod.name,
      brand: prod.brand,
      modelNumber: prod.modelNumber,
      categorySlug: prod.categorySlug,
      subcategory: prod.subcategory,
      buyingPrice: prod.buyingPrice,
      sellingPrice: prod.sellingPrice,
      originalPrice: prod.originalPrice || 0,
      stockQuantity: prod.stockQuantity,
      lowStockThreshold: prod.lowStockThreshold,
      supplierName: prod.supplierName,
      shortDescription: prod.shortDescription,
      warranty: prod.warranty,
      primaryImage: prod.primaryImage,
      extraImagesText: prod.images.filter((i) => i !== prod.primaryImage).join('\n'),
      specsText: prod.specs.map((s) => `${s.label}: ${s.value}`).join('\n'),
      variationsText: prod.variations.map((v) => `${v.name}: ${v.options.join(', ')}`).join('\n'),
      compatibleCategories: prod.compatibleCategories || [],
      isNewArrival: prod.isNewArrival,
      isBestSeller: prod.isBestSeller,
      isFeatured: prod.isFeatured,
      isSpecialOffer: prod.isSpecialOffer,
      isTrending: prod.isTrending,
    });
    setError('');
    setProductModalOpen(true);
  };

  const handleImageUpload = async (file: File, target: 'primary' | 'gallery' = 'primary') => {
    if (file.size > 12 * 1024 * 1024) {
      setError('Image must be 12MB or smaller.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const uploaded = await uploadSingleFile({
        file,
        adminToken,
        folder: 'Products',
      });
      const resolvedUrl = uploaded.desktopUrl || uploaded.url;
      if (target === 'primary') {
        setPForm((prev) => ({ ...prev, primaryImage: resolvedUrl }));
      } else {
        setPForm((prev) => ({
          ...prev,
          extraImagesText: prev.extraImagesText ? `${prev.extraImagesText}\n${resolvedUrl}` : resolvedUrl,
        }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkSpreadsheetUpload = async (file: File) => {
    setError('');
    setBulkStatus('');
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet);
      const formatted = rows
        .map((r) => ({
          sku: String(r.sku ?? r.SKU ?? '').trim(),
          name: String(r.name ?? r.Name ?? '').trim(),
          brand: String(r.brand ?? r.Brand ?? 'Plug Me').trim(),
          modelNumber: String(r.modelNumber ?? r.Model ?? '').trim(),
          categorySlug: String(r.categorySlug ?? r.Category ?? 'smartphones-accessories').trim(),
          subcategory: String(r.subcategory ?? r.Subcategory ?? '').trim(),
          buyingPrice: Number(r.buyingPrice ?? r.Buying_Price_KES ?? 0),
          sellingPrice: Number(r.sellingPrice ?? r.Selling_Price_KES ?? 0),
          originalPrice: r.originalPrice ? Number(r.originalPrice) : undefined,
          stockQuantity: Math.max(0, Math.round(Number(r.stockQuantity ?? r.Stock ?? 0))),
        }))
        .filter((r) => r.sku && r.name);

      if (formatted.length === 0) {
        setError('No valid rows found. Ensure columns include SKU, Name, Buying_Price_KES, and Selling_Price_KES.');
        return;
      }

      const res = await fetch('/api/admin/products/bulk', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ products: formatted }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Bulk upload failed');
        return;
      }
      setBulkStatus(`Bulk upload complete: ${data.created} created, ${data.updated} updated.`);
      await onRefresh();
    } catch {
      setError('Could not read CSV or Excel spreadsheet.');
    } finally {
      setBusy(false);
    }
  };

  const saveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const specs = pForm.specsText
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.includes(':'))
        .map((line) => {
          const idx = line.indexOf(':');
          return { label: line.slice(0, idx).trim(), value: line.slice(idx + 1).trim() };
        });

      const variations = pForm.variationsText
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.includes(':'))
        .map((line) => {
          const idx = line.indexOf(':');
          return {
            name: line.slice(0, idx).trim(),
            options: line
              .slice(idx + 1)
              .split(',')
              .map((o) => o.trim())
              .filter(Boolean),
          };
        })
        .filter((v) => v.options.length > 0);

      const extras = pForm.extraImagesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      if (
        isInvalidTransientUrl(pForm.primaryImage) ||
        extras.some((img) => isInvalidTransientUrl(img))
      ) {
        setError('Product image fields contain an invalid temporary blob or local file path. Please re-upload.');
        setBusy(false);
        return;
      }

      const payload = {
        sku: pForm.sku.trim(),
        name: pForm.name.trim(),
        brand: pForm.brand.trim(),
        modelNumber: pForm.modelNumber.trim(),
        categorySlug: pForm.categorySlug,
        subcategory: pForm.subcategory,
        buyingPrice: Number(pForm.buyingPrice),
        sellingPrice: Number(pForm.sellingPrice),
        originalPrice: Number(pForm.originalPrice) > 0 ? Number(pForm.originalPrice) : undefined,
        stockQuantity: Number(pForm.stockQuantity),
        lowStockThreshold: Number(pForm.lowStockThreshold),
        supplierName: pForm.supplierName.trim(),
        shortDescription: pForm.shortDescription.trim(),
        warranty: pForm.warranty.trim(),
        specs,
        variations,
        compatibleCategories: pForm.compatibleCategories,
        primaryImage: pForm.primaryImage.trim(),
        images: [pForm.primaryImage.trim(), ...extras],
        isNewArrival: pForm.isNewArrival,
        isBestSeller: pForm.isBestSeller,
        isFeatured: pForm.isFeatured,
        isSpecialOffer: pForm.isSpecialOffer,
        isTrending: pForm.isTrending,
      };

      const url = editingProductId ? `/api/admin/products/${editingProductId}` : '/api/admin/products';
      const method = editingProductId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not save product');
        return;
      }
      if (data.product) {
        await syncProductToFirestore(data.product as AdminProduct).catch(() => {});
      }
      broadcastStoreSync('products');
      setProductModalOpen(false);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const deleteProduct = async (prod: AdminProduct) => {
    const res = await fetch(`/api/admin/products/${prod.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (res.ok) {
      broadcastStoreSync('products');
      await onRefresh();
    }
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isInvalidTransientUrl(catImageUrl) || isInvalidTransientUrl(catIconImageUrl)) {
      setError('Category image fields contain an invalid temporary blob or local file path.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const subcategories = catSubsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const url = editingCatId ? `/api/admin/categories/${editingCatId}` : '/api/admin/categories';
      const method = editingCatId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: catName.trim(),
          description: catDesc.trim(),
          subcategories,
          imageUrl: catImageUrl.trim(),
          iconImageUrl: catIconImageUrl.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not save category');
        return;
      }
      if (data.category) {
        await syncCategoryToFirestore(data.category as Category).catch(() => {});
      }
      broadcastStoreSync('categories');
      setCatModalOpen(false);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const deleteCategory = async (catId: string) => {
    const res = await fetch(`/api/admin/categories/${catId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    if (res.ok) {
      broadcastStoreSync('categories');
      await onRefresh();
    }
  };

  const submitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProduct) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/inventory/adjust', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          productId: adjustProduct.id,
          quantityChange: Number(adjustQty),
          type: adjustType,
          reason: adjustReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Adjustment failed');
        return;
      }
      setAdjustProduct(null);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const exportInventoryExcel = () => {
    const rows = products.map((p) => ({
      SKU: p.sku,
      Name: p.name,
      Brand: p.brand,
      Category: p.categorySlug,
      Buying_Price_KES: p.buyingPrice,
      Selling_Price_KES: p.sellingPrice,
      Stock_Received: p.stockReceived,
      Stock_Sold: p.stockSold,
      Remaining_Stock: p.stockQuantity,
      Low_Stock_Threshold: p.lowStockThreshold,
      Inventory_Cost_Value_KES: p.buyingPrice * p.stockQuantity,
      Retail_Value_KES: p.sellingPrice * p.stockQuantity,
    }));
    const sheet = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, 'Inventory');
    XLSX.writeFile(wb, `PlugMe_Inventory_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'ALL' && p.categorySlug !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter]);

  const activeCategoryObj = categories.find((c) => c.slug === pForm.categorySlug);

  if (mode === 'categories') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Categories & Subcategories</h2>
            <p className="text-xs text-slate-500">Organize product hierarchies across the storefront navigation and filters.</p>
          </div>
          {canWriteCategories && (
            <button
              type="button"
              onClick={() => {
                setEditingCatId(null);
                setCatName('');
                setCatDesc('');
                setCatSubsText('');
                setCatImageUrl('');
                setCatIconImageUrl('');
                setError('');
                setCatModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold green-cta rounded-lg"
            >
              <FolderPlus className="w-4 h-4 text-[#E8D5A3]" />
              Add Category
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {categories.map((cat) => (
            <div key={cat.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  {cat.iconImageUrl && (
                    <ResilientImage
                      src={cat.iconImageUrl}
                      alt={cat.name}
                      showAdminError
                      className="w-10 h-10 rounded-lg object-contain border border-slate-200 p-1 bg-[#F5F7F5]"
                    />
                  )}
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{cat.name}</h3>
                    <p className="text-[11px] font-mono text-slate-400">/{cat.slug}</p>
                  </div>
                </div>
                {canWriteCategories && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCatId(cat.id);
                        setCatName(cat.name);
                        setCatDesc(cat.description);
                        setCatSubsText(cat.subcategories.join('\n'));
                        setCatImageUrl(cat.imageUrl || '');
                        setCatIconImageUrl(cat.iconImageUrl || '');
                        setCatModalOpen(true);
                      }}
                      className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteCategory(cat.id)}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
              <p className="text-xs text-slate-600">{cat.description}</p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {cat.subcategories.map((sub) => (
                  <span
                    key={sub}
                    className="px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-700 rounded"
                  >
                    {sub}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>

        {catModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form onSubmit={saveCategory} className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  {editingCatId ? 'Edit Category' : 'Create Category'}
                </h3>
                <button type="button" onClick={() => setCatModalOpen(false)} className="p-1 text-slate-400">
                  <X className="w-5 h-5" />
                </button>
              </div>
              {error && <p className="text-xs text-red-600">{error}</p>}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Category Name</label>
                <input
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Subcategories (one per line)
                </label>
                <textarea
                  rows={4}
                  value={catSubsText}
                  onChange={(e) => setCatSubsText(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Category Icon Image</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={catIconImageUrl}
                      onChange={(e) => setCatIconImageUrl(e.target.value)}
                      placeholder="/uploads/icon.png"
                      className="flex-1 px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setMediaPickerFor('cat-icon')}
                      className="px-2.5 py-2 text-xs font-semibold bg-[#F5F7F5] border border-slate-300 rounded-lg hover:border-[#16A629]"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#075C2A]" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Category Banner Image</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={catImageUrl}
                      onChange={(e) => setCatImageUrl(e.target.value)}
                      placeholder="/uploads/banner.jpg"
                      className="flex-1 px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setMediaPickerFor('cat-banner')}
                      className="px-2.5 py-2 text-xs font-semibold bg-[#F5F7F5] border border-slate-300 rounded-lg hover:border-[#16A629]"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#075C2A]" />
                    </button>
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCatModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-xs font-semibold green-cta rounded-lg"
                >
                  {busy ? 'Saving...' : 'Save Category'}
                </button>
              </div>
            </form>
          </div>
        )}
        <MediaPickerModal
          open={mediaPickerFor === 'cat-banner' || mediaPickerFor === 'cat-icon'}
          adminToken={adminToken}
          defaultFolder="Categories"
          title={mediaPickerFor === 'cat-icon' ? 'Upload or Pick Category Icon' : 'Upload or Pick Category Banner'}
          onClose={() => setMediaPickerFor(null)}
          onSelect={(sel) => {
            if (mediaPickerFor === 'cat-icon') setCatIconImageUrl(sel.url);
            else setCatImageUrl(sel.url);
          }}
        />
      </div>
    );
  }

  if (mode === 'inventory') {
    const lowStock = products.filter((p) => p.stockQuantity <= p.lowStockThreshold);
    const totalCostVal = products.reduce((a, p) => a + p.buyingPrice * p.stockQuantity, 0);
    const totalRetailVal = products.reduce((a, p) => a + p.sellingPrice * p.stockQuantity, 0);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Inventory & Stock Control</h2>
            <p className="text-xs text-slate-500">
              Stock deducts automatically on confirmed sales and records every restock or manual adjustment.
            </p>
          </div>
          <button
            type="button"
            onClick={exportInventoryExcel}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#075C2A] text-[#E8D5A3] border border-[#D4AF37]/60 hover:bg-[#05441F] rounded-lg"
          >
            <Download className="w-4 h-4" /> Export Inventory (.xlsx)
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Total Stock Units</p>
            <p className="text-xl font-bold font-mono text-slate-900 mt-1">
              {products.reduce((a, p) => a + p.stockQuantity, 0)}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Inventory Valuation (Cost)</p>
            <p className="text-xl font-bold font-mono text-slate-900 mt-1">{formatKES(totalCostVal)}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Retail Stock Valuation</p>
            <p className="text-xl font-bold font-mono text-emerald-700 mt-1">{formatKES(totalRetailVal)}</p>
          </div>
        </div>

        {lowStock.length > 0 && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-4">
            <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm mb-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              Low Stock Alerts ({lowStock.length} items)
            </div>
            <div className="flex flex-wrap gap-2">
              {lowStock.map((p) => (
                <span
                  key={p.id}
                  className="px-2.5 py-1 bg-white border border-amber-200 rounded-lg text-xs text-amber-900"
                >
                  {p.name} ({p.stockQuantity} left)
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#075C2A] text-[#F5F7F5]">
              <tr>
                <th className="px-3 py-3">SKU</th>
                <th className="px-3 py-3">Product</th>
                <th className="px-3 py-3 text-right">Received</th>
                <th className="px-3 py-3 text-right">Sold</th>
                <th className="px-3 py-3 text-right">Remaining</th>
                <th className="px-3 py-3 text-right">Threshold</th>
                <th className="px-3 py-3 text-right">Stock Value</th>
                {canWriteInventory && <th className="px-3 py-3 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2.5 font-mono text-slate-500">{p.sku}</td>
                  <td className="px-3 py-2.5 font-semibold text-slate-900">{p.name}</td>
                  <td className="px-3 py-2.5 text-right font-mono">{p.stockReceived}</td>
                  <td className="px-3 py-2.5 text-right font-mono">{p.stockSold}</td>
                  <td className="px-3 py-2.5 text-right font-mono font-bold">
                    <span className={p.stockQuantity <= p.lowStockThreshold ? 'text-red-600' : 'text-emerald-700'}>
                      {p.stockQuantity}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-500">{p.lowStockThreshold}</td>
                  <td className="px-3 py-2.5 text-right font-mono">{formatKES(p.buyingPrice * p.stockQuantity)}</td>
                  {canWriteInventory && (
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setAdjustProduct(p);
                          setAdjustQty(5);
                          setAdjustType('restock');
                          setAdjustReason('Supplier restock');
                          setError('');
                        }}
                        className="px-2.5 py-1 bg-[#075C2A] text-white rounded text-[11px] font-semibold hover:bg-[#05441F]"
                      >
                        Adjust Stock
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Stock Movement History</h3>
          {movements.length === 0 ? (
            <p className="text-xs text-slate-500">No inventory movements recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3 text-right">Change</th>
                    <th className="py-2 pr-3 text-right">Stock After</th>
                    <th className="py-2 pr-3">Reason</th>
                    <th className="py-2">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {movements.slice(0, 40).map((m) => (
                    <tr key={m.id}>
                      <td className="py-2 pr-3 font-mono text-slate-500">
                        {new Date(m.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2 pr-3 font-medium text-slate-900">{m.productName}</td>
                      <td className="py-2 pr-3 capitalize">{m.type.replace('_', ' ')}</td>
                      <td
                        className={`py-2 pr-3 text-right font-mono font-semibold ${
                          m.quantityChange >= 0 ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {m.quantityChange >= 0 ? `+${m.quantityChange}` : m.quantityChange}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono">{m.newStock}</td>
                      <td className="py-2 pr-3 text-slate-600">{m.reason}</td>
                      <td className="py-2 font-mono text-slate-500">{m.actor}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {adjustProduct && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form onSubmit={submitAdjustment} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">Adjust Stock: {adjustProduct.name}</h3>
                <button type="button" onClick={() => setAdjustProduct(null)}>
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              {error && <p className="text-xs text-red-600">{error}</p>}
              <p className="text-xs text-slate-500">
                Current stock: <strong className="font-mono text-slate-900">{adjustProduct.stockQuantity}</strong>
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Adjustment Type</label>
                <select
                  value={adjustType}
                  onChange={(e) => setAdjustType(e.target.value as 'restock' | 'adjustment' | 'return')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="restock">Restock (+)</option>
                  <option value="adjustment">Manual Adjustment (+/-)</option>
                  <option value="return">Customer Return (+)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Quantity Change (use negative to deduct)
                </label>
                <input
                  type="number"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Reason</label>
                <input
                  type="text"
                  required
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAdjustProduct(null)}
                  className="px-4 py-2 text-xs font-semibold bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-xs font-semibold green-cta rounded-lg"
                >
                  Apply Adjustment
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // Default mode: 'products'
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Product Catalog ({products.length})</h2>
          <p className="text-xs text-slate-500">
            Manage buying costs, selling prices, stock quantities, variations, specs, and cross-sell links.
          </p>
        </div>
        {canWriteProducts && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold bg-[#075C2A] text-white border border-[#D4AF37]/50 rounded-lg cursor-pointer hover:bg-[#05441F]">
              <Upload className="w-4 h-4 text-[#E8D5A3]" />
              Bulk Upload (.csv / .xlsx)
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleBulkSpreadsheetUpload(file);
                }}
              />
            </label>
            <button
              type="button"
              onClick={openCreateProduct}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold green-cta rounded-lg shadow"
            >
              <PackagePlus className="w-4 h-4 text-[#E8D5A3]" />
              Add Product
            </button>
          </div>
        )}
      </div>

      {bulkStatus && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl">
          {bulkStatus}
        </div>
      )}
      {error && !productModalOpen && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name, SKU, or brand..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
        >
          <option value="ALL">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-[#075C2A] text-[#F5F7F5]">
            <tr>
              <th className="px-3 py-3">Product</th>
              <th className="px-3 py-3">SKU</th>
              <th className="px-3 py-3">Category</th>
              <th className="px-3 py-3 text-right">Buying Price</th>
              <th className="px-3 py-3 text-right">Selling Price</th>
              <th className="px-3 py-3 text-right">Margin / Unit</th>
              <th className="px-3 py-3 text-right">Stock</th>
              {canWriteProducts && <th className="px-3 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredProducts.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50">
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <ResilientImage
                      src={p.primaryImage}
                      alt={p.name}
                      showAdminError
                      className="w-10 h-10 rounded-lg object-cover bg-slate-100 shrink-0"
                    />
                    <div>
                      <p className="font-semibold text-slate-900">{p.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {p.brand} {p.modelNumber ? `• ${p.modelNumber}` : ''}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2.5 font-mono text-slate-600">{p.sku}</td>
                <td className="px-3 py-2.5 text-slate-600">{p.subcategory || p.categorySlug}</td>
                <td className="px-3 py-2.5 text-right font-mono">{formatKES(p.buyingPrice)}</td>
                <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900">
                  {formatKES(p.sellingPrice)}
                </td>
                <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700">
                  {formatKES(p.sellingPrice - p.buyingPrice)}
                </td>
                <td className="px-3 py-2.5 text-right font-mono font-bold">
                  <span className={p.stockQuantity <= p.lowStockThreshold ? 'text-red-600' : 'text-slate-800'}>
                    {p.stockQuantity}
                  </span>
                </td>
                {canWriteProducts && (
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEditProduct(p)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-slate-700 hover:bg-slate-100 rounded"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteProduct(p)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-red-600 hover:bg-red-50 rounded ml-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {productModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <h3 className="text-lg font-bold text-slate-900">
                {editingProductId ? 'Edit Product' : 'Add New Product'}
              </h3>
              <button type="button" onClick={() => setProductModalOpen(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            {error && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg">
                {error}
              </div>
            )}

            <form onSubmit={saveProduct} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">SKU</label>
                  <input
                    type="text"
                    required
                    value={pForm.sku}
                    onChange={(e) => setPForm({ ...pForm, sku: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Product Name</label>
                  <input
                    type="text"
                    required
                    value={pForm.name}
                    onChange={(e) => setPForm({ ...pForm, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Brand</label>
                  <input
                    type="text"
                    required
                    value={pForm.brand}
                    onChange={(e) => setPForm({ ...pForm, brand: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Model Number</label>
                  <input
                    type="text"
                    value={pForm.modelNumber}
                    onChange={(e) => setPForm({ ...pForm, modelNumber: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier</label>
                  <input
                    type="text"
                    value={pForm.supplierName}
                    onChange={(e) => setPForm({ ...pForm, supplierName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={pForm.categorySlug}
                    onChange={(e) => {
                      const nextCat = categories.find((c) => c.slug === e.target.value);
                      setPForm({
                        ...pForm,
                        categorySlug: e.target.value,
                        subcategory: nextCat?.subcategories[0] || '',
                      });
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.slug}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Subcategory</label>
                  <select
                    value={pForm.subcategory}
                    onChange={(e) => setPForm({ ...pForm, subcategory: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {(activeCategoryObj?.subcategories || []).map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Buying (KES)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={pForm.buyingPrice}
                    onChange={(e) => setPForm({ ...pForm, buyingPrice: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Selling (KES)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={pForm.sellingPrice}
                    onChange={(e) => setPForm({ ...pForm, sellingPrice: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Orig. Price</label>
                  <input
                    type="number"
                    min={0}
                    value={pForm.originalPrice}
                    onChange={(e) => setPForm({ ...pForm, originalPrice: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Stock Qty</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={pForm.stockQuantity}
                    onChange={(e) => setPForm({ ...pForm, stockQuantity: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Low Alert</label>
                  <input
                    type="number"
                    min={0}
                    value={pForm.lowStockThreshold}
                    onChange={(e) => setPForm({ ...pForm, lowStockThreshold: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Primary Image URL or Upload
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={pForm.primaryImage}
                      onChange={(e) => setPForm({ ...pForm, primaryImage: e.target.value })}
                      className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setMediaPickerFor('product-primary')}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold bg-[#075C2A] text-[#E8D5A3] rounded-lg shrink-0"
                    >
                      <FolderOpen className="w-3.5 h-3.5" /> Library
                    </button>
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer shrink-0">
                      <Upload className="w-3.5 h-3.5" />
                      Upload
                      <input
                        type="file"
                        accept={ALLOWED_IMAGE_ACCEPT}
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleImageUpload(file, 'primary');
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Warranty</label>
                  <input
                    type="text"
                    value={pForm.warranty}
                    onChange={(e) => setPForm({ ...pForm, warranty: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Additional Gallery Images (one URL per line)
                  </label>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setMediaPickerFor('product-gallery')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#075C2A] hover:underline"
                    >
                      <FolderOpen className="w-3 h-3" /> Pick from Library
                    </button>
                    <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#075C2A] cursor-pointer hover:underline">
                      <Upload className="w-3 h-3" /> Bulk Upload Gallery Photos
                      <input
                        type="file"
                        multiple
                        accept={ALLOWED_IMAGE_ACCEPT}
                        className="hidden"
                        onChange={(e) => {
                          const files = Array.from(e.target.files || []);
                          void (async () => {
                            for (const f of files) {
                              await handleImageUpload(f, 'gallery');
                            }
                          })();
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={pForm.extraImagesText}
                  onChange={(e) => setPForm({ ...pForm, extraImagesText: e.target.value })}
                  placeholder="/uploads/image-2.jpg"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Short Description</label>
                <textarea
                  rows={2}
                  value={pForm.shortDescription}
                  onChange={(e) => setPForm({ ...pForm, shortDescription: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Specs (Label: Value per line)
                  </label>
                  <textarea
                    rows={3}
                    value={pForm.specsText}
                    onChange={(e) => setPForm({ ...pForm, specsText: e.target.value })}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Variations (Name: Opt1, Opt2 per line)
                  </label>
                  <textarea
                    rows={3}
                    value={pForm.variationsText}
                    onChange={(e) => setPForm({ ...pForm, variationsText: e.target.value })}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1 text-xs font-medium text-slate-700">
                {(
                  [
                    ['isTrending', 'Trending'],
                    ['isNewArrival', 'New Arrival'],
                    ['isBestSeller', 'Best Seller'],
                    ['isFeatured', 'Recommended / Featured'],
                    ['isSpecialOffer', 'Special Offer'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pForm[key]}
                      onChange={(e) => setPForm({ ...pForm, [key]: e.target.checked })}
                    />
                    {label}
                  </label>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold green-cta rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {busy ? 'Saving...' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <MediaPickerModal
        open={mediaPickerFor === 'product-primary' || mediaPickerFor === 'product-gallery'}
        adminToken={adminToken}
        defaultFolder="Products"
        title={mediaPickerFor === 'product-primary' ? 'Select or Upload Product Primary Photo' : 'Add Gallery Image'}
        onClose={() => setMediaPickerFor(null)}
        onSelect={(sel) => {
          if (mediaPickerFor === 'product-primary') {
            setPForm((prev) => ({ ...prev, primaryImage: sel.url }));
          } else {
            setPForm((prev) => ({
              ...prev,
              extraImagesText: prev.extraImagesText ? `${prev.extraImagesText}\n${sel.url}` : sel.url,
            }));
          }
        }}
      />
    </div>
  );
};
