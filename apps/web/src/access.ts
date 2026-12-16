const lifetime = new AbortController();
const { t } = window.HollyLocale;

export function failure(status: number, uncertain = false) {
  const message =
    status === 401
      ? t('Sign in to HollyPlay again.')
      : status === 403
        ? t('Access denied.')
        : status === 409
          ? t('The PC is in use. Wait for the session to end.')
          : status === 408
            ? t('Request timed out.')
            : status === 0
              ? t('Connection interrupted.')
              : t('Service unavailable. Try again in a moment.');
  return Object.assign(new Error(message), { status, uncertain });
}

// Only protected requests enter this path. An anonymous bootstrap or a failed
// Google sign-in must never trigger a reload loop.
export async function privateFetch(url: string, options: RequestInit = {}, timeout = 25000) {
  const signals = [lifetime.signal, AbortSignal.timeout(timeout)];
  if (options.signal) signals.push(options.signal);
  const signal = AbortSignal.any(signals);
  const response = await fetch(url, { cache: 'no-store', ...options, signal }).catch(
    (error: unknown) => {
      if (options.signal?.aborted || lifetime.signal.aborted) throw error;
      throw failure(signal.aborted ? 408 : 0, options.method === 'POST');
    },
  );
  if (response.status === 401 && !lifetime.signal.aborted) {
    lifetime.abort();
    // Discard the whole private document, including detached settings dialogs,
    // before waiting for a potentially slow navigation back to the login page.
    document.body.replaceChildren(
      document.createTextNode(window.HollyLocale.t('Sign in to HollyPlay again.')),
    );
    document.title = 'HollyPlay';
    try {
      sessionStorage.removeItem('hp.launch');
    } catch {}
    location.replace('/');
  }
  lifetime.signal.throwIfAborted();
  return response;
}
