import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  doc,
  getDoc,
  addDoc,
  collection,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { db } from "../firebase";
import { ASSIGNMENT_TYPES, typeLabel } from "../constants";
import { deleteAssignmentCascade } from "../deleteUtils";
import { theme, cardStyle, btnPrimary, btnSecondary, btnDanger, btnTeal, inputStyle } from "../theme";
import { exportSubjectScores } from "../exportUtils";
import { fmtDate } from "../dateUtils";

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
    const q = query(colRef, orderBy("dueDate"));
    const unsub = onSnapshot(
      q,
      (snap) => setAssignments(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setError("โหลดข้อมูลใบงานไม่สำเร็จ")
    );
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classroomId, subjectId]);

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
        await updateDoc(
          doc(db, "classrooms", classroomId, "subjects", subjectId, "assignments", editingId),
          data
        );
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

  const assignmentBase = (a) => `/teacher/classroom/${classroomId}/subject/${subjectId}/assignment/${a.id}`;
  const linkBtn = { ...btnSecondary, textDecoration: "none", display: "inline-block" };

  return (
    <div>
      <Link to={`/teacher/classroom/${classroomId}`} style={{ color: theme.accent, fontSize: 14 }}>
        &larr; กลับไปหน้าห้องเรียน
      </Link>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ margin: "12px 0 4px", fontSize: 20 }}>วิชา {subject ? subject.name : "..."}</h2>
        <button style={btnSecondary} onClick={handleExport} disabled={exporting || assignments.length === 0}>
          {exporting ? "กำลังสร้างไฟล์..." : "ดาวน์โหลดคะแนน (Excel)"}
        </button>
      </div>
      <p style={{ margin: "0 0 20px" }}>
        <Link to={`/teacher/classroom/${classroomId}/subject/${subjectId}/attendance`} style={{ color: theme.accent }}>
          เช็คคาบเรียน
        </Link>

        {" · "}
        <Link to={`/teacher/classroom/${classroomId}/subject/${subjectId}/conduct`} style={{ color: theme.accent }}>
          คะแนนจิตพิสัย
        </Link>

        {" · "}
        <Link to={`/teacher/classroom/${classroomId}/subject/${subjectId}/pp5`} style={{ color: theme.accent }}>
          สรุปคะแนน ปพ.5
        </Link>

        {" · "}
        <Link to="/teacher/rubric-criteria" style={{ color: theme.accent }}>
          คลังเกณฑ์การให้คะแนน
        </Link>

        {" · "}
        <Link to="/teacher/cleanup" style={{ color: theme.accent }}>
          ตรวจหาข้อมูลกำพร้า
        </Link>

        {" · "}
        <Link to={`/teacher/classroom/${classroomId}/subject/${subjectId}/copy-assignments`} style={{ color: theme.accent }}>
          คัดลอกใบงานจากห้องอื่น
        </Link>

        {" · "}
        <Link to="/teacher/backup" style={{ color: theme.accent }}>
          สำรองข้อมูล
        </Link>

        {" · "}
        <Link to={`/teacher/classroom/${classroomId}/risk`} style={{ color: theme.accent }}>
          นักเรียนที่ควรติดตาม
        </Link>

        {" · "}
        <Link to={`/teacher/classroom/${classroomId}/gc-import`} style={{ color: theme.accent }}>
          นำเข้าจาก Google Classroom
        </Link>

      </p>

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
        {assignments.map((a) => (
          <div key={a.id} style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>
                  {a.title} <span style={{ color: theme.muted, fontWeight: 400 }}>[{typeLabel(a.type)}]</span>
                </div>
                <div style={{ color: theme.muted, fontSize: 13, marginTop: 2 }}>
                  คะแนนเต็ม {a.maxScore} | กำหนดส่ง {fmtDate(a.dueDate)}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Link to={`${assignmentBase(a)}/scores`} style={{ ...btnTeal, textDecoration: "none", display: "inline-block" }}>
                  กรอกคะแนน
                </Link>

                {!ASSIGNMENT_TYPES.find((t) => t.value === a.type)?.isExam && (
                  <>
                    <Link to={`${assignmentBase(a)}/rubric`} style={linkBtn}>
                      เกณฑ์ประเมิน
                    </Link>
                    <Link to={`${assignmentBase(a)}/rubric-scoring`} style={{ ...btnTeal, textDecoration: "none", display: "inline-block" }}>
                      ให้คะแนนตามเกณฑ์
                    </Link>
                  </>
                )}

                {ASSIGNMENT_TYPES.find((t) => t.value === a.type)?.isExam && (
                  <>
                    <Link to={`${assignmentBase(a)}/items`} style={linkBtn}>
                      โครงข้อ/คะแนนรายข้อ
                    </Link>
                    <Link to={`${assignmentBase(a)}/exam-scoring`} style={linkBtn}>
                      กรอกคะแนนปรนัย/อัตนัย
                    </Link>
                    <Link to={`${assignmentBase(a)}/analysis`} style={linkBtn}>
                      วิเคราะห์ผลสอบ
                    </Link>
                    <Link to={`${assignmentBase(a)}/retake`} style={linkBtn}>
                      สอบซ่อม
                    </Link>
                  </>
                )}

                <button style={btnSecondary} onClick={() => startEdit(a)}>แก้ไข</button>
                <button style={btnDanger} onClick={() => remove(a)} disabled={deletingId === a.id}>
                  {deletingId === a.id ? "กำลังลบ..." : "ลบ"}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}