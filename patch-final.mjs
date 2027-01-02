// วางที่โฟลเดอร์หลักของโปรเจกต์ แล้วรัน: node patch-final.mjs (ต้องรัน patch-midterm2.mjs มาก่อน)
import fs from "node:fs";
const out = {}, crlf = {};
function fail(p, m) { console.error(`หยุด ยังไม่ได้แก้ไฟล์ใดเลย\n${p}: ${m}`); process.exit(1); }
function rep(p, a, b) {
  if (!(p in out)) {
    if (!fs.existsSync(p)) fail(p, "ไม่พบไฟล์ (รัน patch-midterm2.mjs แล้วหรือยัง)");
    const t = fs.readFileSync(p, "utf8");
    crlf[p] = t.includes("\r\n");
    out[p] = t.replace(/\r\n/g, "\n");
    if (/isFinal|inFinal/.test(out[p])) fail(p, "ไฟล์นี้ถูกแก้ไปแล้ว");
  }
  if (!out[p].includes(a)) fail(p, "หาข้อความนี้ไม่เจอ (รัน patch-midterm2.mjs แล้วหรือยัง): " + a);
  out[p] = out[p].replace(a, () => b);
}

const utils = "src/midtermUtils.js";
rep(utils, `export const isPart`, `// งานปลายภาค: ประเภทสอบปลายภาค หรือครูติ๊กไว้ (ไม่มีสอบซ่อม)
export const isFinal = (a) => a.type === "final" || a.inFinal === true;

export const isPart`);

// กล่องเดิมใช้ได้ทั้งกลางภาคและปลายภาค
const panel = "src/MidtermPanel.jsx";
rep(panel, `import { isPart }`, `import { isPart, isFinal }`);
rep(panel, `export default function MidtermPanel({ assignments, colRef, retakeUrl }) {`, `const TERMS = {
  midterm: { name: "กลางภาค", field: "inMidterm", has: isPart, other: isFinal, target: 20 },
  final: { name: "ปลายภาค", field: "inFinal", has: isFinal, other: isPart },
};

export default function MidtermPanel({ assignments, colRef, retakeUrl, term = "midterm" }) {
  const T = TERMS[term];`);
rep(panel, `assignments.filter(isPart);`, `assignments.filter(T.has);`);
rep(panel, `a.type === "midterm" || (draft && a.id in draft ? draft[a.id] : !!a.inMidterm);`,
  `a.type === term || (draft && a.id in draft ? draft[a.id] : !!a[T.field]);`);
rep(panel, `{ inMidterm: draft[a.id] }`, `{ [T.field]: draft[a.id] }`);
rep(panel, `ชุดคะแนนกลางภาค: รวม {total} / 20 {total === 20 ? "✓" : "⚠️"}`,
  `ชุดคะแนน{T.name}: รวม {total}{T.target ? \` / \${T.target} \${total === T.target ? "✓" : "⚠️"}\` : ""}`);
rep(panel, `ติ๊กงานที่นับเป็นคะแนนกลางภาค ตัดสินสอบซ่อมจากผลรวม ถ้าแจกสอบซ่อมแล้วไม่ควรเปลี่ยนรายการ`,
  `ติ๊กงานที่นับเป็นคะแนน{T.name} {T.target ? "ตัดสินสอบซ่อมจากผลรวม ถ้าแจกสอบซ่อมแล้วไม่ควรเปลี่ยนรายการ" : "ไม่มีสอบซ่อม"}`);
rep(panel, `disabled={a.type === "midterm"}`, `disabled={a.type === term || (!checked(a) && T.other(a))}`);
rep(panel, `{saved.length > 0 && !draft &&`, `{retakeUrl && saved.length > 0 && !draft &&`);

const subj = "src/pages/SubjectDetail.jsx";
const head = `      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>`;
rep(subj, head, `      <MidtermPanel term="final" key={\`\${subjectId}-final\`} assignments={assignments} colRef={colRef} />

` + head);
rep(subj, `<span>เต็ม {a.maxScore} คะแนน</span>`, `<span>เต็ม {a.maxScore} คะแนน</span>
                  {(a.type === "final" || a.inFinal) && <b style={{ color: "#1D4ED8" }}>นับเป็นปลายภาค</b>}`);
rep(subj, `{links.map(`, `{links.filter(([, path]) => !(path === "retake" && (a.type === "final" || a.inFinal))).map(`);

const list = "src/pages/RetakeList.jsx";
rep(list, `isPart }`, `isPart, isFinal }`);
rep(list, `if (isExamType(a.type) || isPart(a))`, `if ((isExamType(a.type) && !isFinal(a)) || isPart(a))`);

const home = "src/pages/StudentHome.jsx";
rep(home, `isPart }`, `isPart, isFinal }`);
rep(home, `!isPart(a) &&`, `!isPart(a) && !isFinal(a) &&`);

const risk = "src/pages/AtRiskStudents.jsx";
rep(risk, `isPart }`, `isPart, isFinal }`);
rep(risk, `!isPart(a) && has`, `!isPart(a) && !isFinal(a) && has`);

const ex = "src/exportUtils.js";
rep(ex, `import { combine, isPart }`, `import { combine, isPart, isFinal }`);
rep(ex, `    return row;`, `    const finals = assignments.filter(isFinal);
    if (finals.length) {
      const values = finals.map((a) => scoreByKey[\`\${a.id}_\${s.id}\`]?.score);
      const done = values.every((v) => v !== null && v !== undefined && v !== "");
      const full = finals.reduce((sum, a) => sum + (Number(a.maxScore) || 0), 0);
      row[\`รวมปลายภาค (เต็ม \${full})\`] = done ? roundHalf(values.reduce((sum, v) => sum + Number(v), 0)) : "";
    }
    return row;`);

const copy = "src/pages/CopyAssignments.jsx";
rep(copy, `inMidterm: v.inMidterm === true,`, `inMidterm: v.inMidterm === true,
            inFinal: v.inFinal === true,`);
rep(copy, `...(a.inMidterm ? { inMidterm: true } : {}),`, `...(a.inMidterm ? { inMidterm: true } : {}),
          ...(a.inFinal ? { inFinal: true } : {}),`);

for (const p in out) fs.writeFileSync(p, crlf[p] ? out[p].replace(/\n/g, "\r\n") : out[p]);
console.log("แก้สำเร็จ: " + Object.keys(out).join(", "));
