import { useState } from "react";
import { Link } from "react-router-dom";
import { doc, writeBatch } from "firebase/firestore";
import { db } from "./firebase";
import { typeLabel } from "./constants";
import { isPart, isFinal } from "./midtermUtils";
import { theme, cardStyle, btnPrimary, btnSecondary } from "./theme";

const TERMS = {
  midterm: { name: "กลางภาค", field: "inMidterm", has: isPart, other: isFinal, target: 20 },
  final: { name: "ปลายภาค", field: "inFinal", has: isFinal, other: isPart },
};

export default function MidtermPanel({ assignments, colRef, retakeUrl, term = "midterm" }) {
  const T = TERMS[term];
  const [draft, setDraft] = useState(null); // null = ยังไม่ได้แก้
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saved = assignments.filter(T.has);
  const checked = (a) => a.type === term || (draft && a.id in draft ? draft[a.id] : !!a[T.field]);
  const total = assignments.filter(checked).reduce((s, a) => s + (Number(a.maxScore) || 0), 0);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const batch = writeBatch(db);
      assignments.filter((a) => a.id in draft).forEach((a) => batch.update(doc(colRef, a.id), { [T.field]: draft[a.id] }));
      await batch.commit();
      setDraft(null);
    } catch {
      setError("บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details style={{ ...cardStyle, marginBottom: 16 }}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>
        ชุดคะแนน{T.name}: รวม {total}{T.target ? ` / ${T.target} ${total === T.target ? "✓" : "⚠️"}` : ""}
      </summary>
      <p style={{ fontSize: 13, color: theme.muted }}>
        ติ๊กงานที่นับเป็นคะแนน{T.name} {T.target ? "ตัดสินสอบซ่อมจากผลรวม ถ้าแจกสอบซ่อมแล้วไม่ควรเปลี่ยนรายการ" : "ไม่มีสอบซ่อม"}
      </p>
      {assignments.map((a) => (
        <label key={a.id} style={{ display: "flex", gap: 8, padding: "5px 0", fontSize: 14 }}>
          <input type="checkbox" checked={checked(a)} disabled={a.type === term || (!checked(a) && T.other(a))}
            onChange={(e) => setDraft({ ...draft, [a.id]: e.target.checked })} />
          <span style={{ flex: 1 }}>{a.title} <span style={{ color: theme.muted }}>({typeLabel(a.type)})</span></span>
          <span>{a.maxScore}</span>
        </label>
      ))}
      {error && <p style={{ color: theme.danger }}>{error}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
        <button type="button" style={btnPrimary} onClick={save} disabled={!draft || busy}>{busy ? "กำลังบันทึก..." : "บันทึก"}</button>
        {retakeUrl && saved.length > 0 && !draft && <Link to={retakeUrl} style={{ ...btnSecondary, textDecoration: "none" }}>แจกสอบซ่อมกลางภาค</Link>}
      </div>
    </details>
  );
}
