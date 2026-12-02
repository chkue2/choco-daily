# 초코의 일상 — GitHub Pages 배포

요청 기준: 2026년 11월. 공식 문서 확인일: 2026년 12월 2일. 아래는 확인일의 공식 문서에 근거한 절차이며, 11월 당시 화면의 보관본을 검증한 것은 아닙니다.

## 공개 범위부터 확인

일반 GitHub Pages는 공개 웹사이트입니다. 저장소가 비공개여도 사이트 자체는 공개됩니다. Free 요금제로 Pages를 사용하려면 공개 저장소가 필요하며, Pro 등은 비공개 저장소에서도 Pages를 지원합니다. 저장소를 비공개로 만드는 것만으로 사이트 접근을 제한할 수는 없습니다. 아내에게만 주소를 보내더라도 다른 사람이 주소를 전달받거나 알아내면 접속할 수 있습니다. 두 사람만의 접근을 보장하려면 인증을 제공하는 호스팅이 필요합니다.

현재 HTML에는 다음 설정이 들어 있습니다.

```html
<meta name="robots" content="noindex, nofollow, noimageindex" />
```

이 지시를 준수하는 검색엔진에 페이지 검색 제외와 이미지 색인 제외를 요청합니다. 인증이나 파일 다운로드 차단 기능은 아닙니다. 직접 연결되는 PNG·GLB 파일도 공개됩니다. 공유 미리보기 서비스도 이미지를 가져갑니다. 이미 검색된 페이지가 있다면 검색엔진이 다시 방문한 뒤에 반영되므로 즉시 제거를 보장하지 않습니다.

`robots.txt`에 `noindex`를 적는 방식은 Google에서 지원하지 않습니다. 또한 `Disallow: /`로 페이지 접근을 막으면 검색엔진이 HTML의 `noindex`를 읽을 수 없으므로, 크롤링 전면 차단 파일을 추가하지 않았습니다.

공식 근거: [GitHub Pages 게시 설정과 공개 범위](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site), [Google noindex 안내](https://developers.google.com/search/docs/crawling-indexing/block-indexing).

## 1. 빈 GitHub 저장소 만들기

GitHub에서 새 저장소를 만듭니다. 예시 이름은 `choco-daily`입니다. 무료 Pages를 선택한다면 Public으로 만들되 위 공개 범위를 먼저 확인하세요. README, .gitignore, 라이선스 자동 생성 옵션은 선택하지 않고 빈 저장소로 만듭니다.

현재 로컬 폴더에는 Git 저장소가 없습니다. 아래 초기화 명령은 이 상태를 기준으로 작성했습니다. 이후 다른 도구로 Git을 연결했다면 중복 초기화나 원격 등록을 하지 마세요.

## 2. 터미널에서 코드 올리기

`YOUR_USERNAME`은 본인 GitHub 계정명으로 바꾸세요. 저장소 이름을 다르게 정했다면 `choco-daily`도 변경하세요. Git이 설치되어 있고 GitHub 인증이 가능한 터미널에서 실행합니다.

```sh
cd "/Users/hangyu/Documents/study/choco"
git init -b main
git add .gitignore .github index.html styles.css src scripts
git status --short
```

여기서 업로드 목록을 확인하세요. `src`의 모든 파일은 포함됩니다. `art/`, `.blend` 제작 원본, 환경설정의 비밀 값은 제외 설정을 추가해 두었습니다. 이 명령은 README와 docs를 별도로 올리지 않습니다. `.gitignore`는 앞으로 새로 추가되는 파일을 제외하는 설정이며, 이미 커밋된 파일을 지우지는 않습니다.

공개할 파일이 맞다면 이어서 실행합니다.

```sh
git commit -m "Publish Choco daily site"
git remote add origin https://github.com/YOUR_USERNAME/choco-daily.git
git push -u origin main
```

작성자 정보가 없다는 오류가 나면 아래 값을 본인 정보로 설정하고 commit부터 다시 실행합니다. 이 설정은 현재 저장소에만 적용합니다.

```sh
git config user.name "본인 GitHub 이름"
git config user.email "본인 GitHub 커밋 이메일"
```

현재 `choco-v2.glb`는 약 55.9 MB라 GitHub 웹 화면의 파일 업로드 한도 25 MiB를 넘습니다. 그래서 위 터미널 Git 방식으로 업로드해야 합니다. 50 MiB 초과 경고는 나올 수 있지만 현재 파일은 일반 Git 업로드 차단 기준인 100 MiB보다 작습니다. [GitHub 파일 크기 제한](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github).

## 3. Pages 게시 방식 선택

저장소에서 **Settings → Pages → Build and deployment → Source → GitHub Actions**를 선택합니다.

**Actions → Deploy home tour to GitHub Pages → Run workflow**에서 `main`을 선택해 실행합니다. Pages를 설정하기 전 첫 push가 실패했을 수 있습니다. 설정 후 수동 실행하거나 실패한 실행의 **Re-run all jobs**로 다시 실행하면 됩니다.

완료되면 Settings → Pages 또는 워크플로의 `github-pages` 환경 링크에 실제 주소가 표시됩니다. 예시는 다음과 같습니다.

```text
https://YOUR_USERNAME.github.io/choco-daily/
```

이 주소는 예시이며 실제 계정명과 저장소명에 따라 달라집니다. 아내에게는 GitHub 저장소 주소가 아니라 완료 화면의 사이트 주소를 공유하세요.

배포는 GitHub Actions 러너에서 수행됩니다. `index.html`, `styles.css`, `src`를 `_site`에 복사하고 Python 표준 라이브러리로 OG 주소를 채운 뒤 Pages에 올립니다. npm/pnpm install이나 앱 빌드는 하지 않습니다. Pages 권한과 배포 환경은 기존 워크플로에 설정되어 있으며 별도 개인 토큰을 코드에 넣을 필요가 없습니다. [GitHub Pages 사용자 정의 워크플로](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

## 4. 공유 이미지와 검색 제외 확인

공유 제목은 `초코의 일상`, 공유 이미지는 `src/assets/image/thumbnail.png`입니다. OG와 Twitter 카드 메타데이터를 모두 설정했습니다. 이미지 원본은 4032×3024 PNG이며 약 4.7 MB입니다. 원본은 변경하지 않았으므로 공유 앱에 따라 잘리거나 미리보기 제공에 제한이 있을 수 있습니다.

소스 HTML의 `__SITE_URL__`은 배포 준비 과정에서 실제 Pages 주소로 치환합니다. 배포 주소가 정해지기 전 로컬 HTML에 남아 있는 것은 정상입니다. 브랜치에서 직접 게시하면 이 변환이 실행되지 않으므로 반드시 GitHub Actions를 게시 방식으로 선택하세요. 저장소명이 포함된 주소나 사용자 정의 도메인도 Pages가 전달하는 기본 주소를 사용합니다.

- [ ] 배포된 페이지 탭 제목이 `초코의 일상`인지 확인합니다.
- [ ] 배포된 HTML 소스의 `og:url`, `og:image`, `twitter:image`가 실제 HTTPS 절대 주소이고 `__SITE_URL__`이 남아 있지 않은지 확인합니다.
- [ ] `배포주소/src/assets/image/thumbnail.png`가 직접 열리는지 확인합니다.
- [ ] HTML 소스의 robots 메타 태그가 `noindex, nofollow, noimageindex`인지 확인합니다.
- [ ] 실제 공유할 메신저에서 제목과 사진이 표시되는지 확인합니다. 이미 공유한 링크는 서비스 캐시 때문에 이전 미리보기가 남을 수 있습니다.
- [ ] Chrome, Edge, iPhone Safari에서 문 열기, 이동, 초코 명령, 옷 변경과 새로고침이 정상인지 확인합니다.
- [ ] 휴대폰 데이터 환경에서 첫 모델 로딩 시간을 확인합니다. 현재 모델 용량 때문에 최초 로딩은 네트워크 상태의 영향을 받습니다.

이번 변경은 정적 HTML 메타데이터와 배포 준비 과정에 한정되어 브라우저별 전용 API를 추가하지 않았습니다. 로컬 서버 실행, 빌드, 테스트, 실제 게시 및 메신저 미리보기 검증은 수행하지 않았습니다.

## 5. 이후 수정 배포

초기 배포가 끝난 뒤에는 프로젝트 폴더에서 변경 사항을 확인하고 다음 명령으로 올립니다.

```sh
git add .gitignore .github index.html styles.css src scripts
git status --short
git commit -m "Update Choco daily site"
git push
```

`main`에 push하면 같은 워크플로가 자동 배포됩니다. 배포 실패 시 Actions의 실패 단계부터 확인하세요. `Configure Pages` 오류는 Pages 게시 설정과 저장소 요금제를, `Prepare static files` 오류는 `SITE_URL` 및 썸네일 경로를 확인하세요. 이미지 경로의 대소문자도 실제 파일명과 같아야 합니다.
