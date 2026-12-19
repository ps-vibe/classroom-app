import { useState } from "react";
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
  muted: "#6B7280",
  accent: "#957b4d", // สีเขียวเดียวกับปุ่มแท็บ "คะแนน & งาน"
  panelBg: "#d7c9b0", // พื้นช่องสรุปคะแนน
  panelBorder: "#BFDDD5",
  boxBg: "#FFFFFF",
  chipBg: "#FFFFFF",
  chipText: "#2F7D4F",
};

const showNum = (v) => (v === null || v === undefined ? "-" : formatScore(v));

// สรุปคะแนนตามช่อง ปพ.5 ที่ครูเผยแพร่แล้ว (แสดงเฉพาะส่วนที่เผยแพร่)
export default function Pp5Card({ data }) {
  const [open, setOpen] = useState(false);

  const sections = data?.sections || {};
  const shown = ORDER.filter(([k]) => sections[k]);
  if (shown.length === 0) return null;

  const all = ORDER.every(([k]) => sections[k]);
  const allComplete = all && ORDER.every(([k]) => sections[k].complete);
  const grand = allComplete ? ORDER.reduce((s, [k]) => s + (Number(sections[k].total) || 0), 0) : null;

  return (
    <details
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      style={{
        margin: "0 0 14px",
        background: C.panelBg,
        border: `1px solid ${C.panelBorder}`,
        borderRadius: 16,
        overflow: "hidden",
      }}
    >
      {/* ปุ่มกดเปิด/ปิด: พื้นสีเขียวเข้ม ตัวอักษรสีขาว */}
      <summary
        style={{
          cursor: "pointer",
          listStyle: "none",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          padding: "12px 14px",
          background: C.accent,
          color: "#fff",
          fontWeight: 700,
          fontSize: 14,
        }}
      >
        <span>
          {open ? "▾" : "▸"} สรุปคะแนนรวมรายส่วน (ปพ.5)
        </span>
        {grand !== null ? (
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
        ) : (
          <span style={{ fontSize: 12, fontWeight: 400, opacity: 0.9, whiteSpace: "nowrap" }}>
            {open ? "แตะเพื่อปิด" : "แตะเพื่อดู"}
          </span>
        )}
      </summary>

      <div style={{ padding: 12, display: "grid", gap: 10 }}>
        {shown.map(([k, title]) => {
          const sec = sections[k];
          return (
            <div key={k} style={{ background: C.boxBg, borderRadius: 12, padding: "10px 12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: 14, color: C.text }}>
                <span>{title}</span>
                <span style={{ color: C.accent, whiteSpace: "nowrap" }}>
                  {showNum(sec.total)} / {sec.max}
                </span>
              </div>
              {(sec.slots || []).map((sl, i) => (
                <div
                  key={i}
                  style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: C.muted, padding: "3px 0" }}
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

        <p style={{ margin: 0, fontSize: 12, color: C.muted }}>
          คะแนนนี้ครูเผยแพร่เป็นส่วน ๆ แต่ละช่องปัดเป็นจำนวนเต็มหรือ .5 เพื่อให้นักเรียนประเมินตัวเองในเบื้องต้น (อาจไม่ใช่คะแนนที่แท้จริง) โดยคะแนนที่แท้จริงจะอ้างอิงตามระบบคะแนนของโรงเรียนเท่านั้น
          {grand === null && !all ? " คะแนนรวม 100 จะแสดงเมื่อครูเผยแพร่ครบทุกส่วน" : ""}
        </p>
      </div>
    </details>
  );
}