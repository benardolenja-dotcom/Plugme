import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Google Maps Demo Key Case A runtime quota/auth listener (runs before React mount)
if (typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).gm_authFailure = () => {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };

  const origConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    origConsoleError(...args);
    const joined = args.map((a) => String(a)).join(' ');
    if (
      joined.includes('OverQuotaMapError') ||
      joined.includes('QuotaExceededError') ||
      joined.includes('Google Maps JavaScript API error')
    ) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  };
}

createRoot(document.getElementById('root')!).render(<App />);
