import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import AuthLayout from '../components/AuthLayout.jsx';
import { Field, Spinner } from '../components/ui.jsx';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';

const DEMO_ACCOUNTS = [
  { label: 'Staff demo', identifier: 'admin@wcbt.edu', password: 'Library@123' },
  { label: 'Member demo', identifier: 'WCBT-1001', password: 'Library@123' }
];

export default function Login() {
  const { login } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!identifier.trim() || !password) {
      setError('Enter your student ID or email and your password.');
      return;
    }
    setLoading(true);
    try {
      const user = await login(identifier.trim(), password);
      notify(`Welcome back, ${user.name.split(' ')[0]}.`, 'success');
      const destination = location.state?.from?.pathname || '/dashboard';
      navigate(destination, { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      fitViewport
      title="Welcome back"
      subtitle="Sign in to manage borrowing, reservations, and fines."
      footer={
        <>
          New to the library?{' '}
          <Link to="/register" className="font-bold text-brand-700 hover:text-brand-900">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="auth-form space-y-5">
        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <Field label="Student ID or email" htmlFor="identifier" required>
          <div className="relative">
            <Mail size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
            <input
              id="identifier"
              type="text"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              placeholder="WCBT-1001 or you@wcbt.edu"
              autoComplete="username"
              className="field-input pl-11"
              disabled={loading}
            />
          </div>
        </Field>

        <Field label="Password" htmlFor="password" required>
          <div className="relative">
            <Lock size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              autoComplete="current-password"
              className="field-input px-11"
              disabled={loading}
            />
            <button
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-ink-500 hover:bg-ink-100"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
        </Field>

        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-sm font-semibold text-brand-700 hover:text-brand-900">
            Forgot password?
          </Link>
        </div>

        <button type="submit" className="btn-primary min-h-11 w-full" disabled={loading}>
          {loading ? <Spinner size={18} /> : <ArrowRight size={18} aria-hidden="true" />}
          {loading ? 'Signing in…' : 'Sign in'}
        </button>

        <div className="auth-demo rounded-xl border border-brand-100 bg-brand-50/70 p-3.5">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-brand-800">Demo accounts</p>
          <div className="flex flex-wrap gap-2">
            {DEMO_ACCOUNTS.map((account) => (
              <button
                key={account.label}
                type="button"
                onClick={() => {
                  setIdentifier(account.identifier);
                  setPassword(account.password);
                  setError('');
                }}
                className="rounded-lg border border-brand-200 bg-white px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
              >
                {account.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-brand-700">Password for both: Library@123</p>
        </div>
      </form>
    </AuthLayout>
  );
}
