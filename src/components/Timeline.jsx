import { useMemo, useState } from "react";
import { UNITS } from "../data.js";
import { EVS, fmtShort, unitCode, useStored } from "../lib.js";
import { PARTIES, PRESIDENTS } from "../lineage.js";

const VIEWS = [["events", "사건 연대기"], ["pres", "대통령 변천사"], ["party", "정당 변천사"]];

const SIDES = [["all", "전체"], ["남", "남한"], ["북", "북한"], ["국제", "국제"]];

function Hl({ text, q }) {
  if (!q) return text;
  const re = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
  return text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

function DateCell({ y, hide }) {
  const [shown, setShown] = useState(false);
  if (hide && !shown) return <div className="date hidden" onClick={() => setShown(true)} />;
  return <div className="date">{fmtShort(y)}</div>;
}

export default function Timeline(props) {
  const [view, setView] = useStored("kh_tl_view", "events");
  return (
    <>
      <div className="seg tl-views">
        {VIEWS.map(([v, l]) => (
          <button key={v} className={view === v ? "on" : ""} onClick={() => setView(v)}>
            {l}
          </button>
        ))}
      </div>
      {view === "events" ? (
        <Events {...props} />
      ) : (
        <article className="sum-body lin-body" dangerouslySetInnerHTML={{ __html: view === "pres" ? PRESIDENTS : PARTIES }} />
      )}
    </>
  );
}

function Events({ unit, setUnit }) {
  const [q, setQ] = useState("");
  const [side, setSide] = useState("all");
  const [keyOnly, setKeyOnly] = useState(false);
  const [hide, setHide] = useState(false);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return EVS.filter(
      (e) =>
        (unit === "all" || e.u === +unit) &&
        (side === "all" || e.side === side) &&
        (!keyOnly || e.k) &&
        (!s || `${e.t} ${e.d} ${e.y} ${e.gov || ""}`.toLowerCase().includes(s))
    );
  }, [q, unit, side, keyOnly]);

  const term = q.trim();
  let dec = null;

  return (
    <section>
      <div className="toolbar">
        <input type="search" placeholder="사건·인물·키워드 검색 (예: 여운형, 개헌)" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={unit} onChange={(e) => setUnit(e.target.value)}>
          <option value="all">전체 단원</option>
          {UNITS.map((u) => (
            <option key={u.id} value={u.id}>
              {u.code}. {u.name}
            </option>
          ))}
        </select>
        <div className="seg">
          {SIDES.map(([v, l]) => (
            <button key={v} className={side === v ? "on" : ""} onClick={() => setSide(v)}>
              {l}
            </button>
          ))}
        </div>
        <label className="chk">
          <input type="checkbox" checked={keyOnly} onChange={(e) => setKeyOnly(e.target.checked)} /> 핵심만
        </label>
        <label className="chk">
          <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} /> 암기 모드 (연도 가리기)
        </label>
      </div>
      <p className="hint">
        {list.length}개 사건{hide && " · 가려진 연도를 눌러서 확인하세요"}
      </p>

      <div className="timeline">
        {list.length === 0 && <div className="empty">검색 결과가 없습니다.</div>}
        {list.map((e) => {
          const d = Math.floor(+e.y.slice(0, 4) / 10) * 10;
          const head = d !== dec ? ((dec = d), <div className="decade"><h2>{d}년대</h2></div>) : null;
          return (
            <div key={e.id}>
              {head}
              <div className="ev">
                {/* hide가 바뀌면 다시 가려지도록 key에 포함 */}
                <DateCell key={String(hide)} y={e.y} hide={hide} />
                <div>
                  <div className="title">
                    {e.k && <span className="star">★</span>}
                    <Hl text={e.t} q={term} />
                  </div>
                  {e.d && (
                    <div className="desc">
                      <Hl text={e.d} q={term} />
                    </div>
                  )}
                  <div className="meta">
                    <span className="pill">{unitCode(e.u)}{e.p ? ` · ${e.p}쪽` : ""}</span>
                    {e.gov && <span className="pill gov">{e.gov}</span>}
                    {e.side === "북" && <span className="pill n">북한</span>}
                    {e.side === "국제" && <span className="pill i">국제·광복 이전</span>}
                    {e.nd && <span className="pill extra">날짜는 교과서에 없음</span>}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
