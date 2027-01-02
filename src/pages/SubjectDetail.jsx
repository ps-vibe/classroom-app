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
import { theme, cardStyle, btnPrimary, btnSecondary, inputStyle } from "../theme";
import { exportSubjectScores } from "../exportUtils";
import { fmtDate } from "../dateUtils";
import { sortAssignments } from "../sortUtils";
import PageHeader from "../PageHeader";
import MidtermPanel from "../MidtermPanel";
import { midId } from "../midtermUtils";

const emptyForm = { title: "", type: "worksheet", maxScore: "", dueDate: "" };

export default function SubjectDetail() {
  const { classroomId, subjectId } = useParams();
  const [subject, setSubject] = useState(null);
  const [roomName, setRoomName] = useState("");
  const [assignments, setAssignments] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [moving, setMoving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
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
        if (v.subjectId === subjectId || v.assignmentId === midId(subjectId)) scoreByKey[`${v.assignmentId}_${v.studentCode}`] = v;
      });
      exportSubjectScores(subject?.name || "วิชา", students, assignments, scoreByKey, midId(subjectId));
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
    getDoc(doc(db, "classrooms", classroomId)).then((snap) => {
      if (snap.exists()) setRoomName(snap.data().name || "");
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
    setFormOpen(false);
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
      if (editingId) resetForm();
      else setForm(emptyForm); // เปิดฟอร์มค้างไว้ เพื่อเพิ่มใบต่อไปได้เลย
    } catch {
      setError("บันทึกไม่สำเร็จ");
    }
  };

  const startEdit = (a) => {
    setEditingId(a.id);
    setFormOpen(true);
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
  const totalScore = assignments.reduce((sum, a) => sum + (Number(a.maxScore) || 0), 0);

  // เมนูหลัก: ใช้บ่อย แสดงเป็นปุ่มใหญ่
  const mainMenu = [
    ["✅", "เช็คคาบเรียน", `${subjectBase}/attendance`],
    ["📱", "เช็คชื่อ QR", `${subjectBase}/attendance/qr`],
    ["📅", "สรุปเข้าเรียน", `${subjectBase}/attendance/summary`],
    ["⭐", "จิตพิสัย", `${subjectBase}/conduct`],
    ["📊", "สรุป ปพ.5", `${subjectBase}/pp5`],
    ["🔔", "ควรติดตาม", `${roomBase}/risk`],
  ];
  // เมนูรอง: ใช้นานๆ ครั้ง พับเก็บไว้
  const moreMenu = [
    ["คัดลอกใบงานจากห้องอื่น", `${subjectBase}/copy-assignments`],
    ["นำเข้าจาก Google Classroom", `${roomBase}/gc-import`],
    ["คลังเกณฑ์การให้คะแนน", "/teacher/rubric-criteria"],
    ["สำรองข้อมูล", "/teacher/backup"],
    ["ตรวจหาข้อมูลกำพร้า", "/teacher/cleanup"],
  ];

  const chip = {
    display: "inline-block", padding: "7px 12px", borderRadius: 8, border: "none",
    background: "#F3F4F6", color: theme.text, fontSize: 13, fontWeight: 600,
    textDecoration: "none", cursor: "pointer",
  };
  const mainChip = { ...chip, background: theme.teal, color: "#fff" };
  const arrow = (disabled) => ({
    ...chip, padding: "2px 8px", fontSize: 11, color: theme.muted,
    opacity: disabled ? 0.3 : 1, cursor: disabled ? "default" : "pointer",
  });

  return (
    <div>
      <PageHeader
        back={roomBase}
        backLabel="กลับไปหน้าห้องเรียน"
        eyebrow={[roomName && `ห้อง ${roomName}`, subject?.code].filter(Boolean).join(" · ")}
        title={subject ? subject.name : "..."}
        subtitle={`ใบงาน ${assignments.length} ชิ้น · คะแนนเต็มรวม ${totalScore}`}
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))", gap: 10 }}>
        {mainMenu.map(([icon, label, to]) => (
          <Link key={to} to={to} style={{ ...cardStyle, padding: "14px 6px", textAlign: "center", textDecoration: "none", color: theme.text }}>
            <div style={{ fontSize: 24, marginBottom: 6 }}>{icon}</div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{label}</div>
          </Link>
        ))}
      </div>

      <details style={{ margin: "12px 0 24px" }}>
        <summary style={{ cursor: "pointer", fontSize: 14, color: theme.muted }}>เครื่องมืออื่น ๆ</summary>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
          {moreMenu.map(([label, to]) => (
            <Link key={to} to={to} style={chip}>{label}</Link>
          ))}
        </div>
      </details>

      <MidtermPanel key={subjectId} assignments={assignments} colRef={colRef} retakeUrl={`${subjectBase}/assignment/${midId(subjectId)}/retake`} />

      <MidtermPanel term="final" key={`${subjectId}-final`} assignments={assignments} colRef={colRef} />

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <h3 style={{ margin: 0, fontSize: 17 }}>ใบงานและการสอบ</h3>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button style={btnSecondary} onClick={handleExport} disabled={exporting || assignments.length === 0}>
            {exporting ? "กำลังสร้างไฟล์..." : "ดาวน์โหลด Excel"}
          </button>
          <button style={btnPrimary} onClick={() => (formOpen ? resetForm() : setFormOpen(true))}>
            {formOpen ? "ปิดฟอร์ม" : "+ เพิ่มใบงาน"}
          </button>
        </div>
      </div>

      {formOpen && (
        <div style={{ ...cardStyle, marginBottom: 16 }}>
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
              <button type="submit" style={btnPrimary}>{editingId ? "บันทึกการแก้ไข" : "บันทึกใบงาน"}</button>{" "}
              <button type="button" style={btnSecondary} onClick={resetForm}>ยกเลิก</button>
            </div>
          </form>
        </div>
      )}

      {error && <p style={{ color: theme.danger }}>{error}</p>}
      {assignments.length === 0 && (
        <div style={{ ...cardStyle, textAlign: "center", color: theme.muted }}>ยังไม่มีใบงาน กด "+ เพิ่มใบงาน" เพื่อเริ่มต้น</div>
      )}

      <div style={{ display: "grid", gap: 12 }}>
        {assignments.map((a, i) => {
          const isExam = ASSIGNMENT_TYPES.find((t) => t.value === a.type)?.isExam;
          const first = i === 0;
          const last = i === assignments.length - 1;
          const links = isExam
            ? [["โครงข้อสอบ", "items"], ["ปรนัย/อัตนัย", "exam-scoring"], ["วิเคราะห์ผล", "analysis"], ["สอบซ่อม", "retake"]]
            : [["เกณฑ์ประเมิน", "rubric"], ["ให้คะแนนตามเกณฑ์", "rubric-scoring"]];
          return (
            <div key={a.id} style={{ ...cardStyle, display: "flex", gap: 12, borderLeft: `5px solid ${isExam ? "#F59E0B" : theme.teal}` }}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                <button aria-label="เลื่อนขึ้น" title="เลื่อนขึ้น" style={arrow(first)} disabled={first || moving} onClick={() => move(i, -1)}>▲</button>
                <b style={{ fontSize: 14, color: theme.muted }}>{i + 1}</b>
                <button aria-label="เลื่อนลง" title="เลื่อนลง" style={arrow(last)} disabled={last || moving} onClick={() => move(i, 1)}>▼</button>
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 16 }}>{a.title}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 10, margin: "6px 0 12px", fontSize: 13, color: theme.muted }}>
                  <span style={{ padding: "1px 10px", borderRadius: 999, background: isExam ? "#FEF3C7" : "#E6F4F1", color: theme.text }}>
                    {typeLabel(a.type)}
                  </span>
                  <span>เต็ม {a.maxScore} คะแนน</span>
                  {(a.type === "final" || a.inFinal) && <b style={{ color: "#1D4ED8" }}>นับเป็นปลายภาค</b>}
                  {(a.type === "midterm" || a.inMidterm) && <b style={{ color: "#92400E" }}>นับเป็นกลางภาค</b>}
                  <span>ส่ง {a.dueDate ? fmtDate(a.dueDate) : "-"}</span>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <Link to={`${assignmentBase(a)}/scores`} style={mainChip}>กรอกคะแนน</Link>
                  {links.filter(([, path]) => !(path === "retake" && (a.type === "final" || a.inFinal))).map(([label, path]) => (
                    <Link key={path} to={`${assignmentBase(a)}/${path}`} style={chip}>{label}</Link>
                  ))}
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 14, marginTop: 10 }}>
                  <button style={{ background: "none", border: "none", cursor: "pointer", color: theme.muted, fontSize: 13 }} onClick={() => startEdit(a)}>✏️ แก้ไข</button>
                  <button style={{ background: "none", border: "none", cursor: "pointer", color: theme.danger, fontSize: 13 }} onClick={() => remove(a)} disabled={deletingId === a.id}>
                    {deletingId === a.id ? "กำลังลบ..." : "🗑️ ลบ"}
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
