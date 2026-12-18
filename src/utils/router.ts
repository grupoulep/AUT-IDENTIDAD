export type AppRoute =
  | { type: 'admin' }
  | { type: 'verify'; token: string };

function getNormalizedBasePath(): string {
  const raw = import.meta.env.BASE_URL || '/';
  if (raw === '/' || raw === './') return '/';
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export function parseCurrentRoute(): AppRoute {
  if (typeof window === 'undefined') return { type: 'admin' };

  const basePath = getNormalizedBasePath();
  let pathname = window.location.pathname || '/';
  if (basePath !== '/' && pathname.startsWith(basePath)) {
    pathname = `/${pathname.slice(basePath.length)}`;
  }

  const pathMatch = pathname.match(/(?:^|\/)verificar\/([^/?#]+)/);
  if (pathMatch && pathMatch[1]) {
    const token = decodeURIComponent(pathMatch[1]).trim();
    if (token) return { type: 'verify', token };
  }

  const hash = window.location.hash || '';
  const hashMatch = hash.match(/#\/?verificar\/([^/?#]+)/);
  if (hashMatch && hashMatch[1]) {
    const token = decodeURIComponent(hashMatch[1]).trim();
    if (token) return { type: 'verify', token };
  }

  return { type: 'admin' };
}

export function navigateToPath(path: string): void {
  if (typeof window === 'undefined') return;
  const basePath = getNormalizedBasePath();
  const cleanRelative = path.startsWith('/') ? path.slice(1) : path;
  const target = basePath === '/' ? `/${cleanRelative}` : `${basePath}${cleanRelative}`;
  window.history.pushState({}, '', target);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
