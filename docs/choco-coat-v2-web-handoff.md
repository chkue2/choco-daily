# 웹 Codex 전달용 · 초코 coat-v2 적용

아래 요청을 웹 작업 세션에 붙여넣으면 됩니다.

> 초코 게임의 기본 모델을 `coat-v2/comparisons`의 **candidate** 컷을 렌더할 때 쓴 GLB로 바꿔줘. 기준은 `candidate-front.png`, `candidate-face45.png`, `candidate-rear.png`, `candidate-sleepcurl.png`야. 비교 시트의 Cycles 컷은 Blender 원본이므로 웹 에셋의 기준 컷은 candidate로 봐줘. 현재 작업 트리에는 아래 변경을 적용했으니 다른 체크아웃이나 웹 배포 브랜치에 필요한 항목을 반영해줘.
>
> 1. 원본은 `art/choco/photoreal/web/coat-v2/choco-photoreal-candidate-coat-v2.glb`이고 배포 경로는 `src/assets/choco/choco-photoreal-candidate-coat-v2.glb`야. 파일 크기 51,339,124바이트, SHA-256 `80be5fdfaee7726e41e7815f020b8f4f2163da3a823a08d0737b217ddfc0be2e`를 확인해줘. `art/`는 배포에서 제외되고, 현재 GitHub Pages 워크플로는 `src/`를 정적 사이트에 복사하므로 배포 경로의 새 GLB가 브랜치에 포함되어야 해.
> 2. `src/choco-model.js`의 `COAT_MODEL_PATH`를 위 배포 파일로 지정하고 기존 `GLTFLoader`로 읽어줘. 털은 GLB에 포함된 메시와 텍스처로 그려져. 이전 strands의 동적 import, JSON·BIN 요청, 털 셰이더 예열, 털 전용 조명 연결은 기본 모델 경로에서 제거해줘. 이전 가닥 에셋은 보관해줘.
> 3. coat-v2의 다운로드 또는 필수 리그 초기화가 실패하면 기존 `choco-v2.glb`를 로드하고, 콘솔 경고와 로딩 안내에 전환 사실을 표시해줘. `src/choco.js`와 `src/main.js`에 남은 strands 전용 인자와 로딩 문구는 정리해줘. 현재 게임의 렌더러, 조명, 후처리는 사용하던 설정을 써줘.
> 4. 9개 애니메이션, 머리 방향·꼬리 회전·입/앞발 소켓, Blink 및 수면 보정 모프, 도트 나시의 단일 재질과 UV를 현재 런타임에 연결해줘. 두 침대는 각 입구 방향으로 머리를 돌리는 기존 `SleepCurl`을 쓰고, Walk/Trot의 0.12/0.18 m 기준, 점프 0.115 m, Pickup의 공 부착 1.44초를 유지해줘.
> 5. npm·pnpm 설치와 로컬 브라우저 실행은 하지 마. 적용 파일과 확인 항목을 정리해줘. 실기기 성능과 실제 게임의 조명 결과는 내가 확인할게.

## 사용자 확인 항목

- Chrome·Edge·Safari에서 네트워크에 새 coat-v2 GLB가 표시되고 `choco-fur.json`이나 가닥 BIN 요청이 생기지 않는지 확인한다. 새 GLB 요청을 막았을 때 기존 모델로 전환되는지 확인한다.
- 실제 게임 시점과 얼굴 정면·45도·뒤쪽에서 정수리·귀·눈·코·꼬리를 비교한다. 비교 컷은 Blender에서 같은 GLB를 렌더한 결과이므로 게임의 조명과 후처리로 밝기와 광택이 달라질 수 있다.
- 깜빡임·고개 돌리기에서 눈꺼풀과 털의 경계를 확인한다. 걷기·앉기·점프·두 침대의 웅크림에서 발 접지, 목과 어깨, 도트 나시의 암홀과 밑단을 확인한다.
- 공 집기 1.44초 전후와 소파에서 공을 안는 동안 공이 부착점에 맞는지, 의상 메뉴에서 도트 나시 무늬가 바뀌는지 확인한다.
- 실제 휴대폰에서 첫 로딩 시간과 카메라 회전·걷기 중 프레임 시간을 확인한다. GLB에는 삼각형 653,335개와 내장 PNG 9개가 있으며, 브라우저 FPS는 측정 후 판단한다.
