import React, { useState } from 'react';
import { MapPin, Mail, Phone, Clock, Truck } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatKES } from '../lib/formatters';
import { DeliveryStatusBanner } from '../components/DeliveryStatusBanner';
import { ORDERED_DAY_KEYS, formatTimeDisplay } from '../lib/deliverySchedule';
import { ResilientImage } from '../components/ResilientImage';

export const AboutPage: React.FC = () => {
  const { websiteSettings, navigate } = useStore();
  return (
    <div className="max-w-4xl mx-auto px-4 md:px-6 py-12 space-y-8">
      <div className="bg-[#075C2A] text-white rounded-2xl p-8 md:p-10 border border-[#D4AF37]/60 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
        <div className={websiteSettings.aboutPageImage ? 'md:col-span-7' : 'md:col-span-12'}>
          <p className="text-xs font-semibold text-[#E8D5A3] mb-2">{websiteSettings.slogan}</p>
          <h1 className="text-2xl md:text-4xl font-bold mb-3">{websiteSettings.aboutHeadline}</h1>
          <div className="gold-divider w-24 mb-4" />
          <p className="text-sm md:text-base text-emerald-100/90 leading-relaxed">{websiteSettings.aboutBody}</p>
        </div>
        {websiteSettings.aboutPageImage && (
          <div className="md:col-span-5">
            <ResilientImage
              src={websiteSettings.aboutPageImage}
              alt="About Plug Me Accessories"
              className="w-full aspect-[16/10] object-cover rounded-xl border border-[#D4AF37]/60 shadow-md"
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-bold text-[#075C2A] mb-2">Authentic Hardware</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Every charger, power bank, audio headset, and smart accessory is sourced from verified distributors with traceable warranty coverage.
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-bold text-[#075C2A] mb-2">Kenyan Convenience</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Seamless M-Pesa STK Push, Paybill, Till, and Card payments paired with same-day Nairobi rider dispatch.
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-bold text-[#075C2A] mb-2">East Africa Vision</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Serving individual shoppers, students, remote teams, and wholesale buyers in Nairobi and across all 47 counties.
          </p>
        </div>
      </div>

      <div>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="px-6 py-3 text-sm font-semibold green-cta rounded-lg"
        >
          Browse Catalogue
        </button>
      </div>
    </div>
  );
};

export const ContactPage: React.FC = () => {
  const { websiteSettings, showToast } = useStore();
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [message, setMessage] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setName('');
    setContact('');
    setMessage('');
    showToast('Inquiry received! Our Nairobi support team will get back to you.');
  };

  return (
    <div className="max-w-[1100px] mx-auto px-4 md:px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-8">
      <div className="lg:col-span-5 space-y-5">
        <h1 className="text-2xl md:text-3xl font-bold text-slate-900">Contact Us</h1>
        <p className="text-sm text-slate-600">
          Reach out for product compatibility advice, wholesale orders, or delivery support across Kenya.
        </p>

        {websiteSettings.contactPageImage && (
          <ResilientImage
            src={websiteSettings.contactPageImage}
            alt="Plug Me Accessories Nairobi Support"
            className="w-full aspect-[16/9] object-cover rounded-2xl border border-[#D4AF37]/50 shadow-xs"
          />
        )}

        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 text-sm">
          <div className="flex items-start gap-3">
            <MapPin className="w-4 h-4 text-[#d4af37] mt-1 shrink-0" />
            <div>
              <p className="font-semibold text-slate-900">Location</p>
              <p className="text-slate-600">{websiteSettings.locationAddress || 'Nairobi, Kenya'}</p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Phone className="w-4 h-4 text-[#d4af37] mt-1 shrink-0" />
            <div>
              <p className="font-semibold text-slate-900">Phone &amp; WhatsApp</p>
              <p className="text-slate-600">
                {websiteSettings.contactPhone ||
                  websiteSettings.whatsappNumber ||
                  'Configure business phone number in Admin Settings'}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Mail className="w-4 h-4 text-[#d4af37] mt-1 shrink-0" />
            <div>
              <p className="font-semibold text-slate-900">Email</p>
              <p className="text-slate-600">
                {websiteSettings.contactEmail || 'Configure business email in Admin Settings'}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Clock className="w-4 h-4 text-[#d4af37] mt-1 shrink-0" />
            <div>
              <p className="font-semibold text-slate-900">Support Hours</p>
              <p className="text-slate-600">{websiteSettings.supportHours}</p>
            </div>
          </div>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 md:p-8 space-y-4"
      >
        <h2 className="text-lg font-bold text-slate-900">Send a Message</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your full name"
            className="px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
          />
          <input
            type="text"
            required
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            placeholder="Phone number or email"
            className="px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
          />
        </div>
        <textarea
          required
          rows={5}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Ask about device compatibility, bulk quotes, or order status..."
          className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg"
        />
        <button
          type="submit"
          className="px-6 py-3 text-sm font-semibold green-cta rounded-lg"
        >
          Send Inquiry
        </button>
      </form>
    </div>
  );
};

export const FaqsPage: React.FC = () => {
  const { websiteSettings } = useStore();
  return (
    <div className="max-w-3xl mx-auto px-4 md:px-6 py-12 space-y-6">
      <h1 className="text-2xl md:text-3xl font-bold text-slate-900">Frequently Asked Questions</h1>
      <div className="space-y-4">
        {websiteSettings.faqs.map((faq, idx) => (
          <div key={idx} className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-base font-bold text-slate-900 mb-2">{faq.question}</h2>
            <p className="text-sm text-slate-600 leading-relaxed">{faq.answer}</p>
          </div>
        ))}
      </div>
    </div>
  );
};

export const DeliveryReturnsPage: React.FC = () => {
  const { websiteSettings, deliveryZones, deliveryHours } = useStore();
  return (
    <div className="max-w-4xl mx-auto px-4 md:px-6 py-12 space-y-8">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-slate-900 mb-2">
          Delivery &amp; Returns Policy
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">{websiteSettings.deliveryPolicyText}</p>
      </div>

      <DeliveryStatusBanner variant="card" />

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2 font-bold text-slate-900">
          <Clock className="w-4 h-4 text-[#16A629]" />
          <span>Weekly Nairobi Delivery Schedule (Africa/Nairobi EAT)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-5 text-xs">
          {ORDERED_DAY_KEYS.map((d) => {
            const cfg = deliveryHours.weeklyHours[d.key];
            return (
              <div
                key={d.key}
                className={`p-3 rounded-xl border ${
                  cfg.enabled
                    ? 'bg-[#F5F7F5] border-slate-200'
                    : 'bg-slate-50 border-slate-200/70 opacity-75'
                }`}
              >
                <p className="font-bold text-[#075C2A]">{d.label}</p>
                {cfg.enabled ? (
                  <>
                    <p className="text-slate-700 mt-1 font-medium">
                      {formatTimeDisplay(cfg.openTime)} – {formatTimeDisplay(cfg.closeTime)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Same-day cut-off: {formatTimeDisplay(cfg.sameDayCutoff)}
                    </p>
                  </>
                ) : (
                  <p className="text-slate-500 mt-1">Closed</p>
                )}
              </div>
            );
          })}
          <div className="p-3 rounded-xl border bg-amber-50/70 border-[#D4AF37]/40">
            <p className="font-bold text-amber-900">Public Holidays</p>
            {deliveryHours.publicHolidayHours.enabled ? (
              <>
                <p className="text-amber-900 mt-1 font-medium">
                  {formatTimeDisplay(deliveryHours.publicHolidayHours.openTime)} –{' '}
                  {formatTimeDisplay(deliveryHours.publicHolidayHours.closeTime)}
                </p>
                <p className="text-[11px] text-amber-800 mt-0.5">
                  Cut-off: {formatTimeDisplay(deliveryHours.publicHolidayHours.sameDayCutoff)}
                </p>
              </>
            ) : (
              <p className="text-amber-800 mt-1">Closed on Holidays</p>
            )}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2 font-bold text-slate-900">
          <Truck className="w-4 h-4 text-[#d4af37]" />
          <span>Kenya Delivery Zones &amp; Rates</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-6 py-3">Zone</th>
                <th className="px-6 py-3">Fee</th>
                <th className="px-6 py-3">Free Over</th>
                <th className="px-6 py-3">ETA</th>
                <th className="px-6 py-3">Partner</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {deliveryZones.map((z) => (
                <tr key={z.id}>
                  <td className="px-6 py-3 font-medium text-slate-900">{z.name}</td>
                  <td className="px-6 py-3 tabular-nums">{formatKES(z.fee)}</td>
                  <td className="px-6 py-3 tabular-nums">{formatKES(z.freeThreshold)}</td>
                  <td className="px-6 py-3 text-slate-600">{z.estimatedTime}</td>
                  <td className="px-6 py-3 text-slate-600">{z.partnerName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export const PolicyPage: React.FC<{ type: 'privacy' | 'terms' }> = ({ type }) => {
  const { websiteSettings } = useStore();
  return (
    <div className="max-w-3xl mx-auto px-4 md:px-6 py-12 space-y-4">
      <h1 className="text-2xl md:text-3xl font-bold text-slate-900">
        {type === 'privacy' ? 'Privacy Policy' : 'Terms & Conditions'}
      </h1>
      <div className="bg-white border border-slate-200 rounded-2xl p-6 md:p-8 text-sm text-slate-700 leading-relaxed whitespace-pre-line">
        {type === 'privacy' ? websiteSettings.privacyPolicyText : websiteSettings.termsText}
      </div>
    </div>
  );
};
