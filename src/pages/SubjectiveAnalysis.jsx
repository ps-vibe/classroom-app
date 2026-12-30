import * as XLSX from "xlsx";
import { theme, cardStyle } from "../theme";

const round2 = (n) => Math.round(n * 100) / 100;
const has = (x) => x !== null && x !== undefined && x !== "";
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const pct = (x) => (x === null ? "-" : `${Math.round(x * 100)}%`);

function compute(items, scoreDocs) {
  // นับนักเรียนแบบเดียวกับภาพรวม: มีคะแนนอย่างน้อย 1 ข้อ
  const docs = scoreDocs.filter((d) => Object.values(d.scores || {}).some(has));
  if (docs.length === 0) return null;

  const sections = [["ปรนัย", "objective"], ["อัตนัย", "subjective"]]
    .map(([label, key]) => {
      const list = items.filter((it) => (it.section === "subjective" ? "subjective" : "objective") === key);
      if (list.length === 0) return null;
      const t = docs.map((d) => list.reduce((s, it) => s + (Number(d.scores[it.no]) || 0), 0));
      const mean = avg(t);
      const sd = t.length > 1 ? Math.sqrt(t.reduce((s, x) => s + (x - mean) ** 2, 0) / (t.length - 1)) : 0;
      return {
        label,
        full: round2(list.reduce((s, it) => s + Number(it.maxScore || 0), 0)),
        mean: round2(mean),
        sd: round2(sd),
        max: round2(Math.max(...t)),
        min: round2(Math.min(...t)),
      };
    })
    .filter(Boolean);

  const all = {}; // รวมทุกข้อ แยกตามชื่อหัวข้อ
  const rows = items
    .filter((it) => it.section === "subjective" && (it.parts || []).length > 0)
    .map((it) => {
      // คนที่ไม่ได้ตรวจข้อนี้นับเป็น 0 ส่วนคนที่มีคะแนนแต่ไม่มีข้อมูลรายหัวข้อ (ข้อมูลเก่า) ไม่นำมาคิด
      const used = docs.filter((d) => !has(d.scores[it.no]) || Object.values(d.parts?.[it.no] || {}).some(has));
      const parts = it.parts.map((p) => {
        const frac = used.length
          ? avg(used.map((d) => {
              const v = Number(d.parts?.[it.no]?.[p.id]) || 0;
              return p.kind === "tf" ? v : v / 100;
            }))
          : null;
        const points = (Number(it.maxScore) * p.weight) / 100;
        if (frac !== null) {
          const a = (all[p.name] ||= { name: p.name, kind: p.kind, got: 0, full: 0 });
          a.got += points * frac;
          a.full += points;
        }
        return { name: p.name, kind: p.kind, frac };
      });

      const method = parts.find((p) => p.name.includes("วิธีคิด")) || parts.find((p) => p.kind === "pct");
      const answer = parts.find((p) => p.kind === "tf");
      const flags = [];
      if (used.length) {
        if (parts.every((p) => p.frac < 0.5)) flags.push("ทุกหัวข้อต่ำกว่า 50% เนื้อหาอาจยังไม่เข้าใจ");
        else if (method && answer && method.frac >= 0.7 && answer.frac < 0.5)
          flags.push(`${method.name}ได้ ${pct(method.frac)} แต่ตอบถูก ${pct(answer.frac)} มักผิดที่การคำนวณ`);
      }
      return { no: it.no, topic: it.topic || "", n: used.length, parts, flags };
    });

  const overall = Object.values(all).map((a) => ({
    ...a,
    frac: a.got / a.full,
    lost: round2(a.full - a.got),
  }));
  const worst = [...overall].sort((a, b) => b.lost - a.lost)[0];
  return { sections, rows, overall, worst };
}

export function addSubjectiveSheets(wb, items, scoreDocs) {
  const r = compute(items, scoreDocs);
  if (!r) return;
  const summary = r.sections.map((s) => ({
    ส่วน: s.label,
    คะแนนเต็ม: s.full,
    คะแนนเฉลี่ย: s.mean,
    "ส่วนเบี่ยงเบนมาตรฐาน": s.sd,
    สูงสุด: s.max,
    ต่ำสุด: s.min,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), "สรุปปรนัย-อัตนัย");
  if (r.rows.length === 0) return;

  const names = r.overall.map((o) => o.name);
  const value = (frac) => (frac === null || frac === undefined ? "" : Math.round(frac * 100));
  const rows = r.rows.map((row) => {
    const out = { ข้อ: row.no, "เรื่อง/ตัวชี้วัด": row.topic, "จำนวนที่นำมาคิด (คน)": row.n };
    names.forEach((n) => (out[`${n} (%)`] = value(row.parts.find((p) => p.name === n)?.frac)));
    out["ข้อสังเกต"] = row.flags.join(", ");
    return out;
  });
  const total = { ข้อ: "รวมทุกข้อ" };
  r.overall.forEach((o) => (total[`${o.name} (%)`] = value(o.frac)));
  const lost = { ข้อ: "คะแนนที่เสียเฉลี่ยต่อคน" };
  r.overall.forEach((o) => (lost[`${o.name} (%)`] = o.lost));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([...rows, total, lost]), "อัตนัยรายหัวข้อ");
}

export default function SubjectiveAnalysis({ items, scoreDocs }) {
  const r = compute(items, scoreDocs);
  if (!r) return null;
  const td = { padding: "6px 10px", textAlign: "left", whiteSpace: "nowrap" };
  const line = { borderTop: `1px solid ${theme.border}` };
  const color = (f) => (f === null ? theme.muted : f < 0.5 ? theme.danger : f < 0.7 ? "#B45309" : theme.success);
  const flagged = r.rows.filter((x) => x.flags.length > 0);
  const table = { borderCollapse: "collapse", fontSize: 13, width: "100%" };

  return (
    <>
      <div style={{ ...cardStyle, marginBottom: 16, overflowX: "auto" }}>
        <h3 style={{ marginTop: 0, fontSize: 15 }}>สรุปแยกปรนัย/อัตนัย</h3>
        <table style={table}>
          <thead>
            <tr style={{ color: theme.muted, background: theme.headBg }}>
              {["ส่วน", "เต็ม", "เฉลี่ย", "S.D.", "สูงสุด", "ต่ำสุด"].map((h) => <th key={h} style={td}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {r.sections.map((s) => (
              <tr key={s.label} style={line}>
                {[s.label, s.full, s.mean, s.sd, s.max, s.min].map((v, i) => <td key={i} style={td}>{v}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {r.overall.length > 0 && (
        <div style={{ ...cardStyle, marginBottom: 16 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>อัตนัยรายหัวข้อ</h3>
          {r.worst.lost > 0 && (
            <p style={{ fontSize: 14 }}>
              ห้องเสียคะแนนมากที่สุดที่ <b>{r.worst.name}</b> เฉลี่ยคนละ {r.worst.lost} คะแนน
            </p>
          )}
          <div style={{ overflowX: "auto" }}>
            <table style={table}>
              <thead>
                <tr style={{ color: theme.muted, background: theme.headBg }}>
                  <th style={td}>ข้อ</th>
                  {r.overall.map((o) => (
                    <th key={o.name} style={td}>{o.kind === "tf" ? "ตอบถูก" : o.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...r.rows, { no: "รวมทุกข้อ", parts: r.overall }].map((row) => (
                  <tr key={row.no} style={line}>
                    <td style={{ ...td, fontWeight: 700 }}>{row.no}</td>
                    {r.overall.map((o) => {
                      const f = row.parts.find((p) => p.name === o.name)?.frac ?? null;
                      return <td key={o.name} style={{ ...td, color: color(f), fontWeight: 700 }}>{pct(f)}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {flagged.length > 0 && (
        <div style={{ ...cardStyle, marginBottom: 16 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>ข้ออัตนัยที่ควรทบทวน</h3>
          <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14 }}>
            {flagged.map((x) => (
              <li key={x.no}>
                <b>ข้อ {x.no}</b>{x.topic ? ` (${x.topic})` : ""}: {x.flags.join(" ")}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
