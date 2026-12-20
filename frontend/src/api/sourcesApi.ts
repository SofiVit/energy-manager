import { getAuthToken } from "./authApi";

export type SourceType = "station" | "inverter_battery" | "generator";

export type SourceInput = {
  title: string;
  type: SourceType;
  capacity_wh: number;
  max_output_watts: number;
  charge_time_minutes: number | null;
};

export type UserSource = SourceInput & {
  id: string;
  user_id?: string;
  created_at?: string;
  updated_at?: string;
};

const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:5000")
  .replace(/\/$/, "");

function errorMessage(body: unknown, status: number): string {
  if (body && typeof body === "object" && "message" in body &&
      typeof body.message === "string") {
    return body.message;
  }
  return `Request failed (${status}).`;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  if (!token) throw new Error("Please sign in to manage power sources.");

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body !== undefined) headers.set("Content-Type", "application/json");

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new Error("Cannot connect to the backend server.");
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorMessage(body, response.status));
  return body as T;
}

// Normalization also handles PostgreSQL NUMERIC values returned as strings.
function parseSource(value: UserSource): UserSource {
  return {
    ...value,
    capacity_wh: Number(value.capacity_wh),
    max_output_watts: Number(value.max_output_watts),
    charge_time_minutes: value.charge_time_minutes == null
      ? null : Number(value.charge_time_minutes),
  };
}

export const sourcesApi = {
  async getSources(): Promise<UserSource[]> {
    const result = await request<UserSource[]>("/api/sources");
    return result.map(parseSource);
  },

  async addSource(input: SourceInput): Promise<UserSource> {
    const result = await request<UserSource>("/api/sources", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return parseSource(result);
  },

  async updateSource(id: string, changes: Partial<SourceInput>): Promise<UserSource> {
    const result = await request<UserSource>(
      `/api/sources/${encodeURIComponent(id)}`,
      { method: "PATCH", body: JSON.stringify(changes) },
    );
    return parseSource(result);
  },

  async deleteSource(id: string): Promise<void> {
    await request<{ id: string }>(`/api/sources/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
};
