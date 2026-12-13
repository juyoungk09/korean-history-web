"""모의고사 PDF → public/exams/exams.json + 문항 원본 이미지

사용법 (프로젝트 폴더에서):  python scripts/extract-exams.py
- 프로젝트 폴더의 [Final모의고사]*.pdf, [최다빈출 공략]*.pdf 를 읽는다.
- 결과는 public/exams/ 에 저장된다. 이 폴더는 .gitignore에 들어 있어 공개 저장소·배포 사이트에 올라가지 않는다.
  (원본 PDF가 콘텐츠산업 진흥법·저작권법으로 보호되는 자료이기 때문)
필요: pip install pymupdf
"""
import glob, json, os, re, sys

import pymupdf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "exams")
HEADER_TAIL = re.compile(r"(의 식민 통치 정책\s*~.*|\.?오늘날의 대한민국.*|\.?\d\.대한민국의 발전.*|항쟁 이후\s*민주화 과정.*)$")
CIRC = "①②③④⑤"
NOISE = [
    re.compile(r"^I\d{3}-\d{3}-\d{2}-\d{2}-\d+$"),  # 문서 번호
    re.compile(r"^-\s*\d+\s*-$"),  # 쪽 번호
    re.compile(r"^zb\d+\)$"),  # 숨은 문항 표시
    re.compile(r"^2026년 2학기 기말고사 대비$"),
    # 저작권 표시 문구 (정답 쪽 가운데에 끼어 있다)
    re.compile(r"^◇"),
    re.compile(r"^1\) 제작연월일"),
    re.compile(r"^3\) 이 콘텐츠는"),
    re.compile(r"^일부터 5년간 보호됩니다"),
    re.compile(r"^전부 또는 일부를 무단으로"),
    re.compile(r"^법에 의한 법적 책임"),
]
NOTICE = re.compile(r"^\d{4}-\d{2}-\d{2}$|제작자|교육지대|최다빈출|공략\]|콘텐츠산업|무단으로 복제|법적 책임|제작연월일|보호됩니다|저작권법|^◇")
# 교과서 범위(동아출판 한국사 II 스캔본: 8·15 광복 ~ 149쪽) 밖 문항 — 시험에서 뺀다
#  - Final 1·2회 1~15번: 일제 강점기(1-1 ~ 1-x 단원) 내용
#  - 3-3 17~20번: 동아시아 영토·역사 갈등, 독도 (교과서 150쪽 이후 — 스캔본에 없음)
#  - 2-1 2번, Final 2회 16번: 극동 국제 군사 재판·냉전 형성(세계사) — 교과서 「01 냉전 체제」(73쪽 이전, 스캔본에 없음)
EXCLUDE = {
    "final1": set(range(1, 16)),
    "final2": set(range(1, 17)),
    "top21": {2},
    "top33": {17, 18, 19, 20},
}
UNIT_OF = {"2-1": 1, "2-2": 2, "2-3": 3, "2-4": 4, "3-1": 5, "3-2": 6, "3-3": 7}


def is_noise(t):
    return any(r.match(t.strip()) for r in NOISE)


class Line:
    __slots__ = ("page", "col", "x0", "y0", "x1", "y1", "chars", "qnum")

    def __init__(self, page, col, chars, qnum=None):
        self.page, self.col, self.qnum = page, col, qnum
        self.chars = sorted(chars, key=lambda c: c[1])
        self.x0 = min(c[1] for c in chars)
        self.x1 = max(c[2] for c in chars)
        self.y0 = min(c[3] for c in chars)
        self.y1 = max(c[4] for c in chars)

    @property
    def text(self):
        if self.qnum:
            return f"{self.qnum}."
        out, prev = "", None
        for ch, x0, x1, _, _ in self.chars:
            if prev is not None and x0 - prev > 2.2 and not out.endswith(" ") and ch != " ":
                out += " "
            out += ch
            prev = x1
        return out


def marker_map(doc):
    """동그라미 숫자 그림(①~⑤): 그림 내용 해시 → 숫자. 문서에서 처음 나타나는 순서대로 1~5."""
    import hashlib
    seen, order, byx = {}, [], {}
    for p in doc:
        mid = p.rect.width / 2
        for info in sorted(p.get_image_info(xrefs=True), key=lambda i: (i["bbox"][0] > mid, i["bbox"][1], i["bbox"][0])):
            b = info["bbox"]
            if not (b[2] - b[0] < 14 and b[3] - b[1] < 14 and info["xref"]):
                continue
            x = info["xref"]
            if x not in seen:
                seen[x] = hashlib.md5(doc.extract_image(x)["image"]).hexdigest()
            if seen[x] not in order:
                order.append(seen[x])
    digit = {h: CIRC[k] for k, h in enumerate(order[:5])}
    return {x: digit[h] for x, h in seen.items() if h in digit}


def page_lines(doc, pno, markers):
    p = doc[pno]
    mid = p.rect.width / 2
    chars, lines = [], []
    for b in p.get_text("rawdict")["blocks"]:
        if b["type"] != 0:
            continue
        for l in b["lines"]:
            for s in l["spans"]:
                if s["size"] < 2:
                    continue  # 숨은 문항 표시 zbN)
                t = "".join(c["c"] for c in s["chars"]).strip()
                if NOTICE.search(t):
                    continue  # 저작권 표시 문구 (두 단에 걸쳐 있어 줄 단위로는 못 거른다)
                if s["size"] > 12 and re.match(r"^\d{1,2}\.$", t):
                    cs = [(c[0], c[1], c[2], c[3], c[4]) for c in [(c["c"], c["bbox"][0], c["bbox"][2], c["bbox"][1], c["bbox"][3]) for c in s["chars"]]]
                    lines.append(Line(pno, 0 if s["bbox"][0] < mid else 1, cs, qnum=int(t[:-1])))
                    continue
                for c in s["chars"]:
                    x0, y0, x1, y1 = c["bbox"]
                    chars.append((c["c"], x0, x1, y0, y1, c["origin"][1], 0 if x0 < mid else 1))
    # 글자를 기준선(baseline)으로 묶어 눈에 보이는 줄을 만든다
    chars.sort(key=lambda c: (c[6], c[5], c[1]))
    rows = []
    for c in chars:
        if rows and rows[-1][0] == c[6] and abs(rows[-1][1] - c[5]) < 2.5:
            rows[-1][2].append(c[:5])
        else:
            rows.append([c[6], c[5], [c[:5]]])
    for col, _, cs in rows:
        if "".join(c[0] for c in cs).strip():
            lines.append(Line(pno, col, cs))
    figs = []
    for info in p.get_image_info(xrefs=True):
        x0, y0, x1, y1 = info["bbox"]
        w, h = x1 - x0, y1 - y0
        if info["xref"] in markers and w < 14:
            cy = (y0 + y1) / 2
            col = 0 if x0 < mid else 1
            host = [l for l in lines if l.col == col and not l.qnum and l.y0 - 2 <= cy <= l.y1 + 2]
            ch = (markers[info["xref"]], x0, x1, y0 + 1, y1 - 1)
            if host:
                host.sort(key=lambda l: abs((l.y0 + l.y1) / 2 - cy))
                h0 = host[0]
                h0.chars.append(ch)
                h0.chars.sort(key=lambda c: c[1])
                h0.x0 = min(h0.x0, x0)
            else:
                lines.append(Line(pno, col, [ch]))
        elif w > 400 or (y0 < 100 and pno == 0 and w > 50 and h < 30):
            continue  # 머리말·꼬리말 장식, TOP 3 배지
        elif w > 20 and h > 15:
            figs.append({"page": pno, "col": 0 if (x0 + x1) / 2 < mid else 1, "bbox": [x0, y0, x1, y1]})
    lines = [l for l in lines if l.qnum or not is_noise(l.text)]
    lines.sort(key=lambda l: (l.col, round(l.y0), l.x0))
    return lines, figs


def join(lines, col_right):
    """PDF 줄들을 문단으로 잇는다. 앞 줄이 단 오른쪽 끝까지 차 있으면 같은 문단으로 본다."""
    left = {}
    for l in lines:
        left[l.col] = min(left.get(l.col, 999), l.x0)
    out = ""
    for i, l in enumerate(lines):
        t = clean(l.text)
        if i == 0:
            out = t.rstrip()
            continue
        prev = lines[i - 1]
        full = prev.x1 > col_right[prev.col] - 22
        rel, prel = l.x0 - left[l.col], prev.x0 - left[prev.col]
        if full and (rel <= prel + 4 or abs(rel - prel) < 30 or l.col != prev.col or l.page != prev.page):
            out += (" " if prev.text.endswith(" ") else "") + t.strip()
        else:
            out += "\n" + t.strip()
    return re.sub(r"[ \t]+\n", "\n", out).strip()


def clean(t):
    return re.sub(r"\[?최다빈출\s*공략\].*$|공략\]\s*\d-\d\..*$", "", t)


def parse_doc(path, idx):
    doc = pymupdf.open(path)
    markers = marker_map(doc)
    name = os.path.basename(path)
    final = name.startswith("[Final")
    allines, allfigs = [], []
    for pno in range(doc.page_count):
        ls, fs = page_lines(doc, pno, markers)
        allines += ls
        allfigs += fs
    # 단별 오른쪽 끝 (문단 판정용)
    col_right = {0: max([l.x1 for l in allines if l.col == 0] or [290]), 1: max([l.x1 for l in allines if l.col == 1] or [540])}
    col_right[0] = min(col_right[0], 290)
    # 정답 구역 시작
    ans_at = next(k for k, l in enumerate(allines) if re.match(r"^1\)\s*\[정답\]", l.text.strip()))
    qlines, alines = allines[:ans_at], allines[ans_at:]

    # ---- 문항 나누기 ----
    qs, cur, passage = [], None, []
    for l in qlines:
        t = l.text.strip()
        if l.qnum and (cur is None or l.qnum == cur["n"] + 1):
            cur = {"n": l.qnum, "lines": [], "passage": passage}
            passage = []
            qs.append(cur)
            continue
        if t.startswith("※") or (passage and cur is not None and False):
            passage = [l]
            continue
        if passage:
            passage.append(l)
            continue
        if cur is None:
            continue  # 첫 쪽 머리말 (TOP 3 등)
        if l.page == 0 and l.col == 0 and l.y0 < 195 and not final:
            continue
        if l.page == 0 and l.y0 < 100:
            continue  # 첫 쪽 제목 띠(시험 범위·단원명) — 오른쪽 단 글자가 앞 문항에 붙지 않게
        if l.page > 0 and l.y0 < 58:
            continue  # 둘째 쪽부터의 머리글
        cur["lines"].append(l)

    # 그림을 문항에 붙인다 (같은 쪽·같은 단, 문항 줄 범위 안)
    for f in allfigs:
        best = None
        for q in qs:
            ls = [l for l in q["lines"] if l.page == f["page"] and l.col == f["col"]]
            if not ls:
                continue
            top, bot = min(l.y0 for l in ls) - 40, max(l.y1 for l in ls) + 40
            if top <= f["bbox"][1] <= bot:
                best = q
        if best is None:  # 단 위쪽에서 시작하는 문항 앞에 놓인 그림
            for q in qs:
                if any(l.page == f["page"] and l.col == f["col"] and l.y0 > f["bbox"][1] for l in q["lines"]):
                    best = q
                    break
        if best is not None:
            best.setdefault("figs", []).append(f)

    out = []
    for q in qs:
        L = q["lines"]
        texts = [l.text.strip() for l in L]
        # 발문 끝: ? 또는 '시오.'로 끝나는 첫 줄
        stem_end = next((k for k, t in enumerate(texts) if re.search(r"(\?|시오\.?|은\?|것은\?)\s*$", t)), 0)
        # 보기 시작: ①로 시작하는 줄 (발문 뒤)
        ch_start = next((k for k in range(stem_end + 1, len(L)) if texts[k].startswith("①")), None)
        stem = join(L[: stem_end + 1], col_right).replace("\n", " ")
        src_lines = L[stem_end + 1 : ch_start if ch_start is not None else len(L)]
        choices = []
        if ch_start is not None:
            buf = ""
            for l in L[ch_start:]:
                t = l.text.strip()
                parts = re.split(r"(?=[①②③④⑤])", t)
                for part in parts:
                    if not part:
                        continue
                    if part[0] in CIRC:
                        if buf:
                            choices.append(buf.strip())
                        buf = clean(part[1:]).strip()
                    else:
                        buf += ("" if buf.endswith(" ") or not buf else "") + clean(part)
            if buf:
                choices.append(buf.strip())
        # 다음 쪽 머리글(시험 범위·단원명)이 마지막 보기에 붙어 들어오는 경우 잘라 낸다
        choices = [HEADER_TAIL.sub("", c).strip() for c in choices]
        src = join(src_lines, col_right) if src_lines else ""
        segs = {}
        for l in L:
            k = (l.page, l.col)
            s = segs.setdefault(k, [999, 999, 0, 0])
            s[0], s[1], s[2], s[3] = min(s[0], l.x0), min(s[1], l.y0), max(s[2], l.x1), max(s[3], l.y1)
        for f in q.get("figs", []):
            s = segs.setdefault((f["page"], f["col"]), [999, 999, 0, 0])
            b = f["bbox"]
            s[0], s[1], s[2], s[3] = min(s[0], b[0]), min(s[1], b[1]), max(s[2], b[2]), max(s[3], b[3])
        out.append({
            "n": q["n"], "stem": stem, "src": src, "choices": choices,
            "passage": join(q["passage"], col_right) if q["passage"] else "",
            "segs": [[k[0], k[1]] + v for k, v in sorted(segs.items())],
            "figs": [[f["page"]] + f["bbox"] for f in q.get("figs", [])],
            "multi": bool(re.search(r"있는\s*대로\s*고르시오|모두\s*고르시오|두\s*개|2개", stem)),
        })

    # ---- 정답·해설 ----
    atext = join(alines, col_right)
    blocks = re.split(r"(\d{1,2})\)\s*\[정답\]", atext)
    answers = {}
    for k in range(1, len(blocks) - 1, 2):
        n = int(blocks[k])
        body = blocks[k + 1]
        a, _, e = body.partition("[해설]")
        answers[n] = {"answer": re.sub(r"\s+", " ", a).strip(), "explain": e.strip()}
    for q in out:
        a = answers.get(q["n"], {"answer": "", "explain": ""})
        q["answerRaw"] = a["answer"]
        q["explain"] = a["explain"]
        a["answer"] = re.sub(r"\s*-\s*\d+\s*-\s*$", "", a["answer"]).strip()
        digs = [CIRC.index(c) for c in a["answer"] if c in CIRC]
        if q["choices"] and digs and len(q["choices"]) >= 5:
            q["type"] = "mc"
            q["answer"] = digs
            if len(digs) > 1:
                q["multi"] = True
        else:
            q["type"] = "short"
            q["answer"] = a["answer"]

    m = re.search(r"(\d-\d)\.", name)
    if final:
        rnd = re.search(r"_(\d)회", name).group(1)
        meta = {"id": f"final{rnd}", "kind": "final", "title": f"Final 모의고사 {rnd}회", "range": "2-1 냉전 체제와 대한민국 정부 수립 ~ 3-1 6월 민주 항쟁 이후 민주화 (광복 이전 1~15번 제외)", "unit": None}
    else:
        code = m.group(1)
        t = re.search(r"\d-\d\.(.+?)\(01\)", name)
        meta = {"id": "top" + code.replace("-", ""), "kind": "top", "title": f"{code} {t.group(1) if t else ''}".strip(), "range": "최다빈출 공략 20문제", "unit": UNIT_OF.get(code)}
    meta["file"] = name
    meta["pages"] = doc.page_count
    drop = EXCLUDE.get(meta["id"], set())
    out = [q for q in out if q["n"] not in drop]
    if drop:
        meta["excluded"] = sorted(drop)

    # ---- 원본 이미지 자르기 ----
    os.makedirs(os.path.join(OUT, "img"), exist_ok=True)
    for q in out:
        files = []
        for j, (pno, col, x0, y0, x1, y1) in enumerate(q.pop("segs")):
            mid = doc[pno].rect.width / 2
            cx0 = 50 if col == 0 else mid + 6
            cx1 = mid - 6 if col == 0 else doc[pno].rect.width - 50
            clip = pymupdf.Rect(cx0, max(0, y0 - 6), cx1, y1 + 6)
            fn = f"{meta['id']}-{q['n']:02d}-{j}.png"
            doc[pno].get_pixmap(clip=clip, dpi=150).save(os.path.join(OUT, "img", fn))
            files.append(fn)
        q["img"] = files
        figs = []
        for j, (pno, x0, y0, x1, y1) in enumerate(q.pop("figs")):
            fn = f"{meta['id']}-{q['n']:02d}-fig{j}.png"
            doc[pno].get_pixmap(clip=pymupdf.Rect(x0, y0, x1, y1), dpi=200).save(os.path.join(OUT, "img", fn))
            figs.append(fn)
        q["figs"] = figs
    meta["questions"] = out
    return meta


def main():
    files = sorted(glob.glob(os.path.join(ROOT, "[[]Final*.pdf"))) + sorted(glob.glob(os.path.join(ROOT, "[[]최다빈출*.pdf")))
    if not files:
        sys.exit("PDF를 찾지 못했습니다.")
    exams = []
    for i, f in enumerate(files):
        e = parse_doc(f, i)
        print(f"{e['id']:8} {len(e['questions']):2}문항  {e['title']}")
        exams.append(e)
    with open(os.path.join(OUT, "exams.json"), "w", encoding="utf-8") as fp:
        json.dump({"version": 1, "exams": exams}, fp, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
