
const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/$/, "");
const LOGIN_PATH = import.meta.env.VITE_AUTH_LOGIN_PATH || "/api/auth/login";
const REGISTER_PATH = import.meta.env.VITE_AUTH_REGISTER_PATH || "/api/auth/register";

const TOKEN_KEY = "energy_manager_token";
const ACCOUNT_KEY = "energy_manager_account_email";

export type AuthCredentials = {
  email: string;
  password: string;
};

export type RegistrationData = AuthCredentials & {
  name: string;
};

export type AuthUser = {
  id: string;
  name: string;
  email: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function extractToken(value: unknown): string | null {
  if (!isRecord(value)) return null;

  const nested = isRecord(value.data) ? value.data : value;
  const candidate = nested.accessToken ?? nested.access_token ?? nested.token;

  return typeof candidate === "string" && candidate.trim() ? candidate : null;
}

function errorMessage(value: unknown, fallback: string): string {
  if (!isRecord(value)) return fallback;

  for (const key of ["message", "error", "detail"]) {
    if (typeof value[key] === "string" && value[key].trim()) {
      return value[key];
    }
  }

  return fallback;
}

async function postJson(path: string, payload: object): Promise<unknown> {
  let response: Response;

  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(
      "Cannot reach the server. Check your connection and backend."
    );
  }

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      errorMessage(body, `Request failed (${response.status}).`)
    );
  }

  return body;
}

function storeSession(token: string, email: string): void {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(ACCOUNT_KEY, email.trim().toLowerCase());
}

export function getAuthToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function hasAuthSession(): boolean {
  return Boolean(getAuthToken());
}

export function getAccountEmail(): string | null {
  return sessionStorage.getItem(ACCOUNT_KEY);
}

function onboardingKey(): string | null {
  const email = getAccountEmail();

  return email
    ? `energy-manager-onboarding-complete:${encodeURIComponent(email)}`
    : null;
}

export function isOnboardingComplete(): boolean {
  const key = onboardingKey();

  return key !== null && localStorage.getItem(key) === "true";
}

export function markOnboardingComplete(): void {
  const key = onboardingKey();

  if (!key) {
    throw new Error("Cannot identify the account for setup.");
  }

  localStorage.setItem(key, "true");
}

export function clearAuthSession(): void {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(ACCOUNT_KEY);
}

export const authApi = {
  async login(credentials: AuthCredentials): Promise<void> {
    const response = await postJson(LOGIN_PATH, credentials);
    const token = extractToken(response);

    if (!token) {
      throw new Error(
        "The login response contains no access token. Confirm the backend API response format."
      );
    }

    storeSession(token, credentials.email);
  },

  async register(data: RegistrationData): Promise<boolean> {
    const response = await postJson(REGISTER_PATH, data);
    const token = extractToken(response);

    if (token) {
      storeSession(token, data.email);
      return true;
    }

    return false;
  },

  async getCurrentUser(): Promise<AuthUser> {
    const token = getAuthToken();

    if (!token) {
      throw new Error("No authentication token found.");
    }

    let response: Response;

    try {
      response = await fetch(`${API_BASE}/api/auth/me`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
    } catch {
      throw new Error(
        "Cannot reach the server. Check your connection and backend."
      );
    }

    const body: unknown = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        errorMessage(body, `Failed to load user profile (${response.status}).`)
      );
    }

    if (
      !isRecord(body) ||
      typeof body.id !== "string" ||
      typeof body.name !== "string" ||
      typeof body.email !== "string"
    ) {
      throw new Error("Invalid user profile response.");
    }

    return {
      id: body.id,
      name: body.name,
      email: body.email,
    };
  },

  logout(): void {
    clearAuthSession();
  },
};
