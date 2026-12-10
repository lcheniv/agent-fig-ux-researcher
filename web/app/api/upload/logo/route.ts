/**
 * POST /api/upload/logo
 *
 * Project owners upload a brand logo here. Returns { url } pointing at the
 * file in Vercel Blob; the caller stores that URL in Project.brand_logo_url
 * via the usual configure-form save path.
 *
 * Server-side upload (not direct-to-blob) so we can:
 *   - Require an authenticated Auth.js session
 *   - Enforce mime-type + size limits before paying for the upload
 *   - Stable, deterministic filenames keyed on user id + timestamp
 *
 * Env: BLOB_READ_WRITE_TOKEN (auto-injected when Vercel Blob is connected).
 */

import { NextResponse } from "next/server";
import { put } from "@vercel/blob";

import { auth } from "@/auth";

const MAX_BYTES = 2 * 1024 * 1024;  // 2 MB
const ALLOWED_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/svg+xml",
  "image/gif",
]);

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing file" }, { status: 400 });
  }

  if (!ALLOWED_MIME.has(file.type)) {
    return NextResponse.json(
      { error: `Unsupported type ${file.type}. Use PNG, JPG, WEBP, SVG, or GIF.` },
      { status: 415 }
    );
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `File is too large (max ${MAX_BYTES / 1024 / 1024} MB)` },
      { status: 413 }
    );
  }

  // Stable per-user prefix so each owner's uploads are easy to find / audit.
  // The timestamp avoids cache issues if a user replaces a logo.
  const userId = session.user.id ?? "anon";
  const ext = file.name.split(".").pop()?.toLowerCase() || "bin";
  const key = `logos/${userId}/${Date.now()}.${ext}`;

  const blob = await put(key, file, {
    access: "public",
    addRandomSuffix: false,
    contentType: file.type,
  });

  return NextResponse.json({ url: blob.url });
}
