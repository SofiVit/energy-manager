import { useEffect, useState } from "react";
import { getAuthToken } from "../api/authApi";

/** Put this in the existing header's name span/strong; adds no CSS. */
export default function AccountName() {
  const [name, setName] = useState("Name");

  useEffect(() => {
    const token = getAuthToken();
    if (!token) return;

    const controller = new AbortController();
    const apiBase = (
      import.meta.env.VITE_API_URL || "http://localhost:5000"
    ).replace(/\/$/, "");

    async function loadName() {
      try {
        const response = await fetch(`${apiBase}/api/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok) return;

        const profile: unknown = await response.json();
        if (
          profile !== null &&
          typeof profile === "object" &&
          "name" in profile &&
          typeof profile.name === "string" &&
          profile.name.trim()
        ) {
          setName(profile.name.trim());
        }
      } catch {
        // Keep the existing fallback if the server is temporarily unreachable.
      }
    }

    void loadName();
    return () => controller.abort();
  }, []);

  return <>{name}</>;
}
