import { Fragment, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import * as XLSX from "xlsx";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "firebase/firestore";
import { db } from "../firebase";
import { typeLabel } from "../constants";
import { theme, cardStyle, btnSecondary, btnTeal } from "../theme";
import { fmtDate, todayLocal } from "../dateUtils";
import { roundHalf, formatScore } from "../utils";
import { conductTotal } from "../conductUtils";

// ---------- โครงสร้างช่องตาม ปพ.5 (รวม 100 คะแนน) ----------
const COLLECT_SLOTS = [
  { suffix: "d1", label: "เอกสาร/ใบงาน 1", points: 5 },
  { suffix: "d2", label: "เอกสาร/ใบงาน 2", points: 5 },
  { suffix: "d3", label: "เอกสาร/ใบงาน 3", points: 5 },
  { suffix: "d4", label: "เอกสาร/ใบงาน 4", points: 5 },
  { suffix: "quiz", label: "สอบย่อย/quiz", points: 5 },
];
const EXAM_SLOTS = [
  { suffix: "1", label: "ปรนัย", points: 10 },
  { suffix: "2", label: "อัตนัย", points: 10 },
];
const SECTIONS = [
  { key: "before", title: "คะแนนเก็บก่อนกลางภาค", short: "ก่อนกลางภาค", defs: COLLECT_SLOTS },
  { key: "mid", title: "สอบกลางภาค", short: "สอบกลางภาค", defs: EXAM_SLOTS },
  { key: "after", title: "คะแนนเก็บหลังกลางภาค", short: "หลังกลางภาค", defs: COLLECT_SLOTS },
  { key: "final", title: "สอบปลายภาค", short: "สอบปลายภาค", defs: EXAM_SLOTS },
];
const SLOTS = [];
const SLOTS_OF = {};
const SECTION_TOTAL = {};
SECTIONS.forEach((sec) => {
  SLOTS_OF[sec.key] = sec.defs.map((d) => ({
    id: `${sec.key}-${d.suffix}`,
    section: sec.key,
    label: d.label,
    points: d.points,
  }));
  SLOTS.push(...SLOTS_OF[sec.key]);
  SECTION_TOTAL[sec.key] = sec.defs.reduce((s, d) => s + d.points, 0);
});
const SLOT_BY_ID = Object.fromEntries(SLOTS.map((s) => [s.id, s]));
const SECTION_BY_KEY = Object.fromEntries(SECTIONS.map((s) => [s.key, s]));
const slotName = (id) => {
  const sl = SLOT_BY_ID[id];
  return sl ? `${SECTION_BY_KEY[sl.section].short} · ${sl.label}` : "";
};

const sumOf = (arr) => arr.reduce((s, x) => s + x, 0);

export default function Pp5Summary() {
  const { classroomId, subjectId } = useParams();
  const [subject, setSubject] = useState(null);
  const [students, setStudents] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [scores, setScores] = useState({});
  const [conduct, setConduct] = useState({});
  const [overrides, setOverrides] = useState({});
  const [countMissing, setCountMissing] = useState(true);
  const [cfgDirty, setCfgDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [loadWarn, setLoadWarn] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const col = (...p) => collection(db, "classrooms", classroomId, ...p);
        const [subjSnap, stSnap, asSnap, scSnap] = await Promise.all([
          getDoc(doc(db, "classrooms", classroomId, "subjects", subjectId)),
          getDocs(query(col("students"), orderBy("no"))),
          getDocs(col("subjects", subjectId, "assignments")),
          getDocs(query(col("scores"), where("subjectId", "==", subjectId))),
        ]);
        if (cancelled) return;

        const sc = {};
        scSnap.docs.forEach((d) => {
          const v = d.data();
          sc[`${v.assignmentId}_${v.studentCode}`] = v;
        });

        const warns = [];
        const cd = {};
        try {
          const cdSnap = await getDocs(query(col("conduct"), where("subjectId", "==", subjectId)));
          cdSnap.docs.forEach((d) => {
            const v = d.data();
            cd[v.studentCode] = conductTotal(v);
          });
        } catch (e) {
          console.error(e);
          warns.push("อ่านคะแนนจิตพิสัยไม่ได้");
        }

        let ov = {};
        let cm = true;
        try {
          const cfgSnap = await getDoc(doc(db, "classrooms", classroomId, "pp5", subjectId));
          if (cfgSnap.exists()) {
            ov = cfgSnap.data().map || {};
            cm = cfgSnap.data().countMissing !== false;
          }
        } catch (e) {
          console.error(e);
          warns.push("อ่านการตั้งค่า ปพ.5 ไม่ได้ (ตรวจ Firestore rules ของคอลเลกชัน pp5) ใช้ค่าอัตโนมัติแทน");
        }

        if (cancelled) return;
        setSubject(subjSnap.exists() ? subjSnap.data() : null);
        setStudents(stSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setAssignments(asSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setScores(sc);
        setConduct(cd);
        setOverrides(ov);
        setCountMissing(cm);
        setLoadWarn(warns.join(" · "));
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

  const today = todayLocal();
  const nameOf = (s) => `${s.prefix || ""}${s.firstName || ""} ${s.lastName || ""}`.trim();
  const sorted = [...assignments].sort(
    (a, b) =>
      String(a.dueDate || "").localeCompare(String(b.dueDate || "")) ||
      String(a.title || "").localeCompare(String(b.title || ""))
  );

  // วันตัดก่อน/หลังกลางภาค = วันกำหนดส่งของใบงานสอบกลางภาคที่เร็วที่สุด
  const midterm = sorted.find((a) => a.type === "midterm" && a.dueDate);
  const cutoff = midterm ? midterm.dueDate : "";
  const sectionOf = (a) => (cutoff && a.dueDate && a.dueDate >= cutoff ? "after" : "before");

  // จัดงานเข้าช่อง: ค่าที่ครูเลือกเองมาก่อน ที่เหลือจัดอัตโนมัติ
  const buildEff = (ovr) => {
    const eff = {};
    const pool = { before: [], after: [] };
    sorted.forEach((a) => {
      const o = ovr[a.id];
      if (o === "none") {
        eff[a.id] = "none";
        return;
      }
      if (o && SLOT_BY_ID[o]) {
        eff[a.id] = o;
        return;
      }
      const sec = sectionOf(a);
      if (a.type === "midterm") eff[a.id] = "mid-1";
      else if (a.type === "final") eff[a.id] = "final-1";
      else if (a.type === "quiz") eff[a.id] = `${sec}-quiz`;
      else if (a.type === "project") eff[a.id] = null;
      else pool[sec].push(a);
    });
    ["before", "after"].forEach((sec) => {
      pool[sec].forEach((a, i, arr) => {
        eff[a.id] = `${sec}-d${Math.floor((i * 4) / arr.length) + 1}`;
      });
    });
    return eff;
  };
  const eff = buildEff(overrides);
  const autoEff = buildEff({});

  const bySlot = {};
  sorted.forEach((a) => {
    const id = eff[a.id];
    if (id && id !== "none") {
      if (!bySlot[id]) bySlot[id] = [];
      bySlot[id].push(a);
    }
  });

  // ย่อส่วนงานในช่องเป็นคะแนนของช่อง แล้วปัดเป็นจำนวนเต็มหรือ .5
  const slotScore = (slot, code) => {
    const list = bySlot[slot.id] || [];
    if (list.length === 0) return null;
    let earned = 0;
    let max = 0;
    list.forEach((a) => {
      const m = Number(a.maxScore) || 0;
      const sc = scores[`${a.id}_${code}`];
      const has = !!sc && sc.score !== null && sc.score !== undefined && sc.score !== "";
      if (has) {
        earned += Number(sc.score) || 0;
        max += m;
      } else if (countMissing && a.dueDate && a.dueDate < today) {
        max += m;
      }
    });
    if (max <= 0) return null;
    return Math.min(roundHalf((earned / max) * slot.points), slot.points);
  };

  const calc = students.map((st) => {
    const slots = {};
    SLOTS.forEach((sl) => {
      slots[sl.id] = slotScore(sl, st.id);
    });
    const secTotals = {};
    const secComplete = {};
    SECTIONS.forEach((sec) => {
      const vals = SLOTS_OF[sec.key].map((sl) => slots[sl.id]);
      const present = vals.filter((v) => v !== null);
      secTotals[sec.key] = present.length > 0 ? sumOf(present) : null;
      secComplete[sec.key] = present.length === vals.length;
    });
    const cd = conduct[st.id] ?? null;
    const parts = SECTIONS.map((sec) => secTotals[sec.key]).filter((v) => v !== null);
    const hasAny = parts.length > 0 || cd !== null;
    const total = hasAny ? sumOf(parts) + (cd ?? 0) : null;
    const complete = SECTIONS.every((sec) => secComplete[sec.key]) && cd !== null;
    return { st, slots, secTotals, cd, total, complete };
  });

  // ---------- คำเตือน ----------
  const unassigned = sorted.filter((a) => eff[a.id] === null);
  const emptySlots = SLOTS.filter((sl) => !(bySlot[sl.id] || []).length);
  let missingPairs = 0;
  students.forEach((st) => {
    sorted.forEach((a) => {
      const id = eff[a.id];
      if (!id || id === "none") return;
      if (!(a.dueDate && a.dueDate < today)) return;
      const sc = scores[`${a.id}_${st.id}`];
      const has = !!sc && sc.score !== null && sc.score !== undefined && sc.score !== "";
      if (!has) missingPairs += 1;
    });
  });
  const conductMissing = students.filter((s) => conduct[s.id] === undefined || conduct[s.id] === null).length;
  const completeCount = calc.filter((c) => c.complete).length;

  // ---------- การตั้งค่า ----------
  const setOverride = (assignmentId, value) => {
    setOverrides((prev) => {
      const next = { ...prev };
      if (value === "auto") delete next[assignmentId];
      else next[assignmentId] = value;
      return next;
    });
    setCfgDirty(true);
    setMsg("");
  };

  const saveConfig = async () => {
    setError("");
    setMsg("");
    setBusy(true);
    try {
      await setDoc(doc(db, "classrooms", classroomId, "pp5", subjectId), {
        subjectId,
        map: overrides,
        countMissing,
        updatedAt: serverTimestamp(),
      });
      setCfgDirty(false);
      setMsg("บันทึกการจัดช่องแล้ว");
    } catch (e) {
      console.error(e);
      setError("บันทึกไม่สำเร็จ (ตรวจ Firestore rules ของคอลเลกชัน pp5)");
    } finally {
      setBusy(false);
    }
  };

  // ---------- ส่งออก Excel ----------
  const exportXlsx = () => {
    const rows = calc.map(({ st, slots, secTotals, cd, total, complete }) => {
      const row = { เลขที่: st.no, "ชื่อ-นามสกุล": nameOf(st) };
      SECTIONS.forEach((sec) => {
        SLOTS_OF[sec.key].forEach((sl) => {
          row[`${sec.short}: ${sl.label} (${sl.points})`] = slots[sl.id] ?? "";
        });
        row[`${sec.short}: รวม (${SECTION_TOTAL[sec.key]})`] = secTotals[sec.key] ?? "";
      });
      row["จิตพิสัย (10)"] = cd ?? "";
      row["รวม (100)"] = total ?? "";
      row["หมายเหตุ"] = complete ? "" : "ยังไม่ครบทุกช่อง";
      return row;
    });
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ ข้อความ: "ไม่มีนักเรียน" }]);
    Object.keys(ws).forEach((addr) => {
      if (addr[0] === "!") return;
      const pos = XLSX.utils.decode_cell(addr);
      if (ws[addr].t === "n" && pos.r > 0 && pos.c >= 2) ws[addr].z = "0.0";
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "ปพ.5");
    XLSX.writeFile(wb, `ปพ5_${subject?.name || "วิชา"}.xlsx`);
  };

  // ---------- หน้าตา ----------
  const cell = { border: `1px solid ${theme.border}`, padding: 8, textAlign: "center", fontSize: 13 };
  const headCell = { ...cell, background: "#F9FAFB", fontWeight: 600 };
  const stickyNo = { position: "sticky", left: 0, zIndex: 2, minWidth: 48, width: 48 };
  const stickyName = { position: "sticky", left: 48, zIndex: 2, minWidth: 170, textAlign: "left" };
  const val = (v) => (v === null || v === undefined ? "-" : formatScore(v));

  return (
    <div>
      <Link to={`/teacher/classroom/${classroomId}/subject/${subjectId}`} style={{ color: theme.accent, fontSize: 14 }}>
        &larr; กลับไปหน้าวิชา
      </Link>
      <h2 style={{ margin: "12px 0 4px", fontSize: 20 }}>สรุปคะแนนตามช่อง ปพ.5 วิชา {subject ? subject.name : "..."}</h2>
      <p style={{ margin: "0 0 12px", color: theme.muted, fontSize: 13 }}>
        ครบทุกช่อง {completeCount}/{students.length} คน · {midterm ? `ตัดก่อน/หลังกลางภาคที่วันที่ ${fmtDate(cutoff)}` : "ยังไม่พบใบงานสอบกลางภาค"}
      </p>
      {error && <p style={{ color: theme.danger }}>{error}</p>}
      {loadWarn && <p style={{ color: "#B45309", fontSize: 13 }}>{loadWarn}</p>}

      {/* คำเตือน */}
      {(!midterm || unassigned.length > 0 || emptySlots.length > 0 || missingPairs > 0 || conductMissing > 0) && (
        <div style={{ ...cardStyle, marginBottom: 16, background: "#FFFBEB", borderColor: "#FDE68A", fontSize: 13 }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>สิ่งที่ควรตรวจก่อนนำไปกรอก ปพ.5</div>
          <ul style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 3 }}>
            {!midterm && (
              <li>ไม่พบใบงานประเภท "สอบกลางภาค" ที่มีวันกำหนดส่ง จึงนับงานเก็บคะแนนทุกชิ้นเป็นก่อนกลางภาค (ปรับเป็นรายใบงานได้ด้านล่าง)</li>
            )}
            {unassigned.length > 0 && (
              <li>
                ยังไม่ได้จัดเข้าช่อง {unassigned.length} ใบงาน (ไม่ถูกนับ): {unassigned.map((a) => a.title).join(", ")}
              </li>
            )}
            {emptySlots.length > 0 && <li>ช่องที่ยังไม่มีงาน: {emptySlots.map((s) => slotName(s.id)).join(", ")}</li>}
            {missingPairs > 0 && (
              <li>
                มี {missingPairs} รายการ (นักเรียน × ใบงาน) ที่เลยกำหนดส่งแต่ยังไม่มีคะแนน {countMissing ? "ตอนนี้นับเป็น 0" : "ตอนนี้ไม่นำมาคิด"}
              </li>
            )}
            {conductMissing > 0 && <li>คะแนนจิตพิสัยยังกรอกไม่ครบ 4 ข้อ {conductMissing} คน</li>}
          </ul>
        </div>
      )}

      {/* ตารางสรุป */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }}>
        <button style={btnSecondary} onClick={exportXlsx} disabled={students.length === 0}>
          ส่งออก Excel
        </button>
        <span style={{ fontSize: 12, color: theme.muted }}>* คือยังไม่ครบทุกช่อง</span>
      </div>

      {students.length === 0 ? (
        <p style={{ color: theme.muted }}>ห้องนี้ยังไม่มีนักเรียน</p>
      ) : (
        <div style={{ ...cardStyle, overflowX: "auto", padding: 0 }}>
          <table style={{ borderCollapse: "collapse", minWidth: 900 }}>
            <thead>
              <tr>
                <th style={{ ...headCell, ...stickyNo }} rowSpan={2}>เลขที่</th>
                <th style={{ ...headCell, ...stickyName }} rowSpan={2}>ชื่อ-นามสกุล</th>
                {SECTIONS.map((sec) => (
                  <th key={sec.key} style={headCell} colSpan={SLOTS_OF[sec.key].length + 1}>
                    {sec.title} ({SECTION_TOTAL[sec.key]})
                  </th>
                ))}
                <th style={headCell} rowSpan={2}>จิตพิสัย<div style={{ fontWeight: 400, fontSize: 11 }}>เต็ม 10</div></th>
                <th style={headCell} rowSpan={2}>รวม<div style={{ fontWeight: 400, fontSize: 11 }}>เต็ม 100</div></th>
              </tr>
              <tr>
                {SECTIONS.map((sec) => (
                  <Fragment key={sec.key}>
                    {SLOTS_OF[sec.key].map((sl) => {
                      const list = bySlot[sl.id] || [];
                      return (
                        <th key={sl.id} style={{ ...headCell, minWidth: 74 }} title={list.map((a) => a.title).join("\n") || "ยังไม่มีงานในช่องนี้"}>
                          {sl.label}
                          <div style={{ fontWeight: 400, fontSize: 11, color: theme.muted }}>
                            เต็ม {sl.points} · {list.length} งาน
                          </div>
                        </th>
                      );
                    })}
                    <th key={`${sec.key}-t`} style={{ ...headCell, background: "#EEF6F5" }}>รวม</th>
                  </Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              {calc.map(({ st, slots, secTotals, cd, total, complete }) => (
                <tr key={st.id}>
                  <td style={{ ...cell, ...stickyNo, background: "#fff" }}>{st.no}</td>
                  <td style={{ ...cell, ...stickyName, background: "#fff" }}>{nameOf(st)}</td>
                  {SECTIONS.map((sec) => (
                    <Fragment key={sec.key}>
                      {SLOTS_OF[sec.key].map((sl) => (
                        <td key={sl.id} style={cell}>{val(slots[sl.id])}</td>
                      ))}
                      <td key={`${sec.key}-t`} style={{ ...cell, background: "#EEF6F5", fontWeight: 700 }}>
                        {val(secTotals[sec.key])}
                      </td>
                    </Fragment>
                  ))}
                  <td style={cell}>{val(cd)}</td>
                  <td style={{ ...cell, fontWeight: 700, color: complete ? theme.text : theme.muted }}>
                    {total === null ? "-" : `${formatScore(total)}${complete ? "" : "*"}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* จัดงานเข้าช่อง */}
      <div style={{ ...cardStyle, marginTop: 20 }}>
        <h3 style={{ marginTop: 0, fontSize: 15 }}>จัดงานเข้าช่อง ปพ.5</h3>
        <p style={{ margin: "0 0 12px", color: theme.muted, fontSize: 13 }}>
          ระบบจัดให้อัตโนมัติ: งานเก็บคะแนนที่กำหนดส่งก่อนวันสอบกลางภาคนับเป็นก่อนกลางภาค ที่เหลือเป็นหลังกลางภาค
          กระจายเข้าช่องเอกสาร/ใบงาน 1-4 ตามลำดับวันส่ง ควิซเข้าช่องสอบย่อย สอบกลางภาค/ปลายภาคเข้าช่องปรนัย
          ส่วนโปรเจกต์ไม่จัดให้เอง ต้องเลือกช่องเองด้านล่าง
        </p>
        <label style={{ fontSize: 14, cursor: "pointer", display: "block", marginBottom: 12 }}>
          <input
            type="checkbox"
            checked={countMissing}
            onChange={(e) => {
              setCountMissing(e.target.checked);
              setCfgDirty(true);
              setMsg("");
            }}
          />{" "}
          งานที่เลยกำหนดส่งแต่ยังไม่มีคะแนน นับเป็น 0 (ถ้าไม่ติ๊ก จะไม่นำงานนั้นมาคิด)
        </label>

        <div style={{ overflowX: "auto" }}>
          <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 640 }}>
            <thead>
              <tr>
                <th style={{ ...headCell, textAlign: "left" }}>ใบงาน</th>
                <th style={headCell}>ประเภท</th>
                <th style={headCell}>เต็ม</th>
                <th style={headCell}>กำหนดส่ง</th>
                <th style={headCell}>ช่วง</th>
                <th style={{ ...headCell, textAlign: "left" }}>ช่องใน ปพ.5</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((a) => {
                const ov = overrides[a.id];
                const isExamLike = a.type === "midterm" || a.type === "final";
                return (
                  <tr key={a.id} style={eff[a.id] === null ? { background: "#FFFBEB" } : undefined}>
                    <td style={{ ...cell, textAlign: "left" }}>{a.title}</td>
                    <td style={cell}>{typeLabel(a.type)}</td>
                    <td style={cell}>{a.maxScore}</td>
                    <td style={cell}>{a.dueDate ? fmtDate(a.dueDate) : "-"}</td>
                    <td style={cell}>{isExamLike ? "-" : sectionOf(a) === "before" ? "ก่อนกลางภาค" : "หลังกลางภาค"}</td>
                    <td style={{ ...cell, textAlign: "left" }}>
                      <select
                        value={ov ?? "auto"}
                        onChange={(e) => setOverride(a.id, e.target.value)}
                        style={{ padding: 6, borderRadius: 8, border: `1px solid ${theme.border}`, maxWidth: 260 }}
                      >
                        <option value="auto">
                          อัตโนมัติ{autoEff[a.id] ? ` → ${slotName(autoEff[a.id])}` : " (ยังไม่ได้จัด)"}
                        </option>
                        {SECTIONS.map((sec) => (
                          <optgroup key={sec.key} label={sec.title}>
                            {SLOTS_OF[sec.key].map((sl) => (
                              <option key={sl.id} value={sl.id}>
                                {sl.label} (เต็ม {sl.points})
                              </option>
                            ))}
                          </optgroup>
                        ))}
                        <option value="none">ไม่นับใน ปพ.5</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div style={{ marginTop: 12 }}>
          <button style={btnTeal} onClick={saveConfig} disabled={busy || !cfgDirty}>
            {busy ? "กำลังบันทึก..." : "บันทึกการจัดช่อง"}
          </button>
          {msg && <span style={{ color: theme.success, marginLeft: 12 }}>{msg}</span>}
        </div>
      </div>

      <details style={{ ...cardStyle, marginTop: 16, fontSize: 13 }}>
        <summary style={{ cursor: "pointer", fontWeight: 700 }}>วิธีคำนวณและข้อควรระวัง</summary>
        <ul style={{ margin: "8px 0 0", paddingLeft: 20, display: "grid", gap: 4 }}>
          <li>คะแนนของแต่ละช่อง = (คะแนนที่ได้รวม ÷ คะแนนเต็มรวมของงานในช่อง) × คะแนนของช่อง แล้วปัดเป็นจำนวนเต็มหรือ .5 ถ้าคะแนนเต็มของงานตรงกับคะแนนของช่องพอดี ตัวเลขจะผ่านตรง ๆ</li>
          <li>ผลรวมแต่ละส่วนและคะแนนรวม 100 คือผลบวกของช่องที่ปัดแล้ว ตัวเลขที่ลงใน ปพ.5 จึงบวกกันได้พอดี</li>
          <li>ช่อง "ปรนัย" ของสอบกลางภาค/ปลายภาครับคะแนนสอบจริงทั้งชุด ส่วนช่อง "อัตนัย" รับโปรเจกต์ตามที่คุณกรอก ปพ.5 (เลือกช่องที่หน้านี้)</li>
          <li>ยังไม่รวมคะแนนสอบซ่อม ใช้เฉพาะคะแนนสอบครั้งแรก</li>
          <li>ยังไม่รองรับวิชาที่ไม่มีโปรเจกต์และต้องแยกคะแนนสอบเป็นปรนัย/อัตนัยรายข้อ ช่องอัตนัยของวิชานั้นจะว่างอยู่</li>
        </ul>
      </details>
    </div>
  );
}
