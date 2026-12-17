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
import { ASSIGNMENT_TYPES } from "../constants";
import { theme, cardStyle, btnSecondary, btnTeal } from "../theme";
import { todayLocal } from "../dateUtils";
import {
  CONDUCT_TRAITS,
  CONDUCT_TOTAL,
  bandText,
  conductTotal,
  levelFromPercent,
} from "../conductUtils";

const emptyLevels = { discipline: null, learning: null, dedication: null, honesty: null };
const isExamType = (t) => !!ASSIGNMENT_TYPES.find((x) => x.value === t)?.isExam;
// แสดงร้อยละแบบปัดลง 1 ตำแหน่ง เพื่อไม่ให้ขึ้น 80.0% ทั้งที่จริงคือ 79.96% (ซึ่งยังเป็นระดับต่ำกว่า)
const pct1 = (n) => `${(Math.floor(n * 10) / 10).toFixed(1)}%`;

function LevelButtons({ max, value, suggested, onPick }) {
  const levels = Array.from({ length: max + 1 }, (_, i) => i);
  return (
    <div style={{ display: "flex", gap: 4 }}>
      {levels.map((l) => (
        <button
          key={l}
          type="button"
          title={bandText(max, l)}
          onClick={() => onPick(l)}
          style={{
            width: 30,
            height: 30,
            fontWeight: 700,
            cursor: "pointer",
            borderRadius: 8,
            border:
              suggested === l && value !== l ? `2px dashed ${theme.teal}` : `1px solid ${theme.border}`,
            background: value === l ? theme.teal : "#fff",
            color: value === l ? "#fff" : theme.text,
          }}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export default function ConductEntry() {
  const { classroomId, subjectId } = useParams();
  const [subject, setSubject] = useState(null);
  const [students, setStudents] = useState([]);
  const [info, setInfo] = useState({ logTotal: 0, attendance: [], assignments: [], scores: {}, subm: {} });
  const [levels, setLevels] = useState({});
  const [dirty, setDirty] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const col = (...p) => collection(db, "classrooms", classroomId, ...p);
        const [subjSnap, stSnap, logSnap, attSnap, asSnap, scSnap] = await Promise.all([
          getDoc(doc(db, "classrooms", classroomId, "subjects", subjectId)),
          getDocs(query(col("students"), orderBy("no"))),
          getDocs(query(col("attendanceLog"), where("subjectId", "==", subjectId))),
          getDocs(query(col("attendance"), where("subjectId", "==", subjectId))),
          getDocs(col("subjects", subjectId, "assignments")),
          getDocs(query(col("scores"), where("subjectId", "==", subjectId))),
        ]);
        if (cancelled) return;

        const stList = stSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const scores = {};
        scSnap.docs.forEach((d) => {
          const v = d.data();
          scores[`${v.assignmentId}_${v.studentCode}`] = v;
        });

        const subm = {};
        try {
          const sbSnap = await getDocs(query(col("submissions"), where("subjectId", "==", subjectId)));
          sbSnap.docs.forEach((d) => {
            const v = d.data();
            subm[`${v.assignmentId}_${v.studentCode}`] = v;
          });
        } catch {
          /* ยังไม่ได้นำเข้าสถานะส่งงาน หรือยังไม่มีสิทธิ์อ่าน */
        }

        const lv = {};
        stList.forEach((s) => {
          lv[s.id] = { ...emptyLevels };
        });
        try {
          const cdSnap = await getDocs(query(col("conduct"), where("subjectId", "==", subjectId)));
          cdSnap.docs.forEach((d) => {
            const v = d.data();
            lv[v.studentCode] = {
              discipline: v.discipline ?? null,
              learning: v.learning ?? null,
              dedication: v.dedication ?? null,
              honesty: v.honesty ?? null,
            };
          });
        } catch (e) {
          console.error(e);
          setError("อ่านข้อมูลจิตพิสัยไม่ได้ (ตรวจ Firestore rules ของคอลเลกชัน conduct)");
        }

        if (cancelled) return;
        setSubject(subjSnap.exists() ? subjSnap.data() : null);
        setStudents(stList);
        setInfo({
          logTotal: logSnap.size,
          attendance: attSnap.docs.map((d) => d.data()),
          assignments: asSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
          scores,
          subm,
        });
        setLevels(lv);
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
  }, [classroomId, subjectId]);

  if (loading) return <p>กำลังโหลด...</p>;

  const nameOf = (s) => `${s.prefix || ""}${s.firstName || ""} ${s.lastName || ""}`.trim();
  const today = todayLocal();
  const dueList = info.assignments.filter((a) => !isExamType(a.type) && a.dueDate && a.dueDate < today);

  // ค่าแนะนำจากข้อมูลในระบบ (ครูเป็นผู้เลือกระดับเอง)
  const suggestionOf = (code) => {
    const out = {};
    if (info.logTotal > 0) {
      const recs = info.attendance.filter((r) => r.studentCode === code);
      const late = recs.filter((r) => r.status === "late").length;
      const leave = recs.filter((r) => r.status === "leave").length;
      const absent = recs.filter((r) => r.status === "absent").length;
      const eff = Math.max(info.logTotal - leave, 0);
      const attended = Math.max(eff - absent, 0);
      if (eff > 0) {
        const p = (attended / eff) * 100;
        out.learning = { percent: p, text: `เข้าเรียน ${pct1(p)}` };
      }
      if (attended > 0) {
        const p = (Math.max(attended - late, 0) / attended) * 100;
        out.discipline = { percent: p, text: `ไม่สาย ${pct1(p)} (จากการมาสายเท่านั้น)` };
      }
    }
    if (dueList.length > 0) {
      let done = 0;
      dueList.forEach((a) => {
        const key = `${a.id}_${code}`;
        const sb = info.subm[key];
        const sc = info.scores[key];
        const turnedIn = !!sb && (sb.state === "submitted" || sb.state === "returned");
        const hasScore = !!sc && sc.score !== null && sc.score !== undefined;
        if (turnedIn || hasScore) done += 1;
      });
      const p = (done / dueList.length) * 100;
      out.dedication = { percent: p, text: `ส่งงาน ${done}/${dueList.length} ชิ้น (${pct1(p)})` };
    }
    return out;
  };

  const sugg = {};
  students.forEach((s) => {
    sugg[s.id] = suggestionOf(s.id);
  });

  const setLevel = (code, key, value) => {
    setLevels((prev) => ({ ...prev, [code]: { ...(prev[code] || emptyLevels), [key]: value } }));
    setDirty((prev) => new Set(prev).add(code));
    setMsg("");
  };
  const toggleLevel = (code, key, value) =>
    setLevel(code, key, levels[code]?.[key] === value ? null : value);

  const applyAll = (key, value) => {
    const differs = students.filter((s) => {
      const cur = levels[s.id]?.[key];
      return cur !== null && cur !== undefined && cur !== value;
    }).length;
    if (
      differs > 0 &&
      !window.confirm(`มี ${differs} คนที่ให้ระดับไว้แล้วและต่างจากระดับ ${value} ต้องการเปลี่ยนเป็นระดับ ${value} ให้ทั้งห้องหรือไม่?`)
    )
      return;
    setLevels((prev) => {
      const next = { ...prev };
      students.forEach((s) => {
        next[s.id] = { ...(next[s.id] || emptyLevels), [key]: value };
      });
      return next;
    });
    setDirty(new Set(students.map((s) => s.id)));
    setMsg("");
  };

  // เติมค่าแนะนำเฉพาะช่องที่ยังว่าง ไม่ทับระดับที่ครูให้ไว้แล้ว
  const fillSuggested = () => {
    const changed = new Set();
    const next = { ...levels };
    students.forEach((s) => {
      CONDUCT_TRAITS.forEach((t) => {
        const cur = next[s.id]?.[t.key];
        const sg = sugg[s.id]?.[t.key];
        if ((cur === null || cur === undefined) && sg) {
          const lv = levelFromPercent(sg.percent, t.max);
          if (lv !== null) {
            next[s.id] = { ...(next[s.id] || emptyLevels), [t.key]: lv };
            changed.add(s.id);
          }
        }
      });
    });
    if (changed.size === 0) {
      setMsg("ไม่มีช่องว่างที่มีค่าแนะนำให้เติม");
      return;
    }
    setLevels(next);
    setDirty((prev) => {
      const d = new Set(prev);
      changed.forEach((c) => d.add(c));
      return d;
    });
    setMsg(`เติมค่าแนะนำให้ ${changed.size} คน ตรวจสอบแล้วกด "บันทึก"`);
  };

  const save = async () => {
    setError("");
    setMsg("");
    const codes = [...dirty];
    if (codes.length === 0) return;
    setBusy(true);
    try {
      for (let i = 0; i < codes.length; i += 400) {
        const batch = writeBatch(db);
        codes.slice(i, i + 400).forEach((code) => {
          const lv = levels[code] || emptyLevels;
          const ref = doc(db, "classrooms", classroomId, "conduct", `${subjectId}_${code}`);
          const any = CONDUCT_TRAITS.some((t) => lv[t.key] !== null && lv[t.key] !== undefined);
          if (!any) {
            batch.delete(ref);
            return;
          }
          batch.set(ref, {
            subjectId,
            studentCode: code,
            discipline: lv.discipline ?? null,
            learning: lv.learning ?? null,
            dedication: lv.dedication ?? null,
            honesty: lv.honesty ?? null,
            total: conductTotal(lv),
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
      setDirty(new Set());
      setMsg(`บันทึกแล้ว ${codes.length} คน`);
    } catch (e) {
      console.error(e);
      setError("บันทึกไม่สำเร็จ (ตรวจ Firestore rules ของคอลเลกชัน conduct)");
    } finally {
      setBusy(false);
    }
  };

  const completeCount = students.filter((s) => conductTotal(levels[s.id]) !== null).length;
  const cell = { border: `1px solid ${theme.border}`, padding: 8, textAlign: "left", verticalAlign: "top" };

  return (
    <div>
      <Link to={`/teacher/classroom/${classroomId}/subject/${subjectId}`} style={{ color: theme.accent, fontSize: 14 }}>
        &larr; กลับไปหน้าวิชา
      </Link>
      <h2 style={{ margin: "12px 0 4px", fontSize: 20 }}>คะแนนจิตพิสัย วิชา {subject ? subject.name : "..."}</h2>
      <p style={{ margin: "0 0 4px", color: theme.muted, fontSize: 13 }}>
        คะแนนเต็ม {CONDUCT_TOTAL} (มีวินัย 3 + ใฝ่เรียนรู้ 3 + มุ่งมั่นในการทำงาน 2 + ซื่อสัตย์ 2) กรอกครบทั้ง 4 ข้อ {completeCount}/{students.length} คน
      </p>
      <p style={{ margin: "0 0 16px", color: theme.muted, fontSize: 13 }}>
        ปุ่มที่มีเส้นประคือค่าแนะนำจากข้อมูลในระบบ (เช็คคาบเรียนแล้ว {info.logTotal} คาบ · งานที่เลยกำหนด {dueList.length} ชิ้น)
        ครูเป็นผู้เลือกระดับเอง วางเมาส์บนปุ่มเพื่อดูช่วงร้อยละของระดับนั้น
      </p>

      {students.length === 0 ? (
        <p style={{ color: theme.muted }}>ห้องนี้ยังไม่มีนักเรียน</p>
      ) : (
        <>
          <div style={{ position: "sticky", top: 0, background: theme.bg, padding: "8px 0", zIndex: 1 }}>
            <button style={btnTeal} onClick={save} disabled={busy || dirty.size === 0}>
              {busy ? "กำลังบันทึก..." : `บันทึก${dirty.size ? ` (${dirty.size} คนที่แก้)` : ""}`}
            </button>
            <button style={{ ...btnSecondary, marginLeft: 8 }} onClick={fillSuggested} disabled={busy}>
              เติมค่าแนะนำให้ช่องที่ยังว่าง
            </button>
            {error && <span style={{ color: theme.danger, marginLeft: 12 }}>{error}</span>}
            {msg && <span style={{ color: theme.success, marginLeft: 12 }}>{msg}</span>}
          </div>

          <div style={{ ...cardStyle, overflowX: "auto", padding: 0, marginTop: 12 }}>
            <table style={{ borderCollapse: "collapse", width: "100%" }}>
              <thead>
                <tr style={{ background: "#F9FAFB" }}>
                  <th style={cell}>เลขที่</th>
                  <th style={cell}>ชื่อ-นามสกุล</th>
                  {CONDUCT_TRAITS.map((t) => (
                    <th key={t.key} style={cell}>
                      {t.name}
                      <div style={{ fontWeight: 400, fontSize: 12, color: theme.muted }}>เต็ม {t.max}</div>
                    </th>
                  ))}
                  <th style={cell}>รวม</th>
                </tr>
              </thead>
              <tbody>
                <tr style={{ background: "#EEF6F5" }}>
                  <td style={{ ...cell, fontWeight: 700 }} colSpan={2}>
                    ตั้งทั้งห้อง
                  </td>
                  {CONDUCT_TRAITS.map((t) => (
                    <td key={t.key} style={cell}>
                      <LevelButtons max={t.max} value={null} suggested={null} onPick={(l) => applyAll(t.key, l)} />
                    </td>
                  ))}
                  <td style={cell}></td>
                </tr>
                {students.map((s) => {
                  const lv = levels[s.id] || emptyLevels;
                  const total = conductTotal(lv);
                  const filled = CONDUCT_TRAITS.filter((t) => lv[t.key] !== null && lv[t.key] !== undefined).length;
                  return (
                    <tr key={s.id}>
                      <td style={cell}>{s.no}</td>
                      <td style={cell}>{nameOf(s)}</td>
                      {CONDUCT_TRAITS.map((t) => {
                        const sg = sugg[s.id]?.[t.key];
                        const sgLevel = sg ? levelFromPercent(sg.percent, t.max) : null;
                        return (
                          <td key={t.key} style={cell}>
                            <LevelButtons
                              max={t.max}
                              value={lv[t.key]}
                              suggested={sgLevel}
                              onPick={(l) => toggleLevel(s.id, t.key, l)}
                            />
                            {sg ? (
                              <div style={{ fontSize: 11, color: theme.muted, marginTop: 4 }}>
                                {sg.text} → แนะนำ {sgLevel}
                              </div>
                            ) : (
                              t.key !== "honesty" && (
                                <div style={{ fontSize: 11, color: theme.muted, marginTop: 4 }}>ไม่มีข้อมูลแนะนำ</div>
                              )
                            )}
                          </td>
                        );
                      })}
                      <td style={{ ...cell, fontWeight: 700, whiteSpace: "nowrap" }}>
                        {total !== null ? (
                          `${total} / ${CONDUCT_TOTAL}`
                        ) : filled > 0 ? (
                          <span style={{ color: theme.danger, fontWeight: 400, fontSize: 13 }}>ยังไม่ครบ</span>
                        ) : (
                          "-"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <details style={{ ...cardStyle, marginTop: 16, fontSize: 13 }}>
            <summary style={{ cursor: "pointer", fontWeight: 700 }}>ดูคำอธิบายแต่ละระดับ</summary>
            <div style={{ marginTop: 10, display: "grid", gap: 12 }}>
              {CONDUCT_TRAITS.map((t) => (
                <div key={t.key}>
                  <div style={{ fontWeight: 700 }}>
                    {t.name} (เต็ม {t.max})
                  </div>
                  {Array.from({ length: t.max + 1 }, (_, i) => t.max - i).map((l) => (
                    <div key={l}>
                      <b>
                        {l} ({bandText(t.max, l)}):
                      </b>{" "}
                      {t.levels[l]}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </details>

          <details style={{ ...cardStyle, marginTop: 12, fontSize: 13 }}>
            <summary style={{ cursor: "pointer", fontWeight: 700 }}>ค่าแนะนำคำนวณอย่างไร</summary>
            <ul style={{ margin: "8px 0 0", paddingLeft: 20, display: "grid", gap: 4 }}>
              <li>ใฝ่เรียนรู้: เปอร์เซ็นต์การเข้าเรียน (ไม่นับวันลา สูตรเดียวกับหน้าสรุปการเข้าเรียน)</li>
              <li>มีวินัย: สัดส่วนที่ไม่สายจากคาบที่มาเรียน ครอบคลุมเฉพาะการมาสาย ไม่รวมการปฏิบัติตามกฎระเบียบอื่น ๆ</li>
              <li>มุ่งมั่นในการทำงาน: สัดส่วนงานที่ส่งแล้วหรือมีคะแนนแล้ว จากงานที่เลยกำหนดส่ง (ไม่นับข้อสอบ)</li>
              <li>ซื่อสัตย์: ไม่มีข้อมูลในระบบ ครูให้ระดับเอง</li>
              <li>เปรียบเทียบกับร้อยละที่ยังไม่ปัด และใช้เป็นตัวช่วยเท่านั้น ไม่ได้เลือกให้โดยอัตโนมัติ</li>
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
