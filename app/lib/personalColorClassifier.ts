export type RgbColor = {r: number; g: number; b: number};

type LabColor = {l: number; a: number; b: number};

const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;

type PersonalColorDefinition = {
  label: string;
  description: string;
  good: string[];
  avoid: string[];
  prototype: [number, number, number, number, number];
};

const DEFINITIONS = {
  spring_light: {
    label: "봄 라이트",
    description:
      "맑은 피치와 라이트 코랄처럼 따뜻하고 가벼운 색이 얼굴에 생기를 자연스럽게 더해 줘요.",
    good: ["#F6C7A9", "#F29D8F", "#F7DDA4", "#B8C98F", "#FFD2C4"],
    avoid: ["#5E4B72", "#243B63", "#762746", "#252936"],
    prototype: [0.55, -0.75, 0.25, 0.3, -0.35],
  },
  spring_bright: {
    label: "봄 브라이트",
    description:
      "선명한 코랄과 애플 그린처럼 깨끗하고 생동감 있는 색이 이목구비를 또렷하게 보여 줘요.",
    good: ["#FF6F61", "#FFB000", "#35B7A0", "#9BCB3B", "#FF79A8"],
    avoid: ["#8B7D86", "#766A62", "#5E6371", "#8A6F79"],
    prototype: [0.45, -0.3, 0.85, 0.85, 0.45],
  },
  spring_true: {
    label: "봄 트루",
    description:
      "따뜻한 코랄과 골든 옐로처럼 온도가 분명한 색이 피부의 건강한 생기를 살려 줘요.",
    good: ["#F47C62", "#E9A23B", "#7FAF61", "#F4C15D", "#D98C68"],
    avoid: ["#6B557B", "#405D82", "#A9A4B2", "#4B4652"],
    prototype: [0.85, -0.35, 0.6, 0.55, 0.1],
  },
  summer_light: {
    label: "여름 라이트",
    description:
      "라이트 로즈와 소프트 라벤더처럼 차갑고 가벼운 색이 피부의 맑고 부드러운 인상을 이어 줘요.",
    good: ["#E7BFCB", "#CBBDE5", "#BFD7EC", "#BFDCD3", "#D8C8C6"],
    avoid: ["#E0792F", "#8B4E27", "#A68B1D", "#181A22"],
    prototype: [-0.5, -0.7, -0.25, -0.25, -0.55],
  },
  summer_true: {
    label: "여름 트루",
    description:
      "쿨 로즈와 블루 그레이처럼 차분한 쿨 컬러가 피부 톤을 균일하고 편안하게 보여 줘요.",
    good: ["#C78EA3", "#9E96C5", "#7893B5", "#A95478", "#88B8B2"],
    avoid: ["#D98A35", "#9B5C2E", "#B59A32", "#3A2B26"],
    prototype: [-0.85, -0.3, -0.35, -0.35, -0.25],
  },
  summer_muted: {
    label: "여름 뮤트",
    description:
      "말린 장미와 그레이시 모브처럼 채도가 부드럽게 눌린 색이 얼굴의 편안한 분위기를 살려 줘요.",
    good: ["#AD8290", "#A993A8", "#7D899E", "#94A395", "#9A8780"],
    avoid: ["#F18431", "#C49219", "#242731", "#8B3B2C"],
    prototype: [-0.55, -0.1, -0.7, -0.8, -0.6],
  },
  autumn_muted: {
    label: "가을 뮤트",
    description:
      "로즈 브라운과 세이지처럼 온기가 부드럽게 눌린 색이 얼굴의 안정감을 자연스럽게 살려 줘요.",
    good: ["#B57D65", "#8C8268", "#A28B6D", "#6F8A7C", "#9A7468"],
    avoid: ["#B8DAEE", "#E5BADC", "#8C7BC3", "#F4EFF7"],
    prototype: [0.55, 0.35, -0.55, -0.7, -0.2],
  },
  autumn_true: {
    label: "가을 트루",
    description:
      "테라코타와 올리브처럼 깊은 온기가 느껴지는 색이 피부와 이목구비를 조화롭게 연결해 줘요.",
    good: ["#B85F3F", "#7D7B3B", "#C69A35", "#944C39", "#A47D55"],
    avoid: ["#B9D9F0", "#E9C7E4", "#8377C2", "#F5F0F8"],
    prototype: [0.9, 0.45, 0.2, -0.35, 0.15],
  },
  autumn_deep: {
    label: "가을 딥",
    description:
      "딥 브라운과 버건디처럼 따뜻하고 깊은 색이 얼굴의 윤곽과 분위기를 안정적으로 잡아 줘요.",
    good: ["#563A2F", "#6B2E36", "#334F3B", "#31575A", "#A15C36"],
    avoid: ["#C6E2F1", "#F0CDE5", "#B9A7E0", "#F5EFE6"],
    prototype: [0.65, 0.85, 0.3, -0.05, 0.55],
  },
  winter_bright: {
    label: "겨울 브라이트",
    description:
      "비비드 핑크와 코발트처럼 선명한 대비색이 얼굴의 깨끗하고 또렷한 인상을 강조해 줘요.",
    good: ["#E5006D", "#2457D6", "#008D71", "#F4B8D2", "#171A22"],
    avoid: ["#C79E69", "#C67B48", "#9C945B", "#D9B98F"],
    prototype: [-0.55, 0.35, 0.85, 0.9, 0.85],
  },
  winter_true: {
    label: "겨울 트루",
    description:
      "크림슨과 로열 블루처럼 차갑고 분명한 색이 이목구비의 선명도를 안정적으로 높여 줘요.",
    good: ["#C91F42", "#2749A5", "#A3267A", "#243553", "#D9E2EB"],
    avoid: ["#D0A46C", "#C67A42", "#A9A05F", "#E5C59D"],
    prototype: [-0.9, 0.45, 0.55, 0.7, 0.7],
  },
  winter_deep: {
    label: "겨울 딥",
    description:
      "플럼과 네이비처럼 차갑고 깊은 색이 얼굴선을 또렷하게 정돈하고 세련된 대비를 만들어 줘요.",
    good: ["#611F3A", "#54304F", "#2E3443", "#1F3452", "#24483D"],
    avoid: ["#D4AA73", "#D18B53", "#AAA263", "#E8CDA9"],
    prototype: [-0.6, 0.9, 0.5, 0.55, 0.9],
  },
} satisfies Record<string, PersonalColorDefinition>;

type PersonalColorKey = keyof typeof DEFINITIONS;

const KEYS = Object.keys(DEFINITIONS) as PersonalColorKey[];
const AXIS_WEIGHTS = [1, 1, 0.6, 0.4, 0.2] as const;
const SOFTMAX_TEMPERATURE = 0.3;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function rgbToLab({r, g, b}: RgbColor): LabColor {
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

// 앱의 personalColorCore/colorMath.ts와 같은 CIEDE2000 구현을 사용한다.
function deltaE00(lab1: LabColor, lab2: LabColor) {
  const {l: l1, a: a1, b: b1} = lab1;
  const {l: l2, a: a2, b: b2} = lab2;
  const c1 = Math.hypot(a1, b1);
  const c2 = Math.hypot(a2, b2);
  const cBar = (c1 + c2) / 2;
  const cBar7 = Math.pow(cBar, 7);
  const g =
    0.5 *
    (1 - Math.sqrt(cBar7 / (cBar7 + Math.pow(25, 7))));
  const a1Prime = (1 + g) * a1;
  const a2Prime = (1 + g) * a2;
  const c1Prime = Math.hypot(a1Prime, b1);
  const c2Prime = Math.hypot(a2Prime, b2);
  const hue = (b: number, a: number) => {
    if (b === 0 && a === 0) return 0;
    const value = Math.atan2(b, a) * DEG;
    return value < 0 ? value + 360 : value;
  };
  const h1Prime = hue(b1, a1Prime);
  const h2Prime = hue(b2, a2Prime);
  const deltaLPrime = l2 - l1;
  const deltaCPrime = c2Prime - c1Prime;
  let deltaHAngle = 0;
  if (c1Prime * c2Prime !== 0) {
    const difference = h2Prime - h1Prime;
    deltaHAngle =
      Math.abs(difference) <= 180
        ? difference
        : difference > 180
          ? difference - 360
          : difference + 360;
  }
  const deltaHPrime =
    2 *
    Math.sqrt(c1Prime * c2Prime) *
    Math.sin((deltaHAngle / 2) * RAD);
  const lBarPrime = (l1 + l2) / 2;
  const cBarPrime = (c1Prime + c2Prime) / 2;
  let hBarPrime: number;
  if (c1Prime * c2Prime === 0) {
    hBarPrime = h1Prime + h2Prime;
  } else if (Math.abs(h1Prime - h2Prime) <= 180) {
    hBarPrime = (h1Prime + h2Prime) / 2;
  } else if (h1Prime + h2Prime < 360) {
    hBarPrime = (h1Prime + h2Prime + 360) / 2;
  } else {
    hBarPrime = (h1Prime + h2Prime - 360) / 2;
  }
  const t =
    1 -
    0.17 * Math.cos((hBarPrime - 30) * RAD) +
    0.24 * Math.cos(2 * hBarPrime * RAD) +
    0.32 * Math.cos((3 * hBarPrime + 6) * RAD) -
    0.2 * Math.cos((4 * hBarPrime - 63) * RAD);
  const deltaTheta =
    30 * Math.exp(-Math.pow((hBarPrime - 275) / 25, 2));
  const cBarPrime7 = Math.pow(cBarPrime, 7);
  const rc =
    2 *
    Math.sqrt(cBarPrime7 / (cBarPrime7 + Math.pow(25, 7)));
  const sl =
    1 +
    (0.015 * Math.pow(lBarPrime - 50, 2)) /
      Math.sqrt(20 + Math.pow(lBarPrime - 50, 2));
  const sc = 1 + 0.045 * cBarPrime;
  const sh = 1 + 0.015 * cBarPrime * t;
  const rt = -Math.sin(2 * deltaTheta * RAD) * rc;
  const termL = deltaLPrime / sl;
  const termC = deltaCPrime / sc;
  const termH = deltaHPrime / sh;
  return Math.sqrt(
    termL * termL +
      termC * termC +
      termH * termH +
      rt * termC * termH,
  );
}

function weightedFeature(entries: Array<{value: number; weight: number}>) {
  const weight = entries.reduce((sum, entry) => sum + entry.weight, 0);
  if (weight <= 0) return null;
  return clamp(
    entries.reduce((sum, entry) => sum + entry.value * entry.weight, 0) /
      weight,
    -1,
    1,
  );
}

function classify(axes: Array<number | null>) {
  if (axes.filter((value) => value !== null).length < 3) return [];
  const distance = (prototype: PersonalColorDefinition["prototype"]) => {
    let numerator = 0;
    let denominator = 0;
    axes.forEach((value, index) => {
      if (value === null) return;
      const weight = AXIS_WEIGHTS[index];
      numerator += weight * Math.pow(value - prototype[index], 2);
      denominator += weight;
    });
    return Math.sqrt(numerator / Math.max(denominator, Number.EPSILON));
  };
  const distances = KEYS.map((key) => ({
    key,
    distance: distance(DEFINITIONS[key].prototype),
  }));
  const minimum = Math.min(...distances.map((item) => item.distance));
  const scores = distances.map((item) => ({
    key: item.key,
    score: Math.exp(
      -(item.distance - minimum) / SOFTMAX_TEMPERATURE,
    ),
  }));
  const total = scores.reduce((sum, item) => sum + item.score, 0);
  return scores
    .map((item) => ({
      key: item.key,
      ratio: item.score / Math.max(total, Number.EPSILON),
    }))
    .sort((left, right) => right.ratio - left.ratio);
}

export function classifyPersonalColorPhoto({
  skin,
  hair,
  lip,
}: {
  skin: RgbColor;
  hair: RgbColor | null;
  lip: RgbColor | null;
  frameBrightness: number;
}) {
  // 앱 엔진은 ROI RGB를 그대로 Lab으로 변환한다. 화면 전체 밝기로 L*를 다시
  // 이동시키면 같은 얼굴색도 배경 밝기에 따라 계절이 뒤집히므로 적용하지 않는다.
  const skinLab = rgbToLab(skin);
  const hairLab = hair ? rgbToLab(hair) : null;
  const lipLab = lip ? rgbToLab(lip) : null;
  const chroma = (lab: LabColor) => Math.hypot(lab.a, lab.b);
  const temperatureFeature = (lab: LabColor, reference: number, scale: number) =>
    clamp((lab.b - lab.a - reference) / scale, -1, 1);
  const valueFeature = (lab: LabColor, reference: number, scale: number) =>
    clamp((1 - lab.l / 100 - reference) / scale, -1, 1);
  const chromaFeature = (lab: LabColor, reference: number, scale: number) =>
    clamp((chroma(lab) - reference) / scale, -1, 1);

  const temperature = weightedFeature([
    {value: temperatureFeature(skinLab, 6, 14), weight: 0.6},
    ...(hairLab
      ? [{value: temperatureFeature(hairLab, 3, 6), weight: 0.1}]
      : []),
    ...(lipLab
      ? [{value: temperatureFeature(lipLab, -17, 22), weight: 0.3}]
      : []),
  ]);
  const value = weightedFeature([
    {value: valueFeature(skinLab, 0.3, 0.18), weight: 0.55},
    ...(hairLab
      ? [{value: valueFeature(hairLab, 0.75, 0.2), weight: 0.35}]
      : []),
    ...(lipLab
      ? [{value: valueFeature(lipLab, 0.55, 0.18), weight: 0.1}]
      : []),
  ]);
  const colorfulness = weightedFeature([
    {value: chromaFeature(skinLab, 20, 12), weight: 0.45},
    ...(lipLab
      ? [{value: chromaFeature(lipLab, 45, 25), weight: 0.55}]
      : []),
  ]);

  let contrast: number | null = null;
  if (hairLab) {
    let luminanceTerm =
      0.7 * clamp((Math.abs(skinLab.l - hairLab.l) - 50) / 16, -1, 1);
    let colorTerm =
      0.7 *
      clamp((deltaE00(skinLab, hairLab) - 48) / 16, -1, 1);
    let pairWeight = 0.7;
    if (lipLab) {
      luminanceTerm +=
        0.3 * clamp((Math.abs(skinLab.l - lipLab.l) - 14) / 10, -1, 1);
      colorTerm +=
        0.3 *
        clamp((deltaE00(skinLab, lipLab) - 20) / 12, -1, 1);
      pairWeight += 0.3;
    }
    contrast = clamp(
      0.6 * (luminanceTerm / pairWeight) +
        0.4 * (colorTerm / pairWeight),
      -1,
      1,
    );
  }
  const skinChroma = chromaFeature(skinLab, 20, 12);
  const clarity = lipLab
    ? clamp(
        0.45 * skinChroma +
          0.35 * chromaFeature(lipLab, 45, 25) +
          0.2 * (contrast ?? 0),
        -1,
        1,
      )
    : clamp(0.7 * skinChroma + 0.3 * (contrast ?? 0), -1, 1);

  const ranked = classify([
    temperature,
    value,
    colorfulness,
    clarity,
    contrast,
  ]);
  const top = ranked[0] ?? {key: "summer_light" as const, ratio: 0};
  const secondary = ranked[1] ?? {key: "spring_light" as const, ratio: 0};
  const definition = DEFINITIONS[top.key];
  const season = top.key.split("_")[0];
  const seasonScore = ranked
    .filter(({key}) => key.startsWith(`${season}_`))
    .reduce((sum, {ratio}) => sum + ratio, 0);

  return {
    label: definition.label,
    secondaryLabel: DEFINITIONS[secondary.key].label,
    temperature:
      temperature !== null && temperature > 0.18
        ? "웜 방향"
        : temperature !== null && temperature < -0.18
          ? "쿨 방향"
          : "뉴트럴 방향",
    brightness:
      value !== null && value < -0.32
        ? "밝고 가벼운 인상"
        : value !== null && value > 0.32
          ? "차분하고 깊이 있는 인상"
          : "중간 밝기의 편안한 인상",
    confidence: Math.round(seasonScore * 100),
    description: definition.description,
    palette: definition.good,
    avoidPalette: definition.avoid,
    probabilities: ranked.map((item) => ({
      label: DEFINITIONS[item.key].label,
      ratio: item.ratio,
    })),
    axes: [
      {
        label: "온도",
        left: "쿨",
        right: "웜",
        value: clamp(((temperature ?? 0) + 1) / 2, 0.05, 0.95),
      },
      {
        label: "명도",
        left: "라이트",
        right: "딥",
        value: clamp(((value ?? 0) + 1) / 2, 0.05, 0.95),
      },
      {
        label: "채도",
        left: "은은",
        right: "선명",
        value: clamp(((colorfulness ?? 0) + 1) / 2, 0.05, 0.95),
      },
      {
        label: "대비",
        left: "저대비",
        right: "고대비",
        value: clamp(((contrast ?? 0) + 1) / 2, 0.05, 0.95),
      },
    ],
  };
}
