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
    temperature: string;
    brightness: string;
    description: string;
    palette: string[];
  };
  quality: {
    score: number;
    brightness: number;
    faceCoverage: number;
    warnings: string[];
  };
  features: FeatureInsight[];
  makeup: MakeupGuide[];
};

const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

let landmarkerPromise: Promise<{
  detect: (image: HTMLImageElement) => {
    faceLandmarks: FacePoint[][];
  };
}> | null = null;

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
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

async function createLandmarker() {
  const {FaceLandmarker, FilesetResolver} = await import(
    "@mediapipe/tasks-vision"
  );
  const vision = await FilesetResolver.forVisionTasks(WASM_URL);
  const options = {
    baseOptions: {
      modelAssetPath: MODEL_URL,
      delegate: "GPU" as const,
    },
    runningMode: "IMAGE" as const,
    numFaces: 2,
    minFaceDetectionConfidence: 0.55,
    minFacePresenceConfidence: 0.55,
    minTrackingConfidence: 0.55,
  };

  try {
    return await FaceLandmarker.createFromOptions(vision, options);
  } catch {
    return FaceLandmarker.createFromOptions(vision, {
      ...options,
      baseOptions: {
        modelAssetPath: MODEL_URL,
        delegate: "CPU",
      },
    });
  }
}

async function getLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = createLandmarker();
  }
  return landmarkerPromise;
}

export async function preloadFaceAnalyzer(): Promise<void> {
  await getLandmarker();
}

function rgbToLab(r: number, g: number, b: number) {
  const pivot = (channel: number) => {
    const value = channel / 255;
    return value > 0.04045
      ? Math.pow((value + 0.055) / 1.055, 2.4)
      : value / 12.92;
  };
  const red = pivot(r);
  const green = pivot(g);
  const blue = pivot(b);
  const x = (red * 0.4124 + green * 0.3576 + blue * 0.1805) / 0.95047;
  const y = red * 0.2126 + green * 0.7152 + blue * 0.0722;
  const z = (red * 0.0193 + green * 0.1192 + blue * 0.9505) / 1.08883;
  const f = (value: number) =>
    value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116;
  return {
    l: 116 * f(y) - 16,
    a: 500 * (f(x) - f(y)),
    b: 200 * (f(y) - f(z)),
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
    return {brightness: 0.6, skin: {r: 190, g: 150, b: 130}};
  }
  context.drawImage(image, 0, 0, width, height);
  const frame = context.getImageData(0, 0, width, height).data;

  let luminanceTotal = 0;
  let luminanceCount = 0;
  const stride = Math.max(1, Math.floor((width * height) / 14000));
  for (let pixel = 0; pixel < width * height; pixel += stride) {
    const index = pixel * 4;
    luminanceTotal +=
      (0.2126 * frame[index] +
        0.7152 * frame[index + 1] +
        0.0722 * frame[index + 2]) /
      255;
    luminanceCount += 1;
  }

  const skinIndices = [50, 101, 205, 280, 330, 425];
  const samples: Array<{r: number; g: number; b: number}> = [];
  for (const landmarkIndex of skinIndices) {
    const point = points[landmarkIndex];
    if (!point) continue;
    const cx = Math.round(point.x * width);
    const cy = Math.round(point.y * height);
    const radius = Math.max(3, Math.round(Math.min(width, height) * 0.008));
    for (let y = cy - radius; y <= cy + radius; y += 2) {
      for (let x = cx - radius; x <= cx + radius; x += 2) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const index = (y * width + x) * 4;
        const r = frame[index];
        const g = frame[index + 1];
        const b = frame[index + 2];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        if (max > 238 || min < 28 || max - min > 105) continue;
        samples.push({r, g, b});
      }
    }
  }

  const skin =
    samples.length > 0
      ? {
          r: average(samples.map((sample) => sample.r)),
          g: average(samples.map((sample) => sample.g)),
          b: average(samples.map((sample) => sample.b)),
        }
      : {r: 190, g: 150, b: 130};

  return {
    brightness: luminanceTotal / Math.max(1, luminanceCount),
    skin,
  };
}

function buildTone(
  skin: {r: number; g: number; b: number},
  frameBrightness: number,
) {
  const lab = rgbToLab(skin.r, skin.g, skin.b);
  const chroma = Math.hypot(lab.a, lab.b);
  const isWarm = lab.b - lab.a > 4.2;
  const isCool = lab.a - lab.b > 3.5;
  const temperature = isWarm ? "웜 방향" : isCool ? "쿨 방향" : "뉴트럴 방향";
  const correctedLightness = clamp(lab.l - (frameBrightness - 0.58) * 34, 25, 90);
  const brightness =
    correctedLightness >= 67
      ? "밝고 가벼운 인상"
      : correctedLightness >= 53
        ? "중간 밝기의 편안한 인상"
        : "차분하고 깊이 있는 인상";
  const soft = chroma < 30;

  if (isWarm && correctedLightness >= 62) {
    return {
      label: soft ? "봄 라이트 방향" : "봄 브라이트 방향",
      temperature,
      brightness,
      description:
        "피치와 코랄처럼 따뜻하고 가벼운 색을 얼굴 가까이에 두면 생기가 자연스럽게 이어져요.",
      palette: ["#F4C4A6", "#E99D83", "#D9836D", "#F4D9A8", "#A7B58B"],
    };
  }
  if (isWarm) {
    return {
      label: soft ? "가을 뮤트 방향" : "가을 트루 방향",
      temperature,
      brightness,
      description:
        "베이지, 테라코타, 소프트 브라운처럼 온기가 눌린 색이 얼굴의 안정감을 살려줘요.",
      palette: ["#C69B7B", "#A96F58", "#845844", "#B49A72", "#7E8264"],
    };
  }
  if (isCool && correctedLightness < 55) {
    return {
      label: soft ? "겨울 딥 방향" : "겨울 트루 방향",
      temperature,
      brightness,
      description:
        "플럼, 베리, 차콜처럼 깊고 선명한 색을 작은 면적으로 사용하면 윤곽이 또렷해 보여요.",
      palette: ["#76445C", "#9C4968", "#3E4255", "#B06B83", "#D9CBD8"],
    };
  }
  return {
    label: soft ? "여름 라이트 방향" : "여름 트루 방향",
    temperature,
    brightness,
    description:
      "로즈, 모브, 소프트 라벤더처럼 차갑고 부드러운 색이 피부의 맑은 느낌을 이어줘요.",
    palette: ["#D8B5BE", "#B9879D", "#9A86A8", "#C9D4E4", "#8C9AAF"],
  };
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
    };
  }
  if (jawRatio > 0.84 && aspect < 1.36) {
    return {
      label: "각진형에 가까운 균형",
      description:
        "광대와 턱선의 폭이 안정적으로 이어져 단정하고 또렷한 인상을 만들어요.",
    };
  }
  if (aspect > 1.48) {
    return {
      label: "긴형에 가까운 균형",
      description:
        "가로 폭보다 세로 흐름이 강조되어 차분하고 세련된 인상이 먼저 보여요.",
    };
  }
  if (aspect < 1.25) {
    return {
      label: "둥근형에 가까운 균형",
      description:
        "가로와 세로 비율 차이가 크지 않고 턱선이 부드럽게 이어져 편안한 인상이 보여요.",
    };
  }
  return {
    label: "타원형에 가까운 균형",
    description:
      "세로 흐름과 얼굴 폭이 자연스럽게 연결되어 부드럽고 안정적인 인상을 만들어요.",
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

  return [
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
  ];
}

export async function analyzeFacePhoto(
  image: HTMLImageElement,
): Promise<PhotoAnalysis> {
  const landmarker = await getLandmarker();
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
  const {brightness, skin} = readImageStats(image, points);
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
  const tone = buildTone(skin, brightness);
  const features = buildFeatureInsights(points, imageWidth, imageHeight);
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

  return {
    landmarks: points,
    headline: `${faceShape.label}의 내추럴 밸런스`,
    summary: `${faceShape.description} ${tone.description}`,
    faceShape,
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
    features,
    makeup: [
      {
        title: "베이스",
        description:
          "피부 결을 완전히 덮기보다 얇은 레이어를 두 번 쌓고 얼굴 중앙만 은은하게 밝혀 주세요.",
      },
      {
        title: "아이",
        description: features[0].description,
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
        description: `${features[1].description} ${tone.palette.length ? "추천 팔레트의 두 번째 색을 얇게 레이어링해 보세요." : ""}`,
      },
    ],
  };
}
