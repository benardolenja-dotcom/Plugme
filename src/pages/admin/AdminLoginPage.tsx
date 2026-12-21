import React, { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { PlugMeLogo } from '../../components/PlugMeLogo';

export const AdminLoginPage: React.FC = () => {
  const { setAdminSession, navigate, adminToken } = useStore();

  const [requiresBootstrap, setRequiresBootstrap] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [mode, setMode] = useState<'login' | 'twofa' | 'forgot' | 'reset'>('login');

  // Bootstrap setup state (6-step owner verification)
  const [bootstrapStep, setBootstrapStep] = useState<'details' | 'verify'>('details');
  const [displayName, setDisplayName] = useState('Plug Me Accessories Owner');
  const [identifier, setIdentifier] = useState('');
  const [bootstrapEmail, setBootstrapEmail] = useState('benardolenja@gmail.com');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupVerificationCode, setSetupVerificationCode] = useState('');
  const [previewSetupHint, setPreviewSetupHint] = useState('');

  // Login + 2FA + reset state
  const [showPassword, setShowPassword] = useState(false);
  const [challengeToken, setChallengeToken] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [previewResetHint, setPreviewResetHint] = useState('');

  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (adminToken) {
      navigate('/admin');
      return;
    }
    fetch('/api/admin/bootstrap-status')
      .then((r) => r.json())
      .then((data) => {
        const needs = Boolean(data.requiresBootstrap);
        setRequiresBootstrap(needs);
        if (needs) {
          setIdentifier('plugmeadmin');
        }
      })
      .catch(() => {})
      .finally(() => setCheckingStatus(false));
  }, [adminToken, navigate]);

  const hasMinLen = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const passwordStrong = hasMinLen && hasUpper && hasLower && hasNumber;

  const handleRequestSetupVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!passwordStrong) {
      setError('Password must be 8+ characters and include uppercase, lowercase, and a number.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/bootstrap/request-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: bootstrapEmail.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not initiate verification');
        return;
      }
      setInfo(data.message || 'Enter the 6-digit setup verification code to activate the owner account.');
      if (data.setupVerificationCode) {
        setPreviewSetupHint(`Setup Verification Code: ${data.setupVerificationCode}`);
      }
      setBootstrapStep('verify');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrapActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: displayName.trim(),
          username: identifier.trim(),
          email: bootstrapEmail.trim(),
          password,
          verificationCode: setupVerificationCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not verify and activate Super Admin');
        return;
      }
      setAdminSession(data.token, data.admin);
      navigate('/admin');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Invalid credentials');
        return;
      }
      if (data.requiresTwoFactor && data.challengeToken) {
        setChallengeToken(data.challengeToken);
        setTotpCode('');
        setMode('twofa');
        return;
      }
      setAdminSession(data.token, data.admin);
      navigate('/admin');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyTwoFa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/login/verify-2fa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken,
          code: totpCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Invalid 2FA verification code');
        return;
      }
      setAdminSession(data.token, data.admin);
      navigate('/admin');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim() }),
      });
      const data = await res.json();
      setInfo(data.message || 'Check your verification code.');
      if (data.previewResetCode) {
        setPreviewResetHint(`Preview Reset Code: ${data.previewResetCode}`);
      }
      setMode('reset');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!passwordStrong) {
      setError('New password must be 8+ characters with uppercase, lowercase, and a number.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          resetCode: resetCode.trim(),
          newPassword: password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not reset password');
        return;
      }
      setInfo('Password updated. Sign in with your new password.');
      setPassword('');
      setResetCode('');
      setPreviewResetHint('');
      setMode('login');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#075C2A] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#D4AF37]/60 shadow-2xl p-8">
        <div className="mb-5 pb-4 border-b border-slate-100">
          <PlugMeLogo variant="on-light" compact />
        </div>
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-[#075C2A] border border-[#D4AF37]/70 text-[#E8D5A3] flex items-center justify-center shrink-0">
            {requiresBootstrap ? (
              <ShieldCheck className="w-5 h-5" />
            ) : mode === 'twofa' ? (
              <KeyRound className="w-5 h-5" />
            ) : (
              <Lock className="w-5 h-5" />
            )}
          </div>
          <div>
            <p className="text-xs font-semibold text-[#16A629]">PRIVATE PORTAL</p>
            <h1 className="text-xl font-bold text-[#1F2923]">
              {requiresBootstrap
                ? 'Initial Super Admin Setup'
                : mode === 'login'
                  ? 'Administrator Portal'
                  : mode === 'twofa'
                    ? 'Two-Factor Verification'
                    : 'Reset Admin Password'}
            </h1>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg">
            {error}
          </div>
        )}
        {info && (
          <div className="mb-4 p-3 bg-emerald-50 border border-[#16A629]/40 text-[#075C2A] text-xs rounded-lg">
            {info}
            {previewSetupHint && <p className="font-mono font-bold mt-1">{previewSetupHint}</p>}
            {previewResetHint && <p className="font-mono font-bold mt-1">{previewResetHint}</p>}
          </div>
        )}

        {checkingStatus ? (
          <p className="text-sm text-slate-500 py-6 text-center">Checking portal status...</p>
        ) : requiresBootstrap ? (
          bootstrapStep === 'details' ? (
            <form onSubmit={handleRequestSetupVerification} className="space-y-3.5">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 leading-relaxed">
                <strong className="text-slate-900">Account Role:</strong> SUPER ADMIN / OWNER
                <br />
                Complete initial setup below to claim permanent owner authority and lock public setup.
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Name</label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="plugmeadmin"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Business Administrator Email
                </label>
                <input
                  type="email"
                  required
                  value={bootstrapEmail}
                  onChange={(e) => setBootstrapEmail(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Create Strong Password</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-3.5 pr-10 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-1 text-[11px]">
                  {[
                    [hasMinLen, '8+ characters'],
                    [hasUpper, 'Uppercase letter'],
                    [hasLower, 'Lowercase letter'],
                    [hasNumber, 'At least 1 number'],
                  ].map(([ok, label]) => (
                    <span
                      key={String(label)}
                      className={`inline-flex items-center gap-1 ${ok ? 'text-emerald-700 font-medium' : 'text-slate-400'}`}
                    >
                      <CheckCircle2 className="w-3 h-3" /> {label}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm Password</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 text-sm font-semibold green-cta rounded-lg"
              >
                {submitting ? 'Issuing Verification...' : 'Continue to Account Verification'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleBootstrapActivate} className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Enter the 6-digit verification code issued for <strong className="text-slate-900">{bootstrapEmail}</strong> to activate your Super Admin account (<strong className="font-mono">{identifier}</strong>).
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  6-Digit Setup Verification Code
                </label>
                <input
                  type="text"
                  required
                  value={setupVerificationCode}
                  onChange={(e) => setSetupVerificationCode(e.target.value)}
                  placeholder="123456"
                  className="w-full px-3.5 py-2.5 text-center text-lg font-mono tracking-widest border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 text-sm font-semibold green-cta rounded-lg"
              >
                {submitting ? 'Activating Super Admin...' : 'Verify & Activate Super Admin'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setBootstrapStep('details');
                  setError('');
                  setInfo('');
                  setPreviewSetupHint('');
                }}
                className="w-full py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Back to Details
              </button>
            </form>
          )
        ) : mode === 'twofa' ? (
          <form onSubmit={handleVerifyTwoFa} className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              Enter the 6-digit code from your authenticator app (or an 8-character single-use backup code) for{' '}
              <strong className="font-mono text-slate-900">{identifier}</strong>.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Authenticator / Backup Code
              </label>
              <input
                type="text"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="000000"
                className="w-full px-3.5 py-2.5 text-center text-lg font-mono tracking-widest border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 text-sm font-semibold green-cta rounded-lg"
            >
              {submitting ? 'Verifying...' : 'Verify & Enter Dashboard'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setChallengeToken('');
                setError('');
              }}
              className="w-full py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Back to Login
            </button>
          </form>
        ) : mode === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Username or email
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="plugmeadmin or email"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label="Show or hide password"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('forgot');
                }}
                className="text-xs font-medium text-[#075C2A] hover:text-[#16A629] hover:underline"
              >
                Forgot Password?
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 text-sm font-semibold green-cta rounded-lg"
            >
              {submitting ? 'Authenticating...' : 'Login to Dashboard'}
            </button>
          </form>
        ) : mode === 'forgot' ? (
          <form onSubmit={handleForgot} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Enter Admin Username or Email
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 text-sm font-semibold green-cta rounded-lg"
            >
              Request Reset Code
            </button>
            <button
              type="button"
              onClick={() => setMode('login')}
              className="w-full py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Back to Login
            </button>
          </form>
        ) : (
          <form onSubmit={handleReset} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Verification Code
              </label>
              <input
                type="text"
                required
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                New Strong Password (8+ chars, upper/lower/number)
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 text-sm font-semibold green-cta rounded-lg"
            >
              Update Password
            </button>
            <button
              type="button"
              onClick={() => setMode('login')}
              className="w-full py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
