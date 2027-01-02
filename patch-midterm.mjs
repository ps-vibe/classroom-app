// วางที่โฟลเดอร์หลักของโปรเจกต์ แล้วรัน: node patch-midterm.mjs
import fs from "node:fs";
const out = {}, crlf = {};
function fail(p, m) { console.error(`หยุด ยังไม่ได้แก้ไฟล์ใดเลย\n${p}: ${m}`); process.exit(1); }
function rep(p, a, b, end) {
  if (!(p in out)) {
    const t = fs.readFileSync(p, "utf8");
    crlf[p] = t.includes("\r\n");
    out[p] = t.replace(/\r\n/g, "\n");
    if (out[p].includes("midtermUtils")) fail(p, "ไฟล์นี้ถูกแก้ไปแล้ว");
  }
  const t = out[p], i = t.indexOf(a);
  if (i < 0) fail(p, "หาข้อความนี้ไม่เจอ: " + a);
  const j = end ? t.indexOf(end, i) : i + a.length;
  if (j < 0) fail(p, "หาข้อความนี้ไม่เจอ: " + end);
  out[p] = t.slice(0, i) + b + t.slice(j);
}

const UTILS = `import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "./firebase";

// กลางภาคทุกส่วนของวิชารวมเป็นการสอบเดียว รหัสการสอบซ่อมคือ mid_รหัสวิชา
export const midId = (subjectId) => "mid_" + subjectId;

export function combine(assignments, scoreOf) {
  const parts = assignments.filter((a) => a.type === "midterm");
  if (!parts.length) return null;
  const max = parts.reduce((s, a) => s + (Number(a.maxScore) || 0), 0);
  const values = parts.map((a) => scoreOf(a.id)?.score);
  const complete = values.every((v) => v !== null && v !== undefined && v !== "");
  const total = complete ? Math.round(values.reduce((s, v) => s + Number(v), 0) * 100) / 100 : null;
  return { parts, max, total };
}

export async function loadMidterm(classroomId, subjectId) {
  const [sub, snap] = await Promise.all([
    getDoc(doc(db, "classrooms", classroomId, "subjects", subjectId)),
    getDocs(collection(db, "classrooms", classroomId, "subjects", subjectId, "assignments")),
  ]);
  const mt = combine(snap.docs.map((d) => ({ id: d.id, ...d.data() })), () => null);
  if (!mt) return null;
  return { type: "midterm", title: "สอบกลางภาค " + (sub.data()?.name || ""), maxScore: mt.max, parts: mt.parts };
}

export async function midtermScores(classroomId, subjectId, parts) {
  const id = midId(subjectId);
  const snap = await getDocs(query(
    collection(db, "classrooms", classroomId, "scores"),
    where("assignmentId", "in", [...parts.map((p) => p.id), id])
  ));
  const map = {};
  snap.docs.forEach((d) => {
    const v = d.data();
    (map[v.studentCode] ||= {})[v.assignmentId] = v;
  });
  return Object.fromEntries(Object.entries(map).map(([code, m]) =>
    [code, { score: combine(parts, (a) => m[a]).total, retakeScore: m[id]?.retakeScore }]));
}

// หน้ารายชื่อสอบซ่อม: แทนกลางภาคหลายส่วนด้วยรายการรวมรายการเดียวต่อวิชา
export function addMidterm(subjects, exams, scores, codes) {
  const rest = exams.filter((a) => a.type !== "midterm");
  subjects.forEach((subject) => {
    const own = exams.filter((a) => a.subject.id === subject.id);
    const id = midId(subject.id);
    codes.forEach((code) => {
      const mt = combine(own, (a) => scores[a + "_" + code]);
      if (mt) scores[id + "_" + code] = { score: mt.total, retakeScore: scores[id + "_" + code]?.retakeScore };
    });
    const mt = combine(own, () => null);
    if (mt) rest.push({ id, subject, type: "midterm", title: "สอบกลางภาค (รวม " + mt.parts.length + " ส่วน)", maxScore: mt.max });
  });
  exams.splice(0, exams.length, ...rest);
}
`;

// หน้าแจกข้อสอบ
const setup = "src/pages/RetakeSetup.jsx";
rep(setup, `import { useParams }`, `import { useNavigate, useParams }`);
rep(setup, `import { finalScore }`, `import { midId, loadMidterm, midtermScores } from "../midtermUtils";\nimport { finalScore }`);
rep(setup, `  const base = ["classrooms", classroomId];`, `  const base = ["classrooms", classroomId];
  const navigate = useNavigate();
  const isMid = assignmentId === midId(subjectId);`);
rep(setup, `      if (!a.exists()) return;`, `      const asg = isMid ? await loadMidterm(classroomId, subjectId) : a.data();
      if (!asg) return;
      if (!isMid && asg.type === "midterm") {
        return navigate(\`/teacher/classroom/\${classroomId}/subject/\${subjectId}/assignment/\${midId(subjectId)}/retake\`, { replace: true });
      }
      setAssignment(asg);
      const list = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      setStudents(list);
      const scMap = isMid
        ? await midtermScores(classroomId, subjectId, asg.parts)
        : Object.fromEntries(sc.docs.map((d) => [d.data().studentCode, d.data()]));
      setScores(scMap);
`, `      const atMap`);
rep(setup, `      targets.forEach((s, i) => {\n        const { history`, `      // กลางภาครวม: สร้างช่องเก็บคะแนนซ่อมให้ก่อน ระบบส่งข้อสอบจึงบันทึกได้
      if (isMid) {
        targets.forEach((s) => batch.set(doc(db, ...base, "scores", \`\${assignmentId}_\${s.id}\`), { assignmentId, studentCode: s.id }, { merge: true }));
      }
      targets.forEach((s, i) => {
        const { history`);

// รายชื่อสอบซ่อม
const list = "src/pages/RetakeList.jsx";
rep(list, `import { finalScore`, `import { addMidterm } from "../midtermUtils";\nimport { finalScore`);
rep(list, `        const attempts = {};`, `        addMidterm(subs, exams, scores, stSnap.docs.map((d) => d.id));
        const attempts = {};`);
rep(list, "<Link to={`${path}/scores`} style={link}>กรอกคะแนน</Link>",
  "{!r.assignmentId.startsWith(\"mid_\") && <Link to={`${path}/scores`} style={link}>กรอกคะแนน</Link>}");

// หน้านักเรียน
const home = "src/pages/StudentHome.jsx";
rep(home, `import Pp5Card`, `import { combine, midId } from "../midtermUtils";\nimport Pp5Card`);
rep(home, `const needsRetake = (a) =>\n`, `const needsRetake = (a) =>\n  a.type !== "midterm" &&\n`);
rep(home, `          grouped[subj.id] = list;`, `          grouped[subj.id] = list;
          subj.midterm = combine(list, (id) => scoreByAssignment[id]);
          if (subj.midterm) subj.midterm.retake = scoreByAssignment[midId(subj.id)]?.retakeScore;`);
rep(home, `                {(assignmentsBySubject[subj.id] || []).length === 0 ? (`, `                {subj.midterm?.total != null && (
                  <div style={{ padding: "10px 12px", marginBottom: 6, borderRadius: 12, background: COLORS.bg, fontSize: 14 }}>
                    <b>รวมสอบกลางภาค {formatScore(finalScore(subj.midterm.total, subj.midterm.retake, subj.midterm.max))} / {subj.midterm.max}</b>
                    {subj.midterm.total < subj.midterm.max / 2 && (
                      <div style={{ color: COLORS.partialText, fontSize: 13 }}>
                        คะแนนเดิม {formatScore(subj.midterm.total)}, สอบซ่อม {subj.midterm.retake != null ? formatScore(subj.midterm.retake) : "ยังไม่มีคะแนน"}
                      </div>
                    )}
                  </div>
                )}
                {(assignmentsBySubject[subj.id] || []).length === 0 ? (`);
rep(home, `finalScore(a.score?.score, a.score?.retakeScore, a.maxScore)`, `finalScore(a.score?.score, a.type === "midterm" ? null : a.score?.retakeScore, a.maxScore)`);

// นักเรียนที่ควรติดตาม
const risk = "src/pages/AtRiskStudents.jsx";
rep(risk, `import { finalScore }`, `import { combine, midId } from "../midtermUtils";\nimport { finalScore }`);
rep(risk, `finalScore(sc.score, sc.retakeScore, max)`, `finalScore(sc.score, a.type === "midterm" ? null : sc.retakeScore, max)`);
rep(risk, `if (isExamType(a.type) && has`, `if (isExamType(a.type) && a.type !== "midterm" && has`);
rep(risk, `        if (sumMax > 0) {`, `        const mt = combine(subj.assignments, (id) => scoreMap[\`\${id}_\${st.id}\`]);
        if (mt && mt.total !== null && mt.total < mt.max / 2) {
          const re = scoreMap[\`\${midId(subj.id)}_\${st.id}\`]?.retakeScore;
          if (re === null || re === undefined) retakeList.push({ subject: subj.name, title: \`สอบกลางภาค (\${mt.total}/\${mt.max})\` });
          if (mt.parts.every((p) => p.dueDate && p.dueDate < today)) sumScore += finalScore(mt.total, re, mt.max) - mt.total;
        }
        if (sumMax > 0) {`);

for (const p in out) fs.writeFileSync(p, crlf[p] ? out[p].replace(/\n/g, "\r\n") : out[p]);
fs.writeFileSync("src/midtermUtils.js", UTILS);
console.log("แก้สำเร็จ: " + [...Object.keys(out), "src/midtermUtils.js"].join(", "));
