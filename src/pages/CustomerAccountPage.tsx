import React, { useEffect, useState } from 'react';
import { LogOut, User, Heart, Package } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  fetchCustomerOrdersFromFirestore,
  saveCustomerPrivateProfile,
  signInCustomerWithGoogle,
  signOutFirebaseUser,
} from '../lib/firebase';
import { ProductCard } from '../components/ProductCard';
import { formatKES } from '../lib/formatters';

export const CustomerAccountPage: React.FC = () => {
  const { customerUser, authReady, products, wishlist, navigate, showToast } = useStore();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [county, setCounty] = useState('Nairobi');
  const [town, setTown] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);

  useEffect(() => {
    if (!customerUser) return;
    setFullName(customerUser.displayName || '');
    fetchCustomerOrdersFromFirestore(customerUser.uid)
      .then((list) => setOrders(list || []))
      .catch(() => {});
  }, [customerUser]);

  const handleGoogleLogin = async () => {
    try {
      await signInCustomerWithGoogle();
      showToast('Signed in to your customer account.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sign-in cancelled');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerUser) return;
    setSaving(true);
    try {
      await saveCustomerPrivateProfile(customerUser.uid, {
        fullName: fullName.trim() || customerUser.displayName || 'Customer',
        phone: phone.trim(),
        email: customerUser.email || '',
        county,
        town,
        address,
      });
      showToast('Delivery profile saved to your account.');
    } finally {
      setSaving(false);
    }
  };

  const wishlistProducts = products.filter((p) => wishlist.includes(p.id));

  return (
    <div className="max-w-[1200px] mx-auto px-4 md:px-6 py-10 space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-slate-900">Customer Account</h1>
          <p className="text-sm text-slate-600">
            Manage your Nairobi delivery profile, saved wishlist, and order history.
          </p>
        </div>
        {customerUser && (
          <button
            type="button"
            onClick={() => void signOutFirebaseUser()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        )}
      </div>

      {!authReady ? (
        <div className="p-8 bg-white border border-slate-200 rounded-2xl text-sm text-slate-500">
          Loading account status...
        </div>
      ) : !customerUser ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-lg">
          <div className="w-11 h-11 rounded-xl bg-[#075C2A] border border-[#D4AF37]/60 text-[#E8D5A3] flex items-center justify-center mb-4">
            <User className="w-5 h-5" />
          </div>
          <h2 className="text-xl font-bold text-[#075C2A] mb-2">Customer Sign In</h2>
          <p className="text-sm text-slate-600 mb-6">
            Sign in with Google to save your Kenyan delivery address and view synced order history. Guest checkout and order tracking are also available anytime without signing in.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleGoogleLogin}
              className="px-5 py-2.5 text-sm font-semibold green-cta rounded-lg"
            >
              Continue with Google
            </button>
            <button
              type="button"
              onClick={() => navigate('/track-order')}
              className="px-5 py-2.5 text-sm font-semibold border border-[#075C2A]/30 text-[#075C2A] rounded-lg hover:bg-[#F5F7F5]"
            >
              Track Guest Order
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <form
            onSubmit={handleSaveProfile}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4 h-fit"
          >
            <h2 className="text-lg font-bold text-slate-900">Saved Delivery Profile</h2>
            <p className="text-xs text-slate-500">{customerUser.email}</p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0712345678"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">County</label>
                <input
                  type="text"
                  value={county}
                  onChange={(e) => setCounty(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Town / Estate</label>
                <input
                  type="text"
                  value={town}
                  onChange={(e) => setTown(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Delivery Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 text-sm font-semibold green-cta rounded-lg"
            >
              {saving ? 'Saving...' : 'Save Delivery Profile'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-[#075C2A] flex items-center gap-2">
              <Package className="w-4 h-4 text-[#16A629]" />
              <span>Your Synced Orders</span>
            </h2>
            {orders.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">
                No synced orders yet under this account. You can also track any order by number on the Track Order page.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {orders.map((o) => (
                  <div key={String(o.orderNumber)} className="py-3 flex items-center justify-between text-sm">
                    <div>
                      <p className="font-mono font-bold text-slate-900">{String(o.orderNumber)}</p>
                      <p className="text-xs text-slate-500">
                        {String(o.orderStatus)} · {String(o.paymentStatus)}
                      </p>
                    </div>
                    <span className="font-semibold tabular-nums">
                      {formatKES(Number(o.totalAmount || 0))}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Wishlist */}
      <section>
        <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2 mb-5">
          <Heart className="w-5 h-5 text-red-500" />
          <span>Saved Wishlist ({wishlistProducts.length})</span>
        </h2>
        {wishlistProducts.length === 0 ? (
          <p className="text-sm text-slate-500">No items saved to your wishlist yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {wishlistProducts.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
