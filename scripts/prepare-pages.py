"""배포 HTML의 공유 메타데이터에 GitHub Pages의 실제 절대 주소를 넣는다."""

import html
import os
from pathlib import Path
from urllib.parse import urlsplit


def main():
    site_url = os.environ.get("SITE_URL", "").strip().rstrip("/")
    parsed = urlsplit(site_url)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or parsed.query
        or parsed.fragment
    ):
        raise SystemExit("SITE_URL에 유효한 HTTPS Pages 기본 주소가 필요합니다.")

    page = Path("_site/index.html")
    source = page.read_text(encoding="utf-8")
    if "__SITE_URL__" not in source:
        raise SystemExit("공유 메타데이터의 __SITE_URL__ 자리표시자가 없습니다.")
    if not Path("_site/src/assets/image/thumbnail.png").is_file():
        raise SystemExit("공유 이미지 src/assets/image/thumbnail.png가 없습니다.")

    page.write_text(source.replace("__SITE_URL__", html.escape(site_url, quote=True)), encoding="utf-8")
    print("Pages 공유 주소와 썸네일 주소를 설정했습니다.")


if __name__ == "__main__":
    main()
