
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Zap } from "lucide-react";
import { authApi, isOnboardingComplete } from "../api/authApi";
import "../styles/auth.css";

type AuthMode = "login" | "signup";
type AuthProps = { mode: AuthMode };

export default function Auth({ mode }: AuthProps) {
  return <AuthForm key={mode} mode={mode} />;
}

function AuthForm({ mode }: AuthProps) {
  const navigate = useNavigate();
  const isSignup = mode === "signup";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setMessage("");

    const normalizedEmail = email.trim().toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setMessage("Please enter a valid email address.");
      return;
    }

    if (isSignup) {
      if (!name.trim() || name.trim().length > 100) {
        setMessage("Please enter a name of up to 100 characters.");
        return;
      }

      if (password.length < 8) {
        setMessage("Password must contain at least 8 characters.");
        return;
      }

      if (new TextEncoder().encode(password).length > 72) {
        setMessage("Password must not exceed 72 bytes.");
        return;
      }
    }

    setSaving(true);

    try {
      if (isSignup) {
        const signedIn = await authApi.register({
          name: name.trim(),
          email: normalizedEmail,
          password,
        });

        setPassword("");

        if (signedIn) {
          navigate("/onboarding", { replace: true });
        } else {
          setMessage("Account created. Please sign in to continue.");
        }
      } else {
        await authApi.login({
          email: normalizedEmail,
          password,
        });

        setPassword("");

        navigate(
          isOnboardingComplete() ? "/dashboard" : "/onboarding",
          { replace: true }
        );
      }
    } catch (error: unknown) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Authentication failed."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-layout">
        <div className="auth-intro">
          <h1>
            Welcome to Energy
            <br />
            Manager!
          </h1>
          <p>
            Monitor, manage, and optimize your energy consumption.
          </p>
        </div>

        <section className="auth-card">
          <div className="auth-logo">
            <Zap size={22} color="#FFFFFF" fill="#FFFFFF" />
          </div>

          <h2>
            {isSignup
              ? "Time to sign up!"
              : "Sign in with your email"}
          </h2>

          <form onSubmit={handleSubmit}>
            {isSignup && (
              <input
                className="auth-input"
                type="text"
                placeholder="Full name"
                aria-label="Full name"
                autoComplete="name"
                maxLength={100}
                required
                disabled={saving}
                value={name}
                onChange={event => setName(event.target.value)}
              />
            )}

            <input
              className="auth-input"
              type="email"
              placeholder="Email"
              aria-label="Email"
              autoComplete="email"
              maxLength={255}
              required
              disabled={saving}
              value={email}
              onChange={event => setEmail(event.target.value)}
            />

            <input
              className="auth-input"
              type="password"
              placeholder="Password"
              aria-label="Password"
              autoComplete={
                isSignup ? "new-password" : "current-password"
              }
              minLength={isSignup ? 8 : 1}
              required
              disabled={saving}
              value={password}
              onChange={event => setPassword(event.target.value)}
            />

            {!isSignup && (
              <button
                type="button"
                className="auth-forgot"
                disabled={saving}
                onClick={() =>
                  setMessage(
                    "Password recovery is not available until the backend supports it."
                  )
                }
              >
                Forgot password?
              </button>
            )}

            {message && (
              <p className="auth-message" role="status">
                {message}
              </p>
            )}

            <button
              className="auth-submit"
              type="submit"
              disabled={saving}
            >
              {saving ? "Please wait..." : "Get started now"}
            </button>
          </form>

          <div className="auth-switch">
            {isSignup ? (
              <>
                <p>Already have an account?</p>
                <Link to="/login">Sign in</Link>
              </>
            ) : (
              <>
                <p>Don't have an account?</p>
                <Link to="/signup">Sign up</Link>
              </>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
