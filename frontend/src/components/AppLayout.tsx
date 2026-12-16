import { useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import Sidebar from "./Sidebar";
import UserHeader from "./UserHeader";
import { applyServerProfile, settingsApi } from "../api/settingsApi";
import "../styles/layout.css";

export default function AppLayout() {
  const [userName, setUserName] = useState("");
  const [profileReady, setProfileReady] = useState(false);

  useEffect(() => {
    let active = true;

    const refreshUser = async () => {
      try {
        const profile = await settingsApi.getProfile();
        if (!active) return;
        applyServerProfile(profile);
        setUserName(profile.name);
      } catch (error) {
        console.error("Unable to load current profile:", error);
      } finally {
        if (active) setProfileReady(true);
      }
    };

    void refreshUser();
    window.addEventListener("energy-manager-profile-updated", refreshUser);

    return () => {
      active = false;
      window.removeEventListener("energy-manager-profile-updated", refreshUser);
    };
  }, []);

  return (
    <div className="app-layout">
      <Sidebar />
      <UserHeader name={userName} />
      {profileReady ? <Outlet /> : <p style={{ padding: 24 }}>Loading profile...</p>}
    </div>
  );
}
