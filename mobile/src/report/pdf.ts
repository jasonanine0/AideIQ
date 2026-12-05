import { cacheDirectory, deleteAsync, downloadAsync } from "expo-file-system/legacy";
import { shareAsync } from "expo-sharing";
import { Platform } from "react-native";
import { API_URL, ApiError } from "../api/client";

// Gets the approved report as a PDF. On a phone it opens the share sheet, so the supervisor
// can save it to Files or send it on; the copy in the app's cache is removed afterwards.
// In a browser it downloads like any file.
export async function downloadReportPdf(token: string, reportId: string): Promise<void> {
  const url = `${API_URL}/reports/${reportId}/pdf`;
  const headers = { Authorization: `Bearer ${token}` };

  if (Platform.OS === "web") {
    let res: Response;
    try {
      res = await fetch(url, { headers });
    } catch {
      throw new ApiError(0, "network", "Couldn't download the PDF. Check your connection and try again.");
    }
    if (!res.ok) throw await asError(res.status, await res.text());
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "incident-report.pdf";
    const href = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = href;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
    return;
  }

  const file = `${cacheDirectory}incident-${reportId.slice(0, 8)}.pdf`;
  let status: number;
  try {
    status = (await downloadAsync(url, file, { headers })).status;
  } catch {
    throw new ApiError(0, "network", "Couldn't download the PDF. Check your connection and try again.");
  }
  try {
    if (status !== 200) throw await asError(status, "");
    await shareAsync(file, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: "Incident report" });
  } finally {
    await deleteAsync(file, { idempotent: true });
  }
}

async function asError(status: number, body: string): Promise<ApiError> {
  try {
    const e = JSON.parse(body).error ?? {};
    return new ApiError(status, e.code ?? "unknown", e.message ?? "Couldn't make the PDF.");
  } catch {
    return new ApiError(status, "unknown", "Couldn't make the PDF.");
  }
}
