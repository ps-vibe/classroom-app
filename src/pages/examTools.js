import { useEffect } from "react";
import { collection, doc, getDoc, getDocs, query, where, writeBatch, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase";
import { ASSIGNMENT_TYPES } from "../constants";
import { roundScore, formatScore } from "../utils";

// เตือนเมื่อจะรีเฟรช ปิดแท็บ หรือกดลิงก์ออกจากหน้า ขณะยังมีคะแนนที่ไม่ได้บันทึก
export function useUnsavedWarning(active) {
  useEffect(() => {
    if (!active) return undefined;
    const beforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e) => {
      if (!e.target.closest?.("a[href]")) return;
      if (!window.confirm("ยังมีคะแนนที่ไม่ได้บันทึก ต้องการออกจากหน้านี้หรือไม่?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [active]);
}

// ส่งคะแนนรวมรายข้อไปหน้าคะแนนของใบงาน (กติกาเดียวกับการ์ดข้อ 4 ในหน้าคะแนนรายข้อ)
export async function syncExamTotals(classroomId, subjectId, assignmentId) {
  const base = ["classrooms", classroomId, "subjects", subjectId, "assignments", assignmentId];
  const [aSnap, cSnap, stSnap, isSnap, scSnap] = await Promise.all([
    getDoc(doc(db, ...base)),
    getDoc(doc(db, ...base, "itemAnalysis", "config")),
    getDocs(collection(db, "classrooms", classroomId, "students")),
    getDocs(collection(db, ...base, "itemScores")),
    getDocs(query(collection(db, "classrooms", classroomId, "scores"), where("assignmentId", "==", assignmentId))),
  ]);
  const assignment = aSnap.data();
  const max = Number(assignment.maxScore);
  const itemsMax = (cSnap.data()?.items || []).reduce((s, it) => s + Number(it.maxScore || 0), 0);
  if (Math.abs(itemsMax - max) > 0.001) {
    return `บันทึกแล้ว แต่ยังไม่ส่ง: คะแนนเต็มของโครงข้อ (${itemsMax}) ไม่เท่ากับของใบงาน (${max})`;
  }
  const isExam = !!ASSIGNMENT_TYPES.find((t) => t.value === assignment.type)?.isExam;
  const studentIds = new Set(stSnap.docs.map((d) => d.id));
  const old = {};
  scSnap.docs.forEach((d) => {
    old[d.data().studentCode] = d.data();
  });

  const changed = [];
  isSnap.docs.forEach((d) => {
    const v = d.data();
    const filled = Object.values(v.scores || {}).some((x) => x !== null && x !== undefined);
    if (!filled || !studentIds.has(d.id)) return;
    const o = old[d.id];
    const score = roundScore(v.total, max);
    if (formatScore(o?.score ?? null) !== formatScore(score)) changed.push({ id: d.id, o, score });
  });

  if (changed.length === 0) return "คะแนนในหน้าคะแนนตรงกันอยู่แล้ว";
  const replaced = changed.filter((c) => c.o && c.o.score !== null && c.o.score !== undefined).length;
  if (replaced > 0 && !window.confirm(`จะส่งคะแนน ${changed.length} คน โดยแทนที่คะแนนเดิม ${replaced} คน ต้องการทำต่อหรือไม่?`)) {
    return "ยังไม่ได้ส่งคะแนนเข้าหน้าคะแนน";
  }

  for (let i = 0; i < changed.length; i += 400) {
    const batch = writeBatch(db);
    changed.slice(i, i + 400).forEach(({ id, o, score }) => {
      const ref = doc(db, "classrooms", classroomId, "scores", `${assignmentId}_${id}`);
      if (o) {
        const patch = { score, updatedAt: serverTimestamp() };
        if (isExam && score >= max / 2 && o.retakeScore !== null && o.retakeScore !== undefined) patch.retakeScore = null;
        batch.set(ref, patch, { merge: true });
      } else {
        batch.set(ref, {
          assignmentId,
          subjectId,
          studentCode: id,
          score,
          late: false,
          accuracy: false,
          clean: false,
          retakeScore: null,
          updatedAt: serverTimestamp(),
        });
      }
    });
    await batch.commit();
  }
  return `ส่งคะแนนเข้าหน้าคะแนนแล้ว ${changed.length} คน`;
}
