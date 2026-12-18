import { handleCreateReportPost } from "@/lib/reports";

export async function POST(request: Request): Promise<Response> {
  const { status, body } = await handleCreateReportPost(request);
  return Response.json(body, { status });
}
