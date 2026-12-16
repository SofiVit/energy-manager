
import { useLayoutEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Zap } from "lucide-react";
import "../styles/sidebar.css";

const navigation = [
  { name: "Dashboard", path: "/dashboard" },
  { name: "Devices", path: "/devices" },
  { name: "Analytics", path: "/analytics" },
  { name: "Planning", path: "/planning" },
  { name: "Sources", path: "/sources" },
];

export default function Sidebar() {
  const sidebarRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();

  const [indicator, setIndicator] = useState({
    top: 0,
    height: 0,
    visible: false,
  });

  useLayoutEffect(() => {
    function updateIndicator() {
      const sidebar = sidebarRef.current;

      if (!sidebar) return;

      const activeLink =
        sidebar.querySelector<HTMLElement>(
          ".em-sidebar-link.is-active"
        );

      if (!activeLink) {
        setIndicator((current) => ({
          ...current,
          visible: false,
        }));

        return;
      }

      const sidebarRect =
        sidebar.getBoundingClientRect();

      const linkRect =
        activeLink.getBoundingClientRect();

      setIndicator({
        top: linkRect.top - sidebarRect.top,
        height: linkRect.height,
        visible: true,
      });
    }

    updateIndicator();

    window.addEventListener("resize", updateIndicator);

    return () => {
      window.removeEventListener(
        "resize",
        updateIndicator
      );
    };
  }, [pathname]);

  function handleLogout() {
    sessionStorage.removeItem("energy_manager_token");
  }

  return (
    <aside className="em-sidebar" ref={sidebarRef}>

      {/* ANIMATED INDICATOR */}

      <div
        className="em-sidebar-indicator"
        aria-hidden="true"
        style={{
          height: indicator.height,
          transform: `translateY(${indicator.top}px)`,
          opacity: indicator.visible ? 1 : 0,
        }}
      />

      {/* LOGO */}

      <NavLink
        to="/dashboard"
        className="em-sidebar-logo"
      >
        <Zap
          size={20}
          color="#FFE000"
          fill="#FFE000"
        />

        <span>
          Energy
          <br />
          Manager
        </span>
      </NavLink>

      {/* MAIN NAVIGATION */}

      <nav className="em-sidebar-navigation">
        {navigation.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            className={({ isActive }) =>
              `em-sidebar-link ${
                isActive ? "is-active" : ""
              }`
            }
          >
            {item.name}
          </NavLink>
        ))}
      </nav>

      {/* BOTTOM NAVIGATION */}

      <div className="em-sidebar-bottom">

        <NavLink
          to="/login"
          className="em-sidebar-link"
          onClick={handleLogout}
        >
          Log out
        </NavLink>

        <NavLink
          to="/settings"
          className={({ isActive }) =>
            `em-sidebar-link ${
              isActive ? "is-active" : ""
            }`
          }
        >
          Settings
        </NavLink>

      </div>
    </aside>
  );
}
