import { useState } from 'react';
import { db, AUTH_MODE, friendly } from '../lib/supabase.js';
import { AllenLogo } from '../components/ui.jsx';
import { APP_TITLE, HEADER_WORD } from '../lib/brand.js';
import { rememberReturn } from '../lib/returnTo.js';

export default function SignIn() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const showEntra = AUTH_MODE === 'entra' || AUTH_MODE === 'both';
  const showLink = AUTH_MODE === 'magiclink' || AUTH_MODE === 'both';

  async function sendLink(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    rememberReturn(window.location);
    const { error } = await db.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (error) setErr(friendly(error)); else setSent(true);
  }

  async function entra() {
    setErr('');
    rememberReturn(window.location);
    const { error } = await db.auth.signInWithOAuth({
      provider: 'azure',
      options: { scopes: 'openid email profile', redirectTo: window.location.origin },
    });
    if (error) setErr(friendly(error));
  }

  return (
    <div className="signin">
      <div className="signin-card">
        <h1 className="signin-title">
          <AllenLogo className="allen-logo signin-logo" tagline={HEADER_WORD} />
          <span className="sr-only">{APP_TITLE}</span>
        </h1>
        {showEntra && (
          <button className="btn primary block" onClick={entra}>Sign in with your Allen Microsoft account</button>
        )}
        {showEntra && showLink && <div className="or">or</div>}
        {showLink && (sent ? (
          <p className="ok">Check {email} for a sign-in link. Open it on this device.</p>
        ) : (
          <form onSubmit={sendLink} className="stack">
            <label>Work email
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button className="btn primary block" disabled={busy}>{busy ? 'Sending…' : 'Email me a sign-in link'}</button>
          </form>
        ))}
        {err && <p className="error">{err}</p>}
      </div>
    </div>
  );
}
