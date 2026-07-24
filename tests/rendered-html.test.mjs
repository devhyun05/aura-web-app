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
  assert.match(html, /사진 한 장으로/);
  assert.match(html, /사진은 기기에서만 분석/);
  assert.match(html, /서버에 업로드하거나 저장하지 않아요/);
  assert.match(html, /지금 촬영하기/);
  assert.match(html, /사진에서 선택/);
  assert.doesNotMatch(html, /Your site is taking shape|codex-preview|SkeletonPreview/);
});

test("keeps capture, privacy, and social-preview contracts in source", async () => {
  const [experience, analysis, layout, packageJson] = await Promise.all([
    readFile(new URL("../app/components/AuraReportExperience.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/faceAnalysis.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.match(experience, /capture="user"/);
  assert.match(experience, /accept="image\/\*"/);
  assert.match(experience, /20 \* 1024 \* 1024/);
  assert.match(experience, /URL\.revokeObjectURL/);
  assert.doesNotMatch(experience, /\bfetch\s*\(/);
  assert.match(analysis, /numFaces:\s*2/);
  assert.match(analysis, /result\.faceLandmarks\.length > 1/);
  assert.match(layout, /images:\s*\["\/og\.png"\]/);
  assert.match(packageJson, /"next": "16\.2\.11"/);

  await access(new URL("../public/og.png", import.meta.url));
  await assert.rejects(
    access(new URL("app/_sites-preview/SkeletonPreview.tsx", templateRoot)),
  );
});
