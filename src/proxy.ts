import { NextResponse, type NextRequest } from "next/server";
import { checkApiRequest } from "@/lib/request-guard";

export function proxy(req: NextRequest) {
  const denied = checkApiRequest(
    req.method,
    req.headers,
    process.env.MINDVAULT_ALLOWED_HOSTS
  );
  if (denied) {
    return NextResponse.json({ error: denied.error }, { status: denied.status });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
