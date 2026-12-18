import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import compassEmblem from '../../assets/compass-emblem.svg';
import './AuthModal.css';

export type AuthMode = 'login' | 'signup' | 'forgot';

export interface AuthUserProfile {
  name: string;
  email: string;
}

interface StoredUserRecord {
  name: string;
  email: string;
  passwordHash: string;
}

const USERS_STORAGE_KEY = 'au_compass_users_v1';

async function hashPassword(password: string, email: string): Promise<string> {
  const input = `${email.toLowerCase()}::${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(input),
    );
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return `fb-${hash}`;
}

function loadUsers(): StoredUserRecord[] {
  try {
    const raw = window.localStorage.getItem(USERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredUserRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveUsers(users: StoredUserRecord[]): void {
  try {
    window.localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users));
  } catch {
    // Ignore storage quota errors
  }
}

export interface AuthModalProps {
  open: boolean;
  initialMode: AuthMode;
  onClose: () => void;
  onAuthenticated: (user: AuthUserProfile) => void;
}

export function AuthModal({
  open,
  initialMode,
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState<boolean>(false);
  const [forgotStep, setForgotStep] = useState<'email' | 'reset'>('email');
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError(null);
    setSuccessNotice(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setForgotStep('email');
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setSuccessNotice(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setForgotStep('email');
  };

  const isValidEmail = (val: string) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSuccessNotice(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      const users = loadUsers();

      if (mode === 'signup') {
        const trimmedName = name.trim();
        if (trimmedName.length < 2) {
          setError('Please enter your full name (at least 2 characters).');
          return;
        }
        if (password.length < 8) {
          setError('Password must be at least 8 characters long.');
          return;
        }
        if (password !== confirmPassword) {
          setError('Password and Confirm Password do not match.');
          return;
        }
        if (users.some((u) => u.email === normalizedEmail)) {
          setError('An account with this email already exists. Please log in.');
          return;
        }

        const passwordHash = await hashPassword(password, normalizedEmail);
        const newUser: StoredUserRecord = {
          name: trimmedName,
          email: normalizedEmail,
          passwordHash,
        };
        saveUsers([...users, newUser]);
        onAuthenticated({ name: newUser.name, email: newUser.email });
        onClose();
        return;
      }

      if (mode === 'login') {
        if (!password) {
          setError('Please enter your password.');
          return;
        }
        const matched = users.find((u) => u.email === normalizedEmail);
        const passwordHash = await hashPassword(password, normalizedEmail);
        if (!matched || matched.passwordHash !== passwordHash) {
          setError('Invalid email or password. Please check and try again.');
          return;
        }
        onAuthenticated({ name: matched.name, email: matched.email });
        onClose();
        return;
      }

      // Forgot password flow
      if (forgotStep === 'email') {
        const matched = users.find((u) => u.email === normalizedEmail);
        if (!matched) {
          setError('No account found with this email address. Please sign up first.');
          return;
        }
        setForgotStep('reset');
        setSuccessNotice(
          `Account verified for ${normalizedEmail}. Set your new password below.`,
        );
        return;
      }

      if (password.length < 8) {
        setError('New password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('New password and Confirm Password do not match.');
        return;
      }

      const nextHash = await hashPassword(password, normalizedEmail);
      const updated = users.map((u) =>
        u.email === normalizedEmail ? { ...u, passwordHash: nextHash } : u,
      );
      saveUsers(updated);
      switchMode('login');
      setEmail(normalizedEmail);
      setSuccessNotice('Password updated successfully. You can now log in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="auth-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
    >
      <div className="auth-modal" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="auth-modal__close"
          aria-label="Close authentication modal"
          onClick={onClose}
        >
          <X size={18} />
        </button>

        <div className="auth-modal__header">
          <div className="auth-modal__brand">
            <img src={compassEmblem} alt="" width={28} height={28} />
            <span className="auth-modal__brand-name">AU Compass</span>
          </div>
          <h2 id="auth-modal-title" className="auth-modal__title">
            {mode === 'login'
              ? 'Welcome back'
              : mode === 'signup'
                ? 'Create your account'
                : 'Reset your password'}
          </h2>
          <p className="auth-modal__subtitle">
            {mode === 'login'
              ? 'Demo preference profile stored locally in your browser (not connected to AU NetBanking).'
              : mode === 'signup'
                ? 'Save your local conversation history, pinned chats, and language preference in this browser.'
                : 'Reset your local AU Compass browser demo profile password.'}
          </p>
        </div>

        {mode !== 'forgot' ? (
          <div className="auth-modal__tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`auth-modal__tab${
                mode === 'login' ? ' auth-modal__tab--active' : ''
              }`}
              onClick={() => switchMode('login')}
            >
              Log in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              className={`auth-modal__tab${
                mode === 'signup' ? ' auth-modal__tab--active' : ''
              }`}
              onClick={() => switchMode('signup')}
            >
              Sign up
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="auth-modal__back"
            onClick={() => switchMode('login')}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Back to Log in</span>
          </button>
        )}

        {error ? (
          <div className="auth-modal__alert auth-modal__alert--error" role="alert">
            <AlertCircle size={15} aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : null}

        {successNotice ? (
          <div className="auth-modal__alert auth-modal__alert--success" role="status">
            <CheckCircle2 size={15} aria-hidden="true" />
            <span>{successNotice}</span>
          </div>
        ) : null}

        <form className="auth-modal__form" onSubmit={handleSubmit} noValidate>
          {mode === 'signup' ? (
            <div className="auth-modal__field">
              <label htmlFor="auth-name" className="auth-modal__label">
                Full Name
              </label>
              <div className="auth-modal__input-wrap">
                <User size={16} className="auth-modal__input-icon" aria-hidden="true" />
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  placeholder="Enter your full name"
                  className="auth-modal__input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
            </div>
          ) : null}

          <div className="auth-modal__field">
            <label htmlFor="auth-email" className="auth-modal__label">
              Email Address
            </label>
            <div className="auth-modal__input-wrap">
              <Mail size={16} className="auth-modal__input-icon" aria-hidden="true" />
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                className="auth-modal__input"
                value={email}
                readOnly={mode === 'forgot' && forgotStep === 'reset'}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          {mode !== 'forgot' || forgotStep === 'reset' ? (
            <div className="auth-modal__field">
              <div className="auth-modal__label-row">
                <label htmlFor="auth-password" className="auth-modal__label">
                  {mode === 'forgot' ? 'New Password' : 'Password'}
                </label>
                {mode === 'login' ? (
                  <button
                    type="button"
                    className="auth-modal__link-btn"
                    onClick={() => switchMode('forgot')}
                  >
                    Forgot password?
                  </button>
                ) : null}
              </div>
              <div className="auth-modal__input-wrap">
                <Lock size={16} className="auth-modal__input-icon" aria-hidden="true" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  placeholder={
                    mode === 'login' ? 'Enter your password' : 'Minimum 8 characters'
                  }
                  className="auth-modal__input auth-modal__input--with-toggle"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="auth-modal__eye-btn"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
          ) : null}

          {mode === 'signup' || (mode === 'forgot' && forgotStep === 'reset') ? (
            <div className="auth-modal__field">
              <label htmlFor="auth-confirm-password" className="auth-modal__label">
                Confirm Password
              </label>
              <div className="auth-modal__input-wrap">
                <Lock size={16} className="auth-modal__input-icon" aria-hidden="true" />
                <input
                  id="auth-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Re-enter your password"
                  className="auth-modal__input auth-modal__input--with-toggle"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="auth-modal__eye-btn"
                  aria-label={
                    showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                  }
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                >
                  {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
          ) : null}

          <div className="auth-modal__safety-note">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>
              AU Compass profile only — never reuse your NetBanking password or enter
              PINs, OTPs, or CVVs.
            </span>
          </div>

          <button
            type="submit"
            className="auth-modal__submit"
            disabled={submitting}
          >
            {mode === 'login'
              ? 'Log in'
              : mode === 'signup'
                ? 'Create Account'
                : forgotStep === 'email'
                  ? 'Continue'
                  : 'Update Password'}
          </button>
        </form>

        <div className="auth-modal__footer">
          {mode === 'login' ? (
            <span>
              New to AU Compass?{' '}
              <button
                type="button"
                className="auth-modal__link-btn"
                onClick={() => switchMode('signup')}
              >
                Sign up
              </button>
            </span>
          ) : mode === 'signup' ? (
            <span>
              Already have an account?{' '}
              <button
                type="button"
                className="auth-modal__link-btn"
                onClick={() => switchMode('login')}
              >
                Log in
              </button>
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
