import {
  classifyPersonalColorPhoto,
  type RgbColor,
} from "./personalColorClassifier";

export type FacePoint = {
  x: number;
  y: number;
  z?: number;
};

export type FeatureInsight = {
  title: string;
  value: string;
  description: string;
};

export type MakeupGuide = {
  title: string;
  description: string;
};

export type SpectrumAxis = {
  label: string;
  left: string;
  right: string;
  value: number;
};

export type LookRow = {
  category: string;
  title: string;
  why: string;
};

export type StyleLook = {
  chip: string;
  title: string;
  description: string;
  rows: LookRow[];
};

export type StyleLane = {
  chip: string;
  title: string;
  description: string;
  moves: Array<{region: string; note: string}>;
};

export type PhotoAnalysis = {
  landmarks: FacePoint[];
  headline: string;
  summary: string;
  faceShape: {
    label: string;
    description: string;
  };
  vertical: {
    upper: null;
    middle: number;
    lower: number;
    description: string;
  };
  tone: {
    label: string;
    secondaryLabel: string;
    temperature: string;
    brightness: string;
    confidence: number | null;
    description: string;
    palette: string[];
    avoidPalette: string[];
    probabilities: Array<{label: string; ratio: number}>;
    axes: SpectrumAxis[];
  };
  quality: {
    score: number;
    brightness: number;
    faceCoverage: number;
    warnings: string[];
  };
  features: FeatureInsight[];
  impression: {
    axes: SpectrumAxis[];
    keywords: string[];
    paragraph: string;
  };
  skin: Array<{
    heading: string;
    label: string;
    description: string;
  }>;
  looks: {
    natural: StyleLook;
    glam: StyleLook;
  };
  styleLanes: StyleLane[];
  makeup: MakeupGuide[];
};

export type FaceGuideAssessment = {
  ready: boolean;
  status:
    | "loading"
    | "no-face"
    | "multiple-faces"
    | "too-far"
    | "too-close"
    | "off-center"
    | "tilted"
    | "ready";
  message: string;
  landmarks: FacePoint[];
};

type DetectionResult = {
  faceLandmarks: FacePoint[][];
};

type FaceLandmarkerLike = {
  detect: (image: HTMLImageElement) => DetectionResult;
  detectForVideo: (
    video: HTMLVideoElement,
    timestamp: number,
  ) => DetectionResult;
};

const FACE_BOUNDARY_INDICES = [
  10, 109, 67, 103, 54, 21, 162, 127, 234, 93, 132, 58, 172, 136, 150,
  149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454,
  356, 389, 251, 284, 332, 297, 338,
] as const;

const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

let filesetPromise: Promise<unknown> | null = null;
let imageLandmarkerPromise: Promise<FaceLandmarkerLike> | null = null;
let videoLandmarkerPromise: Promise<FaceLandmarkerLike> | null = null;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function distance(
  a: FacePoint,
  b: FacePoint,
  width: number,
  height: number,
) {
  return Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
}

function average(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

function standardDeviation(values: number[]) {
  const mean = average(values);
  return Math.sqrt(average(values.map((value) => (value - mean) ** 2)));
}

async function getFileset() {
  if (!filesetPromise) {
    filesetPromise = import("@mediapipe/tasks-vision").then(
      ({FilesetResolver}) => FilesetResolver.forVisionTasks(WASM_URL),
    );
  }
  return filesetPromise;
}

async function createLandmarker(runningMode: "IMAGE" | "VIDEO") {
  const {FaceLandmarker} = await import("@mediapipe/tasks-vision");
  const vision = await getFileset();
  const options = {
    baseOptions: {
      modelAssetPath: MODEL_URL,
      delegate: "GPU" as const,
    },
    runningMode,
    numFaces: 2,
    minFaceDetectionConfidence: 0.45,
    minFacePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
  };

  try {
    return (await FaceLandmarker.createFromOptions(
      vision as Parameters<typeof FaceLandmarker.createFromOptions>[0],
      options,
    )) as FaceLandmarkerLike;
  } catch {
    return (await FaceLandmarker.createFromOptions(
      vision as Parameters<typeof FaceLandmarker.createFromOptions>[0],
      {
        ...options,
        baseOptions: {
          modelAssetPath: MODEL_URL,
          delegate: "CPU",
        },
      },
    )) as FaceLandmarkerLike;
  }
}

async function getImageLandmarker() {
  if (!imageLandmarkerPromise) {
    imageLandmarkerPromise = createLandmarker("IMAGE");
  }
  return imageLandmarkerPromise;
}

async function getVideoLandmarker() {
  if (!videoLandmarkerPromise) {
    videoLandmarkerPromise = createLandmarker("VIDEO");
  }
  return videoLandmarkerPromise;
}

export async function preloadFaceAnalyzer(): Promise<void> {
  await getImageLandmarker();
}

export async function preloadCameraFaceGuide(): Promise<void> {
  await getVideoLandmarker();
}

export async function assessCameraFrame(
  video: HTMLVideoElement,
  timestamp: number,
): Promise<FaceGuideAssessment> {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    return {
      ready: false,
      status: "loading",
      message: "카메라를 준비하고 있어요",
      landmarks: [],
    };
  }

  const landmarker = await getVideoLandmarker();
  const result = landmarker.detectForVideo(video, timestamp);
  if (result.faceLandmarks.length > 1) {
    return {
      ready: false,
      status: "multiple-faces",
      message: "한 명만 화면에 들어오게 해 주세요",
      landmarks: result.faceLandmarks[0] ?? [],
    };
  }
  const points = result.faceLandmarks[0] ?? [];
  if (points.length === 0) {
    return {
      ready: false,
      status: "no-face",
      message: "얼굴을 타원 안에 맞춰 주세요",
      landmarks: [],
    };
  }

  const boundaryPoints = FACE_BOUNDARY_INDICES
    .map((index) => points[index])
    .filter((point): point is FacePoint => Boolean(point));
  const measuredPoints = boundaryPoints.length > 20 ? boundaryPoints : points;
  const xs = measuredPoints.map((point) => point.x);
  const ys = measuredPoints.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const width = maxX - minX;
  const height = maxY - minY;
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const eyeTilt = Math.abs((points[33]?.y ?? 0) - (points[263]?.y ?? 0));
  const eyeDistance = Math.max(
    0.001,
    Math.abs((points[263]?.x ?? 0) - (points[33]?.x ?? 0)),
  );
  const eyeCenterX = ((points[33]?.x ?? centerX) + (points[263]?.x ?? centerX)) / 2;
  const noseOffset = Math.abs((points[1]?.x ?? centerX) - eyeCenterX) / eyeDistance;

  if (height < 0.3 || width < 0.21) {
    return {
      ready: false,
      status: "too-far",
      message: "조금 더 가까이 와 주세요",
      landmarks: points,
    };
  }
  if (height > 0.82 || width > 0.7) {
    return {
      ready: false,
      status: "too-close",
      message: "조금만 뒤로 이동해 주세요",
      landmarks: points,
    };
  }
  if (
    minX < 0.06
    || maxX > 0.94
    || minY < 0.04
    || maxY > 0.96
    || Math.abs(centerX - 0.5) > 0.11
    || Math.abs(centerY - 0.5) > 0.13
  ) {
    const horizontal = centerX < 0.39
      ? "화면 왼쪽으로 조금 이동해 주세요"
      : centerX > 0.61
        ? "화면 오른쪽으로 조금 이동해 주세요"
        : "";
    const vertical = centerY < 0.37
      ? "얼굴을 조금 아래로 내려 주세요"
      : centerY > 0.63
        ? "얼굴을 조금 위로 올려 주세요"
        : "";
    return {
      ready: false,
      status: "off-center",
      message: horizontal || vertical || "얼굴 전체를 타원 안에 맞춰 주세요",
      landmarks: points,
    };
  }
  if (eyeTilt / eyeDistance > 0.13 || noseOffset > 0.24) {
    return {
      ready: false,
      status: "tilted",
      message: "고개를 정면으로 맞춰 주세요",
      landmarks: points,
    };
  }

  return {
    ready: true,
    status: "ready",
    message: "촬영 준비가 됐어요",
    landmarks: points,
  };
}

function readImageStats(image: HTMLImageElement, points: FacePoint[]) {
  const maxSide = 720;
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", {willReadFrequently: true});
  if (!context) {
    return {
      brightness: 0.6,
      contrast: 0.16,
      skin: {r: 190, g: 150, b: 130},
      skinLuminanceSpread: 0.06,
      hair: null,
      lip: null,
    };
  }
  context.drawImage(image, 0, 0, width, height);
  const frame = context.getImageData(0, 0, width, height).data;

  const luminances: number[] = [];
  const stride = Math.max(1, Math.floor((width * height) / 14000));
  for (let pixel = 0; pixel < width * height; pixel += stride) {
    const index = pixel * 4;
    luminances.push(
      (0.2126 * frame[index] +
        0.7152 * frame[index + 1] +
        0.0722 * frame[index + 2]) /
        255,
    );
  }

  type ColorSample = {
    r: number;
    g: number;
    b: number;
    luminance: number;
  };
  const pixel = (x: number, y: number): ColorSample | null => {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || py < 0 || px >= width || py >= height) return null;
    const index = (py * width + px) * 4;
    const r = frame[index];
    const g = frame[index + 1];
    const b = frame[index + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    // iOS AURAPersonalColorAnalyzer와 동일한 specular 제외 규칙.
    if (min >= 230 && max - min <= 20) return null;
    return {
      r,
      g,
      b,
      luminance: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255,
    };
  };
  const meanColor = (region: ColorSample[]) =>
    region.length < 8
      ? null
      : {
          r: average(region.map((sample) => sample.r)),
          g: average(region.map((sample) => sample.g)),
          b: average(region.map((sample) => sample.b)),
        } satisfies RgbColor;
  const clusterCenter = (indices: number[]) => {
    const cluster = indices
      .map((index) => points[index])
      .filter((point): point is FacePoint => Boolean(point));
    if (cluster.length === 0) return null;
    return {
      x: average(cluster.map((point) => point.x)),
      y: average(cluster.map((point) => point.y)),
    };
  };

  const faceWidthNormalized = Math.abs(
    (points[454]?.x ?? 0.65) - (points[234]?.x ?? 0.35),
  );
  const skinClusters = [
    [50, 101, 118, 119, 205, 36],
    [280, 330, 347, 348, 425, 266],
    [10, 151, 9, 107, 336],
  ];
  const samples: ColorSample[] = [];
  const skinRadiusX = Math.max(3, faceWidthNormalized * width * 0.045);
  const skinRadiusY = Math.max(3, faceWidthNormalized * height * 0.045);
  for (const indices of skinClusters) {
    const center = clusterCenter(indices);
    if (!center) continue;
    for (let gy = 0; gy < 21; gy += 1) {
      for (let gx = 0; gx < 21; gx += 1) {
        const fx = (gx / 20) * 2 - 1;
        const fy = (gy / 20) * 2 - 1;
        if (fx * fx + fy * fy > 1) continue;
        const sample = pixel(
          center.x * width + fx * skinRadiusX,
          center.y * height + fy * skinRadiusY,
        );
        if (sample) samples.push(sample);
      }
    }
  }

  const skin =
    meanColor(samples) ?? {r: 190, g: 150, b: 130};
  const skinLuminance =
    (0.2126 * skin.r + 0.7152 * skin.g + 0.0722 * skin.b) / 255;

  // iOS와 동일하게 이마 위 face-width 기반 직사각형에서 머리색을 구한다.
  const hairSamples: ColorSample[] = [];
  const foreheadTop = points[10];
  const faceLeft = points[234];
  const faceRight = points[454];
  if (foreheadTop && faceLeft && faceRight) {
    const centerX = (faceLeft.x + faceRight.x) / 2;
    for (let gy = 0; gy < 24; gy += 1) {
      for (let gx = 0; gx < 40; gx += 1) {
        const nx =
          centerX -
          0.5 * faceWidthNormalized +
          faceWidthNormalized * ((gx + 0.5) / 40);
        const ny =
          foreheadTop.y -
          0.5 * faceWidthNormalized +
          0.45 * faceWidthNormalized * ((gy + 0.5) / 24);
        const sample = pixel(nx * width, ny * height);
        if (
          sample &&
          Math.max(sample.r, sample.g, sample.b) < 242 &&
          sample.luminance < skinLuminance - 0.055
        ) {
          hairSamples.push(sample);
        }
      }
    }
  }
  const hair = meanColor(hairSamples);

  // iOS와 동일한 외곽 입술 폴리곤에서 안쪽 입술(치아·입안)을 제외한다.
  const outerLipIndices = [
    61, 146, 91, 181, 84, 17, 314, 405, 321, 375,
    291, 409, 270, 269, 267, 0, 37, 39, 40, 185,
  ];
  const innerLipIndices = [
    78, 95, 88, 178, 87, 14, 317, 402, 318, 324,
    308, 415, 310, 311, 312, 13, 82, 81, 80, 191,
  ];
  const outerLip = outerLipIndices
    .map((index) => points[index])
    .filter((point): point is FacePoint => Boolean(point));
  const innerLip = innerLipIndices
    .map((index) => points[index])
    .filter((point): point is FacePoint => Boolean(point));
  const isInside = (polygon: FacePoint[], x: number, y: number) => {
    let inside = false;
    for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
      const a = polygon[index];
      const b = polygon[previous];
      if (
        (a.y > y) !== (b.y > y) &&
        x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x
      ) {
        inside = !inside;
      }
    }
    return inside;
  };
  const lipSamples: ColorSample[] = [];
  if (outerLip.length === outerLipIndices.length && innerLip.length === innerLipIndices.length) {
    const minX = Math.min(...outerLip.map((point) => point.x));
    const maxX = Math.max(...outerLip.map((point) => point.x));
    const minY = Math.min(...outerLip.map((point) => point.y));
    const maxY = Math.max(...outerLip.map((point) => point.y));
    for (let gy = 0; gy < 40; gy += 1) {
      for (let gx = 0; gx < 48; gx += 1) {
        const nx = minX + (maxX - minX) * ((gx + 0.5) / 48);
        const ny = minY + (maxY - minY) * ((gy + 0.5) / 40);
        if (!isInside(outerLip, nx, ny) || isInside(innerLip, nx, ny)) continue;
        const sample = pixel(nx * width, ny * height);
        if (sample) lipSamples.push(sample);
      }
    }
  }
  const lip = meanColor(lipSamples);

  return {
    brightness: average(luminances),
    contrast: standardDeviation(luminances),
    skin,
    hair,
    lip,
    skinLuminanceSpread: standardDeviation(
      samples.map((sample) => sample.luminance),
    ),
  };
}

function buildTone(
  skin: RgbColor,
  hair: RgbColor | null,
  lip: RgbColor | null,
  frameBrightness: number,
) {
  return classifyPersonalColorPhoto({
    skin,
    hair,
    lip,
    frameBrightness,
  });
}

function buildFaceShape(
  points: FacePoint[],
  width: number,
  height: number,
) {
  const faceHeight = distance(points[10], points[152], width, height);
  const faceWidth = distance(points[234], points[454], width, height);
  const jawWidth = distance(points[172], points[397], width, height);
  const foreheadWidth = distance(points[127], points[356], width, height);
  const aspect = faceHeight / Math.max(faceWidth, 1);
  const jawRatio = jawWidth / Math.max(faceWidth, 1);
  const foreheadRatio = foreheadWidth / Math.max(faceWidth, 1);

  if (foreheadRatio - jawRatio > 0.09) {
    return {
      label: "하트형에 가까운 균형",
      description:
        "이마 쪽의 폭이 비교적 또렷하고 턱선으로 갈수록 섬세하게 모이는 흐름이 보여요.",
      aspect,
      jawRatio,
    };
  }
  if (jawRatio > 0.84 && aspect < 1.36) {
    return {
      label: "각진형에 가까운 균형",
      description:
        "광대와 턱선의 폭이 안정적으로 이어져 단정하고 또렷한 인상을 만들어요.",
      aspect,
      jawRatio,
    };
  }
  if (aspect > 1.48) {
    return {
      label: "긴형에 가까운 균형",
      description:
        "가로 폭보다 세로 흐름이 강조되어 차분하고 세련된 인상이 먼저 보여요.",
      aspect,
      jawRatio,
    };
  }
  if (aspect < 1.25) {
    return {
      label: "둥근형에 가까운 균형",
      description:
        "가로와 세로 비율 차이가 크지 않고 턱선이 부드럽게 이어져 편안한 인상이 보여요.",
      aspect,
      jawRatio,
    };
  }
  return {
    label: "타원형에 가까운 균형",
    description:
      "세로 흐름과 얼굴 폭이 자연스럽게 연결되어 부드럽고 안정적인 인상을 만들어요.",
    aspect,
    jawRatio,
  };
}

function buildFeatureInsights(
  points: FacePoint[],
  width: number,
  height: number,
) {
  const leftEyeWidth = distance(points[33], points[133], width, height);
  const rightEyeWidth = distance(points[362], points[263], width, height);
  const innerEyeGap = distance(points[133], points[362], width, height);
  const eyeGapRatio = innerEyeGap / Math.max((leftEyeWidth + rightEyeWidth) / 2, 1);
  const faceWidth = distance(points[234], points[454], width, height);
  const lipWidth = distance(points[61], points[291], width, height);
  const lipRatio = lipWidth / Math.max(faceWidth, 1);
  const symmetryError =
    Math.abs(points[33].y - points[263].y) +
    Math.abs(points[61].y - points[291].y) +
    Math.abs(points[70].y - points[300].y);
  const symmetry = Math.round(clamp(98 - symmetryError * 320, 72, 98));

  const eyeValue =
    eyeGapRatio < 0.86
      ? "중심이 모인 눈매"
      : eyeGapRatio > 1.16
        ? "여백이 편안한 눈매"
        : "간격이 안정적인 눈매";
  const eyeDescription =
    eyeGapRatio < 0.86
      ? "눈 바깥쪽 음영을 길게 연결하면 시선이 자연스럽게 확장돼요."
      : eyeGapRatio > 1.16
        ? "눈 앞머리와 중앙에 작은 포인트를 주면 중심이 선명해져요."
        : "현재 눈 간격은 중심과 바깥쪽 어느 쪽도 과하게 강조하지 않아 균형감이 좋아요.";
  const lipValue =
    lipRatio < 0.32
      ? "섬세한 입술 비율"
      : lipRatio > 0.42
        ? "존재감 있는 입술 비율"
        : "균형 잡힌 입술 비율";
  const lipDescription =
    lipRatio < 0.32
      ? "입술 중앙의 광택과 자연스러운 오버립을 활용하면 볼륨이 부드럽게 살아나요."
      : lipRatio > 0.42
        ? "경계를 흐린 그라데이션이나 차분한 채도로 입술의 장점을 편안하게 살릴 수 있어요."
        : "본래 윤곽을 따라 얇게 레이어링하면 과하지 않은 또렷함이 유지돼요.";

  return {
    insights: [
      {
        title: "눈매 균형",
        value: eyeValue,
        description: eyeDescription,
      },
      {
        title: "입술 비율",
        value: lipValue,
        description: lipDescription,
      },
      {
        title: "좌우 정렬",
        value: `안정도 ${symmetry}%`,
        description:
          "한 장의 정면 사진에서 눈과 입꼬리의 기울기를 비교한 참고값이에요. 표정과 촬영 각도에 따라 달라질 수 있어요.",
      },
      {
        title: "윤곽 흐름",
        value: "부드러운 연결",
        description:
          "광대에서 턱까지 끊기지 않는 흐름을 살리는 얇은 음영이 얼굴의 자연스러운 입체감을 도와줘요.",
      },
    ] satisfies FeatureInsight[],
    symmetry,
    eyeGapRatio,
    lipRatio,
  };
}

function buildSkinAspects(
  skin: {r: number; g: number; b: number},
  skinSpread: number,
  frameBrightness: number,
  frameContrast: number,
) {
  const evenLabel =
    skinSpread < 0.045 ? "고르게 보임" : skinSpread < 0.085 ? "자연스러운 변화" : "명암 변화가 보임";
  const lightLabel =
    frameBrightness > 0.68 ? "밝게 표현됨" : frameBrightness < 0.38 ? "차분하게 표현됨" : "중간 밝기";
  const redness = (skin.r - skin.g) / 255;
  const rednessLabel =
    redness > 0.19 ? "따뜻한 붉은기" : redness < 0.1 ? "붉은기 낮음" : "은은한 붉은기";
  const contrastLabel =
    frameContrast > 0.23 ? "또렷한 대비" : frameContrast < 0.13 ? "부드러운 대비" : "중간 대비";

  return [
    {
      heading: "톤 균일도",
      label: evenLabel,
      description: "양 볼과 이마의 표본 색을 비교했을 때 사진에서 보이는 밝기 변화예요.",
    },
    {
      heading: "전체 밝기",
      label: lightLabel,
      description: "촬영 조명을 포함해 얼굴 주변에 표현된 전체 밝기를 정리했어요.",
    },
    {
      heading: "붉은기 표현",
      label: rednessLabel,
      description: "사진 속 볼 표본의 적·녹 성분 차이로 본 색감 방향이며 피부 진단은 아니에요.",
    },
    {
      heading: "결 노출",
      label: skinSpread < 0.05 ? "매끈하게 보임" : "자연스럽게 보임",
      description: "해상도와 조명에서 드러난 피부의 미세 명암 차이를 기준으로 했어요.",
    },
    {
      heading: "T존 반사광",
      label: frameBrightness > 0.72 ? "빛 반사 있음" : "은은한 반사",
      description: "카메라 노출과 정면 조명에 따라 달라질 수 있는 사진 속 반사광이에요.",
    },
    {
      heading: "볼 색감",
      label: redness > 0.15 ? "웜 로지" : "뉴트럴 베이지",
      description: "메이크업 베이스와 블러셔 색을 고를 때 참고할 수 있는 사진 속 색감이에요.",
    },
    {
      heading: "얼굴 대비",
      label: contrastLabel,
      description: "피부·눈썹·눈·입술 사이의 밝기 대비를 사진 전체 명암으로 정리했어요.",
    },
    {
      heading: "베이스 제안",
      label: skinSpread > 0.08 ? "부분 커버" : "얇은 레이어",
      description: "전체를 두껍게 덮기보다 필요한 부위만 얇게 겹치는 방향을 추천해요.",
    },
    {
      heading: "사진 신뢰 범위",
      label: "뷰티 참고용",
      description: "피부 질환이나 건강 상태를 판단하지 않으며 실제 피부는 자연광에서 다시 확인해 주세요.",
    },
  ];
}

function buildImpression(
  aspect: number,
  jawRatio: number,
  symmetry: number,
  frameContrast: number,
) {
  const softSharp = clamp(
    0.5 + (jawRatio - 0.78) * 1.7 + (frameContrast - 0.17) * 0.8,
    0.08,
    0.92,
  );
  const calmLively = clamp(
    0.46 + (1.38 - aspect) * 0.38 + (frameContrast - 0.16) * 0.5,
    0.08,
    0.92,
  );
  const minimalDefined = clamp(
    0.38 + (frameContrast - 0.12) * 1.5 + (symmetry - 82) / 80,
    0.08,
    0.92,
  );
  const keywords = [
    softSharp < 0.46 ? "부드러운" : softSharp > 0.62 ? "또렷한" : "균형감 있는",
    calmLively < 0.44 ? "차분한" : calmLively > 0.6 ? "생기 있는" : "편안한",
    minimalDefined < 0.48 ? "내추럴" : "정돈된",
  ];
  return {
    axes: [
      {label: "선의 인상", left: "부드러움", right: "또렷함", value: softSharp},
      {label: "에너지", left: "차분함", right: "생기", value: calmLively},
      {label: "표현 강도", left: "미니멀", right: "선명함", value: minimalDefined},
    ] satisfies SpectrumAxis[],
    keywords,
    paragraph: `${keywords.join(" · ")} 흐름이 함께 보여요. 본래 균형을 유지하려면 얇은 베이스와 연결된 색감을, 분위기를 바꾸고 싶다면 눈매나 립 한 곳에만 대비를 더해 보세요.`,
  };
}

function buildLooks(
  toneLabel: string,
  eyeDescription: string,
  lipDescription: string,
): {natural: StyleLook; glam: StyleLook} {
  return {
    natural: {
      chip: "NATURAL LOOK",
      title: `${toneLabel}을 살리는 데일리 밸런스`,
      description:
        "현재 얼굴의 선과 피부 표현을 유지하면서 색과 광을 얇게 연결하는 데일리 방향이에요.",
      rows: [
        {category: "베이스", title: "얇은 세미 글로우 레이어", why: "얼굴 중앙만 한 톤 정리해 본래 결을 남겨요."},
        {category: "눈썹", title: "결을 살린 소프트 브로우", why: "윤곽을 채우기보다 비어 있는 부분만 연결해요."},
        {category: "아이", title: "한 톤 음영과 얇은 라인", why: eyeDescription},
        {category: "치크", title: "광대 중심의 투명한 컬러", why: "추천 팔레트의 첫 색을 경계 없이 펴 발라요."},
        {category: "립", title: "경계를 흐린 시럽 립", why: lipDescription},
      ],
    },
    glam: {
      chip: "GLAM LOOK",
      title: "한 부위의 대비를 높이는 포인트 룩",
      description:
        "눈매나 립 한 곳의 대비를 높이고 나머지 부위는 절제해 특별한 날의 인상을 완성해요.",
      rows: [
        {category: "베이스", title: "결은 얇게, 중심은 선명하게", why: "눈 아래와 콧방울만 정교하게 커버해요."},
        {category: "눈썹", title: "꼬리를 정돈한 아치", why: "눈 바깥 방향과 평행하게 끝을 정리해요."},
        {category: "아이", title: "바깥 음영과 미세 펄", why: "눈동자 중앙보다 바깥쪽에 무게를 두어 확장감을 만들어요."},
        {category: "치크", title: "사선으로 연결한 로지 컬러", why: "광대 아래가 아닌 윗면에 색을 얹어 시선을 올려요."},
        {category: "립", title: "중앙 농도를 높인 베리 립", why: "윤곽은 부드럽게 남기고 중앙만 두 번 레이어링해요."},
      ],
    },
  };
}

function buildStyleLanes(
  faceShapeLabel: string,
  toneLabel: string,
): StyleLane[] {
  return [
    {
      chip: "BALANCE",
      title: "본래 균형을 살리는 룩",
      description: `${faceShapeLabel}의 흐름을 유지하면서 색의 연결감을 높이는 가장 안정적인 방향이에요.`,
      moves: [
        {region: "눈", note: "눈매를 따라 얇게 음영을 연결하고 끝을 길게 빼지 않아요."},
        {region: "볼", note: "광대 중앙에서 바깥으로 경계 없이 퍼뜨려요."},
        {region: "입술", note: `${toneLabel} 팔레트 안에서 한 톤으로 마무리해요.`},
      ],
    },
    {
      chip: "YOUTHFUL",
      title: "가볍고 생기 있는 룩",
      description: "밝은 면적과 둥근 포인트를 더해 친근하고 산뜻한 분위기를 만드는 방향이에요.",
      moves: [
        {region: "눈", note: "애교살 중앙에만 작은 밝기를 더해요."},
        {region: "볼", note: "눈동자 아래보다 살짝 바깥에 둥글게 색을 얹어요."},
        {region: "입술", note: "시럽 제형을 중앙에서 바깥으로 얇게 펴요."},
      ],
    },
    {
      chip: "ACCENT",
      title: "개성을 선명하게 잡는 룩",
      description: "모든 부위를 진하게 하기보다 눈 또는 입술 한 곳만 대비를 높이는 방향이에요.",
      moves: [
        {region: "눈", note: "속눈썹 라인 바깥 1/3에만 깊은 색을 써요."},
        {region: "볼", note: "채도를 낮춰 포인트 부위와 경쟁하지 않게 해요."},
        {region: "입술", note: "립이 포인트라면 중앙 농도와 윤곽을 한 단계 높여요."},
      ],
    },
  ];
}

export async function analyzeFacePhoto(
  image: HTMLImageElement,
): Promise<PhotoAnalysis> {
  const landmarker = await getImageLandmarker();
  const result = landmarker.detect(image);
  if (result.faceLandmarks.length === 0) {
    throw new Error(
      "얼굴을 찾지 못했어요. 얼굴 전체가 밝고 또렷하게 보이는 정면 사진을 선택해 주세요.",
    );
  }
  if (result.faceLandmarks.length > 1) {
    throw new Error("한 명만 나온 사진을 선택해 주세요.");
  }

  const points = result.faceLandmarks[0];
  const imageWidth = image.naturalWidth;
  const imageHeight = image.naturalHeight;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const boxWidth = Math.max(...xs) - Math.min(...xs);
  const boxHeight = Math.max(...ys) - Math.min(...ys);
  const faceCoverage = boxWidth * boxHeight;
  const {
    brightness,
    contrast,
    skin,
    hair,
    lip,
    skinLuminanceSpread,
  } = readImageStats(image, points);
  const warnings: string[] = [];
  if (faceCoverage < 0.105) warnings.push("얼굴이 조금 작아 세부 판정은 참고용이에요.");
  if (brightness < 0.28) warnings.push("사진이 어두워 톤 방향의 정확도가 낮을 수 있어요.");
  if (brightness > 0.86) warnings.push("사진이 밝아 톤 방향의 정확도가 낮을 수 있어요.");

  const centerX = average(points.map((point) => point.x));
  if (Math.abs(centerX - 0.5) > 0.14) {
    warnings.push("얼굴이 중앙에서 벗어나 비율 판정에 작은 오차가 있을 수 있어요.");
  }

  const browY = average([70, 63, 105, 336, 296, 300].map((index) => points[index].y));
  const noseY = average([2, 94].map((index) => points[index].y));
  const chinY = points[152].y;
  const middleLength = Math.max(0.01, (noseY - browY) * imageHeight);
  const lowerLength = Math.max(0.01, (chinY - noseY) * imageHeight);
  const lowerRatio = clamp(lowerLength / middleLength, 0.68, 1.36);
  const faceShape = buildFaceShape(points, imageWidth, imageHeight);
  const tone = buildTone(skin, hair, lip, brightness);
  const featureData = buildFeatureInsights(points, imageWidth, imageHeight);
  const qualityScore = Math.round(
    clamp(
      76 +
        Math.min(faceCoverage / 0.24, 1) * 16 -
        Math.abs(brightness - 0.58) * 24 -
        warnings.length * 3,
      62,
      98,
    ),
  );
  const verticalDescription =
    lowerRatio > 1.1
      ? "중안부를 기준으로 하안부의 세로 흐름이 조금 더 강조돼 보여요. 블러셔와 립 중심을 살짝 위로 두면 시선이 자연스럽게 올라갑니다."
      : lowerRatio < 0.9
        ? "중안부를 기준으로 하안부가 비교적 간결해 보여요. 눈매의 가로 흐름과 턱선 음영을 길게 연결하면 균형이 좋아요."
        : "중안부와 하안부의 세로 흐름이 비슷해 안정적으로 보여요. 한 부위만 과하게 강조하기보다 색의 연결감을 살리는 메이크업이 잘 어울립니다.";
  const impression = buildImpression(
    faceShape.aspect,
    faceShape.jawRatio,
    featureData.symmetry,
    contrast,
  );
  const looks = buildLooks(
    tone.label,
    featureData.insights[0].description,
    featureData.insights[1].description,
  );

  return {
    landmarks: points,
    headline: `${faceShape.label}의 ${impression.keywords[2]} 밸런스`,
    summary: `${faceShape.description} ${tone.description}`,
    faceShape: {
      label: faceShape.label,
      description: faceShape.description,
    },
    vertical: {
      upper: null,
      middle: 1,
      lower: Number(lowerRatio.toFixed(2)),
      description: verticalDescription,
    },
    tone,
    quality: {
      score: qualityScore,
      brightness,
      faceCoverage,
      warnings,
    },
    features: featureData.insights,
    impression,
    skin: buildSkinAspects(
      skin,
      skinLuminanceSpread,
      brightness,
      contrast,
    ),
    looks,
    styleLanes: buildStyleLanes(faceShape.label, tone.label),
    makeup: [
      {
        title: "베이스",
        description:
          "피부 결을 완전히 덮기보다 얇은 레이어를 두 번 쌓고 얼굴 중앙만 은은하게 밝혀 주세요.",
      },
      {
        title: "아이",
        description: featureData.insights[0].description,
      },
      {
        title: "치크",
        description:
          lowerRatio > 1.08
            ? "눈동자 바깥 아래에서 관자 방향으로 짧게 올려 시선을 위로 모아 주세요."
            : "광대 중앙에서 바깥쪽으로 둥글게 풀어 얼굴의 편안한 균형을 살려 주세요.",
      },
      {
        title: "립",
        description: `${featureData.insights[1].description} 추천 팔레트의 두 번째 색을 얇게 레이어링해 보세요.`,
      },
    ],
  };
}
