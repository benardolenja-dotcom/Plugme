import React from 'react';
import { Trash2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatKES } from '../lib/formatters';
import { ResilientImage } from '../components/ResilientImage';

export const ComparePage: React.FC = () => {
  const { products, compareIds, toggleCompare, addToCart, navigate } = useStore();
  const compared = products.filter((p) => compareIds.includes(p.id));

  return (
    <div className="max-w-[1320px] mx-auto px-4 md:px-6 py-10 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-slate-900">Product Comparison</h1>
          <p className="text-sm text-slate-600">
            Compare specifications, KES prices, brands, warranty, and stock side by side.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="px-4 py-2 text-xs font-semibold bg-[#075C2A] text-white rounded-lg hover:bg-[#16A629] transition-colors"
        >
          Browse More Products
        </button>
      </div>

      {compared.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center">
          <p className="text-sm text-slate-600 mb-4">
            Select "Compare" on up to 4 product pages to compare technical specifications side by side.
          </p>
          <button
            type="button"
            onClick={() => navigate('/shop')}
            className="px-5 py-2.5 text-xs font-semibold green-cta rounded-lg"
          >
            Go to Shop
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th className="p-4 text-xs font-semibold text-slate-500 w-44">Attribute</th>
                {compared.map((p) => (
                  <th key={p.id} className="p-4 min-w-[220px]">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => navigate(`/product/${p.slug}`)}
                        className="font-bold text-[#1F2923] hover:text-[#16A629] text-left space-y-2"
                      >
                        <div className="w-24 h-20 rounded-lg overflow-hidden bg-white border border-slate-200">
                          <ResilientImage
                            src={p.primaryImage}
                            alt={p.name}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <span className="block">{p.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleCompare(p.id)}
                        className="text-slate-400 hover:text-red-600 shrink-0"
                        aria-label="Remove from comparison"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="p-4 font-semibold text-slate-600">Price</td>
                {compared.map((p) => (
                  <td key={p.id} className="p-4 font-bold text-[#075C2A] tabular-nums">
                    {formatKES(p.sellingPrice)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-semibold text-slate-600">Brand</td>
                {compared.map((p) => (
                  <td key={p.id} className="p-4 text-slate-800">{p.brand}</td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-semibold text-slate-600">Warranty</td>
                {compared.map((p) => (
                  <td key={p.id} className="p-4 text-slate-800">{p.warranty}</td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-semibold text-slate-600">Availability</td>
                {compared.map((p) => (
                  <td key={p.id} className="p-4">
                    <span className={p.stockQuantity > 0 ? 'text-emerald-700 font-semibold' : 'text-red-600'}>
                      {p.stockQuantity > 0 ? `In Stock (${p.stockQuantity})` : 'Out of Stock'}
                    </span>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-semibold text-slate-600">Key Specs</td>
                {compared.map((p) => (
                  <td key={p.id} className="p-4 text-xs text-slate-600 space-y-1">
                    {p.specs.map((s) => (
                      <div key={s.label}>
                        <span className="font-semibold text-slate-800">{s.label}:</span> {s.value}
                      </div>
                    ))}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4" />
                {compared.map((p) => (
                  <td key={p.id} className="p-4">
                    <button
                      type="button"
                      disabled={p.stockQuantity <= 0}
                      onClick={() => addToCart(p, 1)}
                      className="w-full py-2 text-xs font-semibold green-cta rounded-lg"
                    >
                      Add to Cart
                    </button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
