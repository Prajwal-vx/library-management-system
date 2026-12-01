import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, ArrowRight, KeyRound, Mail } from 'lucide-react';
import AuthLayout from '../components/AuthLayout.jsx';
import { Field, Spinner } from '../components/ui.jsx';
import { api, unwrap } from '../api/client.js';
import { useToast } from '../components/ToastProvider.jsx';

export default function ForgotPassword() {
  const { notify } = useToast();
  const location = useLocation();
  const linkToken = new URLSearchParams(location.hash.replace(/^#/, '')).get('token') || '';
  const [step, setStep] = useState(linkToken ? 'reset' : 'request');
  const [email, setEmail] = useState('');
  const [token, setToken] = useState(linkToken);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (linkToken) {
      setToken(linkToken);
      setStep('reset');
    }
  }, [linkToken]);

  const requestReset = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = unwrap(await api('/auth/forgot-password', { method: 'POST', body: { email } }));
      setMessage(data?.message || 'If that email is registered, a reset link has been sent.');
      if (data?.devNote) setMessage((current) => `${current} ${data.devNote}`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  const resetPassword = async (event) => {
    event.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const data = unwrap(await api('/auth/reset-password', { method: 'POST', body: { token, new_password: newPassword } }));
      notify(data?.message || 'Password updated.', 'success');
      setToken('');
      window.history.replaceState(null, '', location.pathname);
      setStep('done');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title={step === 'done' ? 'Password updated' : 'Reset your password'}
      subtitle={
        step === 'request'
          ? 'Enter your email and we will send you a secure reset link.'
          : step === 'reset'
            ? 'Choose a strong new password for your account.'
            : 'You can now sign in with your new password.'
      }
      footer={
        <Link to="/login" className="inline-flex items-center gap-1.5 font-bold text-brand-700 hover:text-brand-900">
          <ArrowLeft size={15} aria-hidden="true" />
          Back to sign in
        </Link>
      }
    >
      {step === 'request' && (
        <form onSubmit={requestReset} noValidate className="space-y-5">
          {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{error}</div>}
          {message && <div className="rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-3 text-sm text-brand-800">{message}</div>}
          <Field label="Email address" htmlFor="reset-email" required>
            <div className="relative">
              <Mail size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
              <input id="reset-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="field-input pl-11" autoComplete="email" required />
            </div>
          </Field>
          <button type="submit" className="btn-primary min-h-11 w-full" disabled={loading}>
            {loading ? <Spinner size={18} /> : <ArrowRight size={18} aria-hidden="true" />}
            {loading ? 'Sending link…' : 'Send reset link'}
          </button>
        </form>
      )}

      {step === 'reset' && (
        <form onSubmit={resetPassword} noValidate className="space-y-5">
          {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">{error}</div>}
          <Field label="Reset token" htmlFor="reset-token" required hint={linkToken ? 'Prefilled from your reset link.' : 'Copy the token from your reset email.'}>
            <div className="relative">
              <KeyRound size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
              <input id="reset-token" type="text" value={token} onChange={(event) => setToken(event.target.value)} className="field-input break-all pl-11" required />
            </div>
          </Field>
          <Field label="New password" htmlFor="new-password" required hint="At least 8 characters with upper, lower, and number.">
            <input id="new-password" type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="field-input" autoComplete="new-password" required />
          </Field>
          <Field label="Confirm password" htmlFor="confirm-password" required>
            <input id="confirm-password" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="field-input" autoComplete="new-password" required />
          </Field>
          <button type="submit" className="btn-primary min-h-11 w-full" disabled={loading}>
            {loading ? <Spinner size={18} /> : <ArrowRight size={18} aria-hidden="true" />}
            {loading ? 'Updating…' : 'Set new password'}
          </button>
        </form>
      )}

      {step === 'done' && (
        <Link to="/login" className="btn-primary min-h-11 w-full">
          Sign in now
        </Link>
      )}
    </AuthLayout>
  );
}
