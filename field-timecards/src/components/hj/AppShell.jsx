import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Icon from './Icon.jsx';
import Breadcrumb, { CrumbTailContext } from './Breadcrumb.jsx';
import { AllenLogo } from '../ui.jsx';
import { buildNav, buildSafetyNav, locate, locateSafety, mobileLinks, safetyMobileLinks, matchScore } from '../../lib/nav.js';
import { initials } from '../../lib/people.js';
import { APP_NAME, HEADER_WORD } from '../../lib/brand.js';
import { useHideTestData } from '../../lib/testData.js';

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

// HeavyJob's module tabs. Safety has its own tab; everything else is Manager.
export const MODULES = [
  { key: 'manager', label: 'Manager', to: '/' },
  { key: 'safety', label: 'Safety', to: '/safety/dashboard' },
];
export const moduleOf = (pathname) => (pathname === '/safety' || pathname.startsWith('/safety/') ? 'safety' : 'manager');

export const KEY_TIPS = [
  ['Tab', 'Next cell in the hours grid'],
  ['Enter', 'Same cell, next row'],
  ['↑ ↓', 'Move up or down a row'],
  ['Esc', 'Close a menu or panel'],
];

// Manager | Safety switch. Top bar tabs on desktop; a row of its own under the top bar on phones.
export function ModuleTabs({ className, label = 'Modules' }) {
  const loc = useLocation();
  const mod = moduleOf(loc.pathname);
  return (
    <nav className={className} aria-label={label}>
      {MODULES.map((m) => (
        <Link key={m.key} to={m.to} className={mod === m.key ? 'on' : ''} aria-current={mod === m.key ? 'page' : undefined}>{m.label}</Link>
      ))}
    </nav>
  );
}

// Set when a Field App tile opens a desktop page; the header then offers the way back.
const FROM_FIELD_KEY = 'taccon.field.from';
const cameFromField = () => { try { return sessionStorage.getItem(FROM_FIELD_KEY) === '1'; } catch { return false; } };
const leaveFieldFlag = () => { try { sessionStorage.removeItem(FROM_FIELD_KEY); } catch { /* private mode */ } };

export function TopBar({ profile, onSignOut }) {
  const help = usePopover();
  const user = usePopover();
  const tools = usePopover();
  const loc = useLocation();
  const [hideTest, setHideTest] = useHideTestData();
  useEffect(() => { help.setOpen(false); user.setOpen(false); tools.setOpen(false); }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <header className="hj-topbar">
      <Link to="/" className="hj-brand" aria-label={`${APP_NAME} home`}>
        <AllenLogo className="allen-logo hj-logo" />
        <span className="hj-brand-text"><b className="hj-brand-name">{HEADER_WORD}</b></span>
      </Link>
      <ModuleTabs className="hj-modules" />
      <div className="hj-topbar-right">
        {cameFromField() ? (
          <Link to="/field" className="hj-field-chip" aria-label="Back to Field App" onClick={leaveFieldFlag}><Icon name="mobile" size={16} /> Back to Field App</Link>
        ) : (
          <Link to="/field" className="hj-help hj-field-link" aria-label="Field App" title="Field App (iPad view)"><Icon name="mobile" size={18} /></Link>
        )}
        <div className="hj-pop" ref={tools.ref}>
          <button type="button" className="hj-help" aria-label="Tools" aria-haspopup="menu" aria-expanded={tools.open} onClick={() => tools.setOpen(!tools.open)}>
            <Icon name="wrench" size={18} />
          </button>
          {tools.open && (
            <div className="hj-menu hj-tools-menu" role="menu">
              <div className="hj-menu-title">Tools</div>
              <Link to="/files" className="hj-menu-item" role="menuitem"><Icon name="photo" size={14} /> Photos & Docs</Link>
              <Link to="/reports" className="hj-menu-item" role="menuitem"><Icon name="reports" size={14} /> All reports</Link>
              <div className="hj-menu-sub">Keyboard</div>
              <dl className="hj-keys">
                {KEY_TIPS.map(([k, v]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}
              </dl>
            </div>
          )}
        </div>
        <div className="hj-pop" ref={help.ref}>
          <button type="button" className="hj-help" aria-label="Help" aria-expanded={help.open} onClick={() => help.setOpen(!help.open)}>
            <Icon name="help" size={18} />
          </button>
          {help.open && (
            <div className="hj-menu hj-help-menu" role="menu">
              <div className="hj-menu-title">Help</div>
              <p>Foremen start a card from <b>Time Cards → Start from Scratch</b>, add crew and hours, then submit.</p>
              <p>The office reviews cards under <b>Time Cards</b>. Questions about access go to the office.</p>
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
              <label className="hj-menu-item hj-menu-check">
                <input type="checkbox" checked={hideTest} onChange={(e) => setHideTest(e.target.checked)} /> Hide test data
              </label>
              <Link to="/field" className="hj-menu-item" role="menuitem" onClick={leaveFieldFlag}><Icon name="mobile" size={14} /> Field App (iPad view)</Link>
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
          <li key={n.key} className={`${isActive ? 'active' : ''} ${containsActive ? 'has-active' : ''}${/^rg?-/.test(n.key) && depth > 0 ? ' hj-report-node' : ''}`}>
            {hasKids ? (
              <button
                type="button" className="hj-nav-item" aria-expanded={isOpen} title={collapsed ? n.label : undefined}
                onClick={() => toggle(n.key)}
              >
                {depth === 0 && <Icon name={n.icon} size={16} className="hj-nav-icon" />}
                {/* HeavyJob marks the open Setup group with » (01b–01e). */}
                {containsActive && n.key.startsWith('sg-') && <span className="hj-nav-mark" aria-hidden="true">» </span>}
                <span className="hj-nav-label">{n.label}</span>
                <Icon name={isOpen ? 'down' : 'right'} size={10} className="hj-chevron" />
              </button>
            ) : (
              <Link
                to={n.to} className={`hj-nav-item ${isActive ? 'is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined} title={collapsed ? n.label : undefined}
              >
                {depth === 0 && <Icon name={n.icon} size={16} className="hj-nav-icon" />}
                {n.leafIcon && <Icon name={n.leafIcon} size={11} className="hj-nav-leaf-icon" />}
                {/* HeavyJob marks the open report with » (A4). */}
                {isActive && depth > 0 && n.key.startsWith('r-') && <span className="hj-nav-mark" aria-hidden="true">» </span>}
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
      <div className="hj-collapse-row">
        <button
          type="button" className="hj-collapse" onClick={() => onToggleCollapsed(!collapsed)}
          aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} title={collapsed ? 'Expand menu' : 'Collapse menu'}
        >
          <Icon name={collapsed ? 'right' : 'left'} size={12} />
        </button>
      </div>
    </nav>
  );
}

// Phone: one-tap tab strip under the top bar, as before.
export function MobileNav({ tree, where, links: given }) {
  const loc = useLocation();
  const links = given || mobileLinks(tree);
  const ref = useRef();
  useEffect(() => {
    const el = ref.current?.querySelector('a.active');
    if (el && ref.current.scrollWidth > ref.current.clientWidth) el.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [loc.pathname, loc.search]);
  return (
    <nav className="hj-mobilenav" aria-label="Main" ref={ref}>
      {links.map((l) => {
        const on = where.activeKey === l.key || where.openKeys[0] === l.key || (!where.activeKey && matchScore(l, loc.pathname, loc.search) > 0)
          || (l.also?.includes(loc.pathname) ?? false);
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

// The Safety module shows only its own menu (HCSS Safety order).
// isSafety: the user has the safety capability (Setup › Inspection Forms).
export default function AppShell({ profile, isOffice, isAdmin, isSafety = false, onSignOut, children }) {
  const loc = useLocation();
  const safety = moduleOf(loc.pathname) === 'safety';
  const [tail, setTail] = useState(null);
  const tree = useMemo(
    () => (safety ? buildSafetyNav({ isOffice, isAdmin, isSafety }) : buildNav({ isOffice, isAdmin })),
    [safety, isOffice, isAdmin, isSafety],
  );
  // The Time Cards workspace remembers which list (All Cards / My Cards) a card was opened from.
  const where = useMemo(() => (safety
    ? locateSafety(tree, loc.pathname, loc.search, tail)
    : locate(tree, loc.pathname, loc.search, { cardScope: lastCardScope(isOffice), tail })), [tree, loc.pathname, loc.search, isOffice, safety, tail]);
  const crumbs = where.links ? where.trail.map((label, i) => (where.links[i] ? { label, to: where.links[i] } : label)) : where.trail;
  const links = useMemo(() => (safety ? safetyMobileLinks(tree) : undefined), [safety, tree]);
  // The phone-first quick observation page has no side menu.
  const bare = loc.pathname === '/safety/observe';
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
  });
  const setColl = (v) => { setCollapsed(v); try { localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0'); } catch { /* private mode */ } };
  // The Field App (/field) draws its own frame: no top bar, side menu or breadcrumb.
  const field = loc.pathname === '/field' || loc.pathname.startsWith('/field/');
  if (field) {
    return (
      <CrumbTailContext.Provider value={setTail}>
        <div className="hj-app hj-field">{children}</div>
      </CrumbTailContext.Provider>
    );
  }

  return (
    <CrumbTailContext.Provider value={setTail}>
      <div className={`hj-app ${collapsed ? 'nav-collapsed' : ''}${bare ? ' hj-bare' : ''}${safety ? ' hj-safety' : ''}`}>
        <div className="hj-chrome">
          <TopBar profile={profile} onSignOut={onSignOut} />
          {!bare && <ModuleTabs className="hj-modules-phone" label="Switch module" />}
          {!bare && <MobileNav tree={tree} where={where} links={links} />}
        </div>
        {!bare && <Sidebar key={safety ? 'safety' : 'manager'} tree={tree} where={where} collapsed={collapsed} onToggleCollapsed={setColl} />}
        <div className="hj-body">
          <Breadcrumb trail={crumbs} icon={where.icon} />
          <main className="hj-main">{children}</main>
        </div>
      </div>
    </CrumbTailContext.Provider>
  );
}
