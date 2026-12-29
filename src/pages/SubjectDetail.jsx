import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  doc,
  getDoc,
  addDoc,
  collection,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { db } from "../firebase";
import { ASSIGNMENT_TYPES, typeLabel } from "../constants";
import { deleteAssignmentCascade } from "../deleteUtils";
import { theme, cardStyle, btnPrimary, btnSecondary, btnDanger, btnTeal, inputStyle } from "../theme";
import { exportSubjectScores } from "../exportUtils";
import { fmtDate } from "../dateUtils";
import { sortAssignments } from "../sortUtils";

const emptyForm = { title: "", type: "worksheet", maxScore: "", dueDate: "" };

export default function SubjectDetail() {
  const { classroomId, subjectId } = useParams();
  const [subject, setSubject] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [moving, setMoving] = useState(false);
  const colRef = collection(db, "classrooms", classroomId, "subjects", subjectId, "assignments");

  const handleExport = async () => {
    setExporting(true);
    try {
      const [studentSnap, scoreSnap] = await Promise.all([
        getDocs(collection(db, "classrooms", classroomId, "students")),
        getDocs(query(collection(db, "classrooms", classroomId, "scores"))),
      ]);
      const students = studentSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => a.no - b.no);
      const scoreByKey = {};
      scoreSnap.docs.forEach((d) => {
        const v = d.data();
        if (v.subjectId === subjectId) scoreByKey[`${v.assignmentId}_${v.studentCode}`] = v;
      });
      exportSubjectScores(subject?.name || "วิชา", students, assignments, scoreByKey);
    } catch {
      alert("ส่งออกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setExporting(false);
    }
  };

  useEffect(() => {
    getDoc(doc(db, "classrooms", classroomId, "subjects", subjectId)).then((snap) => {
      if (snap.exists()) setSubject(snap.data());
    });
  }, [classroomId, subjectId]);

  useEffect(() => {
    const unsub = onSnapshot(
      colRef,
      (snap) => setAssignments(sortAssignments(snap.docs.map((d) => ({ id: d.id, ...d.data() })))),
      () => setError("โหลดข้อมูลใบงานไม่สำเร็จ")
    );
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classroomId, subjectId]);

  // สลับตำแหน่งกับงานข้างเคียง แล้วบันทึกลำดับของทุกงาน (step: -1 = ขึ้น, 1 = ลง)
  const move = async (index, step) => {
    const target = index + step;
    if (target < 0 || target >= assignments.length) return;
    const next = [...assignments];
    [next[index], next[target]] = [next[target], next[index]];
    setMoving(true);
    setError("");
    try {
      const batch = writeBatch(db);
      next.forEach((a, i) => {
        if (a.order !== i) batch.update(doc(colRef, a.id), { order: i });
      });
      await batch.commit();
    } catch {
      setError("บันทึกลำดับไม่สำเร็จ");
    } finally {
      setMoving(false);
    }
  };

  const change = (field) => (e) => setForm({ ...form, [field]: e.target.value });
  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
  };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    const maxScore = Number(form.maxScore);
    if (!(maxScore > 0)) {
      setError("คะแนนเต็มต้องมากกว่า 0");
      return;
    }
    const data = { title: form.title.trim(), type: form.type, maxScore, dueDate: form.dueDate };
    try {
      if (editingId) {
        await updateDoc(doc(colRef, editingId), data);
      } else {
        await addDoc(colRef, { ...data, createdAt: serverTimestamp() });
      }
      resetForm();
    } catch {
      setError("บันทึกไม่สำเร็จ");
    }
  };

  const startEdit = (a) => {
    setEditingId(a.id);
    setForm({ title: a.title, type: a.type, maxScore: String(a.maxScore), dueDate: a.dueDate });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const remove = async (a) => {
    if (!window.confirm(`ลบ "${a.title}" ใช่หรือไม่? คะแนนของงานนี้จะถูกลบไปด้วย`)) return;
    setDeletingId(a.id);
    try {
      await deleteAssignmentCascade(classroomId, subjectId, a.id);
      if (editingId === a.id) resetForm();
    } catch {
      alert("ลบใบงานไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setDeletingId(null);
    }
  };

  const roomBase = `/teacher/classroom/${classroomId}`;
  const subjectBase = `${roomBase}/subject/${subjectId}`;
  const assignmentBase = (a) => `${subjectBase}/assignment/${a.id}`;
  const linkBtn = { ...btnSecondary, textDecoration: "none", display: "inline-block" };
  const tealBtn = { ...btnTeal, textDecoration: "none", display: "inline-block" };
  const menuBtn = { ...linkBtn, width: "100%", boxSizing: "border-box", textAlign: "left" };
  const arrowBtn = (disabled) => ({
    ...btnSecondary,
    padding: "4px 10px",
    opacity: disabled ? 0.35 : 1,
    cursor: disabled ? "default" : "pointer",
  });

  // ปุ่มด้านบน แยกเป็นหมวด อยากย้ายปุ่มไหนก็ย้ายบรรทัดในรายการนี้
  const menu = [
    {
      title: "การเข้าเรียน",
      links: [
        ["เช็คคาบเรียน", `${subjectBase}/attendance`],
        ["เช็คชื่อด้วย QR", `${subjectBase}/attendance/qr`],
        ["สรุปการเข้าเรียน", `${subjectBase}/attendance/summary`],
      ],
    },
    {
      title: "คะแนนและรายงาน",
      links: [
        ["คะแนนจิตพิสัย", `${subjectBase}/conduct`],
        ["สรุปคะแนน ปพ.5", `${subjectBase}/pp5`],
        ["นักเรียนที่ควรติดตาม", `${roomBase}/risk`],
      ],
    },
    {
      title: "จัดการใบงาน",
      links: [
        ["คัดลอกใบงานจากห้องอื่น", `${subjectBase}/copy-assignments`],
        ["นำเข้าจาก Google Classroom", `${roomBase}/gc-import`],
        ["คลังเกณฑ์การให้คะแนน", "/teacher/rubric-criteria"],
      ],
    },
    {
      title: "ดูแลข้อมูล",
      links: [
        ["สำรองข้อมูล", "/teacher/backup"],
        ["ตรวจหาข้อมูลกำพร้า", "/teacher/cleanup"],
      ],
    },
  ];

  return (
    <div>
      <Link to={roomBase} style={{ color: theme.accent, fontSize: 14 }}>
        &larr; กลับไปหน้าห้องเรียน
      </Link>
      <h2 style={{ margin: "12px 0", fontSize: 20 }}>วิชา {subject ? subject.name : "..."}</h2>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, marginBottom: 20 }}>
        {menu.map((group) => (
          <div key={group.title} style={cardStyle}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10, color: theme.primary }}>{group.title}</div>
            <div style={{ display: "grid", gap: 6 }}>
              {group.links.map(([label, to]) => (
                <Link key={to} to={to} style={menuBtn}>{label}</Link>
              ))}
              {group.title === "คะแนนและรายงาน" && (
                <button style={menuBtn} onClick={handleExport} disabled={exporting || assignments.length === 0}>
                  {exporting ? "กำลังสร้างไฟล์..." : "ดาวน์โหลดคะแนน (Excel)"}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div style={{ ...cardStyle, marginBottom: 20 }}>
        <h3 style={{ marginTop: 0, fontSize: 15 }}>{editingId ? "แก้ไขใบงาน" : "เพิ่มใบงาน"}</h3>
        <form onSubmit={submit} style={{ display: "grid", gap: 10, maxWidth: 420 }}>
          <input placeholder="ชื่องาน เช่น ใบงานที่ 1" value={form.title} onChange={change("title")} required style={inputStyle} />
          <select value={form.type} onChange={change("type")} style={inputStyle}>
            {ASSIGNMENT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
          <input type="number" min="0" step="any" placeholder="คะแนนเต็ม" value={form.maxScore} onChange={change("maxScore")} required style={inputStyle} />
          <label style={{ fontSize: 14 }}>
            วันกำหนดส่ง <input type="date" value={form.dueDate} onChange={change("dueDate")} required style={{ ...inputStyle, marginLeft: 6 }} />
          </label>
          <div>
            <button type="submit" style={btnPrimary}>{editingId ? "บันทึกการแก้ไข" : "เพิ่มใบงาน"}</button>{" "}
            {editingId && <button type="button" style={btnSecondary} onClick={resetForm}>ยกเลิก</button>}
          </div>
        </form>
      </div>

      {error && <p style={{ color: theme.danger }}>{error}</p>}
      {assignments.length === 0 && <p style={{ color: theme.muted }}>ยังไม่มีใบงานในวิชานี้</p>}

      <div style={{ display: "grid", gap: 12 }}>
        {assignments.map((a, i) => {
          const isExam = ASSIGNMENT_TYPES.find((t) => t.value === a.type)?.isExam;
          const first = i === 0;
          const last = i === assignments.length - 1;
          return (
            <div key={a.id} style={cardStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <div style={{ display: "grid", gap: 4 }}>
                    <button aria-label="เลื่อนขึ้น" title="เลื่อนขึ้น" style={arrowBtn(first)} disabled={first || moving} onClick={() => move(i, -1)}>▲</button>
                    <button aria-label="เลื่อนลง" title="เลื่อนลง" style={arrowBtn(last)} disabled={last || moving} onClick={() => move(i, 1)}>▼</button>
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>
                      {a.title} <span style={{ color: theme.muted, fontWeight: 400 }}>[{typeLabel(a.type)}]</span>
                    </div>
                    <div style={{ color: theme.muted, fontSize: 13, marginTop: 2 }}>
                      คะแนนเต็ม {a.maxScore} | กำหนดส่ง {fmtDate(a.dueDate)}
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Link to={`${assignmentBase(a)}/scores`} style={tealBtn}>กรอกคะแนน</Link>
                  {isExam ? (
                    <>
                      <Link to={`${assignmentBase(a)}/items`} style={linkBtn}>โครงข้อ/คะแนนรายข้อ</Link>
                      <Link to={`${assignmentBase(a)}/exam-scoring`} style={linkBtn}>กรอกคะแนนปรนัย/อัตนัย</Link>
                      <Link to={`${assignmentBase(a)}/analysis`} style={linkBtn}>วิเคราะห์ผลสอบ</Link>
                      <Link to={`${assignmentBase(a)}/retake`} style={linkBtn}>สอบซ่อม</Link>
                    </>
                  ) : (
                    <>
                      <Link to={`${assignmentBase(a)}/rubric`} style={linkBtn}>เกณฑ์ประเมิน</Link>
                      <Link to={`${assignmentBase(a)}/rubric-scoring`} style={tealBtn}>ให้คะแนนตามเกณฑ์</Link>
                    </>
                  )}
                  <button style={btnSecondary} onClick={() => startEdit(a)}>แก้ไข</button>
                  <button style={btnDanger} onClick={() => remove(a)} disabled={deletingId === a.id}>
                    {deletingId === a.id ? "กำลังลบ..." : "ลบ"}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
