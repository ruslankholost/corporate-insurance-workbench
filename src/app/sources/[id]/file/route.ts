import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import { savedPdf } from "@/lib/sources";

export const dynamic = "force-dynamic";

// The file goes out a megabyte at a time.
const CHUNK = 1 << 20;

// A saved PDF of a source, byte for byte, for the browser to show. The reader links to it with #page=N and with
// how the copy's hash begins in the address: that names the copy, so the browser may keep the file and still
// never shows one copy for another. Without it the newest copy is sent.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const { id } = await params;
  const copy = new URL(request.url).searchParams.get("copy") ?? "";
  const bytes = /^[0-9a-f]*$/.test(copy) ? await savedPdf(db(), id, copy) : null;
  if (!bytes) return new Response("This source has no saved PDF.", { status: 404 });
  // Sent as a stream: the host caps a response that is handed over whole at 4.5 MB, and some of these files are larger.
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += CHUNK) controller.enqueue(bytes.subarray(at, at + CHUNK));
      controller.close();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.length),
      "Content-Disposition": `inline; filename="${id}.pdf"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
