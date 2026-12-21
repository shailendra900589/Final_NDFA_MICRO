import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { toReactRoute } from '../utils/routes';

const menuIcons = {
  dashboard: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  master: 'M3 7l9-4 9 4-9 4z M3 12l9 4 9-4 M3 17l9 4 9-4',
  entry: 'M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7 M9 15l1-4 9-9 3 3-9 9z M16 5l3 3',
  disbursement: 'M3 5h18v14H3z M3 9h18 M7 15h3 M16 15h1',
  utilities: 'M21 7a6 6 0 0 1-8 6L6 20a2 2 0 0 1-3-3l7-7a6 6 0 0 1 7-8l-4 4 4 4 4-4z',
  documentprints: 'M6 8V3h12v5 M6 17H3V8h18v9h-3 M6 14h12v7H6z M17 11h1',
  reports: 'M3 3v18h18 M8 16v-5 M13 16V5 M18 16V8',
  accounts: 'M2 9l10-6 10 6H2z M5 12v6 M12 12v6 M19 12v6 M2 21h20',
  approval: 'M9 5H5v16h14V5h-4 M9 3h6v4H9z M8 14l3 3 5-6',
  hrm: 'M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2 M17 5a4 4 0 0 1 0 7 M19 15q3 1 3 6',
};
menuIcons.disbursment = menuIcons.disbursement;

function MenuLabel({ name }) {
  const key = String(name).toLowerCase().replace(/[^a-z]/g, '');
  return (
    <span className="nd-menu-label">
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={menuIcons[key] || menuIcons.master} />
      </svg>
      {name}
    </span>
  );
}

const HIDDEN_NAV_ROUTES = new Set(['/add-center', '/duplicate-recovery-recpt', '/extra-amount', '/extraamount',
  '/bank-account', '/bank-reciept-voucher', '/bank-receipt-voucher', '/bank-payment-voucher',
  '/balance-sheet', '/balance-sheet-new',
  '/bank-recipt-check-list', '/bank-recipt-check-list-new',
  '/bank-payment-check-list', '/bank-payment-check-list-new',
]);

export function isHiddenNavRoute(route) {
  return HIDDEN_NAV_ROUTES.has(route.split('?')[0].replace(/\/+$/, '').toLowerCase());
}

export default function MasterLayout({ children }) {
  const { user, company, menu, logout } = useAuth();
  const [openMenuId, setOpenMenuId] = useState(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [stripHidden, setStripHidden] = useState(false);
  const headerRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    document.title = 'Nirmaldhara Micro Foundation';
    document.body.className = 'sidebar-close';
    return () => {
      document.body.className = '';
    };
  }, []);

  useEffect(() => {
    setOpenMenuId(null);
    setUserMenuOpen(false);
    setMobileMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (headerRef.current && !headerRef.current.contains(e.target)) {
        setOpenMenuId(null);
        setUserMenuOpen(false);
      }
    }
    function handleEscape(e) {
      if (e.key === 'Escape') {
        setOpenMenuId(null);
        setUserMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  useEffect(() => {
    setStripHidden(false);
    const position = () => Math.max(0, Math.min(window.scrollY,
      document.documentElement.scrollHeight - window.innerHeight));
    const workspace = headerRef.current.parentElement;
    let anchor = position();
    function onScroll() {
      const y = position();
      if (y < 80 || anchor < 80) workspace.style.setProperty('--strip-scroll', y + 'px');
      if (y === anchor || (y > 0 && Math.abs(y - anchor) < 8)) return;
      const downward = y > anchor;
      anchor = y;
      if (downward) setUserMenuOpen(false);
      setStripHidden(downward);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [location.pathname, location.search]);

  async function handleLogout(e) {
    e.preventDefault();
    await logout();
    navigate('/login', { replace: true });
  }

  function scrollTop() {
    window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  return (
    <div className={'main-wrapper nd-workspace' + (stripHidden ? ' nd-strip-hidden' : '')}>
      <header ref={headerRef} className="nd-app-header no-print">
        <div className="nd-brand" id="nd-brand" inert={stripHidden ? '' : undefined}>
          <div className="nd-brand-name">
            <img src="/Website/assets/img/logo/favicon.png" alt="" />
            <div>Nirmaldhara<small>Micro Foundation</small></div>
          </div>
          <div className="nd-brand-message">Empowering Lives...<small>Building a Better Tomorrow...</small></div>
          <svg className="nd-brand-wave" viewBox="0 0 350 60" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="nd-wave"><stop stopColor="#1778b3"/><stop offset="1" stopColor="#103f71"/></linearGradient>
              <linearGradient id="nd-glass"><stop stopColor="#b9deef"/><stop offset="1" stopColor="#eff8ff"/></linearGradient>
            </defs>
            <path fill="url(#nd-glass)" d="M0 60L64 0H120L52 60Z"/>
            <path fill="#83c3e7" d="M65 60Q113 5 173 4H350V60Z"/>
            <path fill="url(#nd-wave)" d="M78 60Q132 5 180 5H350V60Z"/>
          </svg>
          <div className="nd-app-account nd-app-menu">
            <button
              type="button"
              aria-controls="nd-account-links"
              aria-expanded={userMenuOpen}
              onClick={() => {
                setUserMenuOpen((open) => !open);
                setMobileMenuOpen(false);
                setOpenMenuId(null);
              }}
            >
              <i className="fa fa-user nd-profile-icon" aria-hidden="true" />
              <span>{(user?.username || 'Account').toUpperCase()}</span>
              <i className="fa fa-angle-down" aria-hidden="true"></i>
            </button>
            <ul id="nd-account-links" className="nd-app-popover" hidden={!userMenuOpen}>
              <li><Link to="/change-password">Change Password</Link></li>
              <li><a href="#logout" onClick={handleLogout}>Log Out</a></li>
            </ul>
          </div>
        </div>
        <nav className="nd-app-nav" aria-label="Main navigation">
          <button
            type="button"
            className="nd-app-toggle"
            aria-controls="nd-app-links"
            aria-expanded={mobileMenuOpen}
            onClick={() => { setUserMenuOpen(false); setMobileMenuOpen((open) => !open); }}
          >
            <i className="fa fa-bars" aria-hidden="true"></i> Menu
          </button>
          <ul id="nd-app-links" className={`nd-app-links ${mobileMenuOpen ? 'is-expanded' : ''}`}>
            {menu.map((item) => {
              const target = toReactRoute(item.url);
              const links = item.children?.filter((sub) => !isHiddenNavRoute(toReactRoute(sub.url))) || [];
              if (String(user?.roleId ?? user?.Role_Id) === '1' && user.username?.toLowerCase() === 'superadmin' && /^master$/i.test(String(item.menu).trim())) {
                links.push({ urlId: 'bank-update', url: '/bank-update', urlName: 'Bank Update' });
              }
              if (isHiddenNavRoute(target) || (item.children?.length && !links.length)) return null;
              if (/^accounts$/i.test(item.menu.trim()) && links.length) {
                return <li key={item.mId}><Link to="/accounts" aria-current={location.pathname === '/accounts' ? 'page' : undefined}><MenuLabel name={item.menu} /></Link></li>;
              }
              const expanded = openMenuId === item.mId;
              if (!links.length) {
                const current = location.pathname.toLowerCase() === target.toLowerCase();
                return <li key={item.mId}><Link to={target} aria-current={current ? 'page' : undefined}><MenuLabel name={item.menu} /></Link></li>;
              }
              return (
                <li key={item.mId} className="nd-app-menu">
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={`nd-nav-menu-${item.mId}`}
                    onClick={() => {
                      setOpenMenuId(expanded ? null : item.mId);
                      setUserMenuOpen(false);
                    }}
                  >
                    <MenuLabel name={item.menu} /> <i className="fa fa-angle-down" aria-hidden="true"></i>
                  </button>
                  <ul id={`nd-nav-menu-${item.mId}`} className="nd-app-popover" hidden={!expanded}>
                    {links.map((sub) => (
                      <li key={sub.urlId}><Link to={toReactRoute(sub.url)}>{sub.urlName}</Link></li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
          {stripHidden && (
            <button type="button" className="nd-strip-show" aria-controls="nd-brand"
              aria-label="Show account and logo" title="Show account and logo"
              onClick={() => setStripHidden(false)}>
              <i className="fa fa-angle-down" aria-hidden="true" />
            </button>
          )}
        </nav>
      </header>

      <style>{`
        .main-content { padding-bottom: 64px !important; }
        .panel-default > .panel-heading .panel-title { color: #2c3e50 !important; font-weight: 700; }
        .panel-info > .panel-heading .panel-title { color: #31708f !important; font-weight: 700; }
        .panel-warning > .panel-heading .panel-title { color: #8a6d3b !important; font-weight: 700; }
        .dark-panel-heading .panel-title, .panel-primary > .panel-heading .panel-title, .nd-preview-header .panel-title { color: #ffffff !important; font-weight: 700; }
      `}</style>
      <div className="main-container inner">
        <div className="main-content"><div className="nd-page-content" key={location.pathname}>{children}</div></div>
      </div>

      <footer className="nd-workspace-footer">
        <div className="nd-footer-inner">
          <span className="nd-footer-copy">
            &copy; {new Date().getFullYear()} {company?.name || 'Nirmaldhara Micro Foundation'}. All rights reserved.
          </span>
          <button type="button" className="nd-footer-top" onClick={scrollTop} aria-label="Back to top">
            <i className="fa fa-chevron-up" aria-hidden="true"></i>
          </button>
        </div>
      </footer>
    </div>
  );
}
