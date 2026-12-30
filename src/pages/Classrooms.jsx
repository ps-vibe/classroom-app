import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { collection, doc, getDocs, onSnapshot, orderBy, query, serverTimestamp, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import { theme, cardStyle, btnPrimary, btnSecondary, inputStyle } from "../theme";
import PageHeader from "../PageHeader";

const textBtn = { background: "none", border: "none", cursor: "pointer", color: theme.muted, fontSize: 13, padding: 0 };

export default function Classrooms() {
  const [rooms, setRooms] = useState([]);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const [formOpen, setFormOpen] = useState(false);

  useEffect(() => {
    const q = query(collection(db, "classrooms"), orderBy("name"));
    return onSnapshot(
      q,
      (snap) => setRooms(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setError("โหลดข้อมูลไม่สำเร็จ (ตรวจสอบ Security Rules)")
    );
  }, []);

  const passwordInUse = async (pw, exceptRoomId) => {
    const snap = await getDocs(query(collection(db, "classroomSecrets"), where("password", "==", pw)));
    return snap.docs.some((d) => d.id !== exceptRoomId);
  };

  const addRoom = async (e) => {
    e.preventDefault();
    setError("");
    if (password.length < 6) {
      setError("รหัสผ่านห้องต้องมีอย่างน้อย 6 ตัวอักษร");
      return;
    }
    try {
      if (await passwordInUse(password)) {
        setError("รหัสผ่านนี้ถูกใช้กับห้องอื่นแล้ว กรุณาตั้งรหัสที่ไม่ซ้ำ");
        return;
      }
      const ref = doc(collection(db, "classrooms"));
      const batch = writeBatch(db);
      batch.set(ref, { name: name.trim(), createdAt: serverTimestamp() });
      batch.set(doc(db, "classroomSecrets", ref.id), { password });
      await batch.commit();
      setName("");
      setPassword("");
      setFormOpen(false);
    } catch {
      setError("เพิ่มห้องเรียนไม่สำเร็จ");
    }
  };

  const renameRoom = async (room) => {
    const newName = window.prompt("ชื่อห้องเรียนใหม่:", room.name);
    if (!newName || !newName.trim()) return;
    await updateDoc(doc(db, "classrooms", room.id), { name: newName.trim() });
  };

  const changePassword = async (room) => {
    const newPass = window.prompt(`รหัสผ่านใหม่ของห้อง ${room.name} (อย่างน้อย 6 ตัว):`);
    if (!newPass) return;
    if (newPass.length < 6) {
      alert("รหัสผ่านสั้นเกินไป");
      return;
    }
    try {
      if (await passwordInUse(newPass, room.id)) {
        alert("รหัสผ่านนี้ถูกใช้กับห้องอื่นแล้ว กรุณาตั้งรหัสที่ไม่ซ้ำ");
        return;
      }
      await updateDoc(doc(db, "classroomSecrets", room.id), { password: newPass });
      alert("เปลี่ยนรหัสผ่านเรียบร้อย");
    } catch {
      alert("เปลี่ยนรหัสผ่านไม่สำเร็จ");
    }
  };

  const setArchived = (room, archived) => updateDoc(doc(db, "classrooms", room.id), { archived });

  const deleteRoom = async (room) => {
    if (!window.confirm(`ลบห้อง ${room.name} ใช่หรือไม่? ข้อมูลวิชา ใบงาน นักเรียน คะแนน และการเช็คคาบเรียนทั้งหมดในห้องนี้จะถูกลบไปด้วย และไม่สามารถย้อนกลับได้`)) return;
    setDeletingId(room.id);
    try {
      const { deleteClassroomCascade } = await import("../deleteUtils");
      await deleteClassroomCascade(room.id);
    } catch {
      alert("ลบห้องเรียนไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setDeletingId(null);
    }
  };

  const visibleRooms = rooms.filter((r) => !!r.archived === showArchived);

  return (
    <div>
      <PageHeader title="ห้องเรียนของฉัน" subtitle={`${visibleRooms.length} ห้อง${showArchived ? "ในคลัง" : ""}`} />

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginBottom: 12 }}>
        <button style={btnSecondary} onClick={() => setShowArchived(!showArchived)}>
          {showArchived ? "ดูห้องที่ใช้งานอยู่" : "ห้องที่เก็บถาวร"}
        </button>
        {!showArchived && (
          <button style={btnPrimary} onClick={() => setFormOpen(!formOpen)}>
            {formOpen ? "ปิดฟอร์ม" : "+ เพิ่มห้องเรียน"}
          </button>
        )}
      </div>

      {formOpen && !showArchived && (
        <form onSubmit={addRoom} style={{ ...cardStyle, marginBottom: 16, display: "flex", flexWrap: "wrap", gap: 10 }}>
          <input placeholder="ชื่อห้อง เช่น ม.1/1" value={name} onChange={(e) => setName(e.target.value)} required style={{ ...inputStyle, flex: 1, minWidth: 160 }} />
          <input placeholder="รหัสผ่านห้อง" value={password} onChange={(e) => setPassword(e.target.value)} required style={{ ...inputStyle, flex: 1, minWidth: 160 }} />
          <button type="submit" style={btnPrimary}>บันทึก</button>
        </form>
      )}

      {error && <p style={{ color: theme.danger }}>{error}</p>}
      {visibleRooms.length === 0 && (
        <p style={{ color: theme.muted }}>{showArchived ? "ไม่มีห้องที่เก็บถาวรไว้" : "ยังไม่มีห้องเรียน"}</p>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 12 }}>
        {visibleRooms.map((room) => (
          <div key={room.id} style={{ ...cardStyle, borderTop: `5px solid ${theme.teal}` }}>
            <Link to={`/teacher/classroom/${room.id}`} style={{ display: "block", textDecoration: "none", color: theme.primary, padding: "4px 0 16px" }}>
              <div style={{ fontSize: 28 }}>🏫</div>
              <div style={{ fontWeight: 700, fontSize: 20 }}>{room.name}</div>
              <div style={{ fontSize: 13, color: theme.accent }}>เข้าห้องเรียน &rarr;</div>
            </Link>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              {!room.archived && (
                <>
                  <button style={textBtn} onClick={() => renameRoom(room)}>แก้ไขชื่อ</button>
                  <button style={textBtn} onClick={() => changePassword(room)}>รหัสผ่าน</button>
                </>
              )}
              <button style={textBtn} onClick={() => setArchived(room, !room.archived)}>{room.archived ? "กู้คืน" : "เก็บเข้าคลัง"}</button>
              <button style={{ ...textBtn, color: theme.danger }} onClick={() => deleteRoom(room)} disabled={deletingId === room.id}>
                {deletingId === room.id ? "กำลังลบ..." : "ลบ"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
