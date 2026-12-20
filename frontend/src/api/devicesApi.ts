import { getAuthToken } from "./authApi";

export type Priority = "low" | "medium" | "high";
export type OperatingMode = "continuous" | "scheduled" | "flexible";

export type Category = {
  id: number;
  name: string;
  icon_name?: string | null;
};

export type DevicePreset = {
  id: number;
  title: string;
  category_id: number;
  category_name: string;
  power_watts: number;
  avg_duration_minutes: number;
  priority: Priority;
  operating_mode: OperatingMode;
  allow_backup_power: boolean;
};

export type DeviceInput = {
  preset_id?: number | null;
  title: string;
  category_id: number;
  power_watts: number;
  avg_duration_minutes: number;
  priority: Priority;
  operating_mode: OperatingMode;
  allow_backup_power: boolean;
  is_active?: boolean;
};

export type DeviceUpdate = Partial<Omit<DeviceInput, "preset_id">>;

export type UserDevice = {
  id: string;
  preset_id: number | null;
  title: string;
  category_id: number;
  category_name: string | null;
  power_watts: number;
  avg_duration_minutes: number;
  duration_hours: number;
  priority: Priority;
  operating_mode: OperatingMode;
  allow_backup_power: boolean;
  is_active: boolean;
};

const API_BASE = (
  import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/$/, "");

function getErrorMessage(data: unknown, status: number): string {
  if (
    data !== null &&
    typeof data === "object" &&
    "message" in data &&
    typeof data.message === "string"
  ) {
    return data.message;
  }
  return `Request failed (${status}).`;
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers);

  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new Error("Cannot connect to the backend server.");
  }

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getErrorMessage(data, response.status));
  }
  return data as T;
}

export const devicesApi = {
  async getCategories(): Promise<Category[]> {
    return request<Category[]>("/api/devices/categories?lang=en");
  },

  async getPresets(): Promise<DevicePreset[]> {
    return request<DevicePreset[]>("/api/devices/presets?lang=en");
  },

  async getDevices(): Promise<UserDevice[]> {
    return request<UserDevice[]>("/api/devices/my?lang=en");
  },

  async addDevice(input: DeviceInput): Promise<UserDevice> {
    const { is_active, ...data } = input;
    const created = await request<UserDevice>(
      "/api/devices/my?lang=en",
      { method: "POST", body: JSON.stringify(data) }
    );
    if (is_active === false) {
      return this.updateDevice(created.id, { is_active: false });
    }
    return created;
  },

  async updateDevice(id: string, changes: DeviceUpdate): Promise<UserDevice> {
    return request<UserDevice>(
      `/api/devices/my/${encodeURIComponent(id)}?lang=en`,
      { method: "PATCH", body: JSON.stringify(changes) }
    );
  },

  async deleteDevice(id: string): Promise<void> {
    await request<unknown>(
      `/api/devices/my/${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
  },
};
