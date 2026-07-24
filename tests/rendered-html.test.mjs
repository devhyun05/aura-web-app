import assert from "node:assert/strict";
import {access, readFile} from "node:fs/promises";
import test from "node:test";

const templateRoot = new URL("../", import.meta.url);

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const {default: worker} = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: {accept: "text/html"},
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", {status: 404}),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the AURA report experience", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<html lang="ko">/i);
  assert.match(html, /<title>AURA 사진 기반 얼굴 분석 체험<\/title>/i);
  assert.match(html, /AURA 얼굴 보고서 생성/);
  assert.match(
    html,
    /촬영한 얼굴 사진은 보고서 분석을 위해 AURA 서버 및 외부 AI 서비스로/,
  );
  assert.match(html, /사진 촬영/);
  assert.doesNotMatch(html, /AWS|Bedrock|원본 미저장|이미지 첨부/);
  assert.doesNotMatch(html, /Your site is taking shape|codex-preview|SkeletonPreview/);
});

test("keeps capture, anonymous backend, consent, and social-preview contracts in source", async () => {
  const [experience, analysis, classifier, backend, proxy, layout, packageJson] = await Promise.all([
    readFile(new URL("../app/components/AuraReportExperience.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/faceAnalysis.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/personalColorClassifier.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/auraBackend.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/aura/[...path]/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.match(experience, /facingMode:\s*"user"/);
  assert.match(experience, /촬영한 얼굴 사진은 보고서 분석을 위해 AURA 서버 및 외부 AI 서비스로/);
  assert.doesNotMatch(experience, /function QrCard/);
  assert.doesNotMatch(experience, /accept="image\/\*"/);
  assert.match(experience, /20 \* 1024 \* 1024/);
  assert.match(experience, /URL\.revokeObjectURL/);
  assert.doesNotMatch(experience, /\bfetch\s*\(/);
  assert.match(experience, /assessCameraFrame/);
  assert.match(experience, /runBedrockFaceAnalysis/);
  assert.match(experience, /function FaceSectionMap/);
  assert.match(experience, /실제 감지 좌표 위에서 확인해요/);
  assert.match(experience, /function PersonalColorPreview/);
  assert.match(experience, /어울리는 색과 피할 색을 비교해 보세요/);
  assert.match(experience, /어울리지 않는 색/);
  assert.doesNotMatch(experience, /멀리 두면 좋은 색/);
  assert.match(experience, /\$\{result\.tone\.confidence\}% 톤 근접도/);
  assert.match(experience, /컬러 반사 강도/);
  assert.match(experience, /ellipse at 50% 4%/);
  assert.match(experience, /quick-start-shell/);
  assert.match(experience, /사진 촬영/);
  assert.doesNotMatch(experience, /이미지 첨부|원본 미저장|AWS Bedrock/);
  assert.match(experience, /import\("qrcode"\)/);
  assert.match(experience, /한 줄 요약/);
  assert.match(experience, /데일리 메이크업 추천/);
  assert.match(experience, /특별한 날 메이크업 추천/);
  assert.match(experience, /look-description/);
  assert.match(experience, /skinAdvice\(\s*aspect\.heading,\s*aspect\.label,\s*aspect\.description/);
  assert.doesNotMatch(experience, /compact-summary-tags/);
  assert.doesNotMatch(experience, /BODY PROFILE/);
  assert.doesNotMatch(experience, /체형은 사진으로 단정하지 않아요/);
  assert.match(analysis, /numFaces:\s*2/);
  assert.match(analysis, /result\.faceLandmarks\.length > 1/);
  assert.match(analysis, /classifyPersonalColorPhoto/);
  assert.match(classifier, /SOFTMAX_TEMPERATURE = 0\.3/);
  assert.match(classifier, /summer_light:[\s\S]*prototype:\s*\[-0\.5,\s*-0\.7/);
  assert.match(classifier, /confidence:\s*Math\.round\(seasonScore \* 100\)/);
  assert.doesNotMatch(classifier, /frameBrightness - 0\.58/);
  assert.match(analysis, /const skinClusters = \[/);
  assert.match(analysis, /const outerLipIndices = \[/);
  assert.match(backend, /web-trial\/face-analysis\/jobs/);
  assert.match(backend, /toneLabelsAgree/);
  assert.match(backend, /\.\.\.local\.tone/);
  assert.doesNotMatch(backend, /numberValue\(colorAxes\.confidence\)/);
  assert.doesNotMatch(backend, /personalColorKey\(label\) \?\? "summer_light"/);
  assert.doesNotMatch(backend, /identity_provider|COGNITO_DOMAIN|Authorization/);
  assert.match(backend, /const API_BASE_URL = "\/api\/aura"/);
  assert.doesNotMatch(backend, /OPENAI_API_KEY|AWS_SECRET_ACCESS_KEY/);
  assert.match(proxy, /https:\/\/d3t1pbvtir1lj\.cloudfront\.net\/api/);
  assert.match(proxy, /AURA_WEB_TRIAL_SIGNING_KEY/);
  assert.match(proxy, /X-Aura-Web-Trial-Signature/);
  assert.match(proxy, /X-Aura-Web-Trial-Timestamp/);
  assert.match(proxy, /isAllowedTrialRoute/);
  assert.doesNotMatch(proxy, /AWS_SECRET_ACCESS_KEY|COGNITO_CLIENT_SECRET/);
  assert.match(layout, /images:\s*\["\/og\.png"\]/);
  assert.match(packageJson, /"next": "16\.2\.11"/);

  await access(new URL("../public/og.png", import.meta.url));
  await assert.rejects(
    access(new URL("app/_sites-preview/SkeletonPreview.tsx", templateRoot)),
  );
});
