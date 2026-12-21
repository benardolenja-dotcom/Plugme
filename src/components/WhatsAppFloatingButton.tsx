import React from 'react';
import { MessageCircle } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { trackStoreEvent } from '../lib/formatters';

export const WhatsAppFloatingButton: React.FC = () => {
  const { websiteSettings, showToast, navigate } = useStore();
  const digits = websiteSettings.whatsappNumber.replace(/\D/g, '');

  const handleClick = () => {
    if (!digits) {
      showToast('WhatsApp number not configured yet. Opening Contact page.');
      navigate('/contact');
      return;
    }
    trackStoreEvent({
      eventName: 'whatsapp_click',
      path: window.location.pathname || '/',
    });
    const intl = digits.startsWith('0') && digits.length === 10 ? `254${digits.slice(1)}` : digits;
    const url = `https://wa.me/${intl}?text=${encodeURIComponent(
      'Hello Plug Me Accessories, I need assistance with a product.',
    )}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label="WhatsApp Customer Support"
      className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-3 rounded-full bg-[#16A629] hover:bg-[#075C2A] border border-[#D4AF37]/80 text-white text-xs font-semibold shadow-lg transition-transform hover:scale-[1.03]"
    >
      <MessageCircle className="w-4 h-4 text-[#E8D5A3]" />
      <span className="hidden sm:inline whitespace-nowrap">WhatsApp Support</span>
    </button>
  );
};
