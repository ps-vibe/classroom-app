import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import * as XLSX from "xlsx";
import { collection, getDocs } from "firebase/firestore";
import { db } from "../firebase";
import PageHeader from "../PageHeader";
import { ASSIGNMENT_TYPES, typeLabel } from "../constants";
import { theme, cardStyle, btnSecondary, inputStyle } from "../theme";
import { roundsText } from "../retakeUtils";
import { addMidterm, isPart, isFinal } from "../midtermUtils";
import { finalScore, formatScore, RETAKE_PASS } from "../utils";

const isExamType = (t) => !!ASSIGNMENT_TYPES.find((x) => x.value === t)?.isExam;
const has = (v) => v !== null && v !== undefined && v !== "";

const STATUS = {
  none: { text: "ยังไม่แจกข้อสอบ", color: "#B91C1C" },
  assigned: { text: "แจกแล้ว รอสอบ", color: "#92400E" },
  expired: { text: "หมดเวลา ยังไม่ได้สอบ", color: "#B91C1C" },
  started: { text: "กำลังสอบ / ยังไม่ส่ง", color: "#92400E" },
  failed: { text: "ซ่อมแล้ว ยังไม่ผ่าน", color: "#B91C1C" },
  passed: { text: "ผ่านแล้ว", color: "#166534" },
};

function statusOf(max, retake, attempt) {
  const pass = has(retake) && Number(retake) >= max * RETAKE_PASS - 1e-9;
  if (pass) return "passed";
  if (has(retake) && (!attempt || attempt.status === "submitted")) return "failed";
  if (!attempt) return "none";
  if (attempt.status === "started") return "started";
  if (attempt.status === "assigned") {
    return Date.now() > Date.parse(attempt.closesAt) ? "expired" : "assigned";
  }
  return "none";
}

export default function RetakeList() {
  const { classroomId } = useParams();
  const [rows, setRows] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [subjectId, setSubjectId] = useState("all");
  const [showPassed, setShowPassed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const col = (...p) => collection(db, "classrooms", classroomId, ...p);
        const [stSnap, sjSnap, scSnap, atSnap] = await Promise.all([
          getDocs(col("students")),
          getDocs(col("subjects")),
          getDocs(col("scores")),
          getDocs(col("retakeAttempts")),
        ]);
        const subs = sjSnap.docs.map((d) => ({ id: d.id, name: d.data().name || d.id }));
        const exams = [];
        for (const s of subs) {
          const aSnap = await getDocs(col("subjects", s.id, "assignments"));
          aSnap.docs.forEach((d) => {
            const a = d.data();
            if ((isExamType(a.type) && !isFinal(a)) || isPart(a)) exams.push({ id: d.id, subject: s, ...a });
          });
        }
        const scores = {};
        scSnap.docs.forEach((d) => {
          const v = d.data();
          scores[`${v.assignmentId}_${v.studentCode}`] = v;
        });
        addMidterm(subs, exams, scores, stSnap.docs.map((d) => d.id));
        const attempts = {};
        atSnap.docs.forEach((d) => {
          const v = d.data();
          attempts[`${v.assignmentId}_${v.studentCode}`] = v;
        });

        const out = [];
        stSnap.docs.forEach((d) => {
          const st = { id: d.id, ...d.data() };
          exams.forEach((a) => {
            const key = `${a.id}_${st.id}`;
            const sc = scores[key];
            const max = Number(a.maxScore) || 0;
            if (!sc || !has(sc.score) || Number(sc.score) >= max / 2) return;
            out.push({
              key,
              no: st.no || 0,
              code: st.id,
              name: `${st.prefix || ""}${st.firstName || ""} ${st.lastName || ""}`.trim(),
              subjectId: a.subject.id,
              subject: a.subject.name,
              assignmentId: a.id,
              title: a.title,
              type: a.type,
              max,
              score: sc.score,
              retake: sc.retakeScore,
              status: statusOf(max, sc.retakeScore, attempts[key]),
              rounds: roundsText(attempts[key]),
            });
          });
        });
        out.sort((a, b) => a.no - b.no || a.subject.localeCompare(b.subject) || a.title.localeCompare(b.title));
        if (cancelled) return;
        setSubjects(subs);
        setRows(out);
      } catch (e) {
        console.error(e);
        if (!cancelled) setError("โหลดข้อมูลไม่สำเร็จ");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [classroomId]);

  if (loading) return <p>กำลังโหลด...</p>;

  const inSubject = rows.filter((r) => subjectId === "all" || r.subjectId === subjectId);
  const pending = inSubject.filter((r) => r.status !== "passed");
  const visible = showPassed ? inSubject : pending;
  const people = new Set(pending.map((r) => r.code)).size;

  const exportXlsx = () => {
    const data = visible.map((r) => ({
      เลขที่: r.no,
      รหัสประจำตัว: r.code,
      "ชื่อ-นามสกุล": r.name,
      วิชา: r.subject,
      การสอบ: r.title,
      คะแนนเต็ม: r.max,
      คะแนนเดิม: r.score,
      คะแนนซ่อม: has(r.retake) ? r.retake : "",
      คะแนนแต่ละรอบ: r.rounds,
      คะแนนสุทธิ: finalScore(r.score, r.retake, r.max),
      สถานะ: STATUS[r.status].text,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), "สอบซ่อม");
    XLSX.writeFile(wb, "รายชื่อสอบซ่อม.xlsx");
  };

  const cell = { border: `1px solid ${theme.border}`, padding: 8, textAlign: "left", fontSize: 14 };
  const link = { color: theme.accent, marginRight: 10, whiteSpace: "nowrap" };

  return (
    <div>
      <PageHeader
        back={`/teacher/classroom/${classroomId}`}
        backLabel="กลับไปหน้าห้องเรียน"
        title={<>รายชื่อสอบซ่อมทุกวิชา</>}
      />
      <p style={{ margin: "0 0 12px", color: theme.muted, fontSize: 13 }}>
        ค้างซ่อม {people} คน รวม {pending.length} รายการ
      </p>
      {error && <p style={{ color: theme.danger }}>{error}</p>}

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} style={inputStyle}>
          <option value="all">ทุกวิชา</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <label style={{ fontSize: 14 }}>
          <input type="checkbox" checked={showPassed} onChange={(e) => setShowPassed(e.target.checked)} /> แสดงคนที่ผ่านแล้วด้วย
        </label>
        <button type="button" style={btnSecondary} onClick={exportXlsx} disabled={visible.length === 0}>
          ส่งออก Excel
        </button>
      </div>

      {visible.length === 0 ? (
        !error && <p style={{ color: theme.success }}>ไม่มีรายการค้างซ่อม</p>
      ) : (
        <div style={{ ...cardStyle, overflowX: "auto", padding: 0 }}>
          <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 760 }}>
            <thead>
              <tr style={{ background: theme.headBg }}>
                {["เลขที่", "ชื่อ-นามสกุล", "วิชา / การสอบ", "เดิม", "ซ่อม", "สุทธิ", "สถานะ", "จัดการ"].map((h) => (
                  <th key={h} style={cell}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const path = `/teacher/classroom/${classroomId}/subject/${r.subjectId}/assignment/${r.assignmentId}`;
                return (
                  <tr key={r.key}>
                    <td style={cell}>{r.no}</td>
                    <td style={cell}>{r.name}</td>
                    <td style={cell}>
                      {r.subject}
                      <div style={{ fontSize: 12, color: theme.muted }}>
                        {r.title} ({typeLabel(r.type)}, เต็ม {r.max})
                      </div>
                    </td>
                    <td style={cell}>{formatScore(r.score)}</td>
                    <td style={cell}>{formatScore(r.retake)}</td>
                    <td style={cell}>{formatScore(finalScore(r.score, r.retake, r.max))}</td>
                    <td style={{ ...cell, fontWeight: 700, color: STATUS[r.status].color }}>{STATUS[r.status].text}
                      <div style={{ fontSize: 12, fontWeight: 400, color: theme.muted }}>{r.rounds}</div>
                    </td>
                    <td style={cell}>
                      <Link to={`${path}/retake`} style={link}>แจกข้อสอบ</Link>
                      {!r.assignmentId.startsWith("mid_") && <Link to={`${path}/scores`} style={link}>กรอกคะแนน</Link>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
