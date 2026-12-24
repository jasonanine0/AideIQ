import { LOCATION_CODES, LocationDenied, locationHeaders } from "../auth/location";
import { downloadReportPdf } from "../report/pdf";
import { uploadRecording } from "../report/recording";
import type { AuditEvent, Client, DemoUser, House, Level, Login, Me, NewStaffAccount, PilotNumbers, RecordingStatus, Report, ReportFields, ReportSend, Shift, ShiftRemoval, ShiftStaff, StaffMember, SubmitReceipt, WaitingSummary } from "./types";

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }

  get missingFields(): string[] {
    const d = this.details as { missing?: unknown } | undefined;
    return Array.isArray(d?.missing) ? (d.missing as string[]) : [];
  }
}

const TIMEOUT_MS = 15_000;

type Options = { method?: string; body?: unknown; token?: string | null };

export async function request<T>(path: string, options: Options = {}): Promise<T> {
  try {
    return await send<T>(path, options, await where(false));
  } catch (e) {
    // The house checks location: take a reading (asking permission the first time) and try once more.
    if (e instanceof ApiError && LOCATION_CODES.has(e.code) && options.token) {
      return send<T>(path, options, await where(true));
    }
    throw e;
  }
}

async function where(force: boolean): Promise<Record<string, string>> {
  try {
    return await locationHeaders(force);
  } catch (e) {
    if (e instanceof LocationDenied) {
      throw new ApiError(403, "location_denied", "AideIQ needs your location to check you're at the house. Turn on location for AideIQ in Settings.");
    }
    throw new ApiError(403, "location_unclear", "Your phone couldn't find where you are. Step near a window and try again.");
  }
}

async function send<T>(path: string, { method = "GET", body, token }: Options, extra: Record<string, string>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(token ? extra : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "network", "Can't reach AideIQ. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new ApiError(res.status, e.code ?? "unknown", e.message ?? "Something went wrong", e.details);
  }
  return data as T;
}

// One object per signed in session, so screens never handle tokens directly.
export function api(token: string) {
  return {
    me: () => request<Me>("/me", { token }),
    clients: () => request<{ clients: Client[] }>("/clients", { token }).then((r) => r.clients),
    myReports: () => request<{ reports: Report[] }>("/reports", { token }).then((r) => r.reports),
    report: (id: string) => request<Report>(`/reports/${id}`, { token }),
    create: (clientId: string) => request<Report>("/reports", { method: "POST", token, body: { client_id: clientId } }),
    save: (id: string, fields: ReportFields) =>
      request<Report>(`/reports/${id}`, { method: "PATCH", token, body: { fields } }),
    submit: (id: string) => request<SubmitReceipt>(`/reports/${id}/submit`, { method: "POST", token }),
    record: (id: string, uri: string) => uploadRecording(token, id, uri),
    recording: (id: string, recordingId: string) => request<RecordingStatus>(`/reports/${id}/recordings/${recordingId}`, { token }),
    changePassword: (current: string, next: string) =>
      request<{ ok: true }>("/me/password", { method: "POST", token, body: { current_password: current, new_password: next } }),
    // Supervisor only.
    house: () => request<House>("/residence", { token }),
    setHouseLocation: (latitude: number, longitude: number, accuracy_m: number, radius_m = 150) =>
      request<House>("/residence/location", { method: "PUT", token, body: { latitude, longitude, accuracy_m: Math.round(accuracy_m), radius_m } }),
    clearHouseLocation: () => request<House>("/residence/location", { method: "DELETE", token }),
    pdf: (id: string) => downloadReportPdf(token, id),
    staff: () => request<{ staff: StaffMember[] }>("/staff", { token }).then((r) => r.staff),
    addStaff: (displayName: string, email: string) =>
      request<NewStaffAccount>("/staff", { method: "POST", token, body: { display_name: displayName, email } }),
    resetStaffPassword: (id: string) => request<NewStaffAccount>(`/staff/${id}/password`, { method: "POST", token }),
    unlockStaff: (id: string) => request<{ staff: StaffMember }>(`/staff/${id}/unlock`, { method: "POST", token }).then((r) => r.staff),
    history: (id: string) => request<{ sends: ReportSend[] }>(`/reports/${id}/history`, { token }).then((r) => r.sends),
    audit: (id: string) => request<{ events: AuditEvent[] }>(`/reports/${id}/audit`, { token }).then((r) => r.events),
    waiting: () => request<WaitingSummary>("/reports/waiting", { token }),
    pilotNumbers: (days = 30) => request<PilotNumbers>(`/reports/pilot-numbers?days=${days}`, { token }),
    sendBack: (id: string, reason: string) => request<Report>(`/reports/${id}/return`, { method: "POST", token, body: { reason } }),
    approve: (id: string, level: Level) =>
      request<Report>(`/reports/${id}/approve`, { method: "POST", token, body: { confirmed_level: level } }),
    shiftStaff: () => request<{ staff: ShiftStaff[] }>("/shifts/staff", { token }).then((r) => r.staff),
    shifts: (days = 14) => request<{ shifts: Shift[] }>(`/shifts?days=${days}`, { token }).then((r) => r.shifts),
    addShift: (userId: string, startsAt: string, endsAt: string) =>
      request<Shift>("/shifts", { method: "POST", token, body: { user_id: userId, starts_at: startsAt, ends_at: endsAt } }),
    changeShift: (id: string, change: { starts_at?: string; ends_at?: string }) =>
      request<Shift>(`/shifts/${id}`, { method: "PATCH", token, body: change }),
    removeShift: (id: string) => request<ShiftRemoval>(`/shifts/${id}`, { method: "DELETE", token }),
  };
}
export type Api = ReturnType<typeof api>;

export const auth = {
  // Leaving out the house signs in to the home house.
  login: (email: string, password: string, residenceId?: string) =>
    request<Login>("/auth/login", { method: "POST", body: { email, password, ...(residenceId ? { residence_id: residenceId } : {}) } }),
};

export const devAuth = {
  users: () => request<{ users: DemoUser[] }>("/dev/users").then((r) => r.users),
  token: (userId: string) =>
    request<{ token: string }>("/dev/token", { method: "POST", body: { user_id: userId } }).then((r) => r.token),
};
