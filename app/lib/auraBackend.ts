import type {
  PhotoAnalysis,
  SpectrumAxis,
  StyleLane,
  StyleLook,
} from "./faceAnalysis";

// Keep browser requests same-origin. The server route forwards only the
// authenticated AURA API calls to the existing CloudFront/ECS backend, so the
// production backend does not need a broad browser CORS policy.
const API_BASE_URL = "/api/aura";
const COGNITO_DOMAIN =
  "https://ap-northeast-2qmib9sdys.auth.ap-northeast-2.amazoncognito.com";
const COGNITO_CLIENT_ID = "4l7lgnscgj2ekujekc19np28sm";
const SESSION_KEY = "aura-report-web-session-v1";
const PKCE_KEY = "aura-report-web-pkce-v1";

export type SocialProvider = "Google" | "SignInWithApple";

export type AuraWebSession = {
  accessToken: string;
  expiresAt: number;
  idToken?: string;
};

type ApiEnvelope<T> = {
  data?: T | null;
  error?: {
    code?: string;
    details?: Record<string, unknown>;
    message?: string;
  } | null;
};

type BackendAnalysisJob = {
  analyzedAt?: string | null;
  createdAt?: string | null;
  detailPayload?: {
    request?: Record<string, unknown> | null;
    result?: Record<string, unknown> | null;
  } | null;
  errorMessage?: string | null;
  faceShape?: string | null;
  id?: string | null;
  personalColor?: string | null;
  recommendedMood?: string | null;
  shortSummary?: string | null;
  skinType?: string | null;
  status?: string | null;
  summary?: string | null;
  tags?: string[] | null;
  toneSummary?: string | null;
};

export type AnalysisProgress =
  | "uploading"
  | "queued"
  | "analyzing"
  | "styling"
  | "completed";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function record(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function text(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function base64Url(bytes: Uint8Array) {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Base64Url(value: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return base64Url(new Uint8Array(digest));
}

function redirectUri() {
  return `${window.location.origin}/`;
}

export function loadAuraSession(): AuraWebSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as AuraWebSession;
    if (
      !session.accessToken ||
      typeof session.expiresAt !== "number" ||
      session.expiresAt <= Date.now() + 30_000
    ) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return session;
  } catch {
    sessionStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export function clearAuraSession() {
  sessionStorage.removeItem(SESSION_KEY);
}

export async function beginAuraLogin(provider: SocialProvider) {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(64)));
  const challenge = await sha256Base64Url(verifier);
  const state = base64Url(crypto.getRandomValues(new Uint8Array(24)));
  sessionStorage.setItem(PKCE_KEY, JSON.stringify({state, verifier}));

  const url = new URL(`${COGNITO_DOMAIN}/oauth2/authorize`);
  url.search = new URLSearchParams({
    client_id: COGNITO_CLIENT_ID,
    code_challenge: challenge,
    code_challenge_method: "S256",
    identity_provider: provider,
    prompt: "select_account",
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
  }).toString();
  window.location.assign(url);
}

export async function completeAuraLogin(): Promise<AuraWebSession | null> {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");
  if (!code && !oauthError) return loadAuraSession();
  if (oauthError) {
    const description =
      url.searchParams.get("error_description") ?? "로그인을 완료하지 못했어요.";
    window.history.replaceState({}, "", redirectUri());
    throw new Error(description);
  }

  const rawPkce = sessionStorage.getItem(PKCE_KEY);
  sessionStorage.removeItem(PKCE_KEY);
  if (!rawPkce) throw new Error("로그인 확인 정보가 만료됐어요. 다시 로그인해 주세요.");
  const pkce = JSON.parse(rawPkce) as {state?: string; verifier?: string};
  if (!pkce.verifier || !pkce.state || pkce.state !== returnedState) {
    throw new Error("로그인 요청을 확인하지 못했어요. 다시 로그인해 주세요.");
  }

  const response = await fetch(`${COGNITO_DOMAIN}/oauth2/token`, {
    body: new URLSearchParams({
      client_id: COGNITO_CLIENT_ID,
      code,
      code_verifier: pkce.verifier,
      grant_type: "authorization_code",
      redirect_uri: redirectUri(),
    }),
    headers: {"Content-Type": "application/x-www-form-urlencoded"},
    method: "POST",
  });
  const payload = (await response.json()) as {
    access_token?: string;
    error_description?: string;
    expires_in?: number;
    id_token?: string;
  };
  if (!response.ok || !payload.access_token) {
    throw new Error(payload.error_description ?? "로그인 토큰을 받지 못했어요.");
  }
  const session: AuraWebSession = {
    accessToken: payload.access_token,
    expiresAt: Date.now() + (payload.expires_in ?? 3600) * 1000,
    idToken: payload.id_token,
  };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  window.history.replaceState({}, "", redirectUri());
  return session;
}

async function backendRequest<T>(
  path: string,
  session: AuraWebSession,
  init: Omit<RequestInit, "body"> & {body?: unknown} = {},
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}/${path.replace(/^\/+/, "")}`, {
    ...init,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${session.accessToken}`,
      ...(init.body === undefined ? {} : {"Content-Type": "application/json"}),
      ...init.headers,
    },
  });
  let envelope: ApiEnvelope<T> | null = null;
  try {
    envelope = (await response.json()) as ApiEnvelope<T>;
  } catch {
    // The localized error below is more useful than a JSON parsing error.
  }
  if (!response.ok || envelope?.error) {
    const code = envelope?.error?.code;
    const message =
      code === "AI_DATA_CONSENT_REQUIRED"
        ? "외부 AI 처리 동의가 필요해요."
        : response.status === 401
          ? "로그인이 만료됐어요. 다시 로그인해 주세요."
          : envelope?.error?.message || "AURA 서버 요청을 완료하지 못했어요.";
    throw new Error(message);
  }
  if (!envelope?.data) throw new Error("AURA 서버 응답이 비어 있어요.");
  return envelope.data;
}

export async function readAiConsent(session: AuraWebSession) {
  const response = await backendRequest<{
    consent: {accepted?: boolean; version?: string};
  }>("privacy/ai-consent", session);
  return response.consent.accepted === true;
}

export async function acceptAiConsent(session: AuraWebSession) {
  const response = await backendRequest<{
    consent: {accepted?: boolean; version?: string};
  }>("privacy/ai-consent", session, {
    body: {accepted: true},
    method: "PUT",
  });
  return response.consent.accepted === true;
}

async function imageDimensions(blob: Blob) {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      const dimensions = {height: bitmap.height, width: bitmap.width};
      bitmap.close();
      return dimensions;
    } catch {
      // Older iOS Safari versions can expose createImageBitmap but still fail
      // for HEIC-derived or camera JPEG blobs. Fall through to HTMLImageElement.
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = objectUrl;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error("사진 크기를 확인하지 못했어요.");
    }
    return {height: image.naturalHeight, width: image.naturalWidth};
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function uploadCapture(blob: Blob, session: AuraWebSession) {
  const {height, width} = await imageDimensions(blob);
  const contentType = blob.type || "image/jpeg";
  const {upload} = await backendRequest<{
    upload: {
      bucket: string;
      cacheControl?: string | null;
      cdnUrl?: string | null;
      contentType: string;
      headers?: Record<string, string> | null;
      method: "PUT";
      objectKey: string;
      uploadId: string;
      uploadUrl: string;
    };
  }>("media/presigned-upload", session, {
    body: {
      byteSize: blob.size,
      contentType,
      height,
      mediaKind: "capture",
      originalFilename: `aura-web-${Date.now()}.jpg`,
      source: "camera",
      width,
    },
    method: "POST",
  });

  const uploadResponse = await fetch(upload.uploadUrl, {
    body: blob,
    headers:
      upload.headers && Object.keys(upload.headers).length > 0
        ? upload.headers
        : {
            ...(upload.cacheControl ? {"Cache-Control": upload.cacheControl} : {}),
            "Content-Type": contentType,
          },
    method: upload.method,
  });
  if (!uploadResponse.ok) {
    throw new Error("얼굴 사진 업로드를 완료하지 못했어요. 다시 시도해 주세요.");
  }

  const {media} = await backendRequest<{
    media: {
      bucket: string;
      cdnUrl?: string | null;
      id: string;
      objectKey: string;
    };
  }>("media/complete-upload", session, {
    body: {uploadId: upload.uploadId},
    method: "POST",
  });
  const {photoCapture} = await backendRequest<{
    photoCapture: {id: string};
  }>("photo-captures", session, {
    body: {
      captureType: "face_analysis",
      devicePayload: {
        height,
        originalFilename: `aura-web-${Date.now()}.jpg`,
        sourceUri: "web-camera",
        width,
      },
      mediaId: media.id,
      source: "camera",
    },
    method: "POST",
  });

  return {contentType, media, photoCaptureId: photoCapture.id};
}

function sleep(milliseconds: number) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

export async function runBedrockFaceAnalysis(
  blob: Blob,
  session: AuraWebSession,
  onProgress: (progress: AnalysisProgress) => void,
) {
  onProgress("uploading");
  const capture = await uploadCapture(blob, session);
  onProgress("queued");
  const {job} = await backendRequest<{job: BackendAnalysisJob}>(
    "analysis/jobs",
    session,
    {
      body: {
        environmentLabel: "웹 QR 체험",
        photoCaptureId: capture.photoCaptureId,
        previewMediaId: capture.media.id,
        reportTitle: "맞춤 분석 보고서",
        requestPayload: {
          bucket: capture.media.bucket,
          contentType: capture.contentType,
          objectKey: capture.media.objectKey,
          source: "camera",
          task: "face_makeup_recommendation_report_v1",
        },
        runImmediately: true,
        sourceMediaId: capture.media.id,
        title: "AI 맞춤 메이크업 분석",
      },
      method: "POST",
    },
  );
  if (!job.id) throw new Error("분석 작업 번호를 받지 못했어요.");

  const startedAt = Date.now();
  while (Date.now() - startedAt < 180_000) {
    await sleep(Date.now() - startedAt < 18_000 ? 2_000 : 3_000);
    const {report} = await backendRequest<{report: BackendAnalysisJob}>(
      `analysis/reports/${job.id}?clientElapsedMs=${Date.now() - startedAt}`,
      session,
    );
    if (report.status === "failed") {
      throw new Error(report.errorMessage || "AI 얼굴 분석을 완료하지 못했어요.");
    }
    if (report.status === "completed") {
      onProgress("completed");
      return report;
    }
    const result = record(report.detailPayload?.result);
    const faceV2 = record(result.faceAnalysisV2);
    const pipeline = record(faceV2.pipeline);
    const consulting = record(pipeline.aiConsulting);
    onProgress(consulting.status === "processing" ? "styling" : "analyzing");
  }
  throw new Error("분석 시간이 길어지고 있어요. 잠시 후 다시 시도해 주세요.");
}

const DEFAULT_PALETTES: Record<string, {avoid: string[]; good: string[]}> = {
  spring: {
    good: ["#F4C4A6", "#E99D83", "#D9836D", "#F4D9A8", "#A7B58B"],
    avoid: ["#6D4A79", "#334B74", "#8A2F55", "#1F2738"],
  },
  summer: {
    good: ["#D8B5BE", "#B9879D", "#9A86A8", "#C9D4E4", "#8C9AAF"],
    avoid: ["#E38131", "#8C532E", "#B29A26", "#191A20"],
  },
  autumn: {
    good: ["#C69B7B", "#A96F58", "#845844", "#B49A72", "#7E8264"],
    avoid: ["#B6D7ED", "#E7B8D6", "#887AC0", "#F6EFF7"],
  },
  winter: {
    good: ["#76445C", "#9C4968", "#3E4255", "#B06B83", "#D9CBD8"],
    avoid: ["#C9A36A", "#C87843", "#A49A58", "#E4C39A"],
  },
};

function paletteFor(label: string) {
  const normalized = label.toLowerCase();
  if (normalized.includes("봄") || normalized.includes("spring")) return DEFAULT_PALETTES.spring;
  if (normalized.includes("가을") || normalized.includes("autumn")) return DEFAULT_PALETTES.autumn;
  if (normalized.includes("겨울") || normalized.includes("winter")) return DEFAULT_PALETTES.winter;
  return DEFAULT_PALETTES.summer;
}

function backendAxis(value: unknown, fallback: SpectrumAxis): SpectrumAxis {
  const raw = record(value);
  const normalized = numberValue(raw.value);
  const key = text(raw.key).toLowerCase();
  const axisLabel =
    {
      clarity: "선명도",
      contrast: "대비감",
      maturity: "성숙도",
      softness: "부드러움",
      vividness: "생동감",
      warmth: "온도감",
    }[key] ?? fallback.label;
  return {
    label: axisLabel,
    left: text(raw.leftLabel, fallback.left),
    right: text(raw.rightLabel, fallback.right),
    value:
      normalized === null
        ? fallback.value
        : clamp((normalized + 1) / 2, 0.04, 0.96),
  };
}

const LOOK_CATEGORY: Record<string, string> = {
  base: "베이스",
  blush: "치크",
  brow: "눈썹",
  eyeliner: "아이라인",
  eyeshadow: "아이",
  lip: "립",
};

function mapLook(value: unknown, fallback: StyleLook, chip: string): StyleLook {
  const raw = record(value);
  const rows = Array.isArray(raw.rows)
    ? raw.rows
        .map((item) => {
          const row = record(item);
          const category = text(row.category);
          const title = text(row.note);
          if (!category || !title) return null;
          return {
            category: LOOK_CATEGORY[category] ?? category,
            title,
            why: text(row.why),
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
    : [];
  return {
    chip,
    title: text(raw.title, raw.subtitle, fallback.title),
    rows: rows.length >= 4 ? rows : fallback.rows,
  };
}

function mapStyleLanes(
  consulting: Record<string, unknown>,
  fallback: StyleLane[],
): StyleLane[] {
  const color = record(consulting.colorAndProduct);
  const hair = record(consulting.hair);
  const fashion = record(consulting.fashion);
  const inputs = [
    {chip: "BALANCE", source: color, fallback: fallback[0]},
    {chip: "YOUTHFUL", source: hair, fallback: fallback[1]},
    {chip: "ACCENT", source: fashion, fallback: fallback[2]},
  ];
  return inputs.map(({chip, source, fallback: fallbackLane}) => ({
    chip,
    title: text(source.summary, fallbackLane.title),
    description: text(source.description, source.summary, fallbackLane.description),
    moves:
      Array.isArray(source.items) && source.items.length >= 3
        ? source.items.slice(0, 3).map((item, index) => ({
            region: ["포인트", "조화", "마무리"][index],
            note: text(item),
          }))
        : fallbackLane.moves,
  }));
}

export function mapBedrockReport(
  report: BackendAnalysisJob,
  local: PhotoAnalysis,
): PhotoAnalysis {
  const result = record(report.detailPayload?.result);
  const faceV2 = record(result.faceAnalysisV2);
  const derived = record(faceV2.derived);
  const perception = record(faceV2.perception);
  const consulting = record(faceV2.consulting);
  const faceShape = record(derived.faceShape);
  const vertical = record(derived.verticalBalance);
  const colorAxes = record(derived.colorAxes);
  const skinColor = record(derived.skinColor);
  const personalColor = record(perception.personalColor);
  const impressionNotes = record(result.impressionNotes);
  const rawImpressionAxes = Array.isArray(impressionNotes.axes)
    ? impressionNotes.axes
    : Array.isArray(perception.impressionAxes)
      ? perception.impressionAxes
      : [];
  const impressionAxes = Array.from({length: 3}, (_, index) => {
    const fallback = local.impression.axes[index] ?? local.impression.axes[0];
    const raw = rawImpressionAxes[index];
    return raw ? backendAxis(raw, fallback) : fallback;
  });
  const impressionKeywords = Array.isArray(impressionNotes.keywords)
    ? impressionNotes.keywords.filter((item): item is string => typeof item === "string").slice(0, 4)
    : Array.isArray(consulting.tags)
      ? consulting.tags.filter((item): item is string => typeof item === "string").slice(0, 4)
      : local.impression.keywords;

  const backendToneLabel = text(
    result.personalColor,
    report.personalColor,
    personalColor.subtype,
    personalColor.season,
    local.tone.label,
  );
  const rawToneSecondary = text(
    personalColor.borderTone,
    local.tone.secondaryLabel,
  );
  const backendToneSecondary =
    rawToneSecondary && rawToneSecondary !== backendToneLabel
      ? rawToneSecondary
      : local.tone.secondaryLabel;
  const toneConfidence = Math.round(
    clamp((numberValue(colorAxes.confidence) ?? local.tone.confidence / 100) * 100, 0, 100),
  );
  const palette = paletteFor(backendToneLabel);
  const profile = record(faceV2.faceProfile);
  const metricAxis = (key: string, fallback: SpectrumAxis) => {
    const metric = record(profile[key]);
    const raw = numberValue(metric.value);
    return {
      ...fallback,
      value: raw === null ? fallback.value : clamp((raw + 1) / 2, 0.04, 0.96),
    };
  };
  const toneAxes = [
    metricAxis("personalColor.axes.temperature", local.tone.axes[0]),
    metricAxis("personalColor.axes.value", local.tone.axes[1]),
    metricAxis("personalColor.axes.chroma", local.tone.axes[2]),
    metricAxis("personalColor.axes.contrast", local.tone.axes[3]),
  ];

  const regionNotes = record(result.regionNotes);
  const regionEntries = [
    ["눈·눈썹", record(regionNotes.upper), record(derived.eyeBrow)],
    ["중안부", record(regionNotes.mid), record(derived.cheekboneAndEline)],
    ["코·입술", record(regionNotes.lower), record(derived.nosePhiltrumLips)],
    ["턱선", record(regionNotes.jaw), record(derived.faceShape)],
  ] as const;
  const features = regionEntries.map(([title, note, insight], index) => ({
    title,
    value: text(note.insight, insight.label, local.features[index]?.value),
    description: text(
      note.recommendation,
      note.evidence,
      insight.description,
      local.features[index]?.description,
    ),
  }));

  const skinPerception = record(result.skinPerception);
  const skinLabels: Array<[string, string]> = [
    ["texture", "피부결"],
    ["pores", "모공 표현"],
    ["sebumDryness", "유·수분 인상"],
    ["shineDistribution", "광택 분포"],
    ["shineType", "광택 유형"],
    ["pigmentation", "색소 표현"],
    ["redness", "붉은기"],
    ["darkCircles", "눈 밑 음영"],
    ["toneUniformity", "톤 균일도"],
  ];
  const skin = skinLabels.map(([key, heading], index) => {
    const item = record(skinPerception[key]);
    return {
      heading,
      label: text(item.label, local.skin[index]?.label),
      description: text(item.description, local.skin[index]?.description),
    };
  });

  const stylingLooks = record(result.stylingLooks);
  const v2StylingLooks = record(consulting.stylingLooks);
  const natural = record(stylingLooks.natural);
  const glam = record(stylingLooks.glam);
  const looks = {
    natural: mapLook(
      Object.keys(natural).length ? natural : v2StylingLooks.natural,
      local.looks.natural,
      "NATURAL LOOK",
    ),
    glam: mapLook(
      Object.keys(glam).length ? glam : v2StylingLooks.glam,
      local.looks.glam,
      "GLAM LOOK",
    ),
  };
  const guideline = record(result.makeupGuideline);
  const consultingMakeup = record(consulting.makeup);
  const guide = (key: string, fallback: string) =>
    text(guideline[key], consultingMakeup[key], fallback);

  const lowerMetric = record(profile["verticalThirds.lowerNormalized"]);
  const lowerRatio = numberValue(lowerMetric.value);
  const backendFaceShapeLabel = text(
    faceShape.label,
    result.faceShape,
    report.faceShape,
    local.faceShape.label,
  );
  const backendFaceShapeDescription = text(
    faceShape.description,
    local.faceShape.description,
  );

  return {
    ...local,
    headline: text(
      result.shortSummary,
      report.shortSummary,
      consulting.shortSummary,
      `${backendFaceShapeLabel}의 맞춤 밸런스`,
    ),
    summary: text(
      result.summary,
      report.summary,
      consulting.summary,
      local.summary,
    ),
    faceShape: {
      label: backendFaceShapeLabel,
      description: backendFaceShapeDescription,
    },
    vertical: {
      upper: null,
      middle: 1,
      lower: lowerRatio === null ? local.vertical.lower : Number(lowerRatio.toFixed(2)),
      description: text(vertical.description, local.vertical.description),
    },
    tone: {
      ...local.tone,
      label: backendToneLabel,
      secondaryLabel: backendToneSecondary,
      confidence: toneConfidence,
      description: text(
        colorAxes.description,
        skinColor.description,
        result.toneSummary,
        report.toneSummary,
        local.tone.description,
      ),
      palette: palette.good,
      avoidPalette: palette.avoid,
      probabilities: [
        {label: backendToneLabel, ratio: toneConfidence / 100},
        {
          label: backendToneSecondary,
          ratio: Math.max(0.08, (1 - toneConfidence / 100) * 0.62),
        },
      ],
      axes: toneAxes,
    },
    features,
    impression: {
      axes: impressionAxes.length > 0 ? impressionAxes : local.impression.axes,
      keywords: impressionKeywords.length > 0 ? impressionKeywords : local.impression.keywords,
      paragraph: text(
        impressionNotes.paragraph,
        record(record(perception.gestalt).overallMood).description,
        local.impression.paragraph,
      ),
    },
    skin,
    looks,
    styleLanes: mapStyleLanes(consulting, local.styleLanes),
    makeup: [
      {
        title: "베이스",
        description: text(
          result.baseMakeupGuide,
          consultingMakeup.base,
          local.makeup[0].description,
        ),
      },
      {title: "아이", description: guide("eyeshadow", local.makeup[1].description)},
      {title: "치크", description: guide("blush", local.makeup[2].description)},
      {title: "립", description: guide("lip", local.makeup[3].description)},
    ],
  };
}
