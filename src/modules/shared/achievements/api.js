import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { apiBaseUrlFrom } from "@/lib/api/base-url";
import { secureApiBaseUrl } from "@/modules/shared/utils/api-url";

export const ICON_BUCKET = "achievement-icons";

export async function achievementRequest(path, payload) {
  const base = apiBaseUrlFrom(process.env.NEXT_PUBLIC_API_BASE_URL, secureApiBaseUrl);
  try {
    if (!base || !isSupabaseConfigured()) return { ok: false, status: 0 };
    const { data, error } = await createClient().auth.getSession();
    const token = data?.session?.access_token;
    if (error || !token) return { ok: false, status: 401 };

    const response = await fetch(`${base}${path}`, {
      method: payload ? "POST" : "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...(payload ? { "Content-Type": "application/json" } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return { ok: false, status: response.status };
    const body = await response.json();
    return body?.data
      ? { ok: true, data: body.data }
      : { ok: false, status: null };
  } catch {
    return { ok: false, status: null };
  }
}

export async function readAchievements(path) {
  const result = await achievementRequest(path);
  return result.ok && Array.isArray(result.data)
    ? result
    : { ok: false };
}

export function achievementImageUrl(path) {
  if (typeof path !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|jpeg|png)$/i.test(path)) {
    return null;
  }
  try {
    if (!isSupabaseConfigured()) return null;
    return createClient().storage.from(ICON_BUCKET).getPublicUrl(path).data.publicUrl;
  } catch {
    return null;
  }
}
