/**
 * DesktopShell — navy sidebar, light workspace.
 *
 * Workflow / Projects / Setup. New scan is the primary action.
 * Search opens the real command palette. The bell has no fake unread dot.
 * Below 1024px the sidebar becomes a drawer.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { supabase } from "../../services/supabaseClient";
import { clearTenantIdCache } from "../../lib/tenants";
import { holdLoginRedirect } from "../../lib/signOutNav";
import RouteErrorBoundary from "../RouteErrorBoundary";
import { authIsDisabled } from "../../lib/authMode";
import {
  LayoutDashboard,
  Scan,
  FileText,
  BookOpen,
  Settings as SettingsIcon,
  GitCompare,
  CheckCircle2,
  FolderKanban,
  Briefcase,
  Bell,
  LogOut,
  Plus,
  Search,
  Menu,
  X,
} from "lucide-react";
import ElectraScanMark from "./ElectraScanMark";
import CommandPalette from "./CommandPalette";
import { C, FONT, RADIUS } from "./tokens";
import {
  getActiveCompanyProfile,
  tenantBrandName,
  tenantInitials,
} from "../../services/companyProfile";
import NavItem from "../ui/anthropic/NavItem";
import useSupabaseQuery from "../../hooks/useSupabaseQuery";
import useOptionalAuthUser, { nameFromAuthUser } from "../../hooks/useOptionalAuthUser";
import { fetchEstimates, fetchScans } from "../../services/supabaseData";
import { buildPaletteItems } from "../../lib/commandPalette";

interface NavEntry {
  path: string;
  label: string;
  icon: React.ReactNode;
  end?: boolean;
}

const NAV: { grp: string; items: NavEntry[] }[] = [
  {
    grp: "Main",
    items: [
      { path: "/dashboard", label: "Dashboard", icon: <LayoutDashboard size={18} />, end: true },
      { path: "/jobs", label: "Projects", icon: <Briefcase size={18} /> },
      { path: "/estimate", label: "Estimate", icon: <FileText size={18} /> },
      { path: "/variation-report", label: "Variations", icon: <GitCompare size={18} /> },
    ],
  },
  {
    grp: "Workflow",
    items: [
      { path: "/approvals", label: "Approvals", icon: <CheckCircle2 size={18} /> },
      { path: "/reports", label: "Reports", icon: <FolderKanban size={18} /> },
    ],
  },
  {
    grp: "Tools",
    items: [
      { path: "/pricing-schedule", label: "Rate Library", icon: <BookOpen size={18} /> },
      { path: "/settings", label: "Settings", icon: <SettingsIcon size={18} /> },
    ],
  },
  {
    grp: "Quick actions",
    items: [
      { path: "/detection/new", label: "Upload drawings", icon: <Scan size={18} /> },
    ],
  },
];

export default function DesktopShell() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const openerRef = useRef<HTMLElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);

  const closeDrawer = useCallback(() => {
    restoreFocus.current = true;
    setDrawerOpen(false);
  }, []);

  const openDrawer = useCallback((trigger: HTMLElement | null) => {
    openerRef.current = trigger;
    setDrawerOpen(true);
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeDrawer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen, closeDrawer]);

  useEffect(() => {
    if (!drawerOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    drawerRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  }, [drawerOpen]);

  useEffect(() => {
    if (drawerOpen || !restoreFocus.current) return;
    restoreFocus.current = false;
    const target = openerRef.current ?? menuButtonRef.current;
    target?.focus();
  }, [drawerOpen]);

  const skipToMain = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const main = document.getElementById("main-content");
    if (!main) return;
    event.preventDefault();
    main.focus();
  };

  return (
    <div className="es-shell" style={{ color: C.text, fontFamily: FONT.body, backgroundColor: C.bg }}>
      <a href="#main-content" className="es-skip-link" onClick={skipToMain}>
        Skip to main content
      </a>
      <aside
        className="es-sidebar-desktop"
        style={{
          width: 256,
          flexShrink: 0,
          backgroundColor: C.sidebar,
        }}
      >
        <SidebarBody onNavigate={closeDrawer} />
      </aside>

      {drawerOpen && (
        <div
          ref={drawerRef}
          id="mobile-nav-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Main menu"
          tabIndex={-1}
          style={{ position: "fixed", inset: 0, zIndex: 40, outline: "none" }}
        >
          <button
            type="button"
            aria-label="Close menu"
            onClick={closeDrawer}
            style={{ position: "absolute", inset: 0, backgroundColor: "rgba(0,0,0,0.4)" }}
          />
          <div className="es-sidebar-scroll" style={{ position: "relative", height: "100%", width: "min(288px, 88vw)", backgroundColor: C.sidebar }}>
            <SidebarBody onNavigate={closeDrawer} />
          </div>
        </div>
      )}

      <main id="main-content" tabIndex={-1} className="es-main">
        <TopBar
          menuButtonRef={menuButtonRef}
          onMenu={trigger => (drawerOpen ? closeDrawer() : openDrawer(trigger))}
          menuOpen={drawerOpen}
        />
        <div className="es-page">
          <RouteErrorBoundary>
            <Outlet />
          </RouteErrorBoundary>
        </div>
      </main>
      <nav className="es-bottom-nav" aria-label="Primary">
        <BottomLink to="/detection" icon={<Scan size={18} aria-hidden="true" />} label="Upload" />
        <BottomLink to="/estimate" icon={<FileText size={18} aria-hidden="true" />} label="Estimates" />
        <BottomLink to="/approvals" icon={<CheckCircle2 size={18} aria-hidden="true" />} label="Approvals" />
        <BottomLink to="/jobs" icon={<Briefcase size={18} aria-hidden="true" />} label="Projects" />
        <button
          type="button"
          aria-expanded={drawerOpen}
          aria-controls="mobile-nav-drawer"
          onClick={event => (drawerOpen ? closeDrawer() : openDrawer(event.currentTarget))}
          style={bottomItemStyle(drawerOpen)}
        >
          <Menu size={18} aria-hidden="true" />
          More
        </button>
      </nav>
    </div>
  );
}

function bottomItemStyle(active: boolean): React.CSSProperties {
  return {
    color: active ? C.orange : C.textMuted,
    backgroundColor: active ? C.orangeSoft : "transparent",
    fontFamily: FONT.heading,
  };
}

function BottomLink({ to, icon, label }: { to: string; icon: React.ReactNode; label: string }) {
  return (
    <NavLink to={to} style={({ isActive }) => bottomItemStyle(isActive)}>
      {icon}
      {label}
    </NavLink>
  );
}

function SidebarBody({ onNavigate }: { onNavigate: () => void }) {
  const navigate = useNavigate();
  const company = getActiveCompanyProfile();
  const brand = tenantBrandName(company);
  const user = useOptionalAuthUser();
  const authName = nameFromAuthUser(user);
  const chipName = authName || brand;
  const initials = tenantInitials({ ...company, name: chipName });

  return (
    <div className="es-sidebar-scroll" style={{ display: "flex", flexDirection: "column", height: "100%", padding: "20px 16px", color: C.sidebarText, boxSizing: "border-box" }}>
      <div style={{ padding: "0 8px" }}>
        <ElectraScanMark size={36} onDark />
      </div>

      <button
        type="button"
        className="es-btn-primary"
        onClick={() => {
          onNavigate();
          navigate("/detection/new");
        }}
        style={{
          marginTop: 24,
          width: "100%",
          minHeight: 44,
          fontFamily: FONT.heading,
          fontSize: 14,
          fontWeight: 600,
          backgroundColor: C.orange,
          color: "#fff",
          borderRadius: 12,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
        }}
      >
        <Plus size={18} strokeWidth={2.5} /> New scan
      </button>

      {NAV.map(group => (
        <div key={group.grp} style={{ marginTop: 24 }}>
          <div style={{ padding: "0 12px", fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: C.sidebarMuted }}>
            {group.grp}
          </div>
          <nav style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: 8 }} aria-label={group.grp}>
            {group.items.map(item => (
              <NavItem
                key={item.path}
                to={item.path}
                end={item.end}
                icon={item.icon}
                label={item.label}
                variant="sidebar"
                onClick={onNavigate}
              />
            ))}
          </nav>
        </div>
      ))}

      <div style={{ marginTop: "auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.05)", padding: 12 }}>
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: "50%",
            backgroundColor: C.orange,
            color: "#fff",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontFamily: FONT.heading,
            fontWeight: 700,
            fontSize: 12,
            flexShrink: 0,
          }}
        >
          {initials}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontFamily: FONT.heading, fontSize: 14, fontWeight: 600, color: "#fff" }}>
            {chipName}
          </div>
          {user?.email ? (
            <div style={{ fontSize: 12, color: "#94a3b8", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {user.email}
            </div>
          ) : authIsDisabled() ? (
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Vesh Electrical</div>
          ) : (
            <Link to="/login" onClick={onNavigate} style={{ fontSize: 13, fontWeight: 600, color: "#93c5fd" }}>
              Sign in
            </Link>
          )}
        </div>
      </div>
      <button
        type="button"
        className="es-sign-out"
        onClick={() => {
          onNavigate();
          holdLoginRedirect();
          clearTenantIdCache();
          void supabase.auth.signOut().finally(() => {
            navigate("/login", { replace: true });
          });
        }}
        style={{
          marginTop: 8,
          width: "100%",
          minHeight: 44,
          borderRadius: 12,
          border: "1px solid rgba(255,255,255,0.16)",
          background: "transparent",
          color: "#fff",
          fontFamily: FONT.heading,
          fontSize: 14,
          fontWeight: 600,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
        }}
      >
        <LogOut size={16} aria-hidden="true" />
        Sign out
      </button>
      </div>
    </div>
  );
}

function TopBar({
  onMenu,
  menuOpen,
  menuButtonRef,
}: {
  onMenu: (trigger: HTMLButtonElement) => void;
  menuOpen: boolean;
  menuButtonRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const notesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setNotesOpen(false);
        setPaletteOpen(o => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!notesOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (notesRef.current && !notesRef.current.contains(e.target as Node)) {
        setNotesOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [notesOpen]);

  return (
    <div
      className="es-topbar"
      style={{
        borderBottom: `1px solid ${C.border}`,
        padding: "12px 16px",
        display: "flex",
        alignItems: "center",
        gap: 12,
        backgroundColor: "rgba(255,255,255,0.94)",
        position: "sticky",
        top: 0,
        zIndex: 10,
        minHeight: 64,
      }}
    >
      <button
        ref={menuButtonRef}
        type="button"
        className="es-menu-btn"
        aria-label="Menu"
        aria-expanded={menuOpen}
        aria-controls="mobile-nav-drawer"
        onClick={event => onMenu(event.currentTarget)}
        style={{
          width: 44,
          height: 44,
          placeItems: "center",
          borderRadius: 12,
          border: `1px solid ${C.border}`,
          backgroundColor: C.bgCard,
          color: C.text,
        }}
      >
        {menuOpen ? <X size={18} /> : <Menu size={18} />}
      </button>

      <button
        type="button"
        onClick={() => {
          setNotesOpen(false);
          setPaletteOpen(true);
        }}
        aria-label="Search jobs, estimates, and plans"
        aria-keyshortcuts="Meta+K Control+K"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          color: C.textSubtle,
          fontSize: 14,
          padding: "0 14px",
          minHeight: 44,
          border: "none",
          borderRadius: 12,
          backgroundColor: "#f1f5f9",
          flex: 1,
          maxWidth: 480,
          textAlign: "left",
          fontFamily: FONT.body,
        }}
      >
        <Search size={18} />
        <span style={{ flex: 1 }}>Search jobs and estimates…</span>
        <span
          style={{
            fontFamily: FONT.heading,
            fontSize: 11,
            color: C.textSubtle,
            padding: "2px 6px",
            backgroundColor: "#fff",
            borderRadius: 4,
          }}
        >
          ⌘K
        </span>
      </button>

      <div ref={notesRef} style={{ position: "relative", marginLeft: "auto" }}>
        <button
          type="button"
          className="es-btn-ghost"
          aria-label="Notifications"
          aria-expanded={notesOpen}
          aria-haspopup="dialog"
          onClick={() => {
            setPaletteOpen(false);
            setNotesOpen(o => !o);
          }}
          style={{
            position: "relative",
            width: 44,
            height: 44,
            borderRadius: 12,
            border: `1px solid ${C.border}`,
            backgroundColor: C.bgCard,
            display: "grid",
            placeItems: "center",
            color: C.text,
          }}
        >
          <Bell size={18} />
        </button>
        {notesOpen && (
          <div
            role="dialog"
            aria-label="Notifications"
            style={{
              position: "absolute",
              right: 0,
              top: "calc(100% + 8px)",
              width: 320,
              backgroundColor: C.bgCard,
              border: `1px solid ${C.border}`,
              borderRadius: RADIUS.lg,
              padding: 16,
              boxShadow: "0 16px 40px rgba(15,23,42,0.12)",
              zIndex: 20,
            }}
          >
            <div style={{ fontFamily: FONT.heading, fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
              Notifications
            </div>
            <p style={{ margin: 0, fontSize: 13, color: C.textMuted, lineHeight: 1.55 }}>
              You&apos;re all caught up. Quote views and approvals will show up here when they happen — there is no unread count until then.
            </p>
          </div>
        )}
      </div>

      {paletteOpen && <PaletteHost onClose={() => setPaletteOpen(false)} />}
    </div>
  );
}

function PaletteHost({ onClose }: { onClose: () => void }) {
  const { data: liveScans, loading: scansLoading } = useSupabaseQuery(fetchScans);
  const { data: liveEstimates, loading: estimatesLoading } = useSupabaseQuery(fetchEstimates);
  const loading = scansLoading || estimatesLoading;
  const paletteItems = useMemo(
    () => buildPaletteItems(liveScans, liveEstimates),
    [liveScans, liveEstimates],
  );

  return (
    <CommandPalette
      open
      onClose={onClose}
      items={paletteItems}
      loading={loading}
    />
  );
}
