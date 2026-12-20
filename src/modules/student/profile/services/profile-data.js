/**
 * Server-side reads for the learner profile.
 *
 * This module runs only on the server. It forwards the caller's own Supabase
 * access token to the MathSmart API and asks it for the learner's own record
 * and verified identity; it never queries a reporting table, never touches a
 * secret key, and never decides anything of its own. The `/me` routes take no
 * learner identifier from the request, and the API's Row Level Security refuses
 * anything that is not the caller's own record.
 *
 * The access token is read from the session cookie purely to be forwarded.
 * Authorization is still the token's own verified claims, exactly as the
 * dashboard reads document it.
 */

import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

import { AVATAR_BUCKET, SIGNED_URL_TTL_SECONDS, avatarPath } from "../utils/avatar.js";
import { buildProfileModel } from "../utils/profile-model.js";
import { apiBaseUrl } from "./api-base.js";

const REQUEST_TIMEOUT_MS = 10_000;

/** Every outcome the profile knows how to render. */
export const PROFILE_STATE = Object.freeze({
  READY: "ready",
  NO_PROFILE: "no_profile",
  ERROR: "error",
});

async function accessToken() {
  if (!isSupabaseConfigured()) {
    return null;
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getSession();
    return error ? null : (data?.session?.access_token ?? null);
  } catch {
    return null;
  }
}

/**
 * A short-lived link to the learner's own profile picture, or null.
 *
 * Minted under the learner's own session, so Storage's row-level policy is
 * what decides whether a link can exist at all: the object is named after its
 * owner, and the policy admits nobody else. A learner who has never uploaded
 * one simply has no object, which is not an error — it is the ordinary case,
 * and the caller falls back to their initials.
 *
 * The link expires quickly on purpose. A photograph of a child should not stay
 * reachable through a URL that outlives the page it was minted for.
 */
async function avatarSignedUrl(userId) {
  const path = avatarPath(userId);
  if (!path) {
    return null;
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.storage
      .from(AVATAR_BUCKET)
      .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);

    return error ? null : (data?.signedUrl ?? null);
  } catch {
    // A picture is decoration on a page that is mostly a school record. If
    // Storage is unreachable the profile still renders, with initials.
    return null;
  }
}

/**
 * One authenticated GET against the MathSmart API.
 *
 * @returns {Promise<{ok: true, data: unknown} | {ok: false, status: number|null}>}
 */
async function readFromApi(path, token, base) {
  let response;

  try {
    response = await fetch(`${base}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, status: null };
  }

  if (!response.ok) {
    return { ok: false, status: response.status };
  }

  try {
    const body = await response.json();
    return { ok: true, data: body?.data ?? null };
  } catch {
    return { ok: false, status: response.status };
  }
}

/** A learner whose account exists but whose learner record does not. */
function isMissingProfile(result) {
  return result.status === 404;
}

/**
 * Reads the signed-in learner's profile.
 *
 * The learner record is the page. The account identity is a supporting read, so
 * an unavailable account degrades to a profile without an email rather than
 * replacing the page with a failure.
 *
 * @returns {Promise<{state: string, model?: object, reason?: string}>}
 */
export async function readProfile() {
  const base = apiBaseUrl();

  if (!base) {
    return { state: PROFILE_STATE.ERROR, reason: "unconfigured" };
  }

  const token = await accessToken();

  if (!token) {
    return { state: PROFILE_STATE.ERROR, reason: "session" };
  }

  // Start the supporting progress read alongside identity and enrolment. Its
  // own Suspense boundary lets the profile render before a slow progress API.
  const progress = readFromApi("/progress/me", token, base);
  const [learner, account] = await Promise.all([
    readFromApi("/students/me", token, base),
    readFromApi("/auth/me", token, base),
  ]);

  if (isMissingProfile(learner)) {
    return { state: PROFILE_STATE.NO_PROFILE };
  }

  if (!learner.ok) {
    return { state: PROFILE_STATE.ERROR, reason: "unavailable" };
  }

  const identity = account.ok ? account.data : null;
  const avatarUrl = identity?.user_id ? await avatarSignedUrl(identity.user_id) : null;

  return {
    state: PROFILE_STATE.READY,
    model: buildProfileModel({ learner: learner.data, account: identity, avatarUrl }),
    studentId: learner.data?.student_id ?? null,
    progress,
  };
}
