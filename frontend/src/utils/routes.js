const EXACT_ROUTE_MAP = {
  'default.aspx': '/dashboard',
  'defaultnew.aspx': '/dashboard-new',
  'login.aspx': '/login',
  'supperlogin.aspx': '/super-login',
  'logout.aspx': '/logout',
  'changepassword.aspx': '/change-password',
  'useradministration.aspx': '/user-administration',
  'newmanage_operator.aspx': '/assign-permission',
  'newmanage_operator111.aspx': '/assign-permission',
  'reportlink.aspx': '/reports',
  'reportlink_new.aspx': '/reports',
  'callingentry.aspx': '/calling-entry',
  'accounting/dashboard.aspx': '/accounting/dashboard',
  'website/default.aspx': '/website',
};

/**
 * Converts legacy database url_master paths (e.g. "UserAdministration.aspx",
 * "RecoveryIndiv.aspx?Id=1") into clean React URLs ("/user-administration",
 * "/recovery-indiv?Id=1") with zero .aspx extension in browser links.
 */
export function toReactRoute(rawUrl) {
  if (!rawUrl || rawUrl === '#') return '#';
  const cleaned = String(rawUrl).replace(/^~\//, '').replace(/^\/+/, '');
  const [rawPath, query] = cleaned.split('?');
  const lower = rawPath.toLowerCase();

  let targetPath = EXACT_ROUTE_MAP[lower];
  if (!targetPath) {
    const withoutExt = rawPath.replace(/\.aspx$/i, '');
    const slug = withoutExt
      .split('/')
      .map((seg) =>
        seg
          .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
          .replace(/_/g, '-')
          .replace(/-+/g, '-')
          .toLowerCase()
      )
      .join('/');
    targetPath = slug.startsWith('/') ? slug : `/${slug}`;
  }

  return query ? `${targetPath}?${query}` : targetPath;
}

export function toDocUrl(rawPath) {
  if (!rawPath) return '';
  const cleaned = String(rawPath).replace(/^~?\//, '').trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) return cleaned;
  if (cleaned.startsWith('DocumentUpload/') || cleaned.startsWith('EmployeePhoto/')) return `/${cleaned}`;
  return `/DocumentUpload/${cleaned}`;
}
