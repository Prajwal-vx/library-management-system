import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Copy, CreditCard, IdCard, Printer, QrCode, RefreshCw, ShieldCheck, WifiOff } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { api, unwrap } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import { ErrorState, Field, PageHeader, Spinner, StatusBadge } from '../components/ui.jsx';
import { formatDate } from '../utils/format.js';

function loanCount(value) {
  if (Array.isArray(value)) return value.length;
  return Number(value ?? 0);
}

export default function Card() {
  const { isStaff } = useAuth();
  const { notify } = useToast();

  const [card, setCard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [uuid, setUuid] = useState('');
  const [verified, setVerified] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState('');

  const [memberId, setMemberId] = useState('');
  const [regenerating, setRegenerating] = useState(false);

  const loadCard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setCard(unwrap(await api('/card/me')));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCard();
  }, [loadCard]);

  const verify = async (event) => {
    event.preventDefault();
    if (!uuid.trim()) return;
    setVerifying(true);
    setVerifyError('');
    try {
      const payload = unwrap(await api(`/card/verify/${encodeURIComponent(uuid.trim())}`));
      const result = payload?.card || payload;
      setVerified(result);
      if (result?.member_id) setMemberId(String(result.member_id));
    } catch (requestError) {
      setVerified(null);
      setVerifyError(requestError.message);
    } finally {
      setVerifying(false);
    }
  };

  const regenerate = async (event) => {
    event.preventDefault();
    if (!memberId) return;
    setRegenerating(true);
    try {
      const payload = unwrap(await api('/card/regenerate', { method: 'POST', body: { member_id: Number(memberId) } }));
      const result = payload?.card || payload;
      if (result) setVerified(result);
      notify('A new card has been issued for this member.', 'success');
    } catch (requestError) {
      notify(requestError.message, 'error');
    } finally {
      setRegenerating(false);
    }
  };

  const copyPayload = async () => {
    const value = card?.qr_payload || card?.card_uuid;
    if (!value) {
      notify('There is no QR payload to copy yet.', 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(String(value));
      notify('Card code copied to clipboard.', 'success');
    } catch {
      notify('Could not copy the code. Select and copy it manually.', 'error');
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Digital card"
        title="My library card"
        description="Your membership card and QR code are always here — even when the catalogue is not."
      />

      {loading ? (
        <div className="surface-card flex justify-center py-16"><Spinner size={26} className="text-brand-700" /></div>
      ) : error ? (
        <div className="surface-card"><ErrorState message={error} onRetry={loadCard} /></div>
      ) : !card ? (
        <div className="surface-card"><ErrorState message="No card was returned for this account." onRetry={loadCard} /></div>
      ) : (
        <div className="space-y-5">
          <section aria-label="Digital library card">
            <div className="relative overflow-hidden rounded-3xl bg-linear-to-br from-brand-900 via-brand-700 to-brand-500 p-5 text-white shadow-lg sm:p-6">
              <div className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full border border-white/20" aria-hidden="true" />
              <div className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full border border-white/10" aria-hidden="true" />

              <div className="relative grid gap-6 sm:grid-cols-[1fr_auto]">
                <div className="min-w-0">
                  <div className="flex items-center gap-3">
                    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white/95 p-1 shadow-sm">
                      <img src="/wcbt-logo-mark.png" alt="WCBT logo" className="h-full w-full object-contain" />
                    </span>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-100">WCBT Library</p>
                      <p className="font-display text-lg font-bold leading-tight">Digital library card</p>
                    </div>
                  </div>

                  <div className="mt-6">
                    <p className="text-xs text-brand-100">Member</p>
                    <p className="mt-0.5 font-display text-2xl font-bold leading-tight sm:text-3xl">{card.member_name || 'Library member'}</p>
                    <p className="mt-1.5 font-mono text-sm text-brand-100">{card.membership_no || '—'}</p>
                  </div>

                  <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:max-w-md">
                    <div>
                      <dt className="text-xs text-brand-100">Student ID</dt>
                      <dd className="font-mono font-semibold">{card.student_id || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-brand-100">Expires</dt>
                      <dd className="font-semibold">{formatDate(card.membership_expires_at)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-brand-100">Issued</dt>
                      <dd className="font-semibold">{formatDate(card.issued_at)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-brand-100">Borrow limit</dt>
                      <dd className="font-semibold">{Number(card.borrow_limit ?? 0)} books</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-brand-100">Active loans</dt>
                      <dd className="font-semibold">{loanCount(card.active_loans)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-brand-100">Trust tier</dt>
                      <dd className="font-semibold capitalize">{card.trust_tier || 'member'}</dd>
                    </div>
                  </dl>

                  <div className="mt-5 flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
                      {card.status ? `Status: ${String(card.status).replaceAll('_', ' ')}` : 'Active member'}
                    </span>
                    <span className="flex items-center gap-1.5 text-xs text-brand-100">
                      <ShieldCheck size={14} aria-hidden="true" />
                      Valid across the WCBT library
                    </span>
                  </div>
                </div>

                <div className="flex flex-col items-center gap-2 sm:justify-center">
                  <div
                    className="rounded-2xl bg-white p-3 shadow-lg"
                    role="img"
                    aria-label="QR code for this library card"
                  >
                    {card.qr_payload || card.card_uuid ? (
                      <QRCodeSVG value={String(card.qr_payload || card.card_uuid)} size={148} level="M" bgColor="#ffffff" fgColor="#0f766e" />
                    ) : (
                      <QrCode size={148} className="text-ink-300" aria-hidden="true" />
                    )}
                  </div>
                  <p className="font-mono text-[11px] text-brand-100">{card.card_uuid || 'No card UUID'}</p>
                </div>
              </div>
            </div>
          </section>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-100 text-brand-800">
                <WifiOff size={18} aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-bold text-ink-900">Offline friendly</p>
                <p className="text-xs leading-relaxed text-ink-600">
                  Save a screenshot of this card. The desk can scan your QR code without an internet connection on your device.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button type="button" className="btn-secondary" onClick={copyPayload}>
                <Copy size={16} aria-hidden="true" />
                Copy code
              </button>
              <button type="button" className="btn-primary" onClick={() => window.print()}>
                <Printer size={16} aria-hidden="true" />
                Print card
              </button>
            </div>
          </div>

          {isStaff && (
            <section className="surface-card p-5" aria-labelledby="card-tools-heading">
              <div className="mb-4">
                <h2 id="card-tools-heading" className="flex items-center gap-2 text-base font-bold text-ink-900">
                  <IdCard size={18} className="text-brand-700" aria-hidden="true" />
                  Card desk tools
                </h2>
                <p className="mt-0.5 text-xs text-ink-500">Verify a presented card or issue a replacement.</p>
              </div>

              <form onSubmit={verify} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <Field label="Verify by card UUID" htmlFor="card-verify-uuid" className="flex-1">
                  <input
                    id="card-verify-uuid"
                    className="field-input font-mono"
                    value={uuid}
                    onChange={(event) => setUuid(event.target.value)}
                    placeholder="Paste the QR code value"
                  />
                </Field>
                <button type="submit" className="btn-primary self-start sm:mb-0" disabled={verifying || !uuid.trim()}>
                  {verifying ? <Spinner size={16} /> : <CheckCircle2 size={16} aria-hidden="true" />}
                  Verify card
                </button>
              </form>

              {verifyError && <div role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{verifyError}</div>}

              {verified && (
                <div className="mt-4 flex flex-col gap-3 rounded-xl border border-brand-200 bg-brand-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm font-bold text-brand-900">
                      <CreditCard size={16} aria-hidden="true" />
                      {verified.member_name || 'Verified member'}
                    </p>
                    <p className="mt-1 font-mono text-xs text-brand-800">{verified.card_uuid || verified.qr_payload || '—'}</p>
                    <p className="mt-1 text-xs text-ink-600">
                      {verified.membership_no || '—'} · Expires {formatDate(verified.membership_expires_at)}
                    </p>
                  </div>
                  <StatusBadge status={verified.status || 'active'} />
                </div>
              )}

              <form onSubmit={regenerate} className="mt-5 border-t border-ink-200 pt-4">
                <Field label="Regenerate a card" htmlFor="card-member-id" hint="Enter the member ID whose card should be replaced.">
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="card-member-id"
                      type="number"
                      min="1"
                      className="field-input sm:max-w-xs"
                      value={memberId}
                      onChange={(event) => setMemberId(event.target.value)}
                      placeholder="Member ID"
                    />
                    <button type="submit" className="btn-secondary self-start sm:mb-0" disabled={regenerating || !memberId}>
                      {regenerating ? <Spinner size={16} /> : <RefreshCw size={16} aria-hidden="true" />}
                      Regenerate
                    </button>
                  </div>
                </Field>
              </form>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
