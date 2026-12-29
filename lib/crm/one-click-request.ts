import { readBoundedRequestBody } from "@/lib/api/bounded-body";

// RFC 8058 section 3.2 allows both encodings. Keep the bounded read,
// a single exact field, inert GETs and the existing capability scope.
export async function isOneClickRequest(request: Request): Promise<boolean> {
  if (new URL(request.url).search) return false;
  const contentType = request.headers.get("content-type") || "";
  const type = contentType.split(";", 1)[0].trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded" && type !== "multipart/form-data") {
    return false;
  }
  try {
    const rawBody = await readBoundedRequestBody(request, 1_024);
    if (type === "application/x-www-form-urlencoded") {
      return rawBody === "List-Unsubscribe=One-Click";
    }
    // Preserve the original case of the multipart boundary.
    const form = await new Response(rawBody, {
      headers: { "Content-Type": contentType },
    }).formData();
    const entries = Array.from(form.entries());
    return (
      entries.length === 1 &&
      entries[0][0] === "List-Unsubscribe" &&
      entries[0][1] === "One-Click"
    );
  } catch {
    // Unreadable or oversized input never reaches the unsubscribe operation.
    return false;
  }
}
