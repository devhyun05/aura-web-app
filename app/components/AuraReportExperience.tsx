"use client";

import QRCode from "qrcode";
import {
  ChangeEvent,
  ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  analyzeFacePhoto,
  preloadFaceAnalyzer,
  type FacePoint,
  type PhotoAnalysis,
} from "../lib/faceAnalysis";

type Stage = "intro" | "analyzing" | "report";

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
    [10, 109, 67, 103, 54, 21, 162, 127, 234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454, 356, 389, 251, 284, 332, 297, 338],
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
  const toPath = (indices: number[]) =>
    indices
      .filter((index) => points[index])
      .map((index) => `${points[index].x * 100},${points[index].y * 100}`)
      .join(" ");

  return (
    <svg className="mesh-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {guides.map((indices, index) => (
        <polyline
          key={`guide-${index}`}
          points={toPath(indices)}
          fill="none"
          stroke="rgba(118, 211, 223, 0.35)"
          strokeWidth="0.22"
          strokeDasharray="0.7 0.7"
        />
      ))}
      {contours.map((indices, index) => (
        <polyline
          key={`contour-${index}`}
          points={toPath(indices)}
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

function AppHeader() {
  return (
    <header className="brand-row">
      <div className="brand" aria-label="AURA">AURA</div>
      <div className="privacy-chip">
        <span className="chip-dot" aria-hidden="true" />
        사진은 기기에서만 분석
      </div>
    </header>
  );
}

function QrCard({qrDataUrl}: {qrDataUrl: string}) {
  if (!qrDataUrl) return null;
  return (
    <div className="qr-card">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="qr-image" src={qrDataUrl} alt="이 체험 페이지 QR 코드" />
      <div>
        <p className="qr-title">휴대폰으로 바로 체험</p>
        <p className="qr-copy">iPhone 카메라 또는 Android 카메라로 QR을 스캔해 주세요.</p>
      </div>
    </div>
  );
}

function Intro({
  onCamera,
  onLibrary,
  onPrepare,
  error,
  qrDataUrl,
}: {
  onCamera: () => void;
  onLibrary: () => void;
  onPrepare: () => void;
  error: string;
  qrDataUrl: string;
}) {
  return (
    <main className="intro-grid">
      <section className="hero-panel">
        <p className="eyebrow">AURA FACE REPORT · WEB EXPERIENCE</p>
        <h1 className="hero-title">사진 한 장으로<br />만나는 나의 분위기</h1>
        <p className="hero-copy">
          앱 설치 없이 얼굴의 비율과 인상 균형, 사진 환경에서 보이는 톤 방향을 살펴보고
          자연스러운 메이크업 가이드를 받아보세요.
        </p>
        <div className="feature-list" aria-label="분석 단계">
          {["468개 얼굴 포인트", "사진 기반 균형 분석", "맞춤 메이크업 가이드"].map((label, index) => (
            <div className="feature-item" key={label}>
              <span className="feature-index">0{index + 1}</span>
              {label}
            </div>
          ))}
        </div>
        <div className="scan-art" aria-hidden="true" />
      </section>

      <section className="upload-panel">
        <p className="eyebrow">약 10초 · 한 장 촬영</p>
        <h2 className="upload-title">정면 사진을 준비해 주세요</h2>
        <p className="upload-copy">
          밝은 곳에서 안경이나 머리카락이 얼굴을 많이 가리지 않은 사진일수록 결과가 안정적이에요.
        </p>
        <div className="consent-box">
          <span className="consent-check" aria-hidden="true">✓</span>
          <span>
            선택한 사진과 얼굴 포인트는 이 브라우저 안에서만 처리되며 서버에 업로드하거나 저장하지 않아요.
            아래 버튼을 누르면 로컬 분석에 동의한 것으로 봅니다.
          </span>
        </div>
        {error ? <div className="error-banner" role="alert">{error}</div> : null}
        <div className="button-stack">
          <button
            className="primary-button"
            type="button"
            onPointerDown={onPrepare}
            onFocus={onPrepare}
            onClick={onCamera}>
            <CameraIcon />
            지금 촬영하기
          </button>
          <button
            className="secondary-button"
            type="button"
            onPointerDown={onPrepare}
            onFocus={onPrepare}
            onClick={onLibrary}>
            <ImageIcon />
            사진에서 선택
          </button>
        </div>
        <QrCard qrDataUrl={qrDataUrl} />
        <p className="fine-print">
          이 웹 체험판은 RGB 사진 기반 결과예요. 앱의 TrueDepth·ARKit 깊이 측정과 실시간 AR
          메이크업은 포함하지 않으며, 결과는 의료 진단이나 신원 식별에 사용되지 않아요.
        </p>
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
          <p>사진은 전송되지 않아요. 브라우저 안에서 얼굴 포인트와 색상 균형을 계산하고 있어요.</p>
          <div className="progress-track" aria-hidden="true"><div className="progress-bar" /></div>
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
          <span className="local-chip"><span className="chip-dot" /> 사진 기반 분석 완료</span>
          <h1>{result.headline}</h1>
          <p>{result.summary}</p>
          <div className="summary-grid">
            <div className="summary-cell">
              <span className="summary-label">얼굴형 · 비율</span>
              <span className="summary-value">{result.faceShape.label}</span>
            </div>
            <div className="summary-cell">
              <span className="summary-label">톤 방향</span>
              <span className="summary-value">{result.tone.label}</span>
            </div>
            <div className="summary-cell">
              <span className="summary-label">인상 키워드</span>
              <span className="summary-value">내추럴 · 안정감</span>
            </div>
            <div className="summary-cell">
              <span className="summary-label">사진 품질</span>
              <span className="summary-value">{result.quality.score}% 활용 가능</span>
            </div>
          </div>
          <div className="quality-row">
            <span className="quality-pill">얼굴 1명 감지</span>
            <span className="quality-pill">468 포인트 측정</span>
            <span className="quality-pill">서버 저장 없음</span>
          </div>
          {result.quality.warnings.map((warning) => (
            <div className="notice" key={warning}>{warning}</div>
          ))}
        </div>
      </section>

      <Section number="01 · PROPORTION" title="얼굴의 구획부터 볼게요">
        <div className="report-card">
          <div className="ratio-visual">
            <div className="face-outline" aria-hidden="true">
              <span className="face-line" />
              <span className="face-line" />
            </div>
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
          </div>
          <p className="card-copy">{result.vertical.description}</p>
          <div className="notice">
            상안부는 사진만으로 실제 헤어라인을 안정적으로 찾기 어려워 측정에서 제외했어요.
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

      <Section number="03 · COLOR DIRECTION" title="사진에서 보이는 톤 방향이에요">
        <div className="report-card tone-panel">
          <div className="tone-orbit">
            <div className="tone-orbit-inner">
              <div>
                <strong>{result.tone.label}</strong>
                <span>{result.tone.temperature}</span>
              </div>
            </div>
          </div>
          <div>
            <span className="status-chip">{result.tone.brightness}</span>
            <div className="palette" aria-label="추천 색상">
              {result.tone.palette.map((color) => (
                <span className="swatch" key={color} style={{backgroundColor: color}} title={color} />
              ))}
            </div>
            <p className="card-copy" style={{marginTop: 0}}>{result.tone.description}</p>
            <div className="notice">
              조명과 카메라 색보정의 영향을 받는 사진 기반 방향이에요. 정확한 퍼스널 컬러 진단을 대신하지 않아요.
            </div>
          </div>
        </div>
      </Section>

      <Section number="04 · MAKEUP GUIDE" title="이렇게 연결해 보세요">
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
        생체 인증, 의료 진단을 수행하지 않으며 사진은 서버로 전송하거나 저장하지 않습니다.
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
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const libraryInputRef = useRef<HTMLInputElement>(null);
  const activeObjectUrlRef = useRef("");

  useEffect(() => {
    QRCode.toDataURL(window.location.href, {
      width: 240,
      margin: 1,
      color: {dark: "#151a18", light: "#ffffff"},
      errorCorrectionLevel: "M",
    }).then(setQrDataUrl).catch(() => setQrDataUrl(""));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void preloadFaceAnalyzer().catch(() => undefined);
    }, 900);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (stage !== "analyzing") return;
    const copies = [
      "얼굴 포인트를 찾고 있어요",
      "비율과 균형을 살펴보고 있어요",
      "톤 방향을 정리하고 있어요",
      "맞춤 가이드를 완성하고 있어요",
    ];
    let index = 0;
    const timer = window.setInterval(() => {
      index = Math.min(index + 1, copies.length - 1);
      setProgressCopy(copies[index]);
    }, 850);
    return () => window.clearInterval(timer);
  }, [stage]);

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

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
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
      const nextResult = await analyzeFacePhoto(image);
      setResult(nextResult);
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
  };

  return (
    <div className="app-shell">
      <AppHeader />
      <input
        ref={cameraInputRef}
        className="sr-only"
        type="file"
        accept="image/*"
        capture="user"
        aria-label="카메라로 얼굴 사진 촬영"
        onChange={handleFile}
      />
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
          onCamera={() => cameraInputRef.current?.click()}
          onLibrary={() => libraryInputRef.current?.click()}
          onPrepare={() => void preloadFaceAnalyzer().catch(() => undefined)}
          error={error}
          qrDataUrl={qrDataUrl}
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
