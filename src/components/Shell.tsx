import { NavLink, Outlet } from "react-router-dom";
import { useProfile } from "../profile.tsx";
import { Icon, type IconName } from "./Icon.tsx";

const nav: Array<{ to: string; label: string; icon: IconName }> = [
  { to: "/", label: "Home", icon: "home" },
  { to: "/create", label: "Create", icon: "plus" },
  { to: "/live", label: "Live", icon: "play" },
  { to: "/friends", label: "Friends", icon: "friends" },
];

export function Shell() {
  const profile = useProfile();
  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to="/" className="brand" aria-label="Omzig home">
          <img className="pixelated" src="/favicon.png" alt="" width={32} height={29} />
          <span className="wordmark">Omzig</span>
        </NavLink>
        <nav className="nav" aria-label="Main">
          {nav.map((item) => (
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
