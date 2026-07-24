import type {NextRequest} from "next/server";

const AURA_API_ORIGIN = "https://d3t1pbvtir1lj.cloudfront.net/api";
const FORWARDED_REQUEST_HEADERS = new Set([
  "accept",
  "authorization",
  "content-type",
]);
const FORWARDED_RESPONSE_HEADERS = new Set([
  "cache-control",
  "content-type",
  "etag",
  "retry-after",
]);

type RouteContext = {
  params: Promise<{path: string[]}>;
};

async function proxyAuraRequest(request: NextRequest, context: RouteContext) {
  const {path} = await context.params;
  const upstreamUrl = new URL(
    `${AURA_API_ORIGIN}/${path.map(encodeURIComponent).join("/")}`,
  );
  upstreamUrl.search = request.nextUrl.search;

  const headers = new Headers();
  for (const [key, value] of request.headers) {
    if (FORWARDED_REQUEST_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const response = await fetch(upstreamUrl, {
    body: hasBody ? await request.arrayBuffer() : undefined,
    headers,
    method: request.method,
    redirect: "manual",
  });

  const responseHeaders = new Headers();
  for (const [key, value] of response.headers) {
    if (FORWARDED_RESPONSE_HEADERS.has(key.toLowerCase())) {
      responseHeaders.set(key, value);
    }
  }
  responseHeaders.set("Cache-Control", "no-store");

  return new Response(response.body, {
    headers: responseHeaders,
    status: response.status,
    statusText: response.statusText,
  });
}

export const dynamic = "force-dynamic";

export const GET = proxyAuraRequest;
export const POST = proxyAuraRequest;
export const PUT = proxyAuraRequest;
export const PATCH = proxyAuraRequest;
export const DELETE = proxyAuraRequest;
