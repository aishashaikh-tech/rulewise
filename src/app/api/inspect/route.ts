import { forwardToEngine } from "@/lib/engine-proxy";

export async function POST(request: Request) {
  return forwardToEngine("/inspect", request);
}
