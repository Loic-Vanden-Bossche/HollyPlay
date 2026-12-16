import { privateFetch } from '../../access';
import { Avatar } from '../account/Avatar';
import type { Account } from '../../types';
import { Icon } from '../../Icon';
import { useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    google?: { accounts: { id: GoogleLogin } };
  }
}
interface GoogleLogin {
  initialize(options: {
    client_id: string;
    nonce: string;
    auto_select: false;
    callback: (response: { credential: string }) => void;
  }): void;
  renderButton(
    button: HTMLElement,
    options: { theme: string; shape: string; size: string; locale: string },
  ): void;
}
interface Props {
  account: Account | null;
  language: string;
  t: (key: string, values?: Record<string, string>) => string;
  command: (path: string, data?: Record<string, string>) => Promise<unknown>;
}

export function LocalSignIn() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function login(form: HTMLFormElement) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const config = await fetch('/api/auth/config', {
        cache: 'no-store',
        signal: AbortSignal.timeout(9000),
      });
      if (!config.ok) throw new Error();
      const reply = await fetch('/api/auth/local', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: new FormData(form).get('password') }),
        signal: AbortSignal.timeout(10000),
      });
      if (reply.ok) return location.reload();
      if (reply.status === 429) setError('Too many attempts. Try again in a minute.');
      else if (reply.status === 401) setError('Sign-in failed. Check your password and allow cookies.');
      else throw new Error();
    } catch {
      setError('Cannot sign in. Check the server address and try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      id="login"
      onSubmit={(event) => {
        event.preventDefault();
        void login(event.currentTarget);
      }}
    >
      <div className="hp-access-mark">
        <Icon name="pad" />
      </div>
      <h1>HollyPlay</h1>
      <input type="hidden" name="username" value="Owner" autoComplete="username" />
      <label htmlFor="owner-password">Owner password</label>
      <input
        id="owner-password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        aria-describedby="login-error"
      />
      <button type="submit" disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      <p role="status" id="login-error">
        {error}
      </p>
    </form>
  );
}

export function SignIn({ account, language, t, command }: Props) {
  const button = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const failure = () => setFailed(true);
  const reload = () => location.reload();
  useEffect(() => {
    if (account) {
      const poll = window.setInterval(() => {
        void privateFetch('/api/user', {}, 9000)
          .then(async (response) => {
            if (response.ok && ((await response.json()) as { status: string }).status === 'active')
              reload();
          })
          .catch(() => {});
      }, 10000);
      return () => clearInterval(poll);
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client?hl=' + language;
    script.onerror = failure;
    script.onload = () => {
      void fetch('/api/auth/config', { cache: 'no-store', signal: AbortSignal.timeout(9000) })
        .then(async (response) => {
          if (!response.ok) throw new Error('Login unavailable');
          const { client, nonce } = (await response.json()) as { client: string; nonce: string };
          if (!button.current) return;
          const { google } = window;
          if (!google) throw new Error('Missing Google login provider');
          google.accounts.id.initialize({
            client_id: client,
            nonce,
            auto_select: false,
            callback: ({ credential }) => {
              void command('auth/google', { credential }).then(reload, failure);
            },
          });
          google.accounts.id.renderButton(button.current, {
            theme: 'filled_black',
            shape: 'pill',
            size: 'large',
            locale: language,
          });
        })
        .catch(failure);
    };
    document.head.append(script);
    return () => script.remove();
  }, [account, language, command]);
  return (
    <>
      {account ? (
        <div className="hp-waiting">
          <Avatar person={account} />
          <strong>{account.name}</strong>
          <Icon name="clock" />
        </div>
      ) : (
        <div className="hp-access-mark">
          <Icon name="pad" />
        </div>
      )}
      <h1>{account ? t('Awaiting approval') : t('Welcome')}</h1>
      <p id="access-intro">
        {account
          ? t('{email} · Request sent. Your library will open once the owner approves your account.', {
              email: account.email || account.name,
            })
          : t(
              'Sign in with Google. The administrator reviews each access request and can watch or take control of a game.',
            )}
      </p>
      <div id="google-login" ref={button}>
        {account && (
          <button
            type="button"
            onClick={() => {
              void command('logout').then(reload, failure);
            }}
          >
            <Icon name="switch" />
            {t('Switch accounts')}
          </button>
        )}
      </div>
      <p role="status" id="login-error">
        {failed && (
          <>
            <Icon name="alert" />
            {t('Sign-in failed or access is blocked. Refresh the page to try again.')}
          </>
        )}
      </p>
    </>
  );
}
