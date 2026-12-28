import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase";
import { theme, cardStyle, btnPrimary, btnSecondary, btnDanger, inputStyle } from "../theme";

const round2 = (n) => Math.round(n * 100) / 100;
const isHalf = (x) => Number.isFinite(x) && Math.abs(x * 2 - Math.round(x * 2)) < 1e-9;

const nextWid = (list) => {
  const nums = list.map((t) => Number(String(t.id).replace(/\D/g, "")) || 0);
  return "w" + (Math.max(0, ...nums) + 1);
};

export default function ExamItems() {
  const { classroomId, subjectId, assignmentId } = useParams();
  const [assignment, setAssignment] = useState(null);
  const [items, setItems] = useState([]);
  const [weights, setWeights] = useState([]);
  const [objCount, setObjCount] = useState("");
  const [objEach, setObjEach] = useState("1");
  const [subjCount, setSubjCount] = useState("");
  const [subjEach, setSubjEach] = useState("2");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const base = ["classrooms", classroomId, "subjects", subjectId, "assignments", assignmentId];
  const assignmentRef = doc(db, ...base);
  const configRef = doc(db, ...base, "itemAnalysis", "config");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [aSnap, cSnap] = await Promise.all([getDoc(assignmentRef), getDoc(configRef)]);
        if (cancelled) return;
        if (aSnap.exists()) setAssignment(aSnap.data());
        if (cSnap.exists()) {
          const cfg = cSnap.data();
          const raw = cfg.items || [];
          setItems(
            raw.map((it) => ({
              no: it.no,
              section: it.section === "subjective" ? "subjective" : "objective",
              maxScore: String(it.maxScore),
              topic: it.topic || "",
              bankId: it.bankId || "",
            }))
          );
          let tpl = cfg.subjTemplate || [];
          if (!tpl.some((t) => t.kind === "pct")) {
            const first = raw.find((it) => it.section === "subjective" && (it.parts || []).some((p) => p.kind === "pct"));
            if (first) tpl = first.parts;
          }
          setWeights(
            tpl
              .filter((t) => t.kind === "pct")
              .map((t) => ({ id: t.id, name: t.name, weight: String(t.weight) }))
          );
        }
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

  const wSum = round2(weights.reduce((s, w) => s + (Number(w.weight) || 0), 0));
  const ansShare = round2(100 - wSum);
  const tplProblem = (() => {
    const names = weights.map((w) => w.name.trim());
    if (names.some((n) => !n)) return "มีหัวข้อที่ยังไม่ได้ตั้งชื่อ";
    if (names.some((n) => /[()（）]/.test(n))) return "ชื่อหัวข้อห้ามมีวงเล็บ";
    if (new Set([...names, "คำตอบ"]).size !== names.length + 1) return 'ชื่อหัวข้อซ้ำกัน (หรือซ้ำกับ "คำตอบ")';
    if (weights.some((w) => !(Number(w.weight) > 0))) return "น้ำหนักทุกหัวข้อต้องมากกว่า 0";
    if (ansShare <= 0) return "น้ำหนักรวมต้องน้อยกว่า 100 (ส่วนที่เหลือเป็นของคำตอบ)";
    return "";
  })();

  const hasSubj = items.some((it) => it.section === "subjective");
  const itemMax = (it) => Number(it.maxScore) || 0;
  const objTotal = round2(items.filter((it) => it.section === "objective").reduce((s, it) => s + itemMax(it), 0));
  const subjTotal = round2(items.filter((it) => it.section === "subjective").reduce((s, it) => s + itemMax(it), 0));
  const total = round2(objTotal + subjTotal);
  const mismatch = !!assignment && items.length > 0 && total !== Number(assignment.maxScore);
  const topics = [...new Set(items.map((it) => it.topic.trim()).filter(Boolean))];

  const updateW = (i, patch) => setWeights((prev) => prev.map((w, k) => (k === i ? { ...w, ...patch } : w)));
  const addW = () => setWeights((prev) => [...prev, { id: nextWid(prev), name: "", weight: "10" }]);
  const removeW = (i) => setWeights((prev) => prev.filter((_, k) => k !== i));
  const exampleW = () => {
    if (weights.length > 0 && !window.confirm("ชุดตัวอย่างจะแทนที่หัวข้อที่ตั้งไว้ตอนนี้ ต้องการทำต่อหรือไม่?")) return;
    setWeights([
      { id: "w1", name: "วิธีคิด", weight: "50" },
      { id: "w2", name: "การคำนวณ", weight: "30" },
    ]);
  };

  const generate = () => {
    const no = Number(objCount) || 0;
    const ns = Number(subjCount) || 0;
    const each = Number(objEach);
    const se = Number(subjEach);
    if (!Number.isInteger(no) || !Number.isInteger(ns) || no < 0 || ns < 0 || no + ns < 1 || no + ns > 100) {
      setError("จำนวนข้อรวมต้องเป็นจำนวนเต็ม 1-100");
      return;
    }
    if (no > 0 && (!(each > 0) || !isHalf(each))) {
      setError("คะแนนต่อข้อของปรนัยต้องมากกว่า 0 และเป็นจำนวนเต็มหรือลงท้าย .5");
      return;
    }
    if (ns > 0 && (!(se > 0) || !isHalf(se))) {
      setError("คะแนนต่อข้ออัตนัยต้องมากกว่า 0 และเป็นจำนวนเต็มหรือลงท้าย .5 (ปรับรายข้อทีหลังได้)");
      return;
    }
    if (ns > 0 && tplProblem) {
      setError("ตั้งหัวข้อหลักเกณฑ์ของข้ออัตนัยให้ถูกต้องก่อน: " + tplProblem);
      return;
    }
    if (items.length > 0 && !window.confirm("สร้างใหม่จะแทนที่รายการข้อเดิมทั้งหมด ต้องการทำต่อหรือไม่?")) return;
    setError("");
    const out = [];
    for (let i = 1; i <= no; i++) out.push({ no: i, section: "objective", maxScore: String(each), topic: "", bankId: "" });
    for (let i = 1; i <= ns; i++) out.push({ no: no + i, section: "subjective", maxScore: String(se), topic: "", bankId: "" });
    setItems(out);
  };

  const update = (i, field, value) => setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, [field]: value } : it)));
  const addItem = (section) =>
    setItems((prev) => [
      ...prev,
      { no: prev.length + 1, section, maxScore: section === "objective" ? "1" : "2", topic: "", bankId: "" },
    ]);
  const removeItem = (i) =>
    setItems((prev) => prev.filter((_, idx) => idx !== i).map((it, idx) => ({ ...it, no: idx + 1 })));

  const save = async () => {
    setError("");
    setMsg("");
    if (items.length === 0) {
      setError("ยังไม่มีข้อสอบในโครงข้อ");
      return;
    }
    if (items.some((it) => !(Number(it.maxScore) > 0) || !isHalf(Number(it.maxScore)))) {
      setError("คะแนนเต็มของทุกข้อต้องมากกว่า 0 และเป็นจำนวนเต็มหรือลงท้าย .5");
      return;
    }
    if (hasSubj && tplProblem) {
      setError("หัวข้อหลักเกณฑ์ของข้ออัตนัย: " + tplProblem);
      return;
    }
    setSaving(true);
    try {
      const parts = [
        ...weights.map((w) => ({ id: w.id, name: w.name.trim(), weight: Number(w.weight), kind: "pct" })),
        { id: "ans", name: "คำตอบ", weight: ansShare, kind: "tf" },
      ];
      await setDoc(configRef, {
        items: items.map((it) => {
          const row = {
            no: it.no,
            maxScore: itemMax(it),
            topic: it.topic.trim(),
            bankId: it.bankId.trim(),
            section: it.section,
          };
          return it.section === "subjective" ? { ...row, parts } : row;
        }),
        subjTemplate: hasSubj ? parts : [],
        totalMax: total,
        objMax: objTotal,
        subjMax: subjTotal,
        updatedAt: serverTimestamp(),
      });
      setMsg("บันทึกโครงข้อเรียบร้อย");
    } catch {
      setError("บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  const cols = "44px 96px 84px minmax(160px, 1fr) 130px 64px";
  const scoringPath = `/teacher/classroom/${classroomId}/subject/${subjectId}/assignment/${assignmentId}/exam-scoring`;

  return (
    <div>
      <Link to={`/teacher/classroom/${classroomId}/subject/${subjectId}`} style={{ color: theme.accent, fontSize: 14 }}>
        &larr; กลับไปหน้าวิชา
      </Link>
      <h2 style={{ margin: "12px 0 4px", fontSize: 20 }}>
        โครงข้อสอบ{assignment ? `: ${assignment.title}` : ""}
      </h2>
      <p style={{ margin: "0 0 16px", color: theme.muted, fontSize: 13 }}>
        กำหนดว่าข้อไหนเป็นปรนัยหรืออัตนัย คะแนนเต็ม และเรื่อง/ตัวชี้วัดของแต่ละข้อ เพื่อใช้กรอกคะแนนและวิเคราะห์ผล
      </p>

      {loading && <p style={{ color: theme.muted }}>กำลังโหลด...</p>}

      <div style={{ ...cardStyle, marginBottom: 16 }}>
        <h3 style={{ marginTop: 0, fontSize: 15 }}>หัวข้อหลักเกณฑ์ของข้ออัตนัย (ใช้ร่วมกันทุกข้อ)</h3>
        <p style={{ margin: "0 0 10px", color: theme.muted, fontSize: 13 }}>
          ตั้งน้ำหนัก (%) เฉพาะหัวข้อที่ให้คะแนนบางส่วนได้ เช่น วิธีคิด การคำนวณ ส่วน "คำตอบ" ได้ส่วนที่เหลือจาก 100% และกรอกได้แค่ถูกหรือผิด
        </p>
        <div style={{ display: "grid", gap: 6, maxWidth: 520 }}>
          {weights.map((w, i) => (
            <div key={w.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                placeholder="ชื่อหัวข้อ เช่น วิธีคิด"
                value={w.name}
                onChange={(e) => updateW(i, { name: e.target.value })}
                style={{ ...inputStyle, flex: 1, minWidth: 140 }}
              />
              <input
                type="number"
                min="0"
                max="100"
                step="5"
                value={w.weight}
                onChange={(e) => updateW(i, { weight: e.target.value })}
                style={{ ...inputStyle, width: 80 }}
              />
              <span style={{ fontSize: 13, color: theme.muted }}>%</span>
              <button type="button" style={btnDanger} onClick={() => removeW(i)}>ลบ</button>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px 0", fontSize: 14 }}>
            <b style={{ flex: 1, minWidth: 140 }}>คำตอบ</b>
            <span style={{ width: 80, textAlign: "center", color: ansShare > 0 ? theme.text : theme.danger }}>{ansShare}</span>
            <span style={{ fontSize: 13, color: theme.muted }}>% (ส่วนที่เหลือ · ถูก/ผิด)</span>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10, alignItems: "center" }}>
          <button type="button" style={btnSecondary} onClick={addW}>+ เพิ่มหัวข้อ</button>
          <button type="button" style={btnSecondary} onClick={exampleW}>ใช้ชุดตัวอย่าง</button>
          {tplProblem && <span style={{ fontSize: 13, color: theme.danger }}>{tplProblem}</span>}
        </div>
        {hasSubj && (
          <p style={{ margin: "8px 0 0", fontSize: 12, color: "#B45309" }}>
            ถ้าเปลี่ยนหัวข้อหรือน้ำหนักหลังกรอกคะแนนแล้ว ให้เปิดหน้ากรอกคะแนนข้อสอบแล้วกด "คำนวณคะแนนรวมใหม่ทั้งหมด" และบันทึก ส่วนการเพิ่มหรือลบหัวข้อต้องกรอกคะแนนอัตนัยใหม่
          </p>
        )}
      </div>

      <div style={{ ...cardStyle, marginBottom: 16 }}>
        <h3 style={{ marginTop: 0, fontSize: 15 }}>สร้างโครงข้ออย่างเร็ว</h3>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 14 }}>
          <span>ปรนัย</span>
          <input type="number" min="0" max="100" placeholder="จำนวนข้อ" value={objCount} onChange={(e) => setObjCount(e.target.value)} style={{ ...inputStyle, width: 100 }} />
          <span>ข้อละ</span>
          <input type="number" min="0" step="0.5" value={objEach} onChange={(e) => setObjEach(e.target.value)} style={{ ...inputStyle, width: 80 }} />
          <span>คะแนน · อัตนัย</span>
          <input type="number" min="0" max="100" placeholder="จำนวนข้อ" value={subjCount} onChange={(e) => setSubjCount(e.target.value)} style={{ ...inputStyle, width: 100 }} />
          <span>ข้อ ข้อละ</span>
          <input type="number" min="0" step="0.5" value={subjEach} onChange={(e) => setSubjEach(e.target.value)} style={{ ...inputStyle, width: 80 }} />
          <span>คะแนน</span>
          <button type="button" style={btnSecondary} onClick={generate}>สร้างรายการข้อ</button>
        </div>
        <p style={{ margin: "8px 0 0", color: theme.muted, fontSize: 12 }}>
          ข้อปรนัยมาก่อน ตามด้วยข้ออัตนัย สร้างแล้วปรับคะแนนเต็มรายข้อ (ข้ออัตนัยเต็มไม่เท่ากันได้) เรื่อง/ตัวชี้วัด และเพิ่มลดข้อในตารางด้านล่างได้
        </p>
      </div>

      {items.length > 0 && (
        <div style={{ ...cardStyle, marginBottom: 16 }}>
          <div style={{ overflowX: "auto" }}>
            <div style={{ minWidth: 600 }}>
              <div style={{ display: "grid", gridTemplateColumns: cols, gap: 8, fontSize: 12, color: theme.muted, marginBottom: 6 }}>
                <div>ข้อ</div>
                <div>ประเภท</div>
                <div>คะแนนเต็ม</div>
                <div>เรื่อง/ตัวชี้วัด</div>
                <div>รหัสข้อในคลัง</div>
                <div></div>
              </div>
              {items.map((it, i) => (
                <div key={i} style={{ display: "grid", gridTemplateColumns: cols, gap: 8, marginBottom: 6, alignItems: "center" }}>
                  <div style={{ fontWeight: 700 }}>{it.no}</div>
                  <select value={it.section} onChange={(e) => update(i, "section", e.target.value)} style={inputStyle}>
                    <option value="objective">ปรนัย</option>
                    <option value="subjective">อัตนัย</option>
                  </select>
                  <input type="number" min="0" step="0.5" value={it.maxScore} onChange={(e) => update(i, "maxScore", e.target.value)} style={inputStyle} />
                  <input list="topic-list" placeholder="เช่น ลำดับเลขคณิต" value={it.topic} onChange={(e) => update(i, "topic", e.target.value)} style={inputStyle} />
                  <input placeholder="(ถ้ามี)" value={it.bankId} onChange={(e) => update(i, "bankId", e.target.value)} style={inputStyle} />
                  <button type="button" style={btnDanger} onClick={() => removeItem(i)}>ลบ</button>
                </div>
              ))}
              <datalist id="topic-list">
                {topics.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
          </div>
          <div style={{ marginTop: 10, fontSize: 14 }}>
            ปรนัย <b>{objTotal}</b> + อัตนัย <b>{subjTotal}</b> = รวม <b>{total}</b> คะแนน
            {assignment && <span style={{ color: theme.muted }}> (คะแนนเต็มของใบงาน {assignment.maxScore})</span>}
          </div>
          {mismatch && (
            <p style={{ color: theme.danger, fontSize: 13, margin: "6px 0 0" }}>
              คะแนนรวมรายข้อไม่เท่ากับคะแนนเต็มของใบงาน ตรวจสอบอีกครั้งก่อนบันทึก
            </p>
          )}
          <p style={{ margin: "8px 0 0", fontSize: 12, color: "#B45309" }}>
            ถ้าลบหรือสลับลำดับข้อหลังกรอกคะแนนไปแล้ว หมายเลขข้อจะเปลี่ยนและคะแนนที่บันทึกไว้จะไม่ตรงกับข้อ ควรแก้โครงก่อนกรอกคะแนน
          </p>
          <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" style={btnSecondary} onClick={() => addItem("objective")}>+ เพิ่มข้อปรนัย</button>
            <button type="button" style={btnSecondary} onClick={() => addItem("subjective")}>+ เพิ่มข้ออัตนัย</button>
            <button type="button" style={btnPrimary} onClick={save} disabled={saving}>
              {saving ? "กำลังบันทึก..." : "บันทึกโครงข้อ"}
            </button>
          </div>
        </div>
      )}

      {error && <p style={{ color: theme.danger }}>{error}</p>}
      {msg && <p style={{ color: theme.success }}>{msg}</p>}
      {items.length > 0 && (
        <Link to={scoringPath} style={{ ...btnSecondary, textDecoration: "none", display: "inline-block", marginTop: 8 }}>
          ไปกรอกคะแนนข้อสอบ (ปรนัย/อัตนัย)
        </Link>
      )}
    </div>
  );
}