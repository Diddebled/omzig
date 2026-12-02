import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { api, getAdminToken } from "../api.ts";
import { useProfile } from "../profile.tsx";
import { Icon, type IconName } from "./Icon.tsx";

const nav: Array<{ to: string; label: string; icon: IconName }> = [
  { to: "/", label: "Home", icon: "home" },
  { to: "/create", label: "Create", icon: "plus" },
  { to: "/live", label: "Live", icon: "play" },
  { to: "/friends", label: "Friends", icon: "friends" },
];

/** Whether this device holds a live admin session, kept in step with logins and logouts. */
function useIsAdmin() {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    function check() {
      if (!getAdminToken()) return setAdmin(false);
      api<{ admin: boolean }>("GET", "/api/admin/status")
        .then((s) => setAdmin(s.admin))
        .catch(() => setAdmin(false));
    }
    check();
    window.addEventListener("omzig-admin", check);
    return () => window.removeEventListener("omzig-admin", check);
  }, []);
  return admin;
}

export function Shell() {
  const profile = useProfile();
  const admin = useIsAdmin();
  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to="/" className="brand" aria-label="Omzig home">
          <img className="pixelated" src="/favicon.png" alt="" width={32} height={29} />
          <span className="wordmark">Omzig</span>
        </NavLink>
        <nav className="nav" aria-label="Main">
          {[...nav, ...(admin ? [{ to: "/admin", label: "Admin", icon: "shield" as const }] : [])].map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === "/"} className="nav-link">
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="topbar-stats">
          <span className="stat-pill" title={`${profile.streak} day streak`}>
            <span aria-hidden="true">🔥</span> {profile.streak}
          </span>
          <span className="avatar" title={profile.nickname}>
            {profile.nickname.slice(0, 1).toUpperCase()}
          </span>
        </div>
      </header>
      <Outlet />
    </div>
  );
}
