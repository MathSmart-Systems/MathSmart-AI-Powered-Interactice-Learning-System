import { createClient } from "@/lib/supabase/client";
import { achievementRequest, ICON_BUCKET } from "@/modules/shared/achievements";
import { imageRejection } from "./rules";

export async function prepareImage(file) {
  const rejection = imageRejection(file);
  if (rejection) return { error: rejection };

  const url = URL.createObjectURL(file);
  try {
    // Check both the selected MIME type and the actual image signature, before
    // allowing a browser-decodable image to be uploaded under that type.
    const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    const validMagic = file.type === "image/png"
      ? [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => byte === bytes[index])
      : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    if (!validMagic) throw new Error("Invalid image type");

    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("Empty image");
    return {
      file,
      url,
      width: image.naturalWidth,
      height: image.naturalHeight,
    };
  } catch {
    URL.revokeObjectURL(url);
    return { error: "This image could not be read. Choose a valid JPG or PNG." };
  }
}

async function removeUnpublishedImage(path) {
  try {
    // Storage policies prevent removing an icon referenced by a published rule.
    await createClient().storage.from(ICON_BUCKET).remove([path]);
  } catch {
    // The original publishing error is the one the teacher can act on.
  }
}

export async function uploadAchievementImage(file) {
  const extension = file.type === "image/png" ? "png" : "jpg";
  const path = `${crypto.randomUUID()}.${extension}`;
  try {
    const { error } = await createClient().storage.from(ICON_BUCKET)
      .upload(path, file, { upsert: false, contentType: file.type });
    if (!error) return { path };
  } catch {
    // The upload may have been interrupted before its response.
  }
  await removeUnpublishedImage(path);
  return { error: "The image could not be uploaded. Please try again." };
}

export async function publishAchievement(payload) {
  const result = await achievementRequest("/teacher-admin/achievements", payload);
  if (result.ok && result.data?.achievement_id === payload.achievement_id) return result;
  // A timeout, invalid success response, conflict, or server error can leave
  // the outcome uncertain. Keep the image and resend the same UUID and payload.
  const uncertain = result.status == null || result.status >= 500 || result.status === 409;
  if (!uncertain && payload.icon_path) await removeUnpublishedImage(payload.icon_path);
  return {
    ok: false,
    uncertain,
    error: uncertain
      ? "Publishing could not be confirmed. Retry publication to check the same achievement."
      : result.status === 401 || result.status === 403
        ? "Your session could not publish this achievement. Sign in again and retry."
        : "The achievement could not be published. Check the details and try again.",
  };
}
