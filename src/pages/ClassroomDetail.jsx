import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { addDoc, collection, doc, getDoc, onSnapshot, orderBy, query, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "../firebase";
import { theme, cardStyle, btnPrimary, btnSecondary, inputStyle } from "../theme";
import { deleteSubjectCascade } from "../deleteUtils";
import PageHeader from "../PageHeader";

const textBtn = { background: "none", border: "none", cursor: "pointer", color: theme.muted, fontSize: 13, padding: 0 };

export default function ClassroomDetail() {
  const { classroomId } = useParams();
  const [room, setRoom] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const base = `/teacher/classroom/${classroomId}`;

  useEffect(() => {
    getDoc(doc(db, "classrooms", classroomId)).then((snap) => {
      if (snap.exists()) setRoom({ id: snap.id, ...snap.data() });
    });
  }, [classroomId]);

  useEffect(() => {
    const q = query(collection(db, "classrooms", classroomId, "subjects"), orderBy("name"));
    return onSnapshot(
      q,
      (snap) => setSubjects(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setError("โหลดข้อมูลวิชาไม่สำเร็จ")
    );
  }, [classroomId]);

  const addSubject = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await addDoc(collection(db, "classrooms", classroomId, "subjects"), {
        name: name.trim(),
        code: code.trim(),
        createdAt: serverTimestamp(),
      });
      setName("");
      setCode("");
      setFormOpen(false);
    } catch {
      setError("เพิ่มวิชาไม่สำเร็จ");
    }
  };

  const subjectRef = (s) => doc(db, "classrooms", classroomId, "subjects", s.id);

  const editSubject = async (subject) => {
    const newName = window.prompt("ชื่อวิชา:", subject.name);
    if (!newName || !newName.trim()) return;
    const newCode = window.prompt("รหัสวิชา:", subject.code || "");
    await updateDoc(subjectRef(subject), { name: newName.trim(), code: (newCode || "").trim() });
  };

  const deleteSubject = async (subject) => {
    if (!window.confirm(`ลบวิชา ${subject.name} ใช่หรือไม่? ใบงาน คะแนน และการเช็คคาบเรียนของวิชานี้จะถูกลบไปด้วย`)) return;
    setDeletingId(subject.id);
    try {
      await deleteSubjectCascade(classroomId, subject.id);
    } catch (err) {
      console.error("delete subject error:", err);
      alert("ลบวิชาไม่สำเร็จ: " + err.message);
    } finally {
      setDeletingId(null);
    }
  };

  const visibleSubjects = subjects.filter((s) => !!s.archived === showArchived);
  const tools = [
    ["👥", "รายชื่อนักเรียน", `${base}/students`],
    ["📝", "สอบซ่อมทุกวิชา", `${base}/retake-list`],
  ];

  return (
    <div>
      <PageHeader
        back="/teacher"
        backLabel="กลับไปหน้าห้องเรียน"
        title={`ห้อง ${room ? room.name : "..."}`}
        subtitle={`${visibleSubjects.length} วิชา${showArchived ? "ในคลัง" : ""}`}
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10, marginBottom: 20 }}>
        {tools.map(([icon, label, to]) => (
          <Link key={to} to={to} style={{ ...cardStyle, textAlign: "center", textDecoration: "none", color: theme.text }}>
            <div style={{ fontSize: 24 }}>{icon}</div>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{label}</div>
          </Link>
        ))}
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <h3 style={{ margin: 0, fontSize: 17 }}>รายวิชา</h3>
        <div style={{ display: "flex", gap: 8 }}>
          <button style={btnSecondary} onClick={() => setShowArchived(!showArchived)}>
            {showArchived ? "ดูวิชาที่ใช้งานอยู่" : "วิชาที่เก็บถาวร"}
          </button>
          {!showArchived && (
            <button style={btnPrimary} onClick={() => setFormOpen(!formOpen)}>
              {formOpen ? "ปิดฟอร์ม" : "+ เพิ่มวิชา"}
            </button>
          )}
        </div>
      </div>

      {formOpen && !showArchived && (
        <form onSubmit={addSubject} style={{ ...cardStyle, marginBottom: 16, display: "flex", flexWrap: "wrap", gap: 10 }}>
          <input placeholder="ชื่อวิชา เช่น วิทยาศาสตร์" value={name} onChange={(e) => setName(e.target.value)} required style={{ ...inputStyle, flex: 1, minWidth: 160 }} />
          <input placeholder="รหัสวิชา (ถ้ามี)" value={code} onChange={(e) => setCode(e.target.value)} style={{ ...inputStyle, flex: 1, minWidth: 140 }} />
          <button type="submit" style={btnPrimary}>บันทึก</button>
        </form>
      )}

      {error && <p style={{ color: theme.danger }}>{error}</p>}
      {visibleSubjects.length === 0 && (
        <p style={{ color: theme.muted }}>{showArchived ? "ไม่มีวิชาที่เก็บถาวรไว้" : "ยังไม่มีวิชาในห้องนี้"}</p>
      )}

      <div style={{ display: "grid", gap: 12 }}>
        {visibleSubjects.map((s) => (
          <div key={s.id} style={{ ...cardStyle, borderLeft: `5px solid ${theme.teal}` }}>
            <Link to={`${base}/subject/${s.id}`} style={{ display: "block", textDecoration: "none", color: theme.primary, paddingBottom: 12 }}>
              {s.code && <div style={{ fontSize: 13, color: theme.muted }}>{s.code}</div>}
              <div style={{ fontWeight: 700, fontSize: 18 }}>{s.name} &rarr;</div>
            </Link>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 14 }}>
              {!s.archived && <button style={textBtn} onClick={() => editSubject(s)}>แก้ไข</button>}
              <button style={textBtn} onClick={() => updateDoc(subjectRef(s), { archived: !s.archived })}>
                {s.archived ? "กู้คืน" : "เก็บเข้าคลัง"}
              </button>
              <button style={{ ...textBtn, color: theme.danger }} onClick={() => deleteSubject(s)} disabled={deletingId === s.id}>
                {deletingId === s.id ? "กำลังลบ..." : "ลบวิชา"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
