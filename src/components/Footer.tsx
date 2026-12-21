import React from 'react';
import { MapPin, Mail, Phone, Clock, ShieldCheck } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { PlugMeLogo } from './PlugMeLogo';
import { ResilientImage } from './ResilientImage';

export const Footer: React.FC = () => {
  const { websiteSettings, navigate } = useStore();
  const isSlate = websiteSettings.theme.footerStyle === 'slate';

  return (
    <footer
      className={`border-t-2 border-[#D4AF37]/70 ${
        isSlate ? 'bg-[#12331E] text-emerald-50/90' : 'bg-[#075C2A] text-emerald-50/90'
      }`}
    >
      {websiteSettings.footerPromoBannerImage && (
        <div className="max-w-[1320px] mx-auto px-4 md:px-6 pt-8">
          <button
            type="button"
            onClick={() => navigate('/daily-deals')}
            className="w-full block rounded-2xl overflow-hidden border border-[#D4AF37]/50 shadow-md"
          >
            <ResilientImage
              src={websiteSettings.footerPromoBannerImage}
              alt="Promotional showcase"
              loading="lazy"
              className="w-full max-h-40 object-cover"
            />
          </button>
        </div>
      )}
      <div className="max-w-[1320px] mx-auto px-4 md:px-6 py-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
        <div>
          <div className="mb-3">
            <PlugMeLogo
              text={websiteSettings.logoText || websiteSettings.storeName}
              variant="on-dark"
              desktopLogoUrl={websiteSettings.desktopLogoUrl}
              mobileLogoUrl={websiteSettings.mobileLogoUrl}
            />
          </div>
          <p className="text-xs tracking-wider text-[#E8D5A3] font-semibold mb-3">
            {websiteSettings.slogan}
          </p>
          <p className="text-sm text-emerald-100/80 leading-relaxed mb-4">
            Authentic electronics, mobile accessories, charging solutions, audio gear, and smart gadgets delivered across Kenya.
          </p>
          <div className="flex items-center gap-2 text-xs text-emerald-100/90">
            <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span>Official 12–24 Month Warranty</span>
          </div>
        </div>

        <div>
          <h4 className="text-sm font-semibold text-white mb-4 pb-1.5 border-b border-[#D4AF37]/30 inline-block">
            Shop &amp; Company
          </h4>
          <ul className="space-y-2.5 text-sm">
            <li>
              <button type="button" onClick={() => navigate('/about')} className="hover:text-[#E8D5A3] transition-colors">
                About Us
              </button>
            </li>
            <li>
              <button type="button" onClick={() => navigate('/daily-deals')} className="hover:text-[#E8D5A3] transition-colors">
                Daily Deals
              </button>
            </li>
            <li>
              <button type="button" onClick={() => navigate('/flash-sales')} className="hover:text-[#E8D5A3] transition-colors">
                Flash Sales
              </button>
            </li>
            <li>
              <button type="button" onClick={() => navigate('/shop')} className="hover:text-[#E8D5A3] transition-colors">
                Shop All
              </button>
            </li>
            <li>
              <button type="button" onClick={() => navigate('/track-order')} className="hover:text-[#E8D5A3] transition-colors">
                Track Order
              </button>
            </li>
            <li>
              <button type="button" onClick={() => navigate('/contact')} className="hover:text-[#E8D5A3] transition-colors">
                Contact Us
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h4 className="text-sm font-semibold text-white mb-4 pb-1.5 border-b border-[#D4AF37]/30 inline-block">
            Customer Care
          </h4>
          <ul className="space-y-2.5 text-sm">
            <li>
              <button type="button" onClick={() => navigate('/faqs')} className="hover:text-[#E8D5A3] transition-colors">
                FAQs
              </button>
            </li>
            <li>
              <button type="button" onClick={() => navigate('/delivery-returns')} className="hover:text-[#E8D5A3] transition-colors">
                Delivery &amp; Returns
              </button>
            </li>
            <li>
              <button type="button" onClick={() => navigate('/privacy-policy')} className="hover:text-[#E8D5A3] transition-colors">
                Privacy Policy
              </button>
            </li>
            <li>
              <button type="button" onClick={() => navigate('/terms')} className="hover:text-[#E8D5A3] transition-colors">
                Terms &amp; Conditions
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('plugme-open-consent'))}
                className="hover:text-[#E8D5A3] transition-colors"
              >
                Privacy &amp; Cookie Settings
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h4 className="text-sm font-semibold text-white mb-4 pb-1.5 border-b border-[#D4AF37]/30 inline-block">
            Nairobi Contact &amp; Payments
          </h4>
          <ul className="space-y-2.5 text-sm text-emerald-100/85">
            <li className="flex items-start gap-2">
              <MapPin className="w-4 h-4 text-[#D4AF37] mt-0.5 shrink-0" />
              <span>{websiteSettings.locationAddress || 'Nairobi, Kenya'}</span>
            </li>
            {websiteSettings.contactPhone && (
              <li className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <span className="tabular-nums">{websiteSettings.contactPhone}</span>
              </li>
            )}
            {websiteSettings.contactEmail && (
              <li className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <span>{websiteSettings.contactEmail}</span>
              </li>
            )}
            <li className="flex items-start gap-2">
              <Clock className="w-4 h-4 text-[#D4AF37] mt-0.5 shrink-0" />
              <span>{websiteSettings.supportHours}</span>
            </li>
          </ul>

          <div className="mt-4 pt-4 border-t border-white/15 text-xs text-emerald-100/75">
            Accepted Payments: M-Pesa STK Push · Paybill · Till · Visa / Mastercard · Cash on Delivery
          </div>

          <div className="mt-3 flex flex-wrap gap-3 text-xs">
            {websiteSettings.socialLinks.instagram && (
              <a href={websiteSettings.socialLinks.instagram} target="_blank" rel="noopener noreferrer" className="text-emerald-100 hover:text-[#E8D5A3]">
                Instagram
              </a>
            )}
            {websiteSettings.socialLinks.facebook && (
              <a href={websiteSettings.socialLinks.facebook} target="_blank" rel="noopener noreferrer" className="text-emerald-100 hover:text-[#E8D5A3]">
                Facebook
              </a>
            )}
            {websiteSettings.socialLinks.tiktok && (
              <a href={websiteSettings.socialLinks.tiktok} target="_blank" rel="noopener noreferrer" className="text-emerald-100 hover:text-[#E8D5A3]">
                TikTok
              </a>
            )}
            {websiteSettings.socialLinks.x && (
              <a href={websiteSettings.socialLinks.x} target="_blank" rel="noopener noreferrer" className="text-emerald-100 hover:text-[#E8D5A3]">
                X
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="border-t border-white/15 bg-[#05441F] py-4 px-4 text-center text-xs text-emerald-100/75">
        © {new Date().getFullYear()} {websiteSettings.storeName}. Nairobi, Kenya. All rights reserved.
      </div>
    </footer>
  );
};
