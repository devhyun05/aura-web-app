"use client";

import {
  ChangeEvent,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  analyzeFacePhoto,
  assessCameraFrame,
  preloadCameraFaceGuide,
  preloadFaceAnalyzer,
  type FaceGuideAssessment,
  type FacePoint,
  type PhotoAnalysis,
} from "../lib/faceAnalysis";
import {
  mapBedrockReport,
  runBedrockFaceAnalysis,
  type AnalysisProgress,
} from "../lib/auraBackend";

type Stage = "intro" | "camera" | "analyzing" | "report";

const FACE_OVAL_INDICES = [
  10, 109, 67, 103, 54, 21, 162, 127, 234, 93, 132, 58, 172, 136, 150,
  149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454,
  356, 389, 251, 284, 332, 297, 338,
];

const FEATURE_ZONES = [
  {
    key: "eyes",
    label: "눈·눈썹",
    color: "#7CC7D3",
    polygons: [
      [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
      [336, 296, 334, 293, 300, 276, 283, 282, 295, 285],
      [33, 160, 158, 133, 153, 144],
      [362, 385, 387, 263, 373, 380],
    ],
    copy: "눈썹의 높이와 눈매의 가로 흐름을 실제 감지 좌표 위에서 확인해요.",
  },
  {
    key: "mid",
    label: "코·볼",
    color: "#E2B79D",
    polygons: [
      [168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 98, 97, 326, 327],
      [50, 101, 205, 187, 147, 123, 116, 111, 117, 118],
      [280, 330, 425, 411, 376, 352, 345, 340, 346, 347],
    ],
    copy: "코 중심선과 양쪽 볼의 면적을 나눠 중안부의 균형을 확인해요.",
  },
  {
    key: "lips",
    label: "입술",
    color: "#D899A5",
    polygons: [
      [61, 40, 37, 0, 267, 270, 291, 321, 314, 17, 84, 91],
    ],
    copy: "입술 윤곽과 중앙 위치를 감지해 립의 무게 중심을 안내해요.",
  },
  {
    key: "jaw",
    label: "턱선",
    color: "#A9B4D1",
    polygons: [
      [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454, 365, 152, 136],
    ],
    copy: "볼 하단에서 턱끝까지 이어지는 외곽선을 기준으로 하안부 흐름을 봐요.",
  },
] as const;

function pointList(points: FacePoint[], indices: readonly number[]) {
  return indices
    .filter((index) => points[index])
    .map((index) => `${points[index].x * 100},${points[index].y * 100}`)
    .join(" ");
}

function averagePointValue(
  points: FacePoint[],
  indices: readonly number[],
  axis: "x" | "y",
) {
  const values = indices
    .map((index) => points[index]?.[axis])
    .filter((value): value is number => typeof value === "number");
  return values.length > 0
    ? (values.reduce((sum, value) => sum + value, 0) / values.length) * 100
    : 50;
}

function CameraIcon() {
  return (
    <svg className="button-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M8.5 6.5 10 4h4l1.5 2.5H19A2 2 0 0 1 21 8.5V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2h3.5Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx="12" cy="13" r="3.5" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

function ImageIcon() {
  return (
    <svg className="button-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="3" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="8.5" cy="9" r="1.5" fill="currentColor" />
      <path d="m5 18 4.5-4.5 3 3 2.5-2.5 4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg className="button-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M19 12H5m6-6-6 6 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MeshOverlay({points}: {points: FacePoint[]}) {
  const contours = [
    FACE_OVAL_INDICES,
    [33, 160, 158, 133, 153, 144, 33],
    [362, 385, 387, 263, 373, 380, 362],
    [61, 40, 37, 0, 267, 270, 291, 321, 314, 17, 84, 91, 61],
    [70, 63, 105, 66, 107],
    [336, 296, 334, 293, 300],
    [168, 6, 197, 195, 5, 4, 1, 19, 94, 2],
  ];
  const guides = [
    [10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 164, 0, 17, 152],
    [234, 227, 116, 123, 147, 187, 207, 206, 216, 212, 202, 204],
    [454, 447, 345, 352, 376, 411, 427, 426, 436, 432, 422, 424],
  ];

  return (
    <svg className="mesh-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {guides.map((indices, index) => (
        <polyline
          key={`guide-${index}`}
          points={pointList(points, indices)}
          fill="none"
          stroke="rgba(118, 211, 223, 0.35)"
          strokeWidth="0.22"
          strokeDasharray="0.7 0.7"
        />
      ))}
      {contours.map((indices, index) => (
        <polyline
          key={`contour-${index}`}
          points={pointList(points, indices)}
          fill="none"
          stroke="rgba(127, 221, 231, 0.78)"
          strokeWidth="0.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {[10, 152, 33, 263, 61, 291, 2].map((index) => (
        <circle
          key={index}
          cx={points[index]?.x ? points[index].x * 100 : 0}
          cy={points[index]?.y ? points[index].y * 100 : 0}
          r="0.65"
          fill="#82dbe6"
          stroke="rgba(255,255,255,0.9)"
          strokeWidth="0.22"
        />
      ))}
    </svg>
  );
}

type FaceSectionKey = "upper" | "middle" | "lower";
type FaceMapMode = "thirds" | "features";

function FaceSectionMap({
  imageUrl,
  points,
}: {
  imageUrl: string;
  points: FacePoint[];
}) {
  const [mode, setMode] = useState<FaceMapMode>("thirds");
  const [activeSection, setActiveSection] = useState<FaceSectionKey>("middle");
  const [activeFeature, setActiveFeature] =
    useState<(typeof FEATURE_ZONES)[number]["key"]>("eyes");

  const topY = points[10]?.y ? points[10].y * 100 : 20;
  const browY = averagePointValue(
    points,
    [70, 63, 105, 107, 336, 296, 334, 300],
    "y",
  );
  const noseY = averagePointValue(points, [2, 94, 98, 327], "y");
  const chinY = points[152]?.y ? points[152].y * 100 : 82;
  const oval = pointList(points, FACE_OVAL_INDICES);

  const sections: Array<{
    key: FaceSectionKey;
    label: string;
    start: number;
    end: number;
    color: string;
    copy: string;
  }> = [
    {
      key: "upper",
      label: "상안부",
      start: topY,
      end: browY,
      color: "#B6D8D2",
      copy: "얼굴 메시의 이마 상단부터 눈썹 중심까지예요. 실제 헤어라인은 RGB 사진만으로 확정하지 않아요.",
    },
    {
      key: "middle",
      label: "중안부",
      start: browY,
      end: noseY,
      color: "#82C9D4",
      copy: "눈썹 중심부터 코 아래까지예요. AURA가 중안부 기준값 1.00으로 두고 하안부와 비교해요.",
    },
    {
      key: "lower",
      label: "하안부",
      start: noseY,
      end: chinY,
      color: "#D8B6C0",
      copy: "코 아래부터 턱끝까지예요. 립과 턱선의 세로 흐름을 함께 확인해요.",
    },
  ];
  const selectedSection =
    sections.find((section) => section.key === activeSection) ?? sections[1];
  const selectedFeature =
    FEATURE_ZONES.find((zone) => zone.key === activeFeature) ?? FEATURE_ZONES[0];

  return (
    <div className="face-map">
      <div className="visual-mode-tabs" role="tablist" aria-label="얼굴 구획 보기 방식">
        <button
          className={mode === "thirds" ? "is-active" : ""}
          type="button"
          role="tab"
          aria-selected={mode === "thirds"}
          onClick={() => setMode("thirds")}>
          세로 구획
        </button>
        <button
          className={mode === "features" ? "is-active" : ""}
          type="button"
          role="tab"
          aria-selected={mode === "features"}
          onClick={() => setMode("features")}>
          부위 위치
        </button>
      </div>

      <div className="face-map-stage">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl} alt="내 얼굴 위에 표시한 분석 구획" />
        <svg
          className="face-zone-overlay"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true">
          <defs>
            <clipPath id="aura-face-oval">
              <polygon points={oval} />
            </clipPath>
          </defs>
          {mode === "thirds" ? (
            <>
              {sections.map((section) => (
                <g key={section.key} clipPath="url(#aura-face-oval)">
                  <rect
                    x="0"
                    y={section.start}
                    width="100"
                    height={Math.max(0, section.end - section.start)}
                    fill={section.color}
                    opacity={section.key === activeSection ? 0.38 : 0.1}
                  />
                </g>
              ))}
              {[browY, noseY].map((y) => (
                <line
                  key={y}
                  x1="10"
                  x2="90"
                  y1={y}
                  y2={y}
                  clipPath="url(#aura-face-oval)"
                  stroke="rgba(255,255,255,0.96)"
                  strokeWidth="0.7"
                  strokeDasharray="1.6 1.1"
                />
              ))}
              {sections.map((section) => (
                <text
                  key={`${section.key}-label`}
                  x="50"
                  y={(section.start + section.end) / 2}
                  className={
                    section.key === activeSection
                      ? "face-zone-label is-active"
                      : "face-zone-label"
                  }>
                  {section.label}
                </text>
              ))}
            </>
          ) : (
            <>
              <polygon
                points={oval}
                fill="rgba(24,35,31,0.04)"
                stroke="rgba(255,255,255,0.82)"
                strokeWidth="0.42"
              />
              {FEATURE_ZONES.flatMap((zone) =>
                zone.polygons.map((indices, index) => (
                  <polygon
                    key={`${zone.key}-${index}`}
                    points={pointList(points, indices)}
                    fill={zone.color}
                    opacity={zone.key === activeFeature ? 0.42 : 0.09}
                    stroke={
                      zone.key === activeFeature
                        ? "rgba(255,255,255,0.94)"
                        : "rgba(255,255,255,0.36)"
                    }
                    strokeWidth={zone.key === activeFeature ? 0.52 : 0.22}
                  />
                )),
              )}
            </>
          )}
        </svg>
        <span className="face-map-badge">
          {mode === "thirds" ? selectedSection.label : selectedFeature.label}
        </span>
      </div>

      <div className="face-zone-controls" aria-label="표시할 얼굴 구획">
        {(mode === "thirds" ? sections : FEATURE_ZONES).map((item) => {
          const active =
            mode === "thirds"
              ? item.key === activeSection
              : item.key === activeFeature;
          return (
            <button
              className={active ? "is-active" : ""}
              key={item.key}
              type="button"
              onClick={() => {
                if (mode === "thirds") {
                  setActiveSection(item.key as FaceSectionKey);
                } else {
                  setActiveFeature(
                    item.key as (typeof FEATURE_ZONES)[number]["key"],
                  );
                }
              }}>
              {item.label}
            </button>
          );
        })}
      </div>
      <p className="face-zone-copy">
        {mode === "thirds" ? selectedSection.copy : selectedFeature.copy}
      </p>
    </div>
  );
}

type TonePreviewMode = "original" | "recommended" | "contrast";

function PersonalColorPreview({
  imageUrl,
  points,
  tone,
}: {
  imageUrl: string;
  points: FacePoint[];
  tone: PhotoAnalysis["tone"];
}) {
  const [mode, setMode] = useState<TonePreviewMode>("recommended");
  const [selectedColorIndex, setSelectedColorIndex] = useState(0);
  const [intensity, setIntensity] = useState(48);
  const palette =
    mode === "contrast" ? tone.avoidPalette : tone.palette;
  const selectedColor = palette[selectedColorIndex] ?? palette[0] ?? "#D8B5BE";
  const faceClipPath = `polygon(${FACE_OVAL_INDICES
    .filter((index) => points[index])
    .map(
      (index) =>
        `${(points[index].x * 100).toFixed(2)}% ${(points[index].y * 100).toFixed(2)}%`,
    )
    .join(",")})`;
  const previewOpacity = mode === "original" ? 0 : 0.06 + intensity / 460;

  const chooseMode = (nextMode: TonePreviewMode) => {
    setMode(nextMode);
    setSelectedColorIndex(0);
  };

  return (
    <div className="tone-preview">
      <div className="tone-preview-heading">
        <div>
          <span className="status-chip">내 사진 컬러 드레이핑</span>
          <h3>내 얼굴에 직접 컬러를 대보세요</h3>
          <p>
            추천색과 비교색이 얼굴에 주는 반사광을 같은 사진에서 비교할 수 있어요.
          </p>
        </div>
        <strong>{mode === "original" ? "원본" : selectedColor.toUpperCase()}</strong>
      </div>

      <div className="tone-preview-stage">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl} alt="퍼스널 컬러를 적용해 비교하는 내 얼굴 사진" />
        {mode !== "original" ? (
          <>
            <div
              className="tone-face-light"
              style={{
                background: `radial-gradient(circle at 50% 58%, ${selectedColor} 0%, ${selectedColor} 54%, transparent 76%)`,
                clipPath: faceClipPath,
                opacity: previewOpacity,
              }}
            />
            <div
              className="tone-drape"
              style={{
                background: `radial-gradient(ellipse at 50% 4%, rgba(255,255,255,0.68) 0%, rgba(255,255,255,0.2) 34%, rgba(255,255,255,0) 62%), ${selectedColor}`,
                opacity: 0.64 + intensity / 300,
              }}
            />
          </>
        ) : null}
        <span
          className={`tone-preview-badge tone-${mode}`}>
          {mode === "original"
            ? "원본 사진"
            : mode === "recommended"
              ? `${tone.label} 추천색`
              : "비교색"}
        </span>
      </div>

      <div className="tone-mode-tabs" role="tablist" aria-label="퍼스널 컬러 비교">
        <button
          className={mode === "original" ? "is-active" : ""}
          type="button"
          role="tab"
          aria-selected={mode === "original"}
          onClick={() => chooseMode("original")}>
          원본
        </button>
        <button
          className={mode === "recommended" ? "is-active" : ""}
          type="button"
          role="tab"
          aria-selected={mode === "recommended"}
          onClick={() => chooseMode("recommended")}>
          추천 컬러
        </button>
        <button
          className={mode === "contrast" ? "is-active" : ""}
          type="button"
          role="tab"
          aria-selected={mode === "contrast"}
          onClick={() => chooseMode("contrast")}>
          비교 컬러
        </button>
      </div>

      {mode !== "original" ? (
        <>
          <div className="tone-swatch-picker" aria-label="사진에 적용할 컬러">
            {palette.map((color, index) => (
              <button
                className={index === selectedColorIndex ? "is-active" : ""}
                key={`${mode}-${color}`}
                type="button"
                aria-label={`${color} 컬러 적용`}
                aria-pressed={index === selectedColorIndex}
                style={{backgroundColor: color}}
                onClick={() => setSelectedColorIndex(index)}
              />
            ))}
          </div>
          <label className="tone-intensity">
            <span>컬러 반사 강도</span>
            <input
              type="range"
              min="20"
              max="75"
              value={intensity}
              onChange={(event) => setIntensity(Number(event.target.value))}
            />
            <strong>{intensity}%</strong>
          </label>
        </>
      ) : null}
      <p className="tone-preview-note">
        실제 화장 합성이 아니라 동일 사진에 컬러 드레이프와 약한 반사광을 적용한 비교
        미리보기예요. 조명과 화면 색상에 따라 다르게 보일 수 있어요.
      </p>
    </div>
  );
}

function AppHeader() {
  return (
    <header className="brand-row">
      <div className="brand" aria-label="AURA">AURA</div>
      <div className="privacy-chip">
        <span className="chip-dot" aria-hidden="true" />
        AWS Bedrock 맞춤 분석
      </div>
    </header>
  );
}

function Intro({
  onCamera,
  onLibrary,
  onPrepare,
  onAcceptConsent,
  consentAccepted,
  error,
}: {
  onCamera: () => void;
  onLibrary: () => void;
  onPrepare: () => void;
  onAcceptConsent: () => void;
  consentAccepted: boolean;
  error: string;
}) {
  return (
    <main className="quick-start-shell">
      <section className="quick-start-card">
        <div className="quick-start-copy">
          <span className="quick-start-kicker">
            <span aria-hidden="true" />
            로그인 없이 바로 체험
          </span>
          <h1>정면 사진 한 장이면<br />충분해요</h1>
          <p>촬영하거나 이미지를 첨부하면 얼굴 구획과 퍼스널 컬러를 분석해요.</p>
          <div className="quick-start-meta" aria-label="체험 정보">
            <span>1장 촬영</span>
            <span>약 20–60초</span>
            <span>원본 미저장</span>
          </div>
        </div>

        <div className="quick-start-actions">
          {consentAccepted ? (
            <div className="quick-consent-complete">
              <span aria-hidden="true">✓</span>
              AI 분석 동의 완료 · 원본 사진은 저장하지 않아요.
            </div>
          ) : (
            <div className="quick-consent">
              <div>
                <strong>외부 AI 분석 동의</strong>
                <p>
                  사진을 AURA AWS 백엔드와 Amazon Bedrock에 전송해 결과를 만들며,
                  원본은 저장하지 않아요.
                </p>
              </div>
              <button
                className="consent-action"
                type="button"
                onClick={onAcceptConsent}>
                동의하고 시작
              </button>
            </div>
          )}
          {error ? <div className="error-banner" role="alert">{error}</div> : null}
          <div className="quick-action-grid">
            <button
              className="primary-button"
              type="button"
              onPointerDown={onPrepare}
              onFocus={onPrepare}
              onClick={onCamera}
              disabled={!consentAccepted}>
              <CameraIcon />
              카메라로 촬영
            </button>
            <button
              className="secondary-button"
              type="button"
              onPointerDown={onPrepare}
              onFocus={onPrepare}
              onClick={onLibrary}
              disabled={!consentAccepted}>
              <ImageIcon />
              이미지 첨부
            </button>
          </div>
          <p className="quick-fine-print">
            RGB 사진 기반 웹 체험이며 TrueDepth·실시간 AR은 포함하지 않아요.
          </p>
        </div>
      </section>
    </main>
  );
}

function Analyzing({imageUrl, progressCopy}: {imageUrl: string; progressCopy: string}) {
  return (
    <main className="analysis-shell" aria-live="polite">
      <section className="analysis-card">
        <div className="analysis-image-wrap">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="analysis-image" src={imageUrl} alt="분석 중인 얼굴 사진" />
          <div className="scan-corners" aria-hidden="true" />
          <div className="scan-line" aria-hidden="true" />
        </div>
        <div className="analysis-copy">
          <h2>{progressCopy}</h2>
          <p>AURA 서버 메모리에서 사진을 처리하며 AWS Bedrock이 앱과 같은 전체 보고서를 만들고 있어요.</p>
          <div className="progress-track" aria-hidden="true"><div className="progress-bar" /></div>
        </div>
      </section>
    </main>
  );
}

const INITIAL_GUIDE: FaceGuideAssessment = {
  ready: false,
  status: "loading",
  message: "카메라를 준비하고 있어요",
  landmarks: [],
};

function mapCameraLandmarks(
  points: FacePoint[],
  video: HTMLVideoElement | null,
  stage: HTMLElement | null,
) {
  if (!video?.videoWidth || !video.videoHeight || !stage || points.length === 0) {
    return [];
  }
  const {height: stageHeight, width: stageWidth} = stage.getBoundingClientRect();
  if (!stageWidth || !stageHeight) return [];
  const scale = Math.min(
    stageWidth / video.videoWidth,
    stageHeight / video.videoHeight,
  );
  const displayedWidth = video.videoWidth * scale;
  const displayedHeight = video.videoHeight * scale;
  const offsetX = (stageWidth - displayedWidth) / 2;
  const offsetY = (stageHeight - displayedHeight) / 2;
  return points.map((point) => ({
    ...point,
    x: 1 - (offsetX + point.x * displayedWidth) / stageWidth,
    y: (offsetY + point.y * displayedHeight) / stageHeight,
  }));
}

function LiveCamera({
  onCapture,
  onClose,
  onFallback,
}: {
  onCapture: (blob: Blob) => void;
  onClose: () => void;
  onFallback: () => void;
}) {
  const stageRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const readyFramesRef = useRef(0);
  const missedFramesRef = useRef(0);
  const detectionErrorsRef = useRef(0);
  const smoothedPointsRef = useRef<FacePoint[]>([]);
  const [guide, setGuide] = useState<FaceGuideAssessment>(INITIAL_GUIDE);
  const [cameraError, setCameraError] = useState("");
  const [videoReady, setVideoReady] = useState(false);
  const [cameraPoints, setCameraPoints] = useState<FacePoint[]>([]);

  const stopCamera = useCallback(() => {
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let analyzing = false;
    let lastDetectionAt = 0;

    const analyzeLoop = async (timestamp: number) => {
      if (!mountedRef.current) return;
      const video = videoRef.current;
      if (
        video &&
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        !analyzing &&
        timestamp - lastDetectionAt >= 140
      ) {
        analyzing = true;
        lastDetectionAt = timestamp;
        try {
          const assessment = await assessCameraFrame(video, timestamp);
          if (assessment.landmarks.length > 0 && mountedRef.current) {
            missedFramesRef.current = 0;
            const mapped = mapCameraLandmarks(
              assessment.landmarks,
              video,
              stageRef.current,
            );
            const previous = smoothedPointsRef.current;
            const smoothed =
              previous.length === mapped.length
                ? mapped.map((point, index) => ({
                    ...point,
                    x: previous[index].x * 0.58 + point.x * 0.42,
                    y: previous[index].y * 0.58 + point.y * 0.42,
                  }))
                : mapped;
            smoothedPointsRef.current = smoothed;
            setCameraPoints(smoothed);
          } else if (mountedRef.current) {
            missedFramesRef.current += 1;
            if (missedFramesRef.current >= 3) {
              smoothedPointsRef.current = [];
              setCameraPoints([]);
            }
          }
          if (assessment.ready) {
            readyFramesRef.current += 1;
            if (mountedRef.current) {
              setGuide(
                readyFramesRef.current >= 2
                  ? assessment
                  : {
                      ...assessment,
                      ready: false,
                      status: "loading",
                      message: "얼굴 위치를 확인하고 있어요",
                    },
              );
            }
          } else {
            readyFramesRef.current = 0;
            if (mountedRef.current) setGuide(assessment);
          }
          detectionErrorsRef.current = 0;
        } catch {
          readyFramesRef.current = 0;
          detectionErrorsRef.current += 1;
          if (mountedRef.current && detectionErrorsRef.current >= 3) {
            setCameraError("얼굴 가이드를 불러오지 못했어요. 사진에서 선택해 주세요.");
          }
        } finally {
          analyzing = false;
        }
      }
      frameRef.current = window.requestAnimationFrame(analyzeLoop);
    };

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("이 브라우저에서는 실시간 카메라를 열 수 없어요.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: "user",
            width: {ideal: 1080},
            height: {ideal: 1440},
            aspectRatio: {ideal: 0.75},
          },
        });
        if (!mountedRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const videoTrack = stream.getVideoTracks()[0];
        const capabilities = videoTrack?.getCapabilities?.() as
          | (MediaTrackCapabilities & {zoom?: {min?: number}})
          | undefined;
        const minimumZoom = capabilities?.zoom?.min;
        if (videoTrack && typeof minimumZoom === "number") {
          await videoTrack
            .applyConstraints({
              advanced: [{zoom: minimumZoom} as MediaTrackConstraintSet],
            })
            .catch(() => undefined);
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setVideoReady(true);
        frameRef.current = window.requestAnimationFrame(analyzeLoop);
        void preloadFaceAnalyzer().catch(() => undefined);
      } catch {
        setCameraError(
          "카메라 권한을 허용하지 않았거나 카메라를 열 수 없어요. 사진에서 선택해 주세요.",
        );
      }
    };

    void Promise.all([
      preloadCameraFaceGuide().catch(() => undefined),
      startCamera(),
    ]);

    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  const capture = () => {
    const video = videoRef.current;
    if (!video || !videoReady || !guide.ready || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.translate(canvas.width, 0);
    context.scale(-1, 1);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        stopCamera();
        onCapture(blob);
      },
      "image/jpeg",
      0.92,
    );
  };

  return (
    <main className="camera-shell">
      <section ref={stageRef} className="camera-stage">
        <video
          ref={videoRef}
          className="camera-video"
          autoPlay
          muted
          playsInline
          aria-label="전면 카메라 미리보기"
        />
        {cameraPoints.length > 0 ? (
          <div className={`camera-face-mesh ${guide.ready ? "is-ready" : ""}`}>
            <MeshOverlay points={cameraPoints} />
          </div>
        ) : null}
        <div className="camera-shade" aria-hidden="true">
          <div className={`camera-oval ${guide.ready ? "is-ready" : ""}`}>
            <span className="guide-corner corner-one" />
            <span className="guide-corner corner-two" />
            <span className="guide-corner corner-three" />
            <span className="guide-corner corner-four" />
          </div>
        </div>
        <button
          className="camera-close"
          type="button"
          onClick={() => {
            stopCamera();
            onClose();
          }}
          aria-label="카메라 닫기">
          ×
        </button>
        <div className="camera-copy">
          <p className="camera-eyebrow">AURA FACE CAPTURE</p>
          <h1>얼굴을 타원 안에 맞춰 주세요</h1>
          <p>정면을 보고 표정을 편하게 유지해 주세요.</p>
        </div>
        <div className="camera-controls">
          {cameraError ? (
            <>
              <div className="camera-error" role="alert">{cameraError}</div>
              <button className="camera-fallback" type="button" onClick={onFallback}>
                사진에서 선택
              </button>
            </>
          ) : (
            <>
              <div
                className={`camera-status status-${guide.status}`}
                aria-live="polite">
                <span className="camera-status-dot" />
                {guide.message}
              </div>
              <button
                className={`camera-shutter ${guide.ready ? "is-ready" : ""}`}
                type="button"
                onClick={capture}
                disabled={!videoReady || !guide.ready}
                aria-label="얼굴 사진 촬영">
                <span />
              </button>
              <p className="camera-hint">
                {guide.ready ? "흰색 버튼을 눌러 촬영하세요" : "얼굴이 맞으면 버튼이 활성화돼요"}
              </p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

function Section({
  number,
  title,
  children,
}: {
  number: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="report-section">
      <span className="section-number">{number}</span>
      <h2 className="section-heading">{title}</h2>
      {children}
    </section>
  );
}

function SpectrumRail({
  label,
  left,
  right,
  value,
}: {
  label: string;
  left: string;
  right: string;
  value: number;
}) {
  return (
    <div className="spectrum-row">
      <div className="spectrum-heading">
        <strong>{label}</strong>
        <span>{Math.round(value * 100)}%</span>
      </div>
      <div className="spectrum-labels"><span>{left}</span><span>{right}</span></div>
      <div className="spectrum-track">
        <span className="spectrum-fill" style={{width: `${value * 100}%`}} />
        <span className="spectrum-marker" style={{left: `${value * 100}%`}} />
      </div>
    </div>
  );
}

function PaletteRow({
  title,
  colors,
}: {
  title: string;
  colors: string[];
}) {
  return (
    <div className="palette-group">
      <span className="palette-title">{title}</span>
      <div className="palette" aria-label={title}>
        {colors.map((color) => (
          <span
            className="swatch"
            key={`${title}-${color}`}
            style={{backgroundColor: color}}
            title={color}
          />
        ))}
      </div>
    </div>
  );
}

function LookCard({
  look,
  variant,
}: {
  look: PhotoAnalysis["looks"]["natural"];
  variant: "natural" | "glam";
}) {
  const purpose =
    variant === "natural"
      ? "데일리 메이크업 추천"
      : "특별한 날 메이크업 추천";

  return (
    <article className={`look-card look-${variant}`}>
      <div className="look-card-heading">
        <span className="look-purpose">{purpose}</span>
        <span className="look-chip">{look.chip}</span>
      </div>
      <h3>{look.title}</h3>
      <p className="look-description">{look.description}</p>
      <div className="look-rows">
        {look.rows.map((row) => (
          <div className="look-row" key={`${look.chip}-${row.category}`}>
            <strong>{row.category}</strong>
            <div>
              <span>{row.title}</span>
              <p>{row.why}</p>
            </div>
          </div>
        ))}
      </div>
    </article>
  );
}

function Report({
  result,
  imageUrl,
  qrDataUrl,
  onReset,
}: {
  result: PhotoAnalysis;
  imageUrl: string;
  qrDataUrl: string;
  onReset: () => void;
}) {
  const measuredAt = useMemo(
    () =>
      new Intl.DateTimeFormat("ko-KR", {
        year: "numeric",
        month: "long",
        day: "numeric",
      }).format(new Date()),
    [],
  );
  const primaryKeyword = result.impression.keywords[0] ?? "자연스러운";
  const oneLineSummary = `${result.tone.label} · ${result.faceShape.label} · ${primaryKeyword}`;

  const skinAdvice = (heading: string, label: string, description: string) => {
    const reading = `${heading} ${label} ${description}`.toLowerCase();
    const isLow =
      /거의 없음|낮은|낮음|옅은|미세|작은|높은 톤 균일|고른|매끄러운|균형 잡힌/.test(
        reading,
      );
    const isHigh =
      /두드러|뚜렷|진한|높은 붉|넓은|거친|불균일|부족|과도|강한/.test(
        reading,
      );

    if (reading.includes("모공")) {
      if (isLow) {
        return "모공 커버 프라이머는 생략하거나 코 옆에만 극소량 사용하고, 얇은 베이스로 현재의 매끄러운 결을 살려 보세요.";
      }
      return "모공이 보이는 부위에만 프라이머를 얇게 누르고, 베이스는 문지르지 말고 퍼프로 가볍게 밀착해 보세요.";
    }
    if (reading.includes("유·수분") || reading.includes("건조") || reading.includes("유분")) {
      if (reading.includes("건조") || reading.includes("수분 부족")) {
        return "수분 크림을 충분히 흡수시킨 뒤 촉촉한 베이스를 얇게 올리고, 파우더는 꼭 필요한 부위에만 사용해 보세요.";
      }
      if (reading.includes("유분") || reading.includes("번들")) {
        return "가벼운 수분 제품 후 세미매트 베이스를 얇게 바르고, T존과 콧방울만 투명 파우더로 눌러 보세요.";
      }
      return "수분감 있는 기초를 얇게 흡수시킨 뒤, 볼은 촉촉하게 두고 T존만 가볍게 고정해 보세요.";
    }
    if (reading.includes("광택") || reading.includes("반사광") || reading.includes("t존")) {
      if (reading.includes("자연") || reading.includes("새틴") || reading.includes("은은")) {
        return "현재의 자연스러운 윤광은 남기고, 메이크업이 무너지는 T존과 콧방울만 작은 브러시로 가볍게 고정해 보세요.";
      }
      return "광이 강한 중앙부만 작은 브러시로 파우더 처리하고, 볼의 자연스러운 윤광은 남겨 입체감을 살려 보세요.";
    }
    if (reading.includes("색소")) {
      if (isLow) {
        return "전체 커버는 최소화하고, 눈에 띄는 작은 지점이 있을 때만 피부색 컨실러를 얇게 사용해 현재의 균일함을 살려 보세요.";
      }
      return "전체 커버력을 높이기보다 색소가 보이는 지점에만 피부색과 가까운 컨실러를 얇게 겹쳐 보세요.";
    }
    if (reading.includes("붉은기")) {
      if (isLow) {
        return "그린 코렉터를 얼굴 전체에 쓰지 말고, 붉어지는 부위가 생길 때만 뉴트럴 베이지를 소량 사용해 보세요.";
      }
      return "붉은 부위에만 그린 또는 뉴트럴 베이지 코렉터를 소량 사용하고, 피부색 베이스를 얇게 덮어 보세요.";
    }
    if (reading.includes("다크") || reading.includes("눈 밑")) {
      if (isLow) {
        return "두꺼운 컨실러 대신 촉촉한 피치 베이스를 눈 밑 안쪽에만 얇게 두어 자연스러운 입체감을 유지해 보세요.";
      }
      return "눈 밑의 어두운 영역에 피치 코렉터를 아주 얇게 두고, 밝은 컨실러는 중앙에만 소량 사용해 보세요.";
    }
    if (reading.includes("균일") || reading.includes("밝기")) {
      if (isLow && !isHigh) {
        return "톤 보정 베이스를 두껍게 올리기보다 투명한 베이스를 얇게 펴 발라 현재의 고른 피부 톤을 살려 보세요.";
      }
      return "피부 전체는 얇은 톤 보정 베이스로 정리하고, 색 차이가 남는 부위만 컨실러로 보완해 자연스러운 결을 남겨 보세요.";
    }
    if (reading.includes("결")) {
      if (isLow) {
        return "실리콘 프라이머를 넓게 쓰지 말고 수분 베이스를 얇게 밀착해 현재의 매끄러운 피부결을 그대로 보여 주세요.";
      }
      return "수분 프라이머를 얇게 흡수시킨 뒤 퍼프로 베이스를 눌러 바르면 들뜸 없이 피부결을 정돈할 수 있어요.";
    }
    if (reading.includes("볼 색감")) {
      return `${result.tone.label} 팔레트의 치크를 볼 중앙에서 바깥으로 얇게 연결하면 현재 피부 색감과 자연스럽게 어울려요.`;
    }
    if (reading.includes("대비")) {
      return "눈썹·아이·립을 모두 진하게 만들기보다 한 부위만 대비를 높이고 나머지는 부드럽게 연결해 보세요.";
    }
    if (reading.includes("베이스 제안")) {
      return "얼굴 전체를 두껍게 덮지 말고 중앙부터 얇게 펴 바른 뒤, 필요한 부위만 한 번 더 겹쳐 보세요.";
    }
    if (reading.includes("신뢰")) {
      return "다음 촬영은 자연광을 정면으로 받고 필터를 끈 상태에서 진행하면 피부 표현을 더 안정적으로 비교할 수 있어요.";
    }
    return "수분 프라이머로 피부결을 정돈한 뒤 얇은 베이스를 두드려 밀착하고, 필요한 부위만 부분 커버해 보세요.";
  };

  const share = async () => {
    const shareData = {
      title: "AURA 사진 기반 얼굴 분석",
      text: "사진 한 장으로 확인하는 AURA 뷰티 리포트를 체험해 보세요.",
      url: window.location.href,
    };
    if (navigator.share) {
      await navigator.share(shareData).catch(() => undefined);
    } else {
      await navigator.clipboard.writeText(window.location.href);
      window.alert("체험 링크를 복사했어요.");
    }
  };

  return (
    <main className="report-shell">
      <div className="report-topbar">
        <button className="ghost-button" type="button" onClick={onReset}>
          <ArrowIcon /> 다시 분석
        </button>
        <p className="report-kicker">맞춤 분석 보고서 · {measuredAt}</p>
        <span aria-hidden="true" style={{width: 92}} />
      </div>

      <section className="report-hero">
        <div className="report-photo-wrap">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="report-photo" src={imageUrl} alt="분석한 얼굴 사진" />
          <MeshOverlay points={result.landmarks} />
        </div>
        <div className="report-summary">
          <span className="report-summary-label">
            <span aria-hidden="true" />
            AURA 한 줄 요약
          </span>
          <h1 className="report-one-line">{oneLineSummary}</h1>
        </div>
      </section>

      <Section number="01 · PROPORTION" title="얼굴의 구획부터 볼게요">
        <div className="report-card">
          <div className="face-proportion-layout">
            <FaceSectionMap imageUrl={imageUrl} points={result.landmarks} />
            <div className="ratio-copy-column">
              <div className="ratio-bars">
                <div className="ratio-row">
                  <span>상안부</span>
                  <div className="ratio-track"><div className="ratio-fill" style={{width: "56%", opacity: 0.3}} /></div>
                  <strong>제외</strong>
                </div>
                <div className="ratio-row">
                  <span>중안부</span>
                  <div className="ratio-track"><div className="ratio-fill" style={{width: "78%"}} /></div>
                  <strong>1.00</strong>
                </div>
                <div className="ratio-row">
                  <span>하안부</span>
                  <div className="ratio-track"><div className="ratio-fill" style={{width: `${Math.min(100, result.vertical.lower * 78)}%`}} /></div>
                  <strong>{result.vertical.lower.toFixed(2)}</strong>
                </div>
              </div>
              <p className="card-copy">{result.vertical.description}</p>
              <div className="notice">
                상안부는 사진만으로 실제 헤어라인을 안정적으로 찾기 어려워 수치 측정에서 제외하고, 화면에는 얼굴 메시 기준 참고 구획만 표시했어요.
              </div>
            </div>
          </div>
        </div>
      </Section>

      <Section number="02 · FEATURES" title="부위별 인상 균형이에요">
        <div className="feature-grid">
          {result.features.map((feature) => (
            <article className="feature-card" key={feature.title}>
              <span className="summary-label">{feature.title}</span>
              <h3>{feature.value}</h3>
              <p>{feature.description}</p>
            </article>
          ))}
        </div>
      </Section>

      <Section number="03 · PERSONAL COLOR" title="퍼스널 컬러 방향을 볼게요">
        <div className="report-card personal-color-panel">
          <PersonalColorPreview
            imageUrl={imageUrl}
            points={result.landmarks}
            tone={result.tone}
          />
          <div className="tone-lead">
            <div className="tone-orbit">
              <div className="tone-orbit-inner">
                <div>
                  <strong>{result.tone.label}</strong>
                  <span>
                    {result.tone.confidence === null
                      ? "사진 기반 추정"
                      : `측정 신뢰도 ${result.tone.confidence}%`}
                  </span>
                </div>
              </div>
            </div>
            <div className="tone-lead-copy">
              <span className="status-chip">{result.tone.brightness}</span>
              <h3>{result.tone.label}</h3>
              <p>{result.tone.description}</p>
              <span className="tone-secondary">
                2순위 · {result.tone.secondaryLabel}
              </span>
            </div>
          </div>
          {result.tone.probabilities.length > 0 ? (
            <div className="probability-list" aria-label="퍼스널 컬러 가능성">
              {result.tone.probabilities.map((item, index) => (
                <div className={`probability-chip rank-${index + 1}`} key={item.label}>
                  <span>{item.label}</span>
                  <strong>{Math.round(item.ratio * 100)}%</strong>
                </div>
              ))}
            </div>
          ) : null}
          <div className="spectrum-grid">
            {result.tone.axes.map((axis) => (
              <SpectrumRail key={axis.label} {...axis} />
            ))}
          </div>
          <div className="palette-columns">
            <PaletteRow title="잘 어울리는 색" colors={result.tone.palette} />
            <PaletteRow title="멀리 두면 좋은 색" colors={result.tone.avoidPalette} />
          </div>
          <div className="notice">
            조명과 카메라 색보정의 영향을 받는 사진 기반 방향이에요. 드레이핑을 포함한 전문 퍼스널 컬러 진단을 대신하지 않아요.
          </div>
        </div>
      </Section>

      <Section number="04 · IMPRESSION" title="전체 인상을 연결해 볼게요">
        <div className="report-card impression-card">
          <div className="impression-map">
            <div className="impression-cross" aria-hidden="true">
              <span />
              <span />
              <i
                style={{
                  left: `${result.impression.axes[0].value * 100}%`,
                  top: `${(1 - result.impression.axes[1].value) * 100}%`,
                }}
              />
            </div>
            <span className="map-label map-top">생기</span>
            <span className="map-label map-bottom">차분</span>
            <span className="map-label map-left">부드러움</span>
            <span className="map-label map-right">또렷함</span>
          </div>
          <div className="impression-copy">
            <div className="keyword-row">
              {result.impression.keywords.map((keyword) => (
                <span className="quality-pill" key={keyword}>{keyword}</span>
              ))}
            </div>
            {result.impression.axes.map((axis) => (
              <SpectrumRail key={axis.label} {...axis} />
            ))}
            <p className="card-copy">{result.impression.paragraph}</p>
          </div>
        </div>
      </Section>

      <Section number="05 · STYLING" title="두 가지 룩으로 완성해 보세요">
        <div className="looks-grid">
          <LookCard look={result.looks.natural} variant="natural" />
          <LookCard look={result.looks.glam} variant="glam" />
        </div>
      </Section>

      <Section number="06 · SKIN APPEARANCE" title="사진 속 피부 표현을 정리했어요">
        <div className="report-card skin-list">
          {result.skin.map((aspect) => (
            <div className="skin-row" key={aspect.heading}>
              <div className="skin-reading">
                <span>{aspect.heading}</span>
                <strong>{aspect.label}</strong>
              </div>
              <div className="skin-copy">
                <p>{aspect.description}</p>
                <div className="skin-advice">
                  <span>이렇게 해보세요</span>
                  <p>
                    {skinAdvice(
                      aspect.heading,
                      aspect.label,
                      aspect.description,
                    )}
                  </p>
                </div>
              </div>
            </div>
          ))}
          <div className="notice">
            피부 질환이나 건강 상태를 진단하지 않아요. 촬영 조명·카메라 보정에 따라 달라지는 뷰티 참고 정보예요.
          </div>
        </div>
      </Section>

      <Section number="07 · MAKEUP GUIDE" title="핵심 포인트만 다시 볼게요">
        <div className="makeup-grid">
          {result.makeup.map((guide) => (
            <article className="makeup-card" key={guide.title}>
              <span className="summary-label">추천 {guide.title}</span>
              <h3>{guide.title} 포인트</h3>
              <p>{guide.description}</p>
            </article>
          ))}
        </div>
      </Section>

      <section className="share-panel">
        <div>
          <h2>친구에게도 AURA를 공유해 보세요</h2>
          <p>QR은 체험 페이지로 연결되며, 지금 분석한 사진이나 결과는 포함하지 않아요.</p>
          <div className="share-actions">
            <button className="share-button" type="button" onClick={share}>체험 링크 공유</button>
            <button className="ghost-button" type="button" onClick={onReset}>다른 사진 분석</button>
          </div>
        </div>
        {qrDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="qr-image" src={qrDataUrl} alt="AURA 체험 페이지 QR 코드" />
        ) : null}
      </section>

      <p className="report-footer">
        본 결과는 한 장의 RGB 사진에서 계산한 뷰티 참고 정보입니다. TrueDepth·ARKit 깊이,
        생체 인증, 의료 진단을 수행하지 않습니다. 원본 사진은 서버 저장소에 보관하지
        않으며, 웹 체험 결과는 계정이나 서버 보고서 목록에 저장되지 않습니다.
      </p>
    </main>
  );
}

export function AuraReportExperience() {
  const [stage, setStage] = useState<Stage>("intro");
  const [imageUrl, setImageUrl] = useState("");
  const [result, setResult] = useState<PhotoAnalysis | null>(null);
  const [error, setError] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [progressCopy, setProgressCopy] = useState("얼굴 포인트를 찾고 있어요");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const libraryInputRef = useRef<HTMLInputElement>(null);
  const activeObjectUrlRef = useRef("");

  useEffect(() => {
    if (stage !== "report" || qrDataUrl) return;
    void import("qrcode")
      .then(({default: QRCode}) =>
        QRCode.toDataURL(`${window.location.origin}/`, {
          width: 240,
          margin: 1,
          color: {dark: "#151a18", light: "#ffffff"},
          errorCorrectionLevel: "M",
        }),
      )
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(""));
  }, [qrDataUrl, stage]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void preloadFaceAnalyzer().catch(() => undefined);
    }, 900);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(
    () => () => {
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      }
    },
    [],
  );

  const reset = () => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = "";
    }
    setImageUrl("");
    setResult(null);
    setError("");
    setProgressCopy("얼굴 포인트를 찾고 있어요");
    setStage("intro");
    window.scrollTo({top: 0, behavior: "smooth"});
  };

  const processPhoto = useCallback(async (file: Blob) => {
    if (!consentAccepted) {
      setError("외부 AI 사진 처리 동의를 먼저 확인해 주세요.");
      setStage("intro");
      return;
    }
    if (!file.type.startsWith("image/")) {
      setError("이미지 파일만 선택할 수 있어요.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError("20MB 이하의 사진을 선택해 주세요.");
      return;
    }

    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
    }
    const nextUrl = URL.createObjectURL(file);
    activeObjectUrlRef.current = nextUrl;
    setImageUrl(nextUrl);
    setError("");
    setStage("analyzing");

    const image = new Image();
    image.decoding = "async";
    image.src = nextUrl;
    try {
      await image.decode();
      setProgressCopy("얼굴이 정면으로 잘 보이는지 확인하고 있어요");
      const localResult = await analyzeFacePhoto(image);
      const progressCopy: Record<AnalysisProgress, string> = {
        uploading: "얼굴 사진을 안전하게 전송하고 있어요",
        queued: "AWS Bedrock 분석을 시작하고 있어요",
        analyzing: "얼굴 특징과 퍼스널 컬러를 분석하고 있어요",
        styling: "맞춤 스타일링과 메이크업을 완성하고 있어요",
        completed: "전체 보고서를 정리하고 있어요",
      };
      const backendReport = await runBedrockFaceAnalysis(
        file,
        (progress) => setProgressCopy(progressCopy[progress]),
      );
      setResult(mapBedrockReport(backendReport, localResult));
      setStage("report");
      window.scrollTo({top: 0});
    } catch (analysisError) {
      const rawMessage =
        analysisError instanceof Error ? analysisError.message : "";
      const networkFailure =
        /fetch|network|wasm|model|load/i.test(rawMessage);
      setError(
        networkFailure
          ? "분석 엔진을 불러오지 못했어요. Wi-Fi나 모바일 데이터 연결을 확인한 뒤 다시 시도해 주세요."
          : analysisError instanceof Error
            ? analysisError.message
          : "분석을 완료하지 못했어요. 다른 정면 사진으로 다시 시도해 주세요.",
      );
      setStage("intro");
    }
  }, [consentAccepted]);

  const handleAcceptConsent = () => {
    setError("");
    setConsentAccepted(true);
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void processPhoto(file);
  };

  return (
    <div className="app-shell">
      {stage !== "camera" ? <AppHeader /> : null}
      <input
        ref={libraryInputRef}
        className="sr-only"
        type="file"
        accept="image/*"
        aria-label="사진 보관함에서 얼굴 사진 선택"
        onChange={handleFile}
      />
      {stage === "intro" ? (
        <Intro
          onCamera={() => {
            setError("");
            setStage("camera");
          }}
          onLibrary={() => libraryInputRef.current?.click()}
          onPrepare={() => {
            void preloadFaceAnalyzer().catch(() => undefined);
            void preloadCameraFaceGuide().catch(() => undefined);
          }}
          onAcceptConsent={handleAcceptConsent}
          consentAccepted={consentAccepted}
          error={error}
        />
      ) : null}
      {stage === "camera" ? (
        <LiveCamera
          onCapture={(blob) => void processPhoto(blob)}
          onClose={() => setStage("intro")}
          onFallback={() => {
            setStage("intro");
            window.setTimeout(() => libraryInputRef.current?.click(), 0);
          }}
        />
      ) : null}
      {stage === "analyzing" ? (
        <Analyzing imageUrl={imageUrl} progressCopy={progressCopy} />
      ) : null}
      {stage === "report" && result ? (
        <Report
          result={result}
          imageUrl={imageUrl}
          qrDataUrl={qrDataUrl}
          onReset={reset}
        />
      ) : null}
    </div>
  );
}
