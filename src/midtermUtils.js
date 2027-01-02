import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "./firebase";

// กลางภาคทุกส่วนของวิชารวมเป็นการสอบเดียว รหัสการสอบซ่อมคือ mid_รหัสวิชา
export const midId = (subjectId) => "mid_" + subjectId;

// งานที่นับเป็นกลางภาค: ประเภทสอบกลางภาค หรือครูติ๊กไว้
// งานปลายภาค: ประเภทสอบปลายภาค หรือครูติ๊กไว้ (ไม่มีสอบซ่อม)
export const isFinal = (a) => a.type === "final" || a.inFinal === true;

export const isPart = (a) => a.type === "midterm" || a.inMidterm === true;

export function combine(assignments, scoreOf) {
  const parts = assignments.filter(isPart);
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
  const rest = exams.filter((a) => !isPart(a));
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
