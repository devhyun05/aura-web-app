# AURA 사진 기반 얼굴 분석 체험

QR로 접속해 iOS Safari와 Android Chrome에서 사진을 촬영하거나 선택하고,
브라우저 안에서 얼굴 비율·인상 균형·톤 방향·메이크업 가이드를 확인하는
공개 웹 체험판입니다.

## 개인정보 처리

- 사진과 얼굴 랜드마크는 사용자의 브라우저 메모리 안에서만 처리합니다.
- 사진, 얼굴 랜드마크, 분석 결과를 서버에 업로드하거나 저장하지 않습니다.
- TrueDepth·ARKit 깊이 값, 생체 인증, 신원 식별을 사용하지 않습니다.
- 모델 파일과 WebAssembly 실행 파일만 외부 CDN에서 내려받습니다.

## 실행

```bash
npm install
npm run dev
```

## 검증

```bash
npm run lint
npm test
npm audit --omit=dev
```

`npm test`는 프로덕션 빌드와 렌더링·개인정보 계약을 함께 확인합니다.
