import type {
  PhotoAnalysis,
  SpectrumAxis,
  StyleLane,
  StyleLook,
} from "./faceAnalysis";

// Browser requests remain same-origin. The server route adds the private
// web-trial credential before forwarding to the existing CloudFront/ECS
// backend, so the credential never reaches the browser.
const API_BASE_URL = "/api/aura";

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

type WebTrialJob = {
  errorCode?: string | null;
  errorMessage?: string | null;
  id?: string | null;
  result?: Record<string, unknown> | null;
  status?: "queued" | "processing" | "completed" | "failed" | null;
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

async function backendRequest<T>(
  path: string,
  init: Omit<RequestInit, "body"> & {body?: unknown} = {},
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}/${path.replace(/^\/+/, "")}`, {
    ...init,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    headers: {
      Accept: "application/json",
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
        ? "외부 AI 사진 처리 동의가 필요해요."
        : code === "WEB_TRIAL_RATE_LIMITED"
          ? "체험 횟수를 모두 사용했어요. 잠시 후 다시 시도해 주세요."
          : code === "WEB_TRIAL_BUSY"
            ? "현재 분석 요청이 많아요. 잠시 후 다시 시도해 주세요."
            : envelope?.error?.message || "AURA 서버 요청을 완료하지 못했어요.";
    throw new Error(message);
  }
  if (!envelope?.data) throw new Error("AURA 서버 응답이 비어 있어요.");
  return envelope.data;
}

async function normalizeAnalysisImage(blob: Blob): Promise<Blob> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = objectUrl;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error("사진 크기를 확인하지 못했어요.");
    }
    const maxEdge = 1_600;
    const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("사진 변환을 준비하지 못했어요.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const normalized = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", 0.86);
    });
    if (!normalized) throw new Error("사진을 분석용으로 변환하지 못했어요.");
    return normalized;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 32_768;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function sleep(milliseconds: number) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

export async function runBedrockFaceAnalysis(
  blob: Blob,
  onProgress: (progress: AnalysisProgress) => void,
) {
  onProgress("uploading");
  const normalized = await normalizeAnalysisImage(blob);
  if (normalized.size > 5_000_000) {
    throw new Error("분석용 사진은 5MB 이하로 준비해 주세요.");
  }
  const imageBase64 = await blobBase64(normalized);
  onProgress("queued");
  const {job} = await backendRequest<{job: WebTrialJob}>(
    "web-trial/face-analysis/jobs",
    {
      body: {
        consentAccepted: true,
        contentType: "image/jpeg",
        imageBase64,
      },
      method: "POST",
    },
  );
  if (!job.id) throw new Error("분석 작업 번호를 받지 못했어요.");

  const startedAt = Date.now();
  while (Date.now() - startedAt < 180_000) {
    await sleep(Date.now() - startedAt < 18_000 ? 2_000 : 3_000);
    const {job: current} = await backendRequest<{job: WebTrialJob}>(
      `web-trial/face-analysis/jobs/${job.id}`,
    );
    if (current.status === "failed") {
      throw new Error(current.errorMessage || "AI 얼굴 분석을 완료하지 못했어요.");
    }
    if (current.status === "completed" && current.result) {
      onProgress("completed");
      return {
        id: current.id,
        status: "completed",
        detailPayload: {result: current.result},
      } satisfies BackendAnalysisJob;
    }
    onProgress(Date.now() - startedAt > 18_000 ? "styling" : "analyzing");
  }
  throw new Error("분석 시간이 길어지고 있어요. 잠시 후 다시 시도해 주세요.");
}

type PersonalColorDefinition = {
  avoid: string[];
  good: string[];
  label: string;
};

const PERSONAL_COLOR_DEFINITIONS: Record<string, PersonalColorDefinition> = {
  spring_light: {
    label: "봄 라이트",
    good: ["#F6C7A9", "#F29D8F", "#F7DDA4", "#B8C98F", "#FFD2C4"],
    avoid: ["#5E4B72", "#243B63", "#762746", "#252936"],
  },
  spring_bright: {
    label: "봄 브라이트",
    good: ["#FF6F61", "#FFB000", "#35B7A0", "#9BCB3B", "#FF79A8"],
    avoid: ["#8B7D86", "#766A62", "#5E6371", "#8A6F79"],
  },
  spring_true: {
    label: "봄 트루",
    good: ["#F47C62", "#E9A23B", "#7FAF61", "#F4C15D", "#D98C68"],
    avoid: ["#6B557B", "#405D82", "#A9A4B2", "#4B4652"],
  },
  summer_light: {
    label: "여름 라이트",
    good: ["#E7BFCB", "#CBBDE5", "#BFD7EC", "#BFDCD3", "#D8C8C6"],
    avoid: ["#E0792F", "#8B4E27", "#A68B1D", "#181A22"],
  },
  summer_true: {
    label: "여름 트루",
    good: ["#C78EA3", "#9E96C5", "#7893B5", "#A95478", "#88B8B2"],
    avoid: ["#D98A35", "#9B5C2E", "#B59A32", "#3A2B26"],
  },
  summer_muted: {
    label: "여름 뮤트",
    good: ["#AD8290", "#A993A8", "#7D899E", "#94A395", "#9A8780"],
    avoid: ["#F18431", "#C49219", "#242731", "#8B3B2C"],
  },
  autumn_muted: {
    label: "가을 뮤트",
    good: ["#B57D65", "#8C8268", "#A28B6D", "#6F8A7C", "#9A7468"],
    avoid: ["#B8DAEE", "#E5BADC", "#8C7BC3", "#F4EFF7"],
  },
  autumn_true: {
    label: "가을 트루",
    good: ["#B85F3F", "#7D7B3B", "#C69A35", "#944C39", "#A47D55"],
    avoid: ["#B9D9F0", "#E9C7E4", "#8377C2", "#F5F0F8"],
  },
  autumn_deep: {
    label: "가을 딥",
    good: ["#563A2F", "#6B2E36", "#334F3B", "#31575A", "#A15C36"],
    avoid: ["#C6E2F1", "#F0CDE5", "#B9A7E0", "#F5EFE6"],
  },
  winter_bright: {
    label: "겨울 브라이트",
    good: ["#E5006D", "#2457D6", "#008D71", "#F4B8D2", "#171A22"],
    avoid: ["#C79E69", "#C67B48", "#9C945B", "#D9B98F"],
  },
  winter_true: {
    label: "겨울 트루",
    good: ["#C91F42", "#2749A5", "#A3267A", "#243553", "#D9E2EB"],
    avoid: ["#D0A46C", "#C67A42", "#A9A05F", "#E5C59D"],
  },
  winter_deep: {
    label: "겨울 딥",
    good: ["#611F3A", "#54304F", "#2E3443", "#1F3452", "#24483D"],
    avoid: ["#D4AA73", "#D18B53", "#AAA263", "#E8CDA9"],
  },
};

const PERSONAL_COLOR_ALIASES: Record<string, string> = {
  "봄 라이트": "spring_light",
  "봄 브라이트": "spring_bright",
  "봄 트루": "spring_true",
  "여름 라이트": "summer_light",
  "여름 쿨 라이트": "summer_light",
  "여름 트루": "summer_true",
  "여름 쿨": "summer_true",
  "여름 뮤트": "summer_muted",
  "가을 뮤트": "autumn_muted",
  "가을 트루": "autumn_true",
  "가을 딥": "autumn_deep",
  "겨울 브라이트": "winter_bright",
  "겨울 트루": "winter_true",
  "겨울 쿨": "winter_true",
  "겨울 딥": "winter_deep",
};

function personalColorKey(value: string) {
  const compact = value
    .trim()
    .toLowerCase()
    .replace(/방향/g, "")
    .replace(/[-\s]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (PERSONAL_COLOR_DEFINITIONS[compact]) return compact;
  const korean = value.replace(/방향/g, "").replace(/\s+/g, " ").trim();
  return PERSONAL_COLOR_ALIASES[korean] ?? null;
}

function normalizePersonalColorLabel(value: string, fallback: string) {
  const key = personalColorKey(value);
  return key ? PERSONAL_COLOR_DEFINITIONS[key].label : fallback;
}

function paletteFor(label: string) {
  const key = personalColorKey(label);
  return key ? PERSONAL_COLOR_DEFINITIONS[key] : null;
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
    description: text(raw.description, fallback.description),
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

  const rawToneLabel = text(
    result.personalColor,
    report.personalColor,
    personalColor.subtype,
    personalColor.season,
    local.tone.label,
  );
  const backendToneLabel = normalizePersonalColorLabel(rawToneLabel, local.tone.label);
  const rawToneSecondary = normalizePersonalColorLabel(text(
    personalColor.borderTone,
    local.tone.secondaryLabel,
  ), local.tone.secondaryLabel);
  const backendToneSecondary =
    rawToneSecondary && rawToneSecondary !== backendToneLabel
      ? rawToneSecondary
      : local.tone.secondaryLabel;
  // `colorAxes.confidence` is an AI-insight confidence, not the probability
  // that the user belongs to a particular personal-color class. Presenting it
  // beside the tone label made repeated values such as 53% look like a fixed
  // classification score. The web trial therefore keeps this as a qualitative
  // photo estimate until the backend exposes calibrated class probabilities.
  const toneConfidence = null;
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
      palette: palette?.good ?? local.tone.palette,
      avoidPalette: palette?.avoid ?? local.tone.avoidPalette,
      probabilities: [],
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
