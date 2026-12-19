import { formatScore } from "./utils";

const ORDER = [
  ["before", "คะแนนเก็บก่อนกลางภาค"],
  ["mid", "สอบกลางภาค"],
  ["after", "คะแนนเก็บหลังกลางภาค"],
  ["final", "สอบปลายภาค"],
  ["conduct", "คะแนนจิตพิสัย"],
];

const C = {
  text: "#2B2B2B",
  muted: "#8A8A8A",
  border: "#EFE9DF",
  accent: "#3F7A6F",
  chipBg: "#DCEEE0",
  chipText: "#2F7D4F",
};

const showNum = (v) => (v === null || v === undefined ? "-" : formatScore(v));

// สรุปคะแนนตามช่อง ปพ.5 ที่ครูเผยแพร่แล้ว (แสดงเฉพาะส่วนที่เผยแพร่)
export default function Pp5Card({ data }) {
  const sections = data?.sections || {};
  const shown = ORDER.filter(([k]) => sections[k]);
  if (shown.length === 0) return null;

  const all = ORDER.every(([k]) => sections[k]);
  const allComplete = all && ORDER.every(([k]) => sections[k].complete);
  const grand = allComplete ? ORDER.reduce((s, [k]) => s + (Number(sections[k].total) || 0), 0) : null;

  return (
    <details style={{ margin: "0 0 12px", border: `1px solid ${C.border}`, borderRadius: 14, padding: "10px 14px" }}>
      <summary
        style={{
          cursor: "pointer",
          fontWeight: 700,
          fontSize: 14,
          color: C.text,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
        }}
      >
        <span>สรุปคะแนนรวมรายส่วน (ปพ.5)</span>
        {grand !== null && (
          <span
            style={{
              padding: "3px 12px",
              borderRadius: 999,
              fontSize: 13,
              background: C.chipBg,
              color: C.chipText,
              whiteSpace: "nowrap",
            }}
          >
            รวม {formatScore(grand)} / 100
          </span>
        )}
      </summary>

      <div style={{ marginTop: 10, display: "grid", gap: 12 }}>
        {shown.map(([k, title]) => {
          const sec = sections[k];
          return (
            <div key={k}>
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: 14, color: C.text }}>
                <span>{title}</span>
                <span style={{ color: C.accent, whiteSpace: "nowrap" }}>
                  {showNum(sec.total)} / {sec.max}
                </span>
              </div>
              {(sec.slots || []).map((sl, i) => (
                <div
                  key={i}
                  style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: C.muted, padding: "2px 0" }}
                >
                  <span>{sl.label}</span>
                  <span style={{ whiteSpace: "nowrap" }}>
                    {showNum(sl.score)} / {sl.points}
                  </span>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      <p style={{ margin: "10px 0 0", fontSize: 12, color: C.muted }}>
        คะแนนนี้ครูเผยแพร่เป็นส่วน ๆ แต่ละช่องปัดเป็นจำนวนเต็มหรือ .5 และจะอัปเดตเมื่อครูเผยแพร่ใหม่
        {grand === null && !all ? " คะแนนรวม 100 จะแสดงเมื่อครูเผยแพร่ครบทุกส่วน" : ""}
      </p>
    </details>
  );
}
