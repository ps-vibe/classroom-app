import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import * as XLSX from "xlsx";
import { collection, doc, getDoc, getDocs, writeBatch, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase";
import { theme, cardStyle, btnSecondary, btnTeal, inputStyle } from "../theme";

const round2 = (n) => Math.round(n * 100) / 100;
const roundHalf = (x) => Math.round(x * 2 + 1e-9) / 2;
const isHalf = (x) => Number.isFinite(x) && Math.abs(x * 2 - Math.round(x * 2)) < 1e-9;
const numOf = (s) => {
  if (s === "" || s === null || s === undefined) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const TF_WORDS = { ถูก: 1, ผิด: 0 };

// คะแนนข้ออัตนัย = คะแนนเต็ม × ผลรวม(น้ำหนักหัวข้อ × ส่วนที่ได้) ปัดเป็นจำนวนเต็มหรือ .5
function calcItem(it, vals) {
  const filled = it.parts.filter((p) => vals[p.id] !== null && vals[p.id] !== undefined);
  if (filled.length === 0) return { total: null, raw: null, partial: false };
  let frac = 0;
  it.parts.forEach((p) => {
    const v = vals[p.id];
    if (v === null || v === undefined) return;
    frac += (p.weight / 100) * (p.kind === "tf" ? (v === 1 ? 1 : 0) : v / 100);
  });
  const rawExact = it.maxScore * frac;
  return { total: roundHalf(rawExact), raw: round2(rawExact), partial: filled.length < it.parts.length };
}

export default function ExamScoring() {
  const { classroomId, subjectId, assignmentId } = useParams();
  const [assignment, setAssignment] = useState(null);
  const [items, setItems] = useState([]);
  const [students, setStudents] = useState([]);
  const [grid, setGrid] = useState({});
  const [dirty, setDirty] = useState(new Set());
  const [tab, setTab] = useState("obj");
  const [curNo, setCurNo] = useState(null);
  const [problems, setProblems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const base = ["classrooms", classroomId, "subjects", subjectId, "assignments", assignmentId];

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [aSnap, cSnap, stSnap, isSnap] = await Promise.all([
          getDoc(doc(db, ...base)),
          getDoc(doc(db, ...base, "itemAnalysis", "config")),
          getDocs(collection(db, "classrooms", classroomId, "students")),
          getDocs(collection(db, ...base, "itemScores")),
        ]);
        if (cancelled) return;
        if (aSnap.exists()) setAssignment(aSnap.data());
        const cfg = cSnap.exists() ? cSnap.data() : {};
        const its = (cfg.items || []).map((it) => {
          const sub = it.section === "subjective";
          const all = sub ? it.parts || cfg.subjTemplate || [] : [];
          const parts = all.filter((p) => p.kind === "pct" || p.kind === "tf");
          return {
            no: it.no,
            section: sub ? "subjective" : "objective",
            maxScore: Number(it.maxScore) || 0,
            parts,
            legacy: sub && parts.length === 0,
          };
        });
        const sts = stSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.no || 0) - (b.no || 0));
        const g = {};
        sts.forEach((s) => {
          g[s.id] = { o: {}, s: {} };
        });
        isSnap.docs.forEach((d) => {
          const v = d.data();
          if (!g[d.id]) return;
          its.forEach((it) => {
            if (it.section === "subjective") {
              if (it.parts.length === 0) return;
              const p = v.parts?.[it.no];
              if (p) {
                g[d.id].s[it.no] = {};
                it.parts.forEach((part) => {
                  const val = p[part.id];
                  g[d.id].s[it.no][part.id] = val === null || val === undefined ? "" : String(val);
                });
              }
            } else {
              const val = v.scores?.[it.no];
              if (val !== null && val !== undefined) g[d.id].o[it.no] = String(val);
            }
          });
        });
        setItems(its);
        setStudents(sts);
        setGrid(g);
        const firstSub = its.find((it) => it.section === "subjective");
        setCurNo(firstSub ? firstSub.no : null);
        setTab(its.some((it) => it.section === "objective") ? "obj" : firstSub ? "sub" : "sum");
      } catch {
        if (!cancelled) setError("โหลดข้อมูลไม่สำเร็จ");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classroomId, subjectId, assignmentId]);

  const nameOf = (s) => `${s.prefix || ""}${s.firstName || ""} ${s.lastName || ""}`.trim();
  const objItems = items.filter((it) => it.section === "objective");
  const subItems = items.filter((it) => it.section === "subjective");
  const curItem = subItems.find((it) => it.no === curNo) || subItems[0] || null;
  const objMax = round2(objItems.reduce((s, it) => s + it.maxScore, 0));
  const subMax = round2(subItems.reduce((s, it) => s + it.maxScore, 0));

  const getO = (sid, no) => grid[sid]?.o?.[no] ?? "";
  const getS = (sid, no, pid) => grid[sid]?.s?.[no]?.[pid] ?? "";
  const markDirty = (sid) => setDirty((prev) => new Set(prev).add(sid));

  const setO = (sid, no, v) => {
    setGrid((prev) => {
      const cur = prev[sid] || { o: {}, s: {} };
      return { ...prev, [sid]: { ...cur, o: { ...cur.o, [no]: v } } };
    });
    markDirty(sid);
    setMsg("");
  };
  const setS = (sid, no, pid, v) => {
    setGrid((prev) => {
      const cur = prev[sid] || { o: {}, s: {} };
      return { ...prev, [sid]: { ...cur, s: { ...cur.s, [no]: { ...(cur.s[no] || {}), [pid]: v } } } };
    });
    markDirty(sid);
    setMsg("");
  };

  const valsOf = (sid, it) => {
    const o = {};
    it.parts.forEach((p) => {
      o[p.id] = numOf(getS(sid, it.no, p.id));
    });
    return o;
  };
  const subRes = (sid, it) => calcItem(it, valsOf(sid, it));
  const itemTot = (sid, it) => (it.section === "subjective" ? subRes(sid, it).total : numOf(getO(sid, it.no)));
  const totals = (sid) => {
    let o = 0;
    let s = 0;
    let any = false;
    items.forEach((it) => {
      const t = itemTot(sid, it);
      if (t !== null) {
        any = true;
        if (it.section === "subjective") s += t;
        else o += t;
      }
    });
    return { o: round2(o), s: round2(s), all: round2(o + s), any };
  };

  const fillBlank = (no, pid, val) => {
    setGrid((prev) => {
      const next = { ...prev };
      students.forEach((st) => {
        const cur = next[st.id] || { o: {}, s: {} };
        const row = cur.s[no] || {};
        if (row[pid] === undefined || row[pid] === "") {
          next[st.id] = { ...cur, s: { ...cur.s, [no]: { ...row, [pid]: String(val) } } };
        }
      });
      return next;
    });
    setDirty((prev) => {
      const s = new Set(prev);
      students.forEach((st) => s.add(st.id));
      return s;
    });
    setMsg("");
  };

  const markAll = () => {
    setDirty(new Set(students.map((s) => s.id)));
    setMsg('ทำเครื่องหมายทุกคนแล้ว กด "บันทึกคะแนน" เพื่อคำนวณคะแนนรวมใหม่ตามหัวข้อและน้ำหนักปัจจุบัน');
  };

  const clearSubjective = () => {
    if (!window.confirm("ล้างคะแนนอัตนัยทั้งหมดของข้อสอบนี้ (ปรนัยไม่ถูกแตะ) แล้วต้องกด บันทึกคะแนน เพื่อยืนยัน ต้องการทำต่อหรือไม่?")) return;
    setGrid((prev) => {
      const next = {};
      Object.keys(prev).forEach((sid) => {
        next[sid] = { ...prev[sid], s: {} };
      });
      return next;
    });
    setDirty(new Set(students.map((s) => s.id)));
    setMsg('ล้างในตารางแล้ว กด "บันทึกคะแนน" เพื่อยืนยัน');
  };

  const onEnter = (e, colKey, idx) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const next = document.querySelector(`[data-cell="${colKey}|${idx + 1}"]`);
    if (next) next.focus();
  };

  const cellInput = (value, max, step, onChange, colKey, idx, listId) => (
    <input
      type="number"
      min="0"
      max={max}
      step={step}
      list={listId}
      value={value}
      data-cell={`${colKey}|${idx}`}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => onEnter(e, colKey, idx)}
      style={{ ...inputStyle, width: 70, padding: 6 }}
    />
  );

  const tfCell = (sid, no, pid) => {
    const v = getS(sid, no, pid);
    const btn = (val, label, onColor) => (
      <button
        type="button"
        onClick={() => setS(sid, no, pid, v === val ? "" : val)}
        style={{
          ...btnSecondary,
          padding: "4px 10px",
          fontSize: 13,
          background: v === val ? onColor : "#fff",
          color: v === val ? "#fff" : theme.text,
        }}
      >
        {label}
      </button>
    );
    return (
      <div style={{ display: "flex", gap: 4 }}>
        {btn("1", "ถูก", theme.teal)}
        {btn("0", "ผิด", theme.danger)}
      </div>
    );
  };

  // ---------- บันทึก ----------
  const save = async () => {
    setError("");
    setMsg("");
    const errs = [];
    [...dirty].forEach((sid) => {
      const st = students.find((s) => s.id === sid);
      if (!st) return;
      items.forEach((it) => {
        if (it.section === "subjective") {
          it.parts.forEach((p) => {
            const raw = getS(sid, it.no, p.id);
            if (raw === "") return;
            const v = Number(raw);
            const label = `เลขที่ ${st.no} ข้อ ${it.no} ${p.name}`;
            if (p.kind === "tf") {
              if (v !== 0 && v !== 1) errs.push(`${label}: ต้องเป็นถูกหรือผิด`);
            } else if (!Number.isFinite(v) || v < 0 || v > 100) {
              errs.push(`${label}: ต้องอยู่ระหว่าง 0-100 (%)`);
            }
          });
          if (subRes(sid, it).partial) {
            errs.push(`เลขที่ ${st.no} ข้อ ${it.no}: กรอกไม่ครบทุกหัวข้อ (ปล่อยว่างทั้งข้อได้ถ้าไม่ได้ตรวจ)`);
          }
        } else {
          const raw = getO(sid, it.no);
          if (raw === "") return;
          const v = Number(raw);
          const label = `เลขที่ ${st.no} ข้อ ${it.no}`;
          if (!Number.isFinite(v) || v < 0 || v > it.maxScore + 1e-9) errs.push(`${label}: ต้องอยู่ระหว่าง 0-${it.maxScore}`);
          else if (!isHalf(v)) errs.push(`${label}: ต้องเป็นจำนวนเต็มหรือลงท้าย .5`);
        }
      });
    });
    if (errs.length > 0) {
      setError(errs.slice(0, 4).join(" · ") + (errs.length > 4 ? ` และอีก ${errs.length - 4} จุด` : ""));
      return;
    }
    const ids = [...dirty].filter((sid) => students.some((s) => s.id === sid));
    if (ids.length === 0) {
      setMsg("ไม่มีรายการที่ต้องบันทึก");
      return;
    }
    setBusy(true);
    try {
      for (let i = 0; i < ids.length; i += 400) {
        const batch = writeBatch(db);
        ids.slice(i, i + 400).forEach((sid) => {
          const scores = {};
          const parts = {};
          let sum = 0;
          items.forEach((it) => {
            const t = itemTot(sid, it);
            scores[it.no] = t;
            if (t !== null) sum += t;
            if (it.section === "subjective") {
              const row = {};
              it.parts.forEach((p) => {
                row[p.id] = numOf(getS(sid, it.no, p.id));
              });
              parts[it.no] = row;
            }
          });
          batch.set(doc(db, ...base, "itemScores", sid), {
            studentId: sid,
            scores,
            parts,
            total: round2(sum),
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
      setDirty(new Set());
      setMsg(`บันทึกคะแนนแล้ว ${ids.length} คน`);
    } catch {
      setError("บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  // ---------- Excel ----------
  const colHeader = (it, p) => {
    if (!p) return `ข้อ ${it.no} (เต็ม ${it.maxScore})`;
    return p.kind === "tf" ? `ข้อ ${it.no} - ${p.name} (ถูก=1 ผิด=0)` : `ข้อ ${it.no} - ${p.name} (% ที่ได้)`;
  };

  const downloadTemplate = () => {
    const rows = students.map((s) => {
      const row = { เลขที่: s.no, รหัสประจำตัว: String(s.id), "ชื่อ-นามสกุล": nameOf(s) };
      items.forEach((it) => {
        if (it.section === "subjective") {
          it.parts.forEach((p) => {
            row[colHeader(it, p)] = getS(s.id, it.no, p.id);
          });
        } else {
          row[colHeader(it)] = getO(s.id, it.no);
        }
      });
      return row;
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "คะแนนข้อสอบ");
    XLSX.writeFile(wb, `คะแนนข้อสอบ_${assignment?.title || "ข้อสอบ"}.xlsx`);
  };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setMsg("");
    setProblems([]);
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "", raw: false });
      if (rows.length === 0) {
        setError("ไม่พบข้อมูลในไฟล์");
        return;
      }
      const cols = [];
      Object.keys(rows[0]).forEach((h) => {
        const m = String(h).match(/^ข้อ\s*(\d+)(?:\s*-\s*(.+?))?\s*\(/);
        if (!m) return;
        const it = items.find((x) => x.no === Number(m[1]));
        if (!it) return;
        if (m[2]) {
          if (it.section !== "subjective") return;
          const p = it.parts.find((x) => x.name === m[2].trim());
          if (p) cols.push({ h, it, p });
        } else if (it.section === "objective") {
          cols.push({ h, it, p: null });
        }
      });
      if (cols.length === 0) {
        setError("ไม่พบคอลัมน์คะแนนที่ตรงกับโครงข้อ (ใช้แม่แบบที่ดาวน์โหลดจากหน้านี้)");
        return;
      }
      const byCode = {};
      students.forEach((s) => {
        byCode[String(s.id).trim()] = s;
      });
      const probs = [];
      const updates = [];
      rows.forEach((r, idx) => {
        const code = String(r["รหัสประจำตัว"] ?? "").trim();
        if (!code) return;
        const st = byCode[code];
        if (!st) {
          probs.push(`แถว ${idx + 2}: ไม่พบรหัส ${code} ในห้องนี้`);
          return;
        }
        cols.forEach(({ h, it, p }) => {
          const raw = String(r[h] ?? "").trim();
          if (raw === "") return;
          const label = `แถว ${idx + 2} (${st.firstName}) ข้อ ${it.no}${p ? " " + p.name : ""}`;
          if (p && p.kind === "tf") {
            const v = raw in TF_WORDS ? TF_WORDS[raw] : Number(raw);
            if (v !== 0 && v !== 1) probs.push(`${label}: "${raw}" ต้องเป็น 1 (ถูก) หรือ 0 (ผิด)`);
            else updates.push({ sid: st.id, it, p, val: String(v) });
          } else if (p) {
            const v = Number(raw);
            if (!Number.isFinite(v) || v < 0 || v > 100) probs.push(`${label}: "${raw}" ต้องอยู่ระหว่าง 0-100 (%)`);
            else updates.push({ sid: st.id, it, p, val: String(v) });
          } else {
            const v = Number(raw);
            if (!Number.isFinite(v) || v < 0 || v > it.maxScore + 1e-9) probs.push(`${label}: "${raw}" ต้องอยู่ระหว่าง 0-${it.maxScore}`);
            else if (!isHalf(v)) probs.push(`${label}: "${raw}" ต้องเป็นจำนวนเต็มหรือลงท้าย .5`);
            else updates.push({ sid: st.id, it, p: null, val: String(v) });
          }
        });
      });
      if (probs.length > 0) {
        setProblems(probs);
        return;
      }
      setGrid((prev) => {
        const next = { ...prev };
        updates.forEach((u) => {
          const cur = next[u.sid] || { o: {}, s: {} };
          if (u.p) {
            next[u.sid] = { ...cur, s: { ...cur.s, [u.it.no]: { ...(cur.s[u.it.no] || {}), [u.p.id]: u.val } } };
          } else {
            next[u.sid] = { ...cur, o: { ...cur.o, [u.it.no]: u.val } };
          }
        });
        return next;
      });
      setDirty((prev) => {
        const s = new Set(prev);
        updates.forEach((u) => s.add(u.sid));
        return s;
      });
      setMsg(`นำเข้าข้อมูล ${updates.length} ช่องเข้าตารางแล้ว ตรวจสอบแล้วกด "บันทึกคะแนน"`);
    } catch {
      setError("อ่านไฟล์ไม่สำเร็จ ตรวจสอบว่าเป็นไฟล์ .xlsx");
    }
  };

  if (loading) return <p>กำลังโหลด...</p>;

  const cell = { border: `1px solid ${theme.border}`, padding: 8, textAlign: "left", verticalAlign: "middle" };
  const itemsPath = `/teacher/classroom/${classroomId}/subject/${subjectId}/assignment/${assignmentId}/items`;
  const maxAll = round2(objMax + subMax);
  const tabBtn = (key, label) => (
    <button
      type="button"
      onClick={() => setTab(key)}
      style={{
        ...btnSecondary,
        background: tab === key ? theme.teal : "#fff",
        color: tab === key ? "#fff" : theme.text,
        padding: "8px 16px",
      }}
    >
      {label}
    </button>
  );

  return (
    <div>
      <Link to={`/teacher/classroom/${classroomId}/subject/${subjectId}`} style={{ color: theme.accent, fontSize: 14 }}>
        &larr; กลับไปหน้าวิชา
      </Link>
      <h2 style={{ margin: "12px 0 4px", fontSize: 20 }}>กรอกคะแนนข้อสอบ{assignment ? `: ${assignment.title}` : ""}</h2>

      {items.length === 0 ? (
        <p style={{ color: theme.danger }}>
          ยังไม่มีโครงข้อ <Link to={itemsPath}>ไปสร้างโครงข้อก่อน</Link>
        </p>
      ) : (
        <>
          <p style={{ margin: "0 0 12px", color: theme.muted, fontSize: 13 }}>
            ปรนัยเต็ม {objMax} · อัตนัยเต็ม {subMax} · รวม {maxAll}
            {assignment && maxAll !== Number(assignment.maxScore) && (
              <span style={{ color: theme.danger }}> (คะแนนเต็มของใบงานคือ {assignment.maxScore} ตรวจที่หน้าโครงข้อ)</span>
            )}
            {" · "}คะแนนแต่ละข้อเป็นจำนวนเต็มหรือลงท้าย .5 ช่องว่างคือไม่ได้ตรวจหรือขาดสอบ
          </p>

          <div style={{ ...cardStyle, marginBottom: 12 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <button type="button" style={btnSecondary} onClick={downloadTemplate} disabled={students.length === 0}>
                ดาวน์โหลดแม่แบบ Excel
              </button>
              <input type="file" accept=".xlsx,.xls" onChange={onFile} />
            </div>
            <p style={{ margin: "6px 0 0", fontSize: 12, color: theme.muted }}>
              แม่แบบมีคะแนนที่กรอกไว้แล้วติดมาด้วย กรอกเพิ่มแล้วอัปโหลดกลับ ข้อมูลจะเข้าตารางให้ตรวจก่อน ยังไม่บันทึกจนกว่าจะกดบันทึก
            </p>
          </div>

          {problems.length > 0 && (
            <div style={{ ...cardStyle, marginBottom: 12, borderColor: "#FCA5A5", background: theme.dangerBg }}>
              <b style={{ color: theme.danger }}>พบข้อผิดพลาด {problems.length} จุด แก้ในไฟล์แล้วอัปโหลดใหม่ (ยังไม่มีข้อมูลเข้าตาราง)</b>
              <ul style={{ margin: "8px 0 0", paddingLeft: 20, fontSize: 13 }}>
                {problems.slice(0, 10).map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
              {problems.length > 10 && <p style={{ fontSize: 13 }}>...และอีก {problems.length - 10} จุด</p>}
            </div>
          )}

          <div style={{ position: "sticky", top: 0, background: theme.bg, padding: "8px 0", zIndex: 1 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
              {objItems.length > 0 && tabBtn("obj", "ปรนัย")}
              {subItems.length > 0 && tabBtn("sub", "อัตนัย")}
              {tabBtn("sum", "สรุป")}
            </div>
            <button style={btnTeal} onClick={save} disabled={busy || dirty.size === 0}>
              {busy ? "กำลังบันทึก..." : `บันทึกคะแนน${dirty.size ? ` (${dirty.size} คนที่แก้)` : ""}`}
            </button>
            <button style={{ ...btnSecondary, marginLeft: 8 }} onClick={markAll} disabled={busy}>
              คำนวณคะแนนรวมใหม่ทั้งหมด
            </button>
            {subItems.length > 0 && (
              <button style={{ ...btnSecondary, marginLeft: 8 }} onClick={clearSubjective} disabled={busy}>
                ล้างคะแนนอัตนัยทั้งหมด
              </button>
            )}
            {error && <span style={{ color: theme.danger, marginLeft: 12 }}>{error}</span>}
            {msg && <span style={{ color: theme.success, marginLeft: 12 }}>{msg}</span>}
          </div>

          {tab === "obj" && (
            <div style={{ ...cardStyle, overflowX: "auto", padding: 0, marginTop: 12 }}>
              <table style={{ borderCollapse: "collapse", width: "100%" }}>
                <thead>
                  <tr style={{ background: "#F9FAFB" }}>
                    <th style={cell}>เลขที่</th>
                    <th style={cell}>ชื่อ-นามสกุล</th>
                    {objItems.map((it) => (
                      <th key={it.no} style={cell}>
                        ข้อ {it.no}
                        <div style={{ fontWeight: 400, fontSize: 11, color: theme.muted }}>เต็ม {it.maxScore}</div>
                      </th>
                    ))}
                    <th style={cell}>รวมปรนัย</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s, idx) => (
                    <tr key={s.id}>
                      <td style={cell}>{s.no}</td>
                      <td style={cell}>{nameOf(s)}</td>
                      {objItems.map((it) => (
                        <td key={it.no} style={cell}>
                          {cellInput(getO(s.id, it.no), it.maxScore, "0.5", (v) => setO(s.id, it.no, v), `o${it.no}`, idx)}
                        </td>
                      ))}
                      <td style={{ ...cell, fontWeight: 700 }}>{totals(s.id).any ? totals(s.id).o : "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === "sub" && curItem && (
            <>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "12px 0" }}>
                {subItems.map((it) => (
                  <button
                    key={it.no}
                    type="button"
                    onClick={() => setCurNo(it.no)}
                    style={{
                      ...btnSecondary,
                      padding: "6px 14px",
                      background: curItem.no === it.no ? theme.primary : "#fff",
                      color: curItem.no === it.no ? "#fff" : theme.text,
                    }}
                  >
                    ข้อ {it.no} (เต็ม {it.maxScore})
                  </button>
                ))}
              </div>

              {curItem.legacy ? (
                <p style={{ color: theme.danger, fontSize: 14 }}>
                  ข้อนี้ยังเป็นโครงแบบเก่า (ไม่มีหัวข้อแบบเปอร์เซ็นต์) ให้ไปบันทึกโครงข้อใหม่ที่หน้า{" "}
                  <Link to={itemsPath}>โครงข้อ</Link> ก่อน
                </p>
              ) : (
                <>
                  <datalist id="pct-list">
                    {[0, 25, 50, 75, 100].map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                  <p style={{ margin: "0 0 8px", fontSize: 13, color: theme.muted }}>
                    ตรวจแล้ว {students.filter((s) => subRes(s.id, curItem).total !== null).length}/{students.length} คน · หัวข้อ % กรอกว่าได้กี่ % ของหัวข้อนั้น (พิมพ์ค่าอื่นนอกจากที่แนะนำได้) ส่วนคำตอบกดถูกหรือผิด
                  </p>
                  <div style={{ ...cardStyle, overflowX: "auto", padding: 0 }}>
                    <table style={{ borderCollapse: "collapse", width: "100%" }}>
                      <thead>
                        <tr style={{ background: "#F9FAFB" }}>
                          <th style={cell}>เลขที่</th>
                          <th style={cell}>ชื่อ-นามสกุล</th>
                          {curItem.parts.map((p) => (
                            <th key={p.id} style={cell}>
                              {p.name}
                              <div style={{ fontWeight: 400, fontSize: 11, color: theme.muted }}>
                                น้ำหนัก {p.weight}% · {p.kind === "tf" ? "ถูก/ผิด" : "% ที่ได้"}
                              </div>
                              <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
                                <button
                                  type="button"
                                  style={{ ...btnSecondary, padding: "2px 8px", fontSize: 11 }}
                                  onClick={() => fillBlank(curItem.no, p.id, p.kind === "tf" ? 1 : 100)}
                                >
                                  {p.kind === "tf" ? "ถูกทั้งหมด" : "เติม 100"}
                                </button>
                                <button
                                  type="button"
                                  style={{ ...btnSecondary, padding: "2px 8px", fontSize: 11 }}
                                  onClick={() => fillBlank(curItem.no, p.id, 0)}
                                >
                                  {p.kind === "tf" ? "ผิดทั้งหมด" : "เติม 0"}
                                </button>
                              </div>
                            </th>
                          ))}
                          <th style={cell}>คะแนนข้อ (เต็ม {curItem.maxScore})</th>
                        </tr>
                      </thead>
                      <tbody>
                        {students.map((s, idx) => {
                          const r = subRes(s.id, curItem);
                          return (
                            <tr key={s.id}>
                              <td style={cell}>{s.no}</td>
                              <td style={cell}>{nameOf(s)}</td>
                              {curItem.parts.map((p) => (
                                <td key={p.id} style={cell}>
                                  {p.kind === "tf"
                                    ? tfCell(s.id, curItem.no, p.id)
                                    : cellInput(getS(s.id, curItem.no, p.id), 100, "5", (v) => setS(s.id, curItem.no, p.id, v), `s${curItem.no}_${p.id}`, idx, "pct-list")}
                                </td>
                              ))}
                              <td style={{ ...cell, fontWeight: 700, whiteSpace: "nowrap" }}>
                                {r.total === null ? (
                                  "-"
                                ) : (
                                  <>
                                    {r.total}
                                    {r.raw !== r.total && (
                                      <span style={{ fontWeight: 400, fontSize: 11, color: theme.muted }}> ({r.raw})</span>
                                    )}
                                    {r.partial && <span style={{ fontWeight: 400, fontSize: 11, color: theme.danger }}> ไม่ครบ</span>}
                                  </>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}

          {tab === "sum" && (
            <div style={{ ...cardStyle, overflowX: "auto", padding: 0, marginTop: 12 }}>
              <table style={{ borderCollapse: "collapse", width: "100%" }}>
                <thead>
                  <tr style={{ background: "#F9FAFB" }}>
                    <th style={cell}>เลขที่</th>
                    <th style={cell}>ชื่อ-นามสกุล</th>
                    <th style={cell}>ปรนัย (เต็ม {objMax})</th>
                    <th style={cell}>อัตนัย (เต็ม {subMax})</th>
                    <th style={cell}>รวม (เต็ม {maxAll})</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => {
                    const t = totals(s.id);
                    return (
                      <tr key={s.id}>
                        <td style={cell}>{s.no}</td>
                        <td style={cell}>{nameOf(s)}</td>
                        <td style={cell}>{t.any ? t.o : "-"}</td>
                        <td style={cell}>{t.any ? t.s : "-"}</td>
                        <td style={{ ...cell, fontWeight: 700 }}>{t.any ? t.all : "-"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <p style={{ margin: "12px 0 0", fontSize: 13 }}>
            บันทึกแล้วส่งคะแนนรวมเข้าหน้าคะแนนได้ที่หน้า{" "}
            <Link to={`/teacher/classroom/${classroomId}/subject/${subjectId}/assignment/${assignmentId}/item-scores`}>คะแนนรายข้อ</Link> (การ์ดข้อ 4)
          </p>
        </>
      )}
    </div>
  );
}