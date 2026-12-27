import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Eye, EyeOff, Loader2, Lock, Mail, User, X } from 'lucide-react';
import { apiRequest } from '../api.js';

export default function AuthModal({ open, onClose, onAuthSuccess }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const nameRef = useRef(null);
  const emailRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const modeRef = useRef(mode);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    if (!open) return undefined;
    setError('');
    setShowPassword(false);
    const focusTimer = window.setTimeout(() => {
      if (modeRef.current === 'signup') nameRef.current?.focus();
      else emailRef.current?.focus();
    }, 40);
    const onKey = (e) => {
      if (e.key === 'Escape') onCloseRef.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!open) return null;

  const isSignup = mode === 'signup';

  function switchMode(next) {
    if (next === mode) return;
    setMode(next);
    setError('');
    setShowPassword(false);
    window.requestAnimationFrame(() => {
      if (next === 'signup') nameRef.current?.focus();
      else emailRef.current?.focus();
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const endpoint = isSignup ? '/api/auth/signup' : '/api/auth/login';
      const body = isSignup
        ? { name: name.trim(), email: email.trim(), password }
        : { email: email.trim(), password };
      const res = await apiRequest(endpoint, { method: 'POST', body });
      onAuthSuccess?.(res.token, res.user);
      setPassword('');
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not complete sign in. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="modal-backdrop auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
    >
      <div className="modal-card auth-card" onClick={(e) => e.stopPropagation()}>
        <div className="auth-card-accent" aria-hidden="true" />

        <button
          type="button"
          className="crex-icon-btn auth-close-btn"
          onClick={onClose}
          aria-label="Close sign in dialog"
        >
          <X size={17} aria-hidden="true" />
        </button>

        <div className="auth-header">
          <div className="auth-logo-wrap" aria-hidden="true">
            <img src="/icon.svg" alt="" width="48" height="48" className="auth-logo-img" />
          </div>
          <div className="auth-header-copy">
            <h2 id="auth-modal-title" className="auth-title">
              {isSignup ? 'Create account' : 'Welcome back'}
            </h2>
            <p className="auth-subtitle">
              {isSignup
                ? 'Join live match chat and react with fans.'
                : 'Sign in to chat in live matches and the Hub.'}
            </p>
          </div>
        </div>

        <div className="auth-mode-tabs" role="tablist" aria-label="Account access mode">
          <button
            type="button"
            role="tab"
            aria-selected={!isSignup}
            className={`auth-mode-tab ${!isSignup ? 'active' : ''}`}
            onClick={() => switchMode('login')}
          >
            Log in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isSignup}
            className={`auth-mode-tab ${isSignup ? 'active' : ''}`}
            onClick={() => switchMode('signup')}
          >
            Sign up
          </button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          {isSignup && (
            <div className="auth-field">
              <label htmlFor="auth-name" className="auth-label">Display name</label>
              <div className="auth-input-wrap">
                <User size={16} className="auth-input-icon" aria-hidden="true" />
                <input
                  ref={nameRef}
                  id="auth-name"
                  className="auth-input"
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  autoComplete="name"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="Rohan Sharma"
                />
              </div>
            </div>
          )}

          <div className="auth-field">
            <label htmlFor="auth-email" className="auth-label">Email</label>
            <div className="auth-input-wrap">
              <Mail size={16} className="auth-input-icon" aria-hidden="true" />
              <input
                ref={emailRef}
                id="auth-email"
                className="auth-input"
                type="email"
                required
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError('');
                }}
                placeholder="you@example.com"
              />
            </div>
          </div>

          <div className="auth-field">
            <label htmlFor="auth-password" className="auth-label">Password</label>
            <div className="auth-input-wrap">
              <Lock size={16} className="auth-input-icon" aria-hidden="true" />
              <input
                id="auth-password"
                className="auth-input has-toggle"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete={isSignup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder={isSignup ? 'At least 6 characters' : 'Enter your password'}
              />
              <button
                type="button"
                className="auth-pwd-toggle"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
              >
                {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="banner error auth-error" role="alert">
              <AlertCircle size={16} style={{ flexShrink: 0 }} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <button className="btn-primary auth-submit" type="submit" disabled={loading}>
            {loading ? (
              <>
                <Loader2 size={16} className="spin-icon" aria-hidden="true" />
                <span>{isSignup ? 'Creating account...' : 'Signing in...'}</span>
              </>
            ) : (
              <span>{isSignup ? 'Create account' : 'Log in'}</span>
            )}
          </button>
        </form>

        <div className="auth-footer">
          <span>
            {isSignup ? 'Already have an account?' : 'New to Krikbuzz?'}
          </span>{' '}
          <button
            type="button"
            className="auth-switch-link"
            onClick={() => switchMode(isSignup ? 'login' : 'signup')}
          >
            {isSignup ? 'Log in' : 'Create one'}
          </button>
        </div>

        <p className="auth-note">
          New accounts start as fan members. Your live scores work without signing in.
        </p>
      </div>
    </div>
  );
}
