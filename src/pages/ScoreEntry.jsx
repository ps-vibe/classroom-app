import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "../firebase";
import { ASSIGNMENT_TYPES, typeLabel } from "../constants";
import { theme, cardStyle, btnSecondary, btnTeal, inputStyle } from "../theme";
import { fmtDate } from "../dateUtils";
import { roundHalf, roundScore, formatScore, finalScore } from "../utils";
import { useUnsavedWarning } from "./examTools";

const emptyRow = { score: "", retake: "" };

const linkBtn = {
  border: "none",
  background: "transparent",
  color: theme.accent,
  cursor: "pointer",
  textDecoration: "underline",
  padding: 0,
  fontSize: 12,
};

// ป้ายสถานะการส่งงานจากข้อมูลที่นำเข้าจาก Google Classroom
function submInfo(v) {
  if (!v) return null;
  if (v.state === "not_submitted") return { key: "not", text: "ยังไม่ส่ง", bg: "#FEE2E2", color: "#B91C1C" };
  if (v.state === "returned") return { key: "ret", text: "คืนงานแล้ว", bg: "#E5E7EB", color: "#374151" };
  if (v.daysLate > 0) return { key: "late", text: `ส่งช้า ${v.daysLate} วัน`, bg: "#FEF3C7", color: "#92400E" };
  if (v.lateFlag) return { key: "late", text: "ส่งช้า (ไม่ทราบจำนวนวัน)", bg: "#FEF3C7", color: "#92400E" };
  return { key: "ok", text: "ส่งตรงเวลา", bg: "#DCFCE7", color: "#166534" };
}

export default function ScoreEntry() {
  const { classroomId, subjectId, assignmentId } = useParams();
  const [assignment, setAssignment] = useState(null);
  const [students, setStudents] = useState([]);
  const [rows, setRows] = useState({});
  const [itemTotals, setItemTotals] = useState({});
  const [subm, setSubm] = useState({});
  const [rubricSet, setRubricSet] = useState(new Set());
  const [unlocked, setUnlocked] = useState(new Set());
  const [dirty, setDirty] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  
  useUnsavedWarning(dirty.size > 0);
  useEffect(() => {
    async function load() {
      try {
        const [aSnap, sSnap, scSnap] = await Promise.all([
          getDoc(doc(db, "classrooms", classroomId, "subjects", subjectId, "assignments", assignmentId)),
          getDocs(query(collection(db, "classrooms", classroomId, "students"), orderBy("no"))),
          getDocs(query(collection(db, "classrooms", classroomId, "scores"), where("assignmentId", "==", assignmentId))),
        ]);
        if (aSnap.exists()) setAssignment(aSnap.data());
        const list = sSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setStudents(list);
        const initial = {};
        list.forEach((s) => (initial[s.id] = { ...emptyRow }));

        const rubric = new Set();
        const fixed = [];
        scSnap.docs.forEach((d) => {
          const v = d.data();
          const sc = roundHalf(v.score);
          const rt = roundHalf(v.retakeScore);
          initial[v.studentCode] = {
            score: sc === null ? "" : String(sc),
            retake: rt === null ? "" : String(rt),
          };
          if (v.rubricLevels) rubric.add(v.studentCode);
          // ค่าเก่าที่ยังไม่ปัด: ทำเครื่องหมายให้กดบันทึกเพื่อแก้ในฐานข้อมูล
          if ((v.score != null && sc !== v.score) || (v.retakeScore != null && rt !== v.retakeScore)) {
            fixed.push(v.studentCode);
          }
        });
        setRows(initial);
        setRubricSet(rubric);
        if (fixed.length > 0) setDirty(new Set(fixed));

        // คะแนนรวมจากรายข้อ (ถ้ามี) ใช้แสดงเทียบและเติมลงช่องคะแนน
        try {
          const itSnap = await getDocs(
            collection(db, "classrooms", classroomId, "subjects", subjectId, "assignments", assignmentId, "itemScores")
          );
          const totals = {};
          itSnap.docs.forEach((d) => {
            const v = d.data();
            const vals = Object.values(v.scores || {});
            if (vals.some((x) => x !== null && x !== undefined)) totals[d.id] = v.total;
          });
          setItemTotals(totals);
        } catch {
          /* ยังไม่มีคะแนนรายข้อ หรือยังไม่มีสิทธิ์อ่าน */
        }

        // สถานะการส่งงานที่นำเข้าจาก Google Classroom (ถ้ามี)
        try {
          const sbSnap = await getDocs(
            query(collection(db, "classrooms", classroomId, "submissions"), where("assignmentId", "==", assignmentId))
          );
          const sb = {};
          sbSnap.docs.forEach((d) => {
            sb[d.data().studentCode] = d.data();
          });
          setSubm(sb);
        } catch {
          /* ยังไม่ได้นำเข้า หรือยังไม่มีสิทธิ์อ่าน */
        }
      } catch (e) {
        console.error(e);
        setError("โหลดข้อมูลไม่สำเร็จ");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [classroomId, subjectId, assignmentId]);

  if (loading) return <p>กำลังโหลด...</p>;
  if (!assignment) return <p>ไม่พบใบงานนี้</p>;

  const max = assignment.maxScore;
  const isExam = !!ASSIGNMENT_TYPES.find((t) => t.value === assignment.type)?.isExam;
  // คะแนนขั้นต่ำ 60% ปัดขึ้นเป็นจำนวนเต็มหรือ .5 (จะได้ไม่ต่ำกว่า 60%)
  const minScore = Math.ceil(max * 0.6 * 2 - 1e-9) / 2;
  const middleButton =
    assignment.type === "project" ? ["ครึ่ง", roundScore(max / 2, max)] : ["60%", minScore];
  const hasItemTotals = isExam && Object.keys(itemTotals).length > 0;
  const hasSubm = Object.keys(subm).length > 0;
  const belowHalf = (score) => isExam && score !== "" && Number(score) < max / 2;

  // คะแนนที่มาจากหน้า "ให้คะแนนตามเกณฑ์" ถูกล็อกไว้ จนกว่าจะกด "แก้เอง"
  const isLocked = (code) => rubricSet.has(code) && !unlocked.has(code);
  const rubricCount = students.filter((s) => rubricSet.has(s.id)).length;

  const submCount = { ok: 0, late: 0, not: 0, ret: 0 };
  students.forEach((s) => {
    const info = submInfo(subm[s.id]);
    if (info) submCount[info.key] += 1;
  });

  const updateRow = (code, patch) => {
    setRows((prev) => ({ ...prev, [code]: { ...prev[code], ...patch } }));
    setDirty((prev) => new Set(prev).add(code));
    setMessage("");
  };

  const onScore = (code, value) => {
    if (isLocked(code)) return;
    updateRow(code, { score: value });
  };

  const unlockRow = (code) => {
    if (
      !window.confirm(
        "คะแนนนี้คำนวณมาจากหน้า \"ให้คะแนนตามเกณฑ์\"\n\nถ้าแก้เอง คะแนนจะไม่ตรงกับระดับของแต่ละเกณฑ์ที่ให้ไว้ และถ้ากลับไปกดบันทึกที่หน้าเกณฑ์อีกครั้ง คะแนนที่แก้เองจะถูกคำนวณทับ\n\nต้องการแก้คะแนนเองหรือไม่?"
      )
    )
      return;
    setUnlocked((prev) => new Set(prev).add(code));
  };

  const fillFromItems = () => {
    const codes = Object.keys(itemTotals).filter((c) => rows[c] && !isLocked(c));
    if (codes.length === 0) return;
    if (
      !window.confirm(
        `ใส่คะแนนจากรายข้อให้นักเรียน ${codes.length} คน (จะทับตัวเลขในช่องคะแนนของคนเหล่านี้) แล้วต้องกด "บันทึกคะแนน" เพื่อยืนยัน ต้องการทำต่อหรือไม่?`
      )
    )
      return;
    setRows((prev) => {
      const next = { ...prev };
      codes.forEach((code) => {
        const v = String(roundHalf(itemTotals[code]));
        next[code] = { ...next[code], score: v, retake: belowHalf(v) ? next[code].retake : "" };
      });
      return next;
    });
    setDirty((prev) => {
      const s = new Set(prev);
      codes.forEach((c) => s.add(c));
      return s;
    });
    setMessage("");
  };

    // เติมคะแนนเต็มเฉพาะช่องว่าง ข้ามแถวที่ล็อก และคนที่ Classroom ระบุว่ายังไม่ส่ง
  const fillBlankFull = () => {
    students.forEach((s) => {
      if (rows[s.id]?.score === "" && !isLocked(s.id) && subm[s.id]?.state !== "not_submitted") {
        onScore(s.id, String(max));
      }
    });
  };
  
  const inRange = (value) => {
    const n = Number(value);
    return !isNaN(n) && n >= 0 && n <= max;
  };

  const save = async () => {
    setError("");
    setMessage("");
    const codes = [...dirty];
    for (const code of codes) {
      const r = rows[code];
      if (!r) continue;
      if (r.score !== "" && !inRange(r.score)) {
        setError(`รหัส ${code}: คะแนนต้องอยู่ระหว่าง 0 ถึง ${max}`);
        return;
      }
      if (r.retake !== "" && !inRange(r.retake)) {
        setError(`รหัส ${code}: คะแนนซ่อมต้องอยู่ระหว่าง 0 ถึง ${max}`);
        return;
      }
    }
    setBusy(true);
    try {
      for (let i = 0; i < codes.length; i += 400) {
        const batch = writeBatch(db);
        codes.slice(i, i + 400).forEach((code) => {
          const r = rows[code];
          if (!r) return;
          const ref = doc(db, "classrooms", classroomId, "scores", `${assignmentId}_${code}`);
          const empty = r.score === "";
          if (empty && !rubricSet.has(code)) {
            batch.delete(ref);
          } else {
            // เอกสารที่มีระดับเกณฑ์อยู่ จะไม่ถูกลบทิ้ง แค่ล้างคะแนนเป็น null
            batch.set(
              ref,
              {
                assignmentId,
                subjectId,
                studentCode: code,
                score: r.score === "" ? null : roundScore(r.score, max),
            retake: r.retake === "" || !belowHalf(r.score) ? "" : String(roundScore(r.retake, max)),
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );
          }
        });
        await batch.commit();
      }
      // แสดงค่าที่ปัดแล้วในช่อง และล็อกแถวจากเกณฑ์กลับคืน
      setRows((prev) => {
        const next = { ...prev };
        codes.forEach((code) => {
          const r = next[code];
          if (!r) return;
          next[code] = {
            score: r.score === "" ? "" : String(roundScore(r.score, max)),
            retake: r.retake === "" ? "" : String(roundScore(r.retake, max)),
          };
        });
        return next;
      });
      setUnlocked(new Set());
      setDirty(new Set());
      setMessage(`บันทึกแล้ว ${codes.length} รายการ`);
    } catch (e) {
      console.error(e);
      setError("บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  const cell = { border: `1px solid ${theme.border}`, padding: 10, textAlign: "left" };

  return (
    <div>
      <Link to={`/teacher/classroom/${classroomId}/subject/${subjectId}`} style={{ color: theme.accent, fontSize: 14 }}>
        &larr; กลับไปหน้าวิชา
      </Link>
      <h2 style={{ margin: "12px 0 4px", fontSize: 20 }}>
        {assignment.title} <span style={{ color: theme.muted, fontWeight: 400, fontSize: 16 }}>[{typeLabel(assignment.type)}]</span>
      </h2>
      <p style={{ color: theme.muted, marginBottom: 8 }}>คะแนนเต็ม {max} | กำหนดส่ง {fmtDate(assignment.dueDate)}</p>
      {rubricCount > 0 && (
        <p style={{ fontSize: 13, color: theme.muted, marginBottom: 8 }}>
          🔒 {rubricCount} คนมีคะแนนที่คำนวณจากเกณฑ์ ช่องคะแนนถูกล็อกไว้ ถ้าต้องแก้ให้ไปแก้ที่หน้า "ให้คะแนนตามเกณฑ์"
          หรือกด "แก้เอง" ที่แถวนั้น
        </p>
      )}
      {hasSubm && (
        <p style={{ fontSize: 13, color: theme.muted, marginBottom: 12 }}>
          สถานะส่งงานจาก Google Classroom: ส่งตรงเวลา {submCount.ok} · ส่งช้า {submCount.late} · ยังไม่ส่ง {submCount.not} · คืนงานแล้ว {submCount.ret}
        </p>
      )}

      {students.length === 0 ? (
        <p style={{ color: theme.muted }}>ห้องนี้ยังไม่มีนักเรียน</p>
      ) : (
        <>
          <div style={{ position: "sticky", top: 0, background: theme.bg, padding: "8px 0", zIndex: 1 }}>
            <button style={btnTeal} onClick={save} disabled={busy || dirty.size === 0}>
              {busy ? "กำลังบันทึก..." : `บันทึกคะแนน${dirty.size ? ` (${dirty.size} รายการที่แก้)` : ""}`}
            </button>
            {!isExam && (
              <button style={{ ...btnSecondary, marginLeft: 8 }} onClick={fillBlankFull} disabled={busy}>
                ให้เต็มช่องที่ว่าง
              </button>
            )}
            {hasItemTotals && (
              <button style={{ ...btnSecondary, marginLeft: 8 }} onClick={fillFromItems} disabled={busy}>
                ใส่คะแนนจากรายข้อ
              </button>
            )}
            {error && <span style={{ color: theme.danger, marginLeft: 12 }}>{error}</span>}
            {message && <span style={{ color: theme.success, marginLeft: 12 }}>{message}</span>}
          </div>

          <div style={{ ...cardStyle, overflowX: "auto", padding: 0, marginTop: 12 }}>
            <table style={{ borderCollapse: "collapse", width: "100%" }}>
              <thead>
                <tr style={{ background: "#F9FAFB" }}>
                  <th style={cell}>เลขที่</th>
                  <th style={cell}>ชื่อ-นามสกุล</th>
                  <th style={cell}>คะแนน</th>
                  {hasItemTotals && <th style={cell}>รวมจากรายข้อ</th>}
                  {hasSubm && <th style={cell}>สถานะส่งงาน (Classroom)</th>}
                  {isExam && <th style={cell}>ซ่อม</th>}
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  const r = rows[s.id] || emptyRow;
                  const low = belowHalf(r.score);
                  const locked = isLocked(s.id);
                  const fromRubric = rubricSet.has(s.id);
                  const itemTotal = itemTotals[s.id];
                  const hasItem = itemTotal !== undefined;
                  const itemRounded = hasItem ? roundHalf(itemTotal) : null;
                  const same = hasItem && r.score !== "" && Number(r.score) === itemRounded;
                  const info = submInfo(subm[s.id]);
                  return (
                    <tr key={s.id} style={low ? { background: "#FEF2F2" } : undefined}>
                      <td style={cell}>{s.no}</td>
                      <td style={cell}>{s.prefix}{s.firstName} {s.lastName}</td>
                      <td style={cell}>
                        <input
                          type="number"
                          min="0"
                          max={max}
                          step="0.5"
                          value={r.score}
                          disabled={locked}
                          onChange={(e) => onScore(s.id, e.target.value)}
                          style={{
                            ...inputStyle,
                            width: 70,
                            padding: 6,
                            ...(locked ? { background: "#F3F4F6", color: theme.muted } : {}),
                          }}
                        />{" "}
                        / {max}
                        {!isExam && !locked && (
                          <span style={{ marginLeft: 10, whiteSpace: "nowrap" }}>
                            {[["เต็ม", max], middleButton, ["ไม่ส่ง", 0]].map(([label, v]) => (
                              <button
                                key={label}
                                type="button"
                                style={{ ...btnSecondary, padding: "4px 8px", fontSize: 12, marginRight: 4 }}
                                onClick={() => onScore(s.id, String(v))}
                              >
                                {label}
                              </button>
                            ))}
                          </span>
                        )}

                        {fromRubric && (
                          <div style={{ fontSize: 12, color: theme.muted, marginTop: 4 }}>
                            {locked ? (
                              <>
                                🔒 จากเกณฑ์{" "}
                                <button type="button" style={linkBtn} onClick={() => unlockRow(s.id)}>
                                  แก้เอง
                                </button>
                              </>
                            ) : (
                              <span style={{ color: "#B45309" }}>แก้เอง (อาจไม่ตรงกับเกณฑ์)</span>
                            )}
                          </div>
                        )}
                      </td>
                      {hasItemTotals && (
                        <td style={cell}>
                          {hasItem ? (
                            <span style={{ fontWeight: 700, color: same ? theme.success : theme.danger }}>
                              {formatScore(itemRounded)}
                            </span>
                          ) : (
                            "-"
                          )}
                        </td>
                      )}
                      {hasSubm && (
                        <td style={cell}>
                          {info ? (
                            <span
                              style={{
                                display: "inline-block",
                                padding: "2px 10px",
                                borderRadius: 999,
                                fontSize: 12,
                                fontWeight: 700,
                                background: info.bg,
                                color: info.color,
                                whiteSpace: "nowrap",
                              }}
                            >
                              {info.text}
                            </span>
                          ) : (
                            "-"
                          )}
                        </td>
                      )}
                      {isExam && (
                        <td style={cell}>
                          {low ? (
                            <>
                              <input
                                type="number"
                                min="0"
                                max={max}
                                step="0.5"
                                placeholder="คะแนนซ่อม"
                                value={r.retake}
                                onChange={(e) => updateRow(s.id, { retake: e.target.value })}
                                style={{ ...inputStyle, width: 90, padding: 6 }}
                              />
                              {r.retake !== "" && (
                                <div style={{ fontSize: 12 }}>สุทธิ {formatScore(finalScore(r.score, r.retake, max))}</div>
                              )}
                            </>
                          ) : (
                            "-"
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}