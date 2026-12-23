import { NextResponse, type NextRequest } from "next/server";

/** Refuses addresses with an invisible character (%00) that only attack programs send and the database can't store. */
export function proxy(request: NextRequest) {
  return request.url.includes("%00") ? new NextResponse("Bad request", { status: 400 }) : NextResponse.next();
}

export const config = { matcher: "/((?!_next/).*)" };
