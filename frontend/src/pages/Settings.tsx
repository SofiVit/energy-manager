import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { LogOut } from "lucide-react";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  type SettingsData,
  type PowerUnit,
} from "./userPreferences";
import { settingsApi, applyServerProfile } from "../api/settingsApi";
import { authApi } from "../api/authApi";
import "../styles/settings.css";

const isValidEmail = (email: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

export default function Settings() {
  const navigate = useNavigate();
  const [settings, setSettings] = useState<SettingsData>(loadSettings);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  useEffect(() => {
    let active = true;
    void settingsApi.getProfile()
      .then(profile => {
        if (active) setSettings(applyServerProfile(profile));
      })
      .catch(err => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load settings.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const emailValid = isValidEmail(settings.email);
  const nameValid = settings.username.trim().length > 0;
  const sliderPercent = ((settings.maxGridPowerKw - 1) / 5) * 100;
  const displayInWatts = settings.powerUnit === "W";
  const displayedPower = displayInWatts
    ? String(Math.round(settings.maxGridPowerKw * 1000))
    : settings.maxGridPowerKw.toFixed(1);

  function updateSetting<K extends keyof SettingsData>(key: K, value: SettingsData[K]) {
    setSettings(current => ({ ...current, [key]: value }));
    setNotice("");
    setError("");
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!nameValid || !emailValid || saving || loading) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const profile = await settingsApi.updateProfile({
        name: settings.username.trim(),
        email: settings.email.trim(),
        max_power_limit_kw: Number(settings.maxGridPowerKw.toFixed(2)),
      });
      setSettings(applyServerProfile(profile, settings.powerUnit));
      setNotice("Settings saved to your account.");
      window.dispatchEvent(new Event("energy-manager-profile-updated"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save settings.");
    } finally {
      setSaving(false);
    }
  }

  function resetSettings() {
    if (!window.confirm("Reset display preferences and the power limit? Save to apply the limit to your account.")) return;
    setSettings(current => ({
      ...current,
      powerUnit: DEFAULT_SETTINGS.powerUnit,
      maxGridPowerKw: DEFAULT_SETTINGS.maxGridPowerKw,
    }));
    setNotice("Defaults selected. Click Save Changes to apply them.");
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    if (newPassword.length < 8) {
      setError("New password must contain at least 8 characters.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await settingsApi.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordOpen(false);
      setNotice("Password changed successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Password update failed.");
    } finally {
      setSaving(false);
    }
  }

  function handleLogout() {
    authApi.logout();
    navigate("/login", { replace: true });
  }

  return (
    <main className="settings-page">
      <div className="em-settings-wrapper">
        <header className="em-settings-header">
          <h1>Settings — General Settings &amp; Account</h1>
          <p>Manage your profile, system preferences, and power limits.</p>
        </header>

        <section className="em-settings-card">
          <form onSubmit={saveSettings}>
            <div className="em-settings-content">
              <h2>Profile &amp; System Settings</h2>
              <div className="em-settings-row-2">
                <div className="em-settings-field">
                  <label htmlFor="settings-username">Username</label>
                  <input id="settings-username" type="text" required maxLength={100}
                    value={settings.username} disabled={loading || saving}
                    onChange={event => updateSetting("username", event.target.value)} />
                </div>
                <div className="em-settings-field">
                  <label htmlFor="settings-email">Email Address</label>
                  <input id="settings-email" type="email" required value={settings.email}
                    aria-invalid={!emailValid} disabled={loading || saving}
                    onChange={event => updateSetting("email", event.target.value)} />
                  {!emailValid && <small role="alert" style={{ color: "#fad703" }}>
                    Enter a valid email address.
                  </small>}
                </div>
              </div>

              <div className="em-settings-row-3">
                <div className="em-settings-field">
                  <label htmlFor="settings-language">Interface Language</label>
                  <select id="settings-language" value="English" disabled>
                    <option value="English">English</option>
                  </select>
                </div>
                <div className="em-settings-field">
                  <label htmlFor="settings-currency">Currency</label>
                  <select id="settings-currency" value="UAH" disabled>
                    <option value="UAH">Ukrainian Hryvnia (₴)</option>
                  </select>
                </div>
                <div className="em-settings-field">
                  <label htmlFor="settings-power-unit">Power Units</label>
                  <select id="settings-power-unit" value={settings.powerUnit} disabled={loading || saving}
                    onChange={event => updateSetting("powerUnit", event.target.value as PowerUnit)}>
                    <option value="kW">Kilowatts (kW)</option>
                    <option value="W">Watts (W)</option>
                  </select>
                </div>
              </div>

              <p style={{ color: "#bfbaba", fontSize: 11, marginTop: 12, marginBottom: 14 }}>
                Profile and grid power limit are saved to your account.
                {" "}Power units are a browser display preference. Costs use UAH.
              </p>

              <h3 className="em-settings-subheading">Maximum Grid Power</h3>
              <div className="em-settings-limit-box">
                <div className="em-settings-limit-top">
                  <span>Maximum Allowed Load:</span>
                  <strong>{displayedPower}<small>{" "}{settings.powerUnit}</small></strong>
                </div>
                <input type="range" className="em-settings-slider"
                  min={displayInWatts ? 1000 : 1}
                  max={displayInWatts ? 6000 : 6}
                  step={displayInWatts ? 100 : 0.1}
                  value={displayInWatts ? Math.round(settings.maxGridPowerKw * 1000) : settings.maxGridPowerKw}
                  disabled={loading || saving}
                  aria-label="Maximum Allowed Load"
                  onChange={event => updateSetting("maxGridPowerKw",
                    Number(event.target.value) / (displayInWatts ? 1000 : 1))}
                  style={{ background: `linear-gradient(to right,
                    #FAD703 0%, #FAD703 ${sliderPercent}%,
                    #FFFFFF ${sliderPercent}%, #FFFFFF 100%)` }}
                />
              </div>
              {error && <p role="alert" style={{ color: "#fad703", marginTop: 12 }}>{error}</p>}
              {notice && <p role="status" style={{ color: "#73df58", marginTop: 12 }}>{notice}</p>}
              <button type="submit" disabled={loading || saving || !nameValid || !emailValid}
                style={{ marginTop: 18, border: 0, borderRadius: 12, padding: "12px 20px",
                  background: "#FAD703", color: "#191919", fontWeight: 700, cursor: "pointer" }}>
                {saving && !passwordOpen ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>

          <footer className="em-settings-footer">
            <button type="button" className="em-settings-change-password"
              disabled={loading || saving} onClick={() => { setError(""); setPasswordOpen(true); }}>
              Change Password
            </button>
            <button type="button" className="em-settings-logout" onClick={handleLogout}>
              <LogOut size={16} /><span>Log Out</span>
            </button>
          </footer>
        </section>

        <button type="button" onClick={resetSettings} disabled={loading || saving}
          style={{ marginTop: 12, border: 0, background: "transparent",
            color: "#bfbaba", cursor: "pointer" }}>
          Reset preferences
        </button>
      </div>

      {passwordOpen && (
        <div role="presentation" style={{ position: "fixed", inset: 0, zIndex: 1000,
          background: "rgba(0,0,0,0.65)", display: "grid", placeItems: "center", padding: 18 }}>
          <section role="dialog" aria-modal="true" aria-labelledby="password-title"
            style={{ background: "#383535", borderRadius: 18, padding: 24,
              maxWidth: 420, width: "100%", color: "#fff" }}>
            <h2 id="password-title" style={{ marginBottom: 16 }}>Change Password</h2>
            <form onSubmit={submitPassword} style={{ display: "grid", gap: 12 }}>
              <label>Current password
                <input type="password" required autoComplete="current-password"
                  value={currentPassword} onChange={event => setCurrentPassword(event.target.value)}
                  style={{ display: "block", width: "100%", padding: 10, marginTop: 5 }} />
              </label>
              <label>New password
                <input type="password" required minLength={8} autoComplete="new-password"
                  value={newPassword} onChange={event => setNewPassword(event.target.value)}
                  style={{ display: "block", width: "100%", padding: 10, marginTop: 5 }} />
              </label>
              <label>Confirm new password
                <input type="password" required minLength={8} autoComplete="new-password"
                  value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)}
                  style={{ display: "block", width: "100%", padding: 10, marginTop: 5 }} />
              </label>
              {error && <p role="alert" style={{ color: "#fad703" }}>{error}</p>}
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                <button type="button" disabled={saving} onClick={() => { setPasswordOpen(false); setError(""); }}>
                  Cancel
                </button>
                <button type="submit" disabled={saving}>
                  {saving ? "Saving..." : "Update Password"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
