// POST /api/migrations  { kind, request }  ->  Migrata, with the key added on the server.
// IMPORTANT: in a real app, check your user's session here before starting a migration.
import { isKind, KINDS, migrata } from "@/lib/migrata";

export async function POST(req: Request) {
  const input: { kind?: unknown; request?: unknown } | null = await req.json().catch(() => null);
  const kind = input?.kind;
  const request = input?.request;
  if (!isKind(kind) || typeof request !== "object" || request === null) {
    return Response.json({ code: "invalid_body", message: "kind must be mail, files, calendars or contacts." }, { status: 400 });
  }
  return migrata("POST", KINDS[kind], request);
}
