import type {NextRequest} from "next/server";

const AURA_API_ORIGIN = "https://d3t1pbvtir1lj.cloudfront.net/api";
const FORWARDED_REQUEST_HEADERS = new Set([
  "accept",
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

function isAllowedTrialRoute(method: string, path: string) {
  if (method === "POST") return path === "web-trial/face-analysis/jobs";
  return (
    method === "GET"
    && /^web-trial\/face-analysis\/jobs\/[0-9a-f-]{36}$/i.test(path)
  );
}

async function webTrialClientId(request: NextRequest, secret: string) {
  const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const source = [
    request.headers.get("cf-connecting-ip") || forwardedFor || "unknown",
    request.headers.get("user-agent") || "unknown",
  ].join("|");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    {hash: "SHA-256", name: "HMAC"},
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(source)),
  );
  return Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function proxyAuraRequest(request: NextRequest, context: RouteContext) {
  const {path} = await context.params;
  const normalizedPath = path.map(encodeURIComponent).join("/");
  if (!isAllowedTrialRoute(request.method, normalizedPath)) {
    return Response.json(
      {data: null, error: {code: "NOT_FOUND", message: "요청 경로를 찾지 못했어요."}, meta: {}},
      {status: 404},
    );
  }

  const secret = process.env.AURA_WEB_TRIAL_API_KEY?.trim();
  if (!secret) {
    return Response.json(
      {
        data: null,
        error: {
          code: "WEB_TRIAL_UNAVAILABLE",
          message: "웹 얼굴 분석 체험을 잠시 이용할 수 없어요.",
        },
        meta: {},
      },
      {status: 503},
    );
  }

  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) {
    return Response.json(
      {data: null, error: {code: "ORIGIN_REJECTED", message: "요청 출처를 확인하지 못했어요."}, meta: {}},
      {status: 403},
    );
  }
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 7_500_000) {
    return Response.json(
      {data: null, error: {code: "REQUEST_TOO_LARGE", message: "사진 용량이 너무 커요."}, meta: {}},
      {status: 413},
    );
  }

  const upstreamUrl = new URL(
    `${AURA_API_ORIGIN}/${normalizedPath}`,
  );
  upstreamUrl.search = request.nextUrl.search;

  const headers = new Headers();
  for (const [key, value] of request.headers) {
    if (FORWARDED_REQUEST_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  }
  headers.set("X-Aura-Web-Trial-Key", secret);
  headers.set("X-Aura-Web-Trial-Client", await webTrialClientId(request, secret));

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
