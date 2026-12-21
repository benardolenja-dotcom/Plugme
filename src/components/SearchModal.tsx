import React, { useMemo, useState } from 'react';
import { Search, X, ArrowRight } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatKES } from '../lib/formatters';
import { ResilientImage } from './ResilientImage';

export const SearchModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { products, categories, navigate } = useStore();
  const [query, setQuery] = useState('');

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products.slice(0, 6);
    return products
      .filter((p) => {
        const specsMatch = p.specs.some(
          (s) => s.label.toLowerCase().includes(q) || s.value.toLowerCase().includes(q),
        );
        return (
          p.name.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.modelNumber.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.categorySlug.toLowerCase().includes(q) ||
          p.subcategory.toLowerCase().includes(q) ||
          specsMatch
        );
      })
      .slice(0, 8);
  }, [products, query]);

  if (!open) return null;

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    onClose();
    navigate(`/shop${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''}`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-start justify-center pt-16 px-4">
      <div className="bg-white w-full max-w-2xl rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
        <form onSubmit={submitSearch} className="flex items-center gap-3 px-4 py-3 border-b border-slate-200">
          <Search className="w-5 h-5 text-slate-400 shrink-0" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by product name, brand, model number, or specs (e.g. 65W GaN)..."
            className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
          >
            <X className="w-4 h-4" />
          </button>
        </form>

        <div className="max-h-[65vh] overflow-y-auto p-4 space-y-4">
          <div>
            <p className="text-xs font-semibold text-slate-500 mb-2">
              {query.trim() ? 'Matching Products' : 'Popular Searches'}
            </p>
            {matches.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                No gadgets matched "{query}". Try searching by brand or category.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {matches.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/product/${p.slug}`);
                    }}
                    className="w-full flex items-center gap-3 py-2.5 px-2 rounded-lg hover:bg-slate-50 text-left transition-colors"
                  >
                    <ResilientImage
                      src={p.primaryImage}
                      alt={p.name}
                      className="w-12 h-12 rounded-lg object-cover bg-slate-100 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{p.name}</p>
                      <p className="text-xs text-slate-500">
                        {p.brand} · {p.modelNumber || p.sku}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-[#075C2A] tabular-nums shrink-0">
                      {formatKES(p.sellingPrice)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100">
            <p className="text-xs font-semibold text-slate-500 mb-2">Quick Categories</p>
            <div className="flex flex-wrap gap-2">
              {categories.slice(0, 6).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate(`/category/${c.slug}`);
                  }}
                  className="px-3 py-1.5 text-xs font-medium bg-[#F5F7F5] hover:bg-emerald-50 text-[#075C2A] border border-slate-200 rounded-lg transition-colors"
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="px-4 py-3 bg-[#F5F7F5] border-t border-slate-200 flex items-center justify-between">
          <span className="text-xs text-slate-500">Press Enter to view all filtered results</span>
          <button
            type="button"
            onClick={submitSearch}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#075C2A] hover:text-[#16A629]"
          >
            <span>View Full Catalogue</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#D4AF37]" />
          </button>
        </div>
      </div>
    </div>
  );
};
