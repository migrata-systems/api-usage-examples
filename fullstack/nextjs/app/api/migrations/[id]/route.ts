// GET /api/migrations/{id}  ->  the job's status object.
import { migrata } from "@/lib/migrata";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) {
    return Response.json({ code: "invalid_id", message: "Bad id." }, { status: 400 });
  }
  return migrata("GET", `/v1/${id}`);
}
