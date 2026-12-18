export type AppRoute =
  | { type: 'admin' }
  | { type: 'verify'; token: string };

export function parseCurrentRoute(): AppRoute {
  if (typeof window === 'undefined') return { type: 'admin' };

  const pathname = window.location.pathname || '/';
  const pathMatch = pathname.match(/^\/verificar\/([^/?#]+)/);
  if (pathMatch && pathMatch[1]) {
    return { type: 'verify', token: decodeURIComponent(pathMatch[1]) };
  }

  const hash = window.location.hash || '';
  const hashMatch = hash.match(/^#\/verificar\/([^/?#]+)/);
  if (hashMatch && hashMatch[1]) {
    return { type: 'verify', token: decodeURIComponent(hashMatch[1]) };
  }

  return { type: 'admin' };
}

export function navigateToPath(path: string): void {
  if (typeof window === 'undefined') return;
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
