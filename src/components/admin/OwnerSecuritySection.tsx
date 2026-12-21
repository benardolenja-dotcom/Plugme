import React, { useState } from 'react';
import { CheckCircle2, Copy, KeyRound, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useStore } from '../../context/StoreContext';

export const OwnerSecuritySection: React.FC = () => {
  const { adminToken, adminUser, setAdminSession, showToast } = useStore();

  const [displayName, setDisplayName] = useState(adminUser?.displayName || '');
  const [newUsername, setNewUsername] = useState(adminUser?.username || '');
  const [newEmail, setNewEmail] = useState(adminUser?.email || '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [reauthPassword, setReauthPassword] = useState('');
  const [totpCodeForCreds, setTotpCodeForCreds] = useState('');
  const [credError, setCredError] = useState('');
  const [credSuccess, setCredSuccess] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);

  // 2FA enrollment/disable state
  const [twoFaReauth, setTwoFaReauth] = useState('');
  const [pendingSecret, setPendingSecret] = useState('');
  const [pendingUri, setPendingUri] = useState('');
  const [verifyTotpCode, setVerifyTotpCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [disableTotpCode, setDisableTotpCode] = useState('');
  const [twoFaError, setTwoFaError] = useState('');
  const [twoFaBusy, setTwoFaBusy] = useState(false);

  if (!adminToken || !adminUser) return null;

  const handleUpdateCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredError('');
    setCredSuccess('');

    if (!reauthPassword) {
      setCredError('Enter your current password to re-authenticate before modifying account credentials.');
      return;
    }
    if (newPassword && newPassword !== confirmNewPassword) {
      setCredError('New passwords do not match.');
      return;
    }

    setSavingCreds(true);
    try {
      const res = await fetch('/api/admin/account/update-credentials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          reauthPassword,
          totpCode: totpCodeForCreds.trim(),
          displayName: displayName.trim() !== adminUser.displayName ? displayName.trim() : undefined,
          newUsername: newUsername.trim() !== adminUser.username ? newUsername.trim() : undefined,
          newEmail: newEmail.trim() !== adminUser.email ? newEmail.trim() : undefined,
          newPassword: newPassword || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCredError(data.error || 'Could not update credentials');
        return;
      }
      setAdminSession(adminToken, data.admin);
      setReauthPassword('');
      setTotpCodeForCreds('');
      setNewPassword('');
      setConfirmNewPassword('');
      setCredSuccess('Account credentials updated securely.');
      showToast('Account credentials updated');
    } finally {
      setSavingCreds(false);
    }
  };

  const startTwoFaSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaError('');
    setTwoFaBusy(true);
    try {
      const res = await fetch('/api/admin/account/2fa/setup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ reauthPassword: twoFaReauth }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTwoFaError(data.error || 'Could not start 2FA setup');
        return;
      }
      setPendingSecret(data.secret);
      setPendingUri(data.otpauthUri);
    } finally {
      setTwoFaBusy(false);
    }
  };

  const confirmEnableTwoFa = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaError('');
    setTwoFaBusy(true);
    try {
      const res = await fetch('/api/admin/account/2fa/enable', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          reauthPassword: twoFaReauth,
          code: verifyTotpCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTwoFaError(data.error || 'Could not activate 2FA');
        return;
      }
      setAdminSession(adminToken, data.admin);
      setBackupCodes(data.backupCodes || []);
      setPendingSecret('');
      setPendingUri('');
      setVerifyTotpCode('');
      setTwoFaReauth('');
      showToast('Two-Factor Authentication enabled');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleDisableTwoFa = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaError('');
    setTwoFaBusy(true);
    try {
      const res = await fetch('/api/admin/account/2fa/disable', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          reauthPassword: twoFaReauth,
          code: disableTotpCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTwoFaError(data.error || 'Could not disable 2FA');
        return;
      }
      setAdminSession(adminToken, data.admin);
      setTwoFaReauth('');
      setDisableTotpCode('');
      setBackupCodes([]);
      showToast('Two-Factor Authentication disabled');
    } finally {
      setTwoFaBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Account Security &amp; Two-Factor Authentication</h2>
          <p className="text-xs text-slate-500">
            Update owner/admin username, email, and password or configure TOTP Two-Factor Authentication. Sensitive changes require password re-authentication.
          </p>
        </div>
        <div className="px-3.5 py-2 bg-[#075C2A] border border-[#D4AF37]/70 text-white rounded-xl text-xs flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
          <span>{adminUser.isOwner ? 'SUPER ADMIN / OWNER' : adminUser.role}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Credentials Form */}
        <form onSubmit={handleUpdateCredentials} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Lock className="w-4 h-4 text-[#d4af37]" />
            <h3 className="text-sm font-bold text-slate-900">Update Name, Username, Email &amp; Password</h3>
          </div>

          {credError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg">
              {credError}
            </div>
          )}
          {credSuccess && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-lg">
              {credSuccess}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Display Name</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
              <input
                type="text"
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Business Email</label>
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                New Password (leave blank to keep)
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="8+ chars, upper/lower/number"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm New Password</label>
              <input
                type="password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-3">
            <p className="text-[11px] font-semibold text-amber-900">
              Re-Authentication Required Before Saving
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Current Password</label>
              <input
                type="password"
                required
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                placeholder="Confirm your current password"
                className="w-full px-3 py-2 text-sm bg-white border border-amber-300 rounded-lg"
              />
            </div>
            {adminUser.twoFactorEnabled && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">6-Digit 2FA Code</label>
                <input
                  type="text"
                  required
                  value={totpCodeForCreds}
                  onChange={(e) => setTotpCodeForCreds(e.target.value)}
                  placeholder="000000"
                  className="w-full px-3 py-2 text-sm bg-white border border-amber-300 rounded-lg font-mono"
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={savingCreds}
            className="w-full py-2.5 text-sm font-semibold green-cta rounded-lg"
          >
            {savingCreds ? 'Updating...' : 'Save Account Changes'}
          </button>
        </form>

        {/* Two-Factor Authentication Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#d4af37]" />
              <h3 className="text-sm font-bold text-slate-900">Two-Factor Authentication (TOTP)</h3>
            </div>
            <span
              className={`px-2.5 py-0.5 text-[11px] font-semibold rounded-md ${
                adminUser.twoFactorEnabled
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {adminUser.twoFactorEnabled ? 'Enabled' : 'Not Enabled'}
            </span>
          </div>

          {twoFaError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg">
              {twoFaError}
            </div>
          )}

          {backupCodes.length > 0 && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                <CheckCircle2 className="w-4 h-4" /> Save Your One-Time Recovery Backup Codes
              </div>
              <p className="text-[11px] text-emerald-800">
                Store these codes safely. Each code can be used once if you lose access to your authenticator app.
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                {backupCodes.map((c) => (
                  <div key={c} className="px-2.5 py-1 bg-white border border-emerald-200 rounded font-mono text-xs text-center">
                    {c}
                  </div>
                ))}
              </div>
            </div>
          )}

          {adminUser.twoFactorEnabled ? (
            <form onSubmit={handleDisableTwoFa} className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Two-Factor Authentication is protecting this account. Every sign-in to <span className="font-mono">/admin-login</span> requires a 6-digit TOTP authenticator code.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Current Password (Re-authentication)
                </label>
                <input
                  type="password"
                  required
                  value={twoFaReauth}
                  onChange={(e) => setTwoFaReauth(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Current 6-Digit Authenticator Code
                </label>
                <input
                  type="text"
                  required
                  value={disableTotpCode}
                  onChange={(e) => setDisableTotpCode(e.target.value)}
                  placeholder="000000"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={twoFaBusy}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-red-600 text-white rounded-lg hover:bg-red-700"
              >
                <ShieldAlert className="w-4 h-4" /> Disable 2FA
              </button>
            </form>
          ) : !pendingSecret ? (
            <form onSubmit={startTwoFaSetup} className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Protect your Plug Me Accessories owner account with any standard TOTP app (Google Authenticator, Microsoft Authenticator, or Authy).
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Confirm Current Password to Begin Setup
                </label>
                <input
                  type="password"
                  required
                  value={twoFaReauth}
                  onChange={(e) => setTwoFaReauth(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={twoFaBusy}
                className="px-5 py-2.5 text-xs font-semibold bg-[#075C2A] border border-[#D4AF37]/70 text-[#E8D5A3] rounded-lg hover:bg-[#16A629] hover:text-white transition-colors"
              >
                {twoFaBusy ? 'Generating Key...' : 'Generate 2FA Setup Key'}
              </button>
            </form>
          ) : (
            <form onSubmit={confirmEnableTwoFa} className="space-y-4">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <p className="text-xs font-semibold text-slate-800">
                  1. Add this manual Setup Key in Google Authenticator / Authy:
                </p>
                <div className="flex items-center justify-between gap-2 bg-white border border-slate-300 rounded-lg px-3 py-2">
                  <code className="text-xs font-mono font-bold text-slate-900 break-all">{pendingSecret}</code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(pendingSecret).catch(() => {});
                      showToast('Copied 2FA setup key');
                    }}
                    className="p-1.5 text-slate-600 hover:bg-slate-100 rounded"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 break-all font-mono">URI: {pendingUri}</p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  2. Enter 6-Digit Code Shown in Your App
                </label>
                <input
                  type="text"
                  required
                  value={verifyTotpCode}
                  onChange={(e) => setVerifyTotpCode(e.target.value)}
                  placeholder="000000"
                  className="w-full px-3 py-2 text-center text-base font-mono tracking-widest border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPendingSecret('');
                    setPendingUri('');
                  }}
                  className="px-4 py-2 text-xs font-semibold bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={twoFaBusy}
                  className="flex-1 py-2 text-xs font-semibold green-cta rounded-lg"
                >
                  Verify &amp; Activate 2FA
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
