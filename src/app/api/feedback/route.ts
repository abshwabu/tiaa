import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, schema } from "@/lib/db";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  if (typeof record.resultId !== "string" || !UUID_RE.test(record.resultId)) {
    return NextResponse.json({ error: "Invalid resultId." }, { status: 400 });
  }
  if (typeof record.helpful !== "boolean") {
    return NextResponse.json({ error: "helpful must be a boolean." }, { status: 400 });
  }

  let note: string | null = null;
  if (record.note !== undefined && record.note !== null) {
    if (typeof record.note !== "string") {
      return NextResponse.json({ error: "note must be a string." }, { status: 400 });
    }
    const trimmed = record.note.trim();
    if (trimmed.length > 500) {
      return NextResponse.json({ error: "note must be at most 500 characters." }, { status: 400 });
    }
    note = trimmed || null;
  }

  try {
    const db = getDb();
    const existing = await db
      .select({ id: schema.searchResults.id })
      .from(schema.searchResults)
      .where(eq(schema.searchResults.id, record.resultId))
      .limit(1);

    if (!existing[0]) {
      return NextResponse.json({ error: "Search result not found." }, { status: 404 });
    }

    await db.insert(schema.feedback).values({
      resultId: record.resultId,
      helpful: record.helpful,
      note,
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    console.error(
      "Failed to save feedback:",
      error instanceof Error ? error.message : "Unknown error"
    );
    return NextResponse.json(
      { error: "Unable to save feedback right now." },
      { status: 500 }
    );
  }
}
