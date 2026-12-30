import { theme, cardStyle, btnSecondary } from "../theme";

// ตารางกรอกปรนัย: ค่าที่เก็บยังเป็นคะแนนเหมือนเดิม (ถูก = คะแนนเต็มของข้อ, ผิด = 0, ว่าง = "")
export default function ObjectiveGrid({ students, items, getO, setO, nameOf }) {
  const cell = { border: `1px solid ${theme.border}`, padding: "4px 2px", textAlign: "center", fontSize: 13 };
  const small = { ...btnSecondary, padding: "4px 6px", fontSize: 12 };

  const stateOf = (v, max) => {
    if (v === "") return "blank";
    if (Number(v) === max) return "right";
    if (Number(v) === 0) return "wrong";
    return "other"; // คะแนนบางส่วนจากข้อมูลเดิมหรือ Excel
  };

  const focusCell = (r, c) => document.querySelector(`[data-obj="${r}-${c}"]`)?.focus();

  const next = (r, c) => (c + 1 < items.length ? focusCell(r, c + 1) : focusCell(r + 1, 0));

  // ใช้ e.code ด้วย เพื่อให้กด 1 / 0 ได้แม้แป้นพิมพ์เป็นภาษาไทย
  const onKey = (e, sid, it, r, c) => {
    const is = (n) => e.key === n || e.code === `Digit${n}` || e.code === `Numpad${n}`;
    const moves = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0], Enter: [1, 0] };
    if (is("1")) {
      setO(sid, it.no, String(it.maxScore));
      next(r, c);
    } else if (is("0")) {
      setO(sid, it.no, "0");
      next(r, c);
    } else if (e.key === "Backspace" || e.key === "Delete") {
      setO(sid, it.no, "");
    } else if (moves[e.key]) {
      focusCell(r + moves[e.key][0], c + moves[e.key][1]);
    } else {
      return;
    }
    e.preventDefault();
  };

  // กดซ้ำ: ว่าง -> ถูก -> ผิด -> ถูก
  const toggle = (sid, it) =>
    setO(sid, it.no, stateOf(getO(sid, it.no), it.maxScore) === "right" ? "0" : String(it.maxScore));

  const fillRow = (sid, right) =>
    items.forEach((it) => {
      if (getO(sid, it.no) === "") setO(sid, it.no, right ? String(it.maxScore) : "0");
    });

  const clearRow = (sid) =>
    items.forEach((it) => {
      if (getO(sid, it.no) !== "") setO(sid, it.no, "");
    });

  const look = {
    blank: { background: "#fff", color: theme.muted },
    right: { background: theme.teal, color: "#fff" },
    wrong: { background: theme.danger, color: "#fff" },
    other: { background: "#FEF3C7", color: "#92400E" },
  };

  return (
    <div style={{ marginTop: 12 }}>
      <p style={{ margin: "0 0 8px", fontSize: 13, color: theme.muted }}>
        กดช่องเพื่อสลับ ✓ / ✗ หรือกดแป้น 1 = ถูก, 0 = ผิด แล้วจะเลื่อนไปช่องถัดไปเอง (Backspace = ล้าง)
        ปุ่ม “ถูกที่เหลือ” และ “ผิดที่เหลือ” เติมเฉพาะช่องว่างของคนนั้น
      </p>
      <div style={{ ...cardStyle, overflowX: "auto", padding: 0 }}>
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr style={{ background: theme.headBg }}>
              <th style={cell}>เลขที่</th>
              <th style={{ ...cell, textAlign: "left" }}>ชื่อ-นามสกุล</th>
              <th style={cell}>ทั้งแถว</th>
              {items.map((it) => (
                <th key={it.no} style={cell}>
                  {it.no}
                  <div style={{ fontWeight: 400, fontSize: 11, color: theme.muted }}>({it.maxScore})</div>
                </th>
              ))}
              <th style={cell}>ถูก (ข้อ)</th>
              <th style={cell}>รวมปรนัย</th>
            </tr>
          </thead>
          <tbody>
            {students.map((s, r) => {
              const vals = items.map((it) => getO(s.id, it.no));
              const any = vals.some((v) => v !== "");
              const right = items.filter((it, i) => stateOf(vals[i], it.maxScore) === "right").length;
              const sum = Math.round(vals.reduce((t, v) => t + (Number(v) || 0), 0) * 100) / 100;
              return (
                <tr key={s.id}>
                  <td style={cell}>{s.no}</td>
                  <td style={{ ...cell, textAlign: "left", whiteSpace: "nowrap" }}>{nameOf(s)}</td>
                  <td style={{ ...cell, whiteSpace: "nowrap" }}>
                    <button type="button" style={small} onClick={() => fillRow(s.id, true)}>ถูกที่เหลือ</button>{" "}
                    <button type="button" style={small} onClick={() => fillRow(s.id, false)}>ผิดที่เหลือ</button>{" "}
                    <button type="button" style={small} onClick={() => clearRow(s.id)}>ล้าง</button>
                  </td>
                  {items.map((it, c) => {
                    const st = stateOf(vals[c], it.maxScore);
                    const text = { blank: "–", right: "✓", wrong: "✗", other: vals[c] }[st];
                    return (
                      <td key={it.no} style={cell}>
                        <button
                          type="button"
                          data-obj={`${r}-${c}`}
                          aria-label={`เลขที่ ${s.no} ข้อ ${it.no}: ${{ blank: "ว่าง", right: "ถูก", wrong: "ผิด", other: vals[c] }[st]}`}
                          onClick={() => toggle(s.id, it)}
                          onKeyDown={(e) => onKey(e, s.id, it, r, c)}
                          style={{
                            width: "100%",
                            minWidth: 28,
                            height: 34,
                            padding: 0,
                            border: `1px solid ${theme.border}`,
                            borderRadius: 8,
                            fontSize: 16,
                            fontWeight: 700,
                            cursor: "pointer",
                            ...look[st],
                          }}
                        >
                          {text}
                        </button>
                      </td>
                    );
                  })}
                  <td style={cell}>{any ? `${right}/${items.length}` : "-"}</td>
                  <td style={{ ...cell, fontWeight: 700 }}>{any ? sum : "-"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}