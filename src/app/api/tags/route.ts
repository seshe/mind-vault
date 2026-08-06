// GET /api/tags → all unique tags with usage counts, sorted by frequency.
// Used by the tag-filter popover. Cached server-side for 60s.

import { NextResponse } from "next/server";
import { getAllUniqueTags } from "@/lib/notes";

export const dynamic = "force-dynamic";

export async function GET() {
  const tags = await getAllUniqueTags();
  return NextResponse.json({ tags });
}
