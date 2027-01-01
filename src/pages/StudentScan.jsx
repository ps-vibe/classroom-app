import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "../AuthContext";

export default function StudentScan() {
  const [searchParams] = useSearchParams();
  const sessionId = searchParams.get("s");
  const code = searchParams.get("c");
  const { claims } = useAuth();
  const [status, setStatus] = useState("กำลังเช็คชื่อ...");

  useEffect(() => {
    async function run() {
      if (!sessionId || !code) {
        setStatus("ลิงก์ไม่ถูกต้อง กรุณาสแกน QR ใหม่อีกครั้ง");
        return;
      }
      if (!claims) return; // รอข้อมูลผู้ใช้โหลดให้เสร็จก่อน

      const scanRef = doc(
        db,
        "classrooms",
        claims.classroomId,
        "attendanceScans",
        `${sessionId}_${claims.studentCode}`
      );
      try {
        await setDoc(scanRef, {
          studentCode: claims.studentCode,
          sessionId,
          code,
          scannedAt: serverTimestamp(),
        });
        setStatus("เช็คชื่อสำเร็จ");
      } catch (err) {
        console.error("scan error:", err);
        setStatus(
          "เช็คชื่อไม่สำเร็จ (อาจเช็คชื่อไปแล้ว หรือรหัสหมดอายุ กรุณาสแกน QR ล่าสุดอีกครั้ง)"
        );
      }
    }
    run();
  }, [sessionId, code, claims]);

  const ok = status === "เช็คชื่อสำเร็จ";
  const waiting = status === "กำลังเช็คชื่อ...";

  return (
    <div style={{ background: "#F7F3EC", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "sans-serif" }}>
      <div style={{ background: "#fff", borderRadius: 20, padding: "32px 24px", margin: 16, width: "100%", maxWidth: 340, textAlign: "center", boxShadow: "0 2px 10px rgba(0,0,0,0.04)" }}>
        <div style={{ fontSize: 56 }}>{ok ? "✅" : waiting ? "⏳" : "⚠️"}</div>
        <h2 style={{ fontSize: 18, color: ok ? "#2F7D4F" : waiting ? "#2B2B2B" : "#B9631B" }}>{status}</h2>
        <Link to="/student" style={{ display: "inline-block", padding: "10px 22px", borderRadius: 999, background: "#3F7A6F", color: "#fff", fontWeight: 700, textDecoration: "none" }}>
          กลับหน้าหลัก
        </Link>
      </div>
    </div>
  );
}
