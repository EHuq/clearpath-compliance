import { getImage } from "@/lib/core/assets";
import { getPartnerByToken } from "@/lib/partners";

/** An ad image. Staff open it directly; partner pages add ?t=<link token> and only reach their own. */
export async function GET(request: Request, { params }: { params: Promise<{ versionId: string }> }) {
  const id = Number((await params).versionId);
  const token = new URL(request.url).searchParams.get("t");
  const missing = new Response("Not found", { status: 404 });
  if (!Number.isSafeInteger(id) || id < 1) return missing;

  let scope: { partnerId: number } | undefined;
  if (token !== null) {
    const partner = await getPartnerByToken(token);
    if (!partner) return missing;
    scope = { partnerId: partner.id };
  }
  const image = await getImage(id, scope);
  if (!image) return missing;
  return new Response(new Uint8Array(image.data), {
    headers: { "Content-Type": image.type, "Cache-Control": "private, max-age=3600", "Content-Security-Policy": "default-src 'none'" },
  });
}
