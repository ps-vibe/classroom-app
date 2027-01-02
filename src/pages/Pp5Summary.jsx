import { Fragment, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import * as XLSX from "xlsx";
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "../firebase";
import PageHeader from "../PageHeader";
import { typeLabel } from "../constants";
import { theme, cardStyle, btnSecondary, btnTeal } from "../theme";
import { fmtDate, fmtDateTime, todayLocal } from "../dateUtils";
import { roundHalf, formatScore, finalScore } from "../utils";
import { conductTotal } from "../conductUtils";
import { sortAssignments } from "../sortUtils";
import { combine, isPart, isFinal, midId } from "../midtermUtils";

// ---------- โครงสร้างช่องตาม ปพ.5 (รวม 100 คะแนน) ----------
const DOC_TOTAL = 20; // ช่องเอกสาร/ใบงานรวมกันในแต่ละส่วนเก็บคะแนน (ไม่รวมสอบย่อย)
const QUIZ_POINTS = 5; // ช่องสอบย่อย/quiz
const MAX_DOC_SLOTS = 6;
const DEFAULT_LAYOUT = [5, 5, 5, 5];
const PRESETS = [[5, 5, 5, 5], [10, 5, 5], [5, 10, 5], [5, 5, 10], [10, 10]];
const EXAM_SLOTS = [
  { suffix: "1", label: "ปรนัย", points: 10 },
  { suffix: "2", label: "อัตนัย", points: 10 },
];
const SECTIONS = [
  { key: "before", title: "คะแนนเก็บก่อนกลางภาค", short: "ก่อนกลางภาค", collect: true },
  { key: "mid", title: "สอบกลางภาค", short: "สอบกลางภาค", collect: false },
  { key: "after", title: "คะแนนเก็บหลังกลางภาค", short: "หลังกลางภาค", collect: true },
  { key: "final", title: "สอบปลายภาค", short: "สอบปลายภาค", collect: false },
];
const SECTION_BY_KEY = Object.fromEntries(SECTIONS.map((s) => [s.key, s]));

const sumOf = (arr) => arr.reduce((s, x) => s + x, 0);

// แปลงข้อความ เช่น "10,5,5" เป็นรูปแบบช่อง พร้อมตรวจว่ารวมได้ 20
function parseLayout(text) {
  const parts = String(text || "").split(/[\s,+\-/]+/).filter(Boolean);
  if (parts.length === 0) return { error: "ใส่คะแนนของแต่ละช่อง คั่นด้วยจุลภาค เช่น 10,5,5" };
  if (parts.length > MAX_DOC_SLOTS) return { error: `มีได้ไม่เกิน ${MAX_DOC_SLOTS} ช่อง` };
  const nums = parts.map(Number);
  if (nums.some((n) => isNaN(n) || !(n > 0) || Math.round(n * 2) / 2 !== n)) {
    return { error: "คะแนนแต่ละช่องต้องมากกว่า 0 และเป็นจำนวนเต็มหรือลงท้ายด้วย .5" };
  }
  const total = sumOf(nums);
  if (Math.abs(total - DOC_TOTAL) > 1e-9) return { error: `ตอนนี้รวมได้ ${total} ต้องรวมเป็น ${DOC_TOTAL}` };
  return { layout: nums };
}

function buildSlots(layouts) {
  const slots = [];
  const slotsOf = {};
  const totals = {};
  SECTIONS.forEach((sec) => {
    let list;
    if (sec.collect) {
      const lay = layouts[sec.key] || DEFAULT_LAYOUT;
      list = lay.map((p, i) => ({
        id: `${sec.key}-d${i + 1}`,
        section: sec.key,
        label: `เอกสาร/ใบงาน ${i + 1}`,
        points: p,
      }));
      list.push({ id: `${sec.key}-quiz`, section: sec.key, label: "สอบย่อย/quiz", points: QUIZ_POINTS });
    } else {
      list = EXAM_SLOTS.map((d) => ({
        id: `${sec.key}-${d.suffix}`,
        section: sec.key,
        label: d.label,
        points: d.points,
      }));
    }
    slotsOf[sec.key] = list;
    slots.push(...list);
    totals[sec.key] = sumOf(list.map((s) => s.points));
  });
  const byId = Object.fromEntries(slots.map((s) => [s.id, s]));
  return { slots, slotsOf, totals, byId };
}

export default function Pp5Summary() {
  const { classroomId, subjectId } = useParams();
  const [subject, setSubject] = useState(null);
  const [students, setStudents] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [scores, setScores] = useState({});
  const [conduct, setConduct] = useState({});
  const [overrides, setOverrides] = useState({});
  const [layouts, setLayouts] = useState({ before: DEFAULT_LAYOUT, after: DEFAULT_LAYOUT });
  const [layoutText, setLayoutText] = useState({ before: DEFAULT_LAYOUT.join(","), after: DEFAULT_LAYOUT.join(",") });
  const [countMissing, setCountMissing] = useState(true);
  const [cfgDirty, setCfgDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [loadWarn, setLoadWarn] = useState("");
  const [published, setPublished] = useState({});
  const [pubMsg, setPubMsg] = useState("");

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

        // คะแนนซ่อมกลางภาครวมไม่มี subjectId จึงอ่านแยก
        const midSnap = await getDocs(query(col("scores"), where("assignmentId", "==", midId(subjectId))));
        midSnap.docs.forEach((d) => {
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
        let pub = {};
        const lay = { before: DEFAULT_LAYOUT, after: DEFAULT_LAYOUT };
        try {
          const cfgSnap = await getDoc(doc(db, "classrooms", classroomId, "pp5", subjectId));
          if (cfgSnap.exists()) {
            const c = cfgSnap.data();
            ov = c.map || {};
            cm = c.countMissing !== false;
            pub = c.published || {};
            ["before", "after"].forEach((k) => {
              const arr = c.layouts?.[k];
              if (Array.isArray(arr)) {
                const p = parseLayout(arr.join(","));
                if (p.layout) lay[k] = p.layout;
              }
            });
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
        setPublished(pub);
        setLayouts(lay);
        setLayoutText({ before: lay.before.join(","), after: lay.after.join(",") });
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

  const { slots: SLOTS, slotsOf: SLOTS_OF, totals: SECTION_TOTAL, byId: SLOT_BY_ID } = buildSlots(layouts);
  const slotName = (id) => {
    const sl = SLOT_BY_ID[id];
    return sl ? `${SECTION_BY_KEY[sl.section].short} · ${sl.label}` : "";
  };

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
      else if (isPart(a)) eff[a.id] = "mid-2";
      else if (a.type === "final") eff[a.id] = "final-1";
      else if (isFinal(a)) eff[a.id] = "final-2";
      else if (a.type === "quiz") eff[a.id] = `${sec}-quiz`;
      else if (a.type === "project") eff[a.id] = null;
      else pool[sec].push(a);
    });
    ["before", "after"].forEach((sec) => {
      const n = layouts[sec].length;
      pool[sec].forEach((a, i, arr) => {
        eff[a.id] = `${sec}-d${Math.floor((i * n) / arr.length) + 1}`;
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

  // รวมกลางภาคต่ำกว่าครึ่งแต่ซ่อมผ่าน: ทุกงานในชุดคิดเป็นครึ่งของคะแนนเต็ม รวมจึงได้ครึ่งพอดี
  const raised = (code) => {
    const mt = combine(assignments, (id) => scores[`${id}_${code}`]);
    if (!mt || mt.total === null || mt.total >= mt.max / 2) return false;
    const retake = scores[`${midId(subjectId)}_${code}`]?.retakeScore;
    return finalScore(mt.total, retake, mt.max) === mt.max / 2;
  };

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
        const net = isPart(a)
          ? (raised(code) ? m / 2 : sc.score)
          : finalScore(sc.score, sc.retakeScore, m);
        earned += Number(net) || 0;
        max += m;
      } else if (countMissing && a.dueDate && a.dueDate < today) {
        max += m;
      }
    });
    if (max <= 0) return null;
    return Math.min(roundHalf((earned / max) * slot.points), slot.points);
  };

  const calc = students.map((st) => {
    const slotVals = {};
    SLOTS.forEach((sl) => {
      slotVals[sl.id] = slotScore(sl, st.id);
    });
    const secTotals = {};
    const secComplete = {};
    SECTIONS.forEach((sec) => {
      const vals = SLOTS_OF[sec.key].map((sl) => slotVals[sl.id]);
      const present = vals.filter((v) => v !== null);
      secTotals[sec.key] = present.length > 0 ? sumOf(present) : null;
      secComplete[sec.key] = present.length === vals.length;
    });
    const cd = conduct[st.id] ?? null;
    const parts = SECTIONS.map((sec) => secTotals[sec.key]).filter((v) => v !== null);
    const hasAny = parts.length > 0 || cd !== null;
    const total = hasAny ? sumOf(parts) + (cd ?? 0) : null;
    const complete = SECTIONS.every((sec) => secComplete[sec.key]) && cd !== null;
    return { st, slotVals, secTotals, cd, total, complete };
  });

  // ---------- คำเตือน ----------
  const unassigned = sorted.filter((a) => eff[a.id] === null);
  const staleOverrides = sorted.filter((a) => {
    const o = overrides[a.id];
    return o && o !== "none" && !SLOT_BY_ID[o];
  });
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
  const showWarn =
    !midterm || unassigned.length > 0 || staleOverrides.length > 0 || emptySlots.length > 0 || missingPairs > 0 || conductMissing > 0;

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

  const changeLayoutText = (secKey, text) => {
    setLayoutText((prev) => ({ ...prev, [secKey]: text }));
    const p = parseLayout(text);
    if (p.layout) {
      setLayouts((prev) => ({ ...prev, [secKey]: p.layout }));
      setCfgDirty(true);
      setMsg("");
    }
  };

  const saveConfig = async () => {
    setError("");
    setMsg("");
    // รูปแบบที่พิมพ์ค้างไว้แต่ยังไม่ถูกต้อง จะไม่ถูกบันทึก
    const badText = ["before", "after"].filter((k) => parseLayout(layoutText[k]).error);
    if (badText.length > 0) {
      setError("รูปแบบช่องเอกสาร/ใบงานยังไม่ถูกต้อง แก้ให้รวมเป็น 20 ก่อนบันทึก");
      return;
    }
    // ล้างค่าที่เลือกช่องซึ่งถูกยุบไปแล้ว
    const cleaned = {};
    Object.entries(overrides).forEach(([id, v]) => {
      if (v === "none" || SLOT_BY_ID[v]) cleaned[id] = v;
    });
    setBusy(true);
    try {
      await setDoc(doc(db, "classrooms", classroomId, "pp5", subjectId), {
        subjectId,
        map: cleaned,
        countMissing,
        layouts: { before: layouts.before, after: layouts.after },
        updatedAt: serverTimestamp(),
      }, { merge: true });
      setOverrides(cleaned);
      setCfgDirty(false);
      setMsg("บันทึกการจัดช่องแล้ว");
    } catch (e) {
      console.error(e);
      setError("บันทึกไม่สำเร็จ (ตรวจ Firestore rules ของคอลเลกชัน pp5)");
    } finally {
      setBusy(false);
    }
  };

  // ---------- เผยแพร่ให้นักเรียนดู ----------
  const PUB_ITEMS = [
    ...SECTIONS.map((sec) => ({ key: sec.key, title: sec.title })),
    { key: "conduct", title: "คะแนนจิตพิสัย" },
  ];

  const snapshotOf = (key, c) => {
    if (key === "conduct") return { slots: [], total: c.cd ?? null, max: 10, complete: c.cd !== null && c.cd !== undefined };
    const slotsOut = SLOTS_OF[key].map((sl) => ({
      label: sl.label,
      points: sl.points,
      score: c.slotVals[sl.id] ?? null,
    }));
    return {
      slots: slotsOut,
      total: c.secTotals[key] ?? null,
      max: SECTION_TOTAL[key],
      complete: slotsOut.every((x) => x.score !== null),
    };
  };

  const writeToStudents = async (build) => {
    for (let i = 0; i < calc.length; i += 400) {
      const batch = writeBatch(db);
      calc.slice(i, i + 400).forEach((c) => {
        batch.set(doc(db, "classrooms", classroomId, "pp5Published", `${subjectId}_${c.st.id}`), build(c), { merge: true });
      });
      await batch.commit();
    }
  };

  const publishSection = async (key, title) => {
    setError("");
    setPubMsg("");
    if (cfgDirty) {
      setError('มีการแก้ไขที่ยังไม่ได้บันทึก กด "บันทึกการจัดช่อง" ก่อนเผยแพร่');
      return;
    }
    if (calc.length === 0) return;
    const incomplete = calc.filter((c) => !snapshotOf(key, c).complete).length;
    const text =
      `เผยแพร่ "${title}" ให้นักเรียน ${calc.length} คนดูใช่หรือไม่?` +
      (incomplete > 0 ? `\n\nมี ${incomplete} คนที่ช่องยังไม่ครบ นักเรียนจะเห็นเป็น "-" ในช่องนั้น` : "") +
      `\n\nนักเรียนเห็นเฉพาะคะแนนของตัวเอง ถ้าคะแนนเปลี่ยนภายหลังต้องกดเผยแพร่ใหม่`;
    if (!window.confirm(text)) return;
    setBusy(true);
    try {
      const at = new Date().toISOString();
      await writeToStudents((c) => ({
        subjectId,
        studentCode: c.st.id,
        sections: { [key]: { ...snapshotOf(key, c), at } },
        updatedAt: serverTimestamp(),
      }));
      await setDoc(doc(db, "classrooms", classroomId, "pp5", subjectId), { subjectId, published: { [key]: { at } } }, { merge: true });
      setPublished((prev) => ({ ...prev, [key]: { at } }));
      setPubMsg(`เผยแพร่ "${title}" แล้ว`);
    } catch (e) {
      console.error(e);
      setError("เผยแพร่ไม่สำเร็จ (ตรวจ Firestore rules ของคอลเลกชัน pp5Published)");
    } finally {
      setBusy(false);
    }
  };

  const unpublishSection = async (key, title) => {
    setError("");
    setPubMsg("");
    if (!window.confirm(`ยกเลิกการเผยแพร่ "${title}" นักเรียนจะไม่เห็นส่วนนี้อีก ใช่หรือไม่?`)) return;
    setBusy(true);
    try {
      await writeToStudents((c) => ({
        subjectId,
        studentCode: c.st.id,
        sections: { [key]: deleteField() },
        updatedAt: serverTimestamp(),
      }));
      await setDoc(doc(db, "classrooms", classroomId, "pp5", subjectId), { subjectId, published: { [key]: deleteField() } }, { merge: true });
      setPublished((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setPubMsg(`ยกเลิกการเผยแพร่ "${title}" แล้ว`);
    } catch (e) {
      console.error(e);
      setError("ยกเลิกการเผยแพร่ไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  // ---------- ส่งออก Excel ----------
  const exportXlsx = () => {
    const rows = calc.map(({ st, slotVals, secTotals, cd, total, complete }) => {
      const row = { เลขที่: st.no, "ชื่อ-นามสกุล": nameOf(st) };
      SECTIONS.forEach((sec) => {
        SLOTS_OF[sec.key].forEach((sl) => {
          row[`${sec.short}: ${sl.label} (${sl.points})`] = slotVals[sl.id] ?? "";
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
  const headCell = { ...cell, background: theme.headBg, fontWeight: 600 };
  const stickyNo = { position: "sticky", left: 0, zIndex: 2, minWidth: 48, width: 48 };
  const stickyName = { position: "sticky", left: 48, zIndex: 2, minWidth: 170, textAlign: "left" };
  const val = (v) => (v === null || v === undefined ? "-" : formatScore(v));
  const sameLayout = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  return (
    <div>
      <PageHeader
        back={`/teacher/classroom/${classroomId}/subject/${subjectId}`}
        backLabel="กลับไปหน้าวิชา"
        title={<>สรุปคะแนนตามช่อง ปพ.5 วิชา {subject ? subject.name : "..."}</>}
      />
      <p style={{ margin: "0 0 12px", color: theme.muted, fontSize: 13 }}>
        ครบทุกช่อง {completeCount}/{students.length} คน ·{" "}
        {midterm ? `ตัดก่อน/หลังกลางภาคที่วันที่ ${fmtDate(cutoff)}` : "ยังไม่พบใบงานสอบกลางภาค"}
      </p>
      {error && <p style={{ color: theme.danger }}>{error}</p>}
      {loadWarn && <p style={{ color: "#B45309", fontSize: 13 }}>{loadWarn}</p>}

      {/* คำเตือน */}
      {showWarn && (
        <div style={{ ...cardStyle, marginBottom: 16, background: "#FFFBEB", borderColor: "#FDE68A", fontSize: 13 }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>สิ่งที่ควรตรวจก่อนนำไปกรอก ปพ.5</div>
          <ul style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 3 }}>
            {!midterm && (
              <li>ไม่พบใบงานประเภท "สอบกลางภาค" ที่มีวันกำหนดส่ง จึงนับงานเก็บคะแนนทุกชิ้นเป็นก่อนกลางภาค (ปรับเป็นรายใบงานได้ด้านล่าง)</li>
            )}
            {unassigned.length > 0 && (
              <li>ยังไม่ได้จัดเข้าช่อง {unassigned.length} ใบงาน (ไม่ถูกนับ): {unassigned.map((a) => a.title).join(", ")}</li>
            )}
            {staleOverrides.length > 0 && (
              <li>
                {staleOverrides.length} ใบงานเคยเลือกช่องที่ถูกยุบไปแล้ว จึงกลับเป็นจัดอัตโนมัติ (กดบันทึกการจัดช่องเพื่อล้างค่าเก่า):{" "}
                {staleOverrides.map((a) => a.title).join(", ")}
              </li>
            )}
            {emptySlots.length > 0 && <li>ช่องที่ยังไม่มีงาน: {emptySlots.map((s) => slotName(s.id)).join(", ")}</li>}
            {missingPairs > 0 && (
              <li>
                มี {missingPairs} รายการ (นักเรียน × ใบงาน) ที่เลยกำหนดส่งแต่ยังไม่มีคะแนน{" "}
                {countMissing ? "ตอนนี้นับเป็น 0" : "ตอนนี้ไม่นำมาคิด"}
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
                        <th
                          key={sl.id}
                          style={{ ...headCell, minWidth: 74 }}
                          title={list.map((a) => a.title).join("\n") || "ยังไม่มีงานในช่องนี้"}
                        >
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
              {calc.map(({ st, slotVals, secTotals, cd, total, complete }) => (
                <tr key={st.id}>
                  <td style={{ ...cell, ...stickyNo, background: "#fff" }}>{st.no}</td>
                  <td style={{ ...cell, ...stickyName, background: "#fff" }}>{nameOf(st)}</td>
                  {SECTIONS.map((sec) => (
                    <Fragment key={sec.key}>
                      {SLOTS_OF[sec.key].map((sl) => (
                        <td key={sl.id} style={cell}>{val(slotVals[sl.id])}</td>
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

      {/* เผยแพร่ให้นักเรียนดู */}
      <div style={{ ...cardStyle, marginTop: 20 }}>
        <h3 style={{ marginTop: 0, fontSize: 15 }}>เผยแพร่ให้นักเรียนดู</h3>
        <p style={{ margin: "0 0 12px", color: theme.muted, fontSize: 13 }}>
          เลือกเผยแพร่ทีละส่วน ระบบจะบันทึกคะแนนที่คำนวณไว้ ณ ตอนที่กด ส่วนที่ยังไม่เผยแพร่นักเรียนจะไม่เห็นเลย
          นักเรียนเห็นเฉพาะคะแนนของตัวเอง และเห็นคะแนนรวม 100 เมื่อเผยแพร่ครบทั้ง 5 ส่วน ถ้าคะแนนเปลี่ยนภายหลังให้กด "อัปเดตที่เผยแพร่"
        </p>
        <div style={{ display: "grid", gap: 8 }}>
          {PUB_ITEMS.map((it) => {
            const pub = published[it.key];
            return (
              <div
                key={it.key}
                style={{
                  display: "flex",
                  gap: 8,
                  flexWrap: "wrap",
                  alignItems: "center",
                  border: `1px solid ${theme.border}`,
                  borderRadius: 10,
                  padding: "8px 10px",
                }}
              >
                <div style={{ minWidth: 190, fontWeight: 700, fontSize: 14 }}>{it.title}</div>
                <div style={{ flex: 1, fontSize: 13, color: pub ? theme.success : theme.muted }}>
                  {pub ? `เผยแพร่แล้ว ${fmtDateTime(pub.at)}` : "ยังไม่เผยแพร่"}
                </div>
                <button
                  type="button"
                  style={btnSecondary}
                  onClick={() => publishSection(it.key, it.title)}
                  disabled={busy || students.length === 0}
                >
                  {pub ? "อัปเดตที่เผยแพร่" : "เผยแพร่"}
                </button>
                {pub && (
                  <button type="button" style={btnSecondary} onClick={() => unpublishSection(it.key, it.title)} disabled={busy}>
                    ยกเลิกเผยแพร่
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {pubMsg && <p style={{ color: theme.success, margin: "10px 0 0", fontSize: 14 }}>{pubMsg}</p>}
      </div>

      {/* รูปแบบช่องเอกสาร/ใบงาน */}
      <div style={{ ...cardStyle, marginTop: 20 }}>
        <h3 style={{ marginTop: 0, fontSize: 15 }}>รูปแบบช่องเอกสาร/ใบงาน</h3>
        <p style={{ margin: "0 0 12px", color: theme.muted, fontSize: 13 }}>
          แบ่งคะแนนเก็บ {DOC_TOTAL} คะแนนของแต่ละส่วนเป็นช่องตามที่ ปพ.5 ของวิชานี้ใช้ ช่องละกี่คะแนนก็ได้ ขอแค่รวมกันได้ {DOC_TOTAL}
          (ช่องสอบย่อย/quiz เต็ม {QUIZ_POINTS} แยกต่างหาก) งานชิ้นเดียวจะเก็บเต็ม 10 ก็ให้จัดไว้ในช่องที่เต็ม 10
          หรือจะรวมสองงานเข้าช่องเดียวกันก็ได้
        </p>
        {["before", "after"].map((k) => {
          const p = parseLayout(layoutText[k]);
          return (
            <div key={k} style={{ marginBottom: 14 }}>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>{SECTION_BY_KEY[k].title}</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
                {PRESETS.map((pr) => {
                  const active = sameLayout(layouts[k], pr);
                  return (
                    <button
                      key={pr.join("-")}
                      type="button"
                      onClick={() => changeLayoutText(k, pr.join(","))}
                      style={{
                        padding: "4px 10px",
                        borderRadius: 999,
                        fontSize: 13,
                        cursor: "pointer",
                        border: `1px solid ${active ? theme.teal : theme.border}`,
                        background: active ? theme.teal : "#fff",
                        color: active ? "#fff" : theme.text,
                      }}
                    >
                      {pr.join("-")}
                    </button>
                  );
                })}
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <input
                  value={layoutText[k]}
                  onChange={(e) => changeLayoutText(k, e.target.value)}
                  placeholder="เช่น 10,5,5"
                  style={{
                    padding: 8,
                    borderRadius: 8,
                    width: 180,
                    border: `1px solid ${p.error ? theme.danger : theme.border}`,
                  }}
                />
                {p.error ? (
                  <span style={{ color: theme.danger, fontSize: 13 }}>{p.error}</span>
                ) : (
                  <span style={{ color: theme.success, fontSize: 13 }}>
                    {p.layout.length} ช่อง รวม {DOC_TOTAL} คะแนน
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* จัดงานเข้าช่อง */}
      <div style={{ ...cardStyle, marginTop: 16 }}>
        <h3 style={{ marginTop: 0, fontSize: 15 }}>จัดงานเข้าช่อง ปพ.5</h3>
        <p style={{ margin: "0 0 12px", color: theme.muted, fontSize: 13 }}>
          ระบบจัดให้อัตโนมัติ: งานเก็บคะแนนที่กำหนดส่งก่อนวันสอบกลางภาคนับเป็นก่อนกลางภาค ที่เหลือเป็นหลังกลางภาค
          กระจายเข้าช่องเอกสาร/ใบงานตามลำดับวันส่ง ควิซเข้าช่องสอบย่อย สอบกลางภาค/ปลายภาคเข้าช่องปรนัย
          งานอื่นที่ติ๊กนับเป็นกลางภาค/ปลายภาคเข้าช่องอัตนัย ส่วนโปรเจกต์นอกชุดไม่จัดให้เอง ต้องเลือกช่องเองด้านล่าง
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
                {sortAssignments(assignments).map((a) => {
                const ov = overrides[a.id];
                const ovValid = ov === "none" || (ov && SLOT_BY_ID[ov]);
                const isExamLike = isPart(a) || isFinal(a);
                return (
                  <tr key={a.id} style={eff[a.id] === null ? { background: "#FFFBEB" } : undefined}>
                    <td style={{ ...cell, textAlign: "left" }}>{a.title}</td>
                    <td style={cell}>{typeLabel(a.type)}</td>
                    <td style={cell}>{a.maxScore}</td>
                    <td style={cell}>{a.dueDate ? fmtDate(a.dueDate) : "-"}</td>
                    <td style={cell}>{isExamLike ? "-" : sectionOf(a) === "before" ? "ก่อนกลางภาค" : "หลังกลางภาค"}</td>
                    <td style={{ ...cell, textAlign: "left" }}>
                      <select
                        value={ovValid ? ov : "auto"}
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
          <li>เปลี่ยนรูปแบบช่องแล้ว งานที่เคยเลือกช่องที่ถูกยุบจะกลับเป็นจัดอัตโนมัติ ตรวจกล่องเตือนด้านบนอีกครั้ง</li>
          <li>ใบงานที่คะแนนเดิมต่ำกว่าครึ่ง และสอบซ่อมได้ตั้งแต่ 70% จะคิดเป็นครึ่งหนึ่งของคะแนนเต็ม</li>
          <li>ยังไม่รองรับวิชาที่ไม่มีโปรเจกต์และต้องแยกคะแนนสอบเป็นปรนัย/อัตนัยรายข้อ ช่องอัตนัยของวิชานั้นจะว่างอยู่</li>
        </ul>
      </details>
    </div>
  );
}
