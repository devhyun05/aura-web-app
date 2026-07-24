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
