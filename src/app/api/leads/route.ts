import { handleLeadCapturePost } from "@/lib/reports";

export async function POST(request: Request): Promise<Response> {
  const { status, body } = await handleLeadCapturePost(request);
  return Response.json(body, { status });
}
