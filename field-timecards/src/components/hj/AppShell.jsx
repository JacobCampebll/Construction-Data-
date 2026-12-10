import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Icon from './Icon.jsx';
import Breadcrumb from './Breadcrumb.jsx';
import { AllenLogo } from '../ui.jsx';
import { buildNav, locate, mobileLinks, matchScore } from '../../lib/nav.js';
import { initials } from '../../lib/people.js';
import { APP_NAME, APP_FULL_NAME } from '../../lib/brand.js';

const ROLE_TEXT = { foreman: 'Foreman', office: 'Office', admin: 'Admin' };

export { initials };

function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return { open, setOpen, ref };
}

export function TopBar({ profile, onSignOut }) {
  const help = usePopover();
  const user = usePopover();
  const loc = useLocation();
  useEffect(() => { help.setOpen(false); user.setOpen(false); }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <header className="hj-topbar">
      <Link to="/" className="hj-brand" aria-label={`${APP_NAME} home`}>
        <AllenLogo className="allen-logo hj-logo" />
        <span className="hj-brand-text"><b className="hj-brand-name">{APP_NAME}</b> <span className="hj-brand-full">{APP_FULL_NAME}</span></span>
      </Link>
      <div className="hj-topbar-right">
        <div className="hj-pop" ref={help.ref}>
          <button type="button" className="hj-help" aria-label="Help" aria-expanded={help.open} onClick={() => help.setOpen(!help.open)}>
            <Icon name="help" size={18} />
          </button>
          {help.open && (
            <div className="hj-menu hj-help-menu" role="menu">
              <div className="hj-menu-title">Help</div>
              <p>Foremen start a card from <b>Time Cards → New Card</b>, add crew and hours, then submit.</p>
              <p>The office reviews cards under <b>Time Cards → All Cards</b>. Questions about access go to the office.</p>
            </div>
          )}
        </div>
        <div className="hj-pop" ref={user.ref}>
          <button
            type="button" className="hj-avatar" aria-label={`Account menu for ${profile.display_name}`}
            aria-haspopup="menu" aria-expanded={user.open} onClick={() => user.setOpen(!user.open)}
          >
            {initials(profile.display_name || profile.email)}
          </button>
          {user.open && (
            <div className="hj-menu hj-user-menu" role="menu">
              <div className="hj-user-head">
                <span className="hj-avatar big" aria-hidden="true">{initials(profile.display_name || profile.email)}</span>
                <div>
                  <b>{profile.display_name}</b>
                  <small>{ROLE_TEXT[profile.role] || profile.role}</small>
                  {profile.email && <small className="hj-user-email">{profile.email}</small>}
                </div>
              </div>
              <button type="button" className="hj-menu-item" role="menuitem" onClick={onSignOut}>
                <Icon name="signout" size={14} /> Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

function NavTree({ nodes, depth, activeKey, open, toggle, collapsed }) {
  return (
    <ul className={`hj-nav-list depth-${depth}`}>
      {nodes.map((n) => {
        const hasKids = Boolean(n.children);
        const isOpen = open.has(n.key);
        const containsActive = hasKids && containsKey(n, activeKey);
        const isActive = n.key === activeKey;
        return (
          <li key={n.key} className={`${isActive ? 'active' : ''} ${containsActive ? 'has-active' : ''}`}>
            {hasKids ? (
              <button
                type="button" className="hj-nav-item" aria-expanded={isOpen} title={collapsed ? n.label : undefined}
                onClick={() => toggle(n.key)}
              >
                {depth === 0 && <Icon name={n.icon} size={15} className="hj-nav-icon" />}
                <span className="hj-nav-label">{n.label}</span>
                <Icon name={isOpen ? 'down' : 'right'} size={11} className="hj-chevron" />
              </button>
            ) : (
              <Link
                to={n.to} className={`hj-nav-item ${isActive ? 'is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined} title={collapsed ? n.label : undefined}
              >
                {depth === 0 && <Icon name={n.icon} size={15} className="hj-nav-icon" />}
                <span className="hj-nav-label">{n.label}</span>
              </Link>
            )}
            {hasKids && isOpen && !collapsed && (
              <NavTree nodes={n.children} depth={depth + 1} activeKey={activeKey} open={open} toggle={toggle} collapsed={collapsed} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function containsKey(node, key) {
  if (!key) return false;
  return (node.children || []).some((c) => c.key === key || containsKey(c, key));
}

export function Sidebar({ tree, where, collapsed, onToggleCollapsed }) {
  const [open, setOpen] = useState(() => new Set(where.openKeys));
  // Opening a page expands the groups that contain it.
  useEffect(() => {
    setOpen((o) => { const n = new Set(o); where.openKeys.forEach((k) => n.add(k)); return n; });
  }, [where.openKeys.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (k) => {
    if (collapsed) { onToggleCollapsed(false); setOpen((o) => new Set(o).add(k)); return; }
    setOpen((o) => { const n = new Set(o); n.has(k) ? n.delete(k) : n.add(k); return n; });
  };
  return (
    <nav className={`hj-sidebar ${collapsed ? 'collapsed' : ''}`} aria-label="Main">
      <div className="hj-sidebar-scroll">
        <NavTree nodes={tree} depth={0} activeKey={where.activeKey} open={open} toggle={toggle} collapsed={collapsed} />
      </div>
      <button
        type="button" className="hj-collapse" onClick={() => onToggleCollapsed(!collapsed)}
        aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} title={collapsed ? 'Expand menu' : 'Collapse menu'}
      >
        {collapsed ? '»' : '«'}
      </button>
    </nav>
  );
}

// Phone: one-tap tab strip under the top bar, as before.
export function MobileNav({ tree, where }) {
  const loc = useLocation();
  const links = mobileLinks(tree);
  const ref = useRef();
  useEffect(() => {
    const el = ref.current?.querySelector('a.active');
    if (el && ref.current.scrollWidth > ref.current.clientWidth) el.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [loc.pathname, loc.search]);
  return (
    <nav className="hj-mobilenav" aria-label="Main" ref={ref}>
      {links.map((l) => {
        const on = where.activeKey === l.key || where.openKeys[0] === l.key || (!where.activeKey && matchScore(l, loc.pathname, loc.search) > 0);
        return <Link key={l.key} to={l.to} className={on ? 'active' : ''} aria-current={on ? 'page' : undefined}>{l.label}</Link>;
      })}
    </nav>
  );
}

const COLLAPSE_KEY = 'hj.sidebar.collapsed';

function lastCardScope(isOffice) {
  if (!isOffice) return 'mine';
  try { return sessionStorage.getItem('hj.cards.scope') || 'all'; } catch { return 'all'; }
}

export default function AppShell({ profile, isOffice, isAdmin, onSignOut, children }) {
  const loc = useLocation();
  const tree = useMemo(() => buildNav({ isOffice, isAdmin }), [isOffice, isAdmin]);
  // The Time Cards workspace remembers which list (All Cards / My Cards) a card was opened from.
  const where = useMemo(() => locate(tree, loc.pathname, loc.search, { cardScope: lastCardScope(isOffice) }), [tree, loc.pathname, loc.search, isOffice]);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
  });
  const setColl = (v) => { setCollapsed(v); try { localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0'); } catch { /* private mode */ } };

  return (
    <div className={`hj-app ${collapsed ? 'nav-collapsed' : ''}`}>
      <div className="hj-chrome">
        <TopBar profile={profile} onSignOut={onSignOut} />
        <MobileNav tree={tree} where={where} />
      </div>
      <Sidebar tree={tree} where={where} collapsed={collapsed} onToggleCollapsed={setColl} />
      <div className="hj-body">
        <Breadcrumb trail={where.trail} icon={where.icon} />
        <main className="hj-main">{children}</main>
      </div>
    </div>
  );
}
