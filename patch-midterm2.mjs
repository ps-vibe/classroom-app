// วางที่โฟลเดอร์หลักของโปรเจกต์ แล้วรัน: node patch-midterm2.mjs (ต้องรัน patch-midterm.mjs มาก่อน)
import fs from "node:fs";
const out = {}, crlf = {};
function fail(p, m) { console.error(`หยุด ยังไม่ได้แก้ไฟล์ใดเลย\n${p}: ${m}`); process.exit(1); }
function rep(p, a, b) {
  if (!(p in out)) {
    const t = fs.readFileSync(p, "utf8");
    crlf[p] = t.includes("\r\n");
    out[p] = t.replace(/\r\n/g, "\n");
    if (/isPart|MidtermPanel/.test(out[p])) fail(p, "ไฟล์นี้ถูกแก้ไปแล้ว");
  }
  if (!out[p].includes(a)) fail(p, "หาข้อความนี้ไม่เจอ: " + a);
  out[p] = out[p].replace(a, () => b);
}

const PANEL = `import { useState } from "react";
import { Link } from "react-router-dom";
import { doc, writeBatch } from "firebase/firestore";
import { db } from "./firebase";
import { typeLabel } from "./constants";
import { isPart } from "./midtermUtils";
import { theme, cardStyle, btnPrimary, btnSecondary } from "./theme";

export default function MidtermPanel({ assignments, colRef, retakeUrl }) {
  const [draft, setDraft] = useState(null); // null = ยังไม่ได้แก้
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saved = assignments.filter(isPart);
  const checked = (a) => a.type === "midterm" || (draft && a.id in draft ? draft[a.id] : !!a.inMidterm);
  const total = assignments.filter(checked).reduce((s, a) => s + (Number(a.maxScore) || 0), 0);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const batch = writeBatch(db);
      assignments.filter((a) => a.id in draft).forEach((a) => batch.update(doc(colRef, a.id), { inMidterm: draft[a.id] }));
      await batch.commit();
      setDraft(null);
    } catch {
      setError("บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details style={{ ...cardStyle, marginBottom: 16 }}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>
        ชุดคะแนนกลางภาค: รวม {total} / 20 {total === 20 ? "✓" : "⚠️"}
      </summary>
      <p style={{ fontSize: 13, color: theme.muted }}>
        ติ๊กงานที่นับเป็นคะแนนกลางภาค ตัดสินสอบซ่อมจากผลรวม ถ้าแจกสอบซ่อมแล้วไม่ควรเปลี่ยนรายการ
      </p>
      {assignments.map((a) => (
        <label key={a.id} style={{ display: "flex", gap: 8, padding: "5px 0", fontSize: 14 }}>
          <input type="checkbox" checked={checked(a)} disabled={a.type === "midterm"}
            onChange={(e) => setDraft({ ...draft, [a.id]: e.target.checked })} />
          <span style={{ flex: 1 }}>{a.title} <span style={{ color: theme.muted }}>({typeLabel(a.type)})</span></span>
          <span>{a.maxScore}</span>
        </label>
      ))}
      {error && <p style={{ color: theme.danger }}>{error}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
        <button type="button" style={btnPrimary} onClick={save} disabled={!draft || busy}>{busy ? "กำลังบันทึก..." : "บันทึก"}</button>
        {saved.length > 0 && !draft && <Link to={retakeUrl} style={{ ...btnSecondary, textDecoration: "none" }}>แจกสอบซ่อมกลางภาค</Link>}
      </div>
    </details>
  );
}
`;

const utils = "src/midtermUtils.js";
rep(utils, `export function combine`, `// งานที่นับเป็นกลางภาค: ประเภทสอบกลางภาค หรือครูติ๊กไว้
export const isPart = (a) => a.type === "midterm" || a.inMidterm === true;

export function combine`);
rep(utils, `assignments.filter((a) => a.type === "midterm")`, `assignments.filter(isPart)`);
rep(utils, `exams.filter((a) => a.type !== "midterm")`, `exams.filter((a) => !isPart(a))`);

const setup = "src/pages/RetakeSetup.jsx";
rep(setup, `import { midId,`, `import { isPart, midId,`);
rep(setup, `!isMid && asg.type === "midterm"`, `!isMid && isPart(asg)`);

const list = "src/pages/RetakeList.jsx";
rep(list, `import { addMidterm }`, `import { addMidterm, isPart }`);
rep(list, `if (isExamType(a.type)) exams.push`, `if (isExamType(a.type) || isPart(a)) exams.push`);

const home = "src/pages/StudentHome.jsx";
rep(home, `import { combine, midId }`, `import { combine, midId, isPart }`);
rep(home, `a.type !== "midterm" &&`, `!isPart(a) &&`);
rep(home, `a.type === "midterm" ? null`, `isPart(a) ? null`);

const risk = "src/pages/AtRiskStudents.jsx";
rep(risk, `import { combine, midId }`, `import { combine, midId, isPart }`);
rep(risk, `a.type === "midterm" ? null`, `isPart(a) ? null`);
rep(risk, `a.type !== "midterm" && has`, `!isPart(a) && has`);

const subj = "src/pages/SubjectDetail.jsx";
rep(subj, `import PageHeader from "../PageHeader";`, `import PageHeader from "../PageHeader";
import MidtermPanel from "../MidtermPanel";
import { midId } from "../midtermUtils";`);
rep(subj, `if (v.subjectId === subjectId)`, `if (v.subjectId === subjectId || v.assignmentId === midId(subjectId))`);
rep(subj, `assignments, scoreByKey);`, `assignments, scoreByKey, midId(subjectId));`);
const head = `      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>`;
rep(subj, head, `      <MidtermPanel key={subjectId} assignments={assignments} colRef={colRef} retakeUrl={\`\${subjectBase}/assignment/\${midId(subjectId)}/retake\`} />

` + head);
rep(subj, `<span>เต็ม {a.maxScore} คะแนน</span>`, `<span>เต็ม {a.maxScore} คะแนน</span>
                  {(a.type === "midterm" || a.inMidterm) && <b style={{ color: "#92400E" }}>นับเป็นกลางภาค</b>}`);

const ex = "src/exportUtils.js";
rep(ex, `import * as XLSX from "xlsx";`, `import * as XLSX from "xlsx";
import { combine, isPart } from "./midtermUtils";`);
rep(ex, `assignments, scoreByKey) {`, `assignments, scoreByKey, midKey) {`);
rep(ex, `finalScore(sc?.score, sc?.retakeScore, a.maxScore)`, `finalScore(sc?.score, isPart(a) ? null : sc?.retakeScore, a.maxScore)`);
rep(ex, `    return row;`, `    const mt = combine(assignments, (id) => scoreByKey[\`\${id}_\${s.id}\`]);
    if (mt) {
      const net = finalScore(mt.total, scoreByKey[\`\${midKey}_\${s.id}\`]?.retakeScore, mt.max);
      row[\`รวมกลางภาคสุทธิ (เต็ม \${mt.max})\`] = roundHalf(net) ?? "";
    }
    return row;`);

const copy = "src/pages/CopyAssignments.jsx";
rep(copy, `import PageHeader from "../PageHeader";`, `import PageHeader from "../PageHeader";
import { isPart, midId } from "../midtermUtils";`);
rep(copy, `            order: v.order,`, `            order: v.order,
            inMidterm: v.inMidterm === true,`);
rep(copy, `          createdAt: serverTimestamp(),`, `          createdAt: serverTimestamp(),
          ...(a.inMidterm ? { inMidterm: true } : {}),`);
rep(copy, `      const withRetake =`, `      // ชุดสอบซ่อมกลางภาครวมเก็บระดับวิชา คัดลอกเมื่อวิชาปลายทางยังไม่มี
      const src = sources.find((s) => s.key === sourceKey);
      if (src && chosen.some(isPart)) {
        const from = await getDoc(doc(db, "classrooms", src.classroomId, "retakePapers", midId(src.subjectId)));
        const toRef = doc(db, "classrooms", classroomId, "retakePapers", midId(subjectId));
        if (from.exists() && !(await getDoc(toRef)).exists()) {
          const sets = from.data().sets;
          await copyImages({ title: "สอบกลางภาค", retakeSets: sets, sourceClassroomId: src.classroomId });
          await setDoc(toRef, { assignmentId: midId(subjectId), sets, updatedAt: serverTimestamp() });
        }
      }
      const withRetake =`);

for (const p in out) fs.writeFileSync(p, crlf[p] ? out[p].replace(/\n/g, "\r\n") : out[p]);
fs.writeFileSync("src/MidtermPanel.jsx", PANEL);
console.log("แก้สำเร็จ: " + [...Object.keys(out), "src/MidtermPanel.jsx"].join(", "));
