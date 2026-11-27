import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Lock, Mail, Phone, UserRound } from 'lucide-react';
import AuthLayout from '../components/AuthLayout.jsx';
import { Field, Spinner } from '../components/ui.jsx';
import { useAuth } from '../auth/AuthContext.jsx';
import { useToast } from '../components/ToastProvider.jsx';

const EMPTY_FORM = { name: '', student_id: '', email: '', phone: '', password: '', confirm_password: '' };

export default function Register() {
  const { register } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);

  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }));
    setErrors((current) => ({ ...current, [field]: undefined, form: undefined }));
  };

  const validate = () => {
    const next = {};
    if (form.name.trim().length < 2) next.name = 'Enter your full name.';
    if (!form.email.trim()) next.email = 'Enter your email address.';
    if (form.password.length < 8) next.password = 'Use at least 8 characters.';
    if (!/[a-z]/.test(form.password) || !/[A-Z]/.test(form.password) || !/\d/.test(form.password)) {
      next.password = 'Include an uppercase letter, a lowercase letter, and a number.';
    }
    if (form.password !== form.confirm_password) next.confirm_password = 'Passwords do not match.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!validate()) return;
    setLoading(true);
    try {
      await register({
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        student_id: form.student_id.trim() || undefined,
        phone: form.phone.trim() || undefined
      });
      notify('Your account is ready. Welcome to Shelfwise!', 'success');
      navigate('/dashboard', { replace: true });
    } catch (error) {
      const details = error.details || [];
      const fieldErrors = {};
      details.forEach((item) => {
        if (item.field) fieldErrors[item.field] = item.message;
      });
      setErrors({ ...fieldErrors, form: error.message });
    } finally {
      setLoading(false);
    }
  };

  const iconField = (field, label, type, placeholder, Icon, extra = {}) => (
    <Field label={label} htmlFor={field} error={errors[field]} required={field === 'name' || field === 'email' || field === 'password'}>
      <div className="relative">
        <Icon size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden="true" />
        <input
          id={field}
          type={type}
          value={form[field]}
          onChange={update(field)}
          placeholder={placeholder}
          className="field-input pl-11"
          disabled={loading}
          aria-invalid={Boolean(errors[field])}
          aria-describedby={errors[field] ? `${field}-error` : undefined}
          {...extra}
        />
      </div>
    </Field>
  );

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Register with your student ID to borrow and reserve books."
      footer={
        <>
          Already registered?{' '}
          <Link to="/login" className="font-bold text-brand-700 hover:text-brand-900">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {errors.form && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
            {errors.form}
          </div>
        )}
        {iconField('name', 'Full name', 'text', 'e.g. Maya Member', UserRound, { autoComplete: 'name' })}
        {iconField('student_id', 'Student ID', 'text', 'e.g. WCBT-1002', UserRound, { autoComplete: 'off' })}
        {iconField('email', 'Email', 'email', 'you@wcbt.edu', Mail, { autoComplete: 'email' })}
        {iconField('phone', 'Phone', 'tel', 'Optional', Phone, { autoComplete: 'tel' })}
        {iconField('password', 'Password', 'password', 'At least 8 characters', Lock, { autoComplete: 'new-password' })}
        {iconField('confirm_password', 'Confirm password', 'password', 'Repeat your password', Lock, { autoComplete: 'new-password' })}

        <button type="submit" className="btn-primary min-h-11 w-full" disabled={loading}>
          {loading ? <Spinner size={18} /> : <ArrowRight size={18} aria-hidden="true" />}
          {loading ? 'Creating account…' : 'Create account'}
        </button>
      </form>
    </AuthLayout>
  );
}
