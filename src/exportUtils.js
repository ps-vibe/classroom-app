import { roundHalf, finalScore } from "./utils";
import * as XLSX from "xlsx";
import { combine, isPart, isFinal } from "./midtermUtils";

function downloadSheet(rows, sheetName, fileName, scoreFormat = false) {
  const ws = XLSX.utils.json_to_sheet(rows);
  if (scoreFormat) {
    Object.keys(ws).forEach((addr) => {
      if (addr[0] === "!") return;
      const pos = XLSX.utils.decode_cell(addr);
      if (ws[addr].t === "n" && pos.r > 0 && pos.c >= 3) ws[addr].z = "0.0";
    });
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, fileName);
}

// ส่งออกคะแนนทุกใบงานของวิชา 1 วิชา เป็นตารางเดียว (แถว = นักเรียน, คอลัมน์ = ใบงาน)
export function exportSubjectScores(subjectName, students, assignments, scoreByKey, midKey) {
  const rows = students.map((s) => {
    const row = {
      เลขที่: s.no,
      รหัสประจำตัว: s.studentCode || s.id,
      "ชื่อ-นามสกุล": `${s.prefix}${s.firstName} ${s.lastName}`,
    };
    assignments.forEach((a) => {
      const key = `${a.id}_${s.id}`;
      const sc = scoreByKey[key];
      row[`${a.title} (เต็ม ${a.maxScore})`] = roundHalf(finalScore(sc?.score, isPart(a) ? null : sc?.retakeScore, a.maxScore)) ?? "";
    });
    const mt = combine(assignments, (id) => scoreByKey[`${id}_${s.id}`]);
    if (mt) {
      const net = finalScore(mt.total, scoreByKey[`${midKey}_${s.id}`]?.retakeScore, mt.max);
      row[`รวมกลางภาคสุทธิ (เต็ม ${mt.max})`] = roundHalf(net) ?? "";
    }
    const finals = assignments.filter(isFinal);
    if (finals.length) {
      const values = finals.map((a) => scoreByKey[`${a.id}_${s.id}`]?.score);
      const done = values.every((v) => v !== null && v !== undefined && v !== "");
      const full = finals.reduce((sum, a) => sum + (Number(a.maxScore) || 0), 0);
      row[`รวมปลายภาค (เต็ม ${full})`] = done ? roundHalf(values.reduce((sum, v) => sum + Number(v), 0)) : "";
    }
    return row;
  });
  downloadSheet(rows, subjectName.slice(0, 31), `คะแนน_${subjectName}.xlsx`, true);
}

// ส่งออกสรุปการเข้าเรียนของวิชา 1 วิชา
export function exportAttendanceSummary(subjectName, rows, totalSessions) {
  const data = rows.map((r) => ({
    เลขที่: r.no,
    "ชื่อ-นามสกุล": `${r.prefix}${r.firstName} ${r.lastName}`,
    สาย: r.late,
    ลา: r.leave,
    ขาด: r.absent,
    "มาเรียน/ทั้งหมด": `${r.present}/${totalSessions}`,
    เปอร์เซ็นต์: r.percent,
  }));
  downloadSheet(data, "สรุปการเข้าเรียน", `การเข้าเรียน_${subjectName}.xlsx`);
}