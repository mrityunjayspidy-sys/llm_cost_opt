import { handleIntakePost } from "@/lib/intake";

export async function POST(request: Request): Promise<Response> {
  const { status, body } = await handleIntakePost(request);
  return Response.json(body, { status });
}
