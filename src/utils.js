// แปลงข้อความที่วางมา (คัดลอกจาก Excel หรือ CSV) เป็นรายชื่อนักเรียน
// ลำดับคอลัมน์: เลขที่, รหัสประจำตัว, คำนำหน้า, ชื่อ, นามสกุล
export function parseStudentRows(text) {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const rows = [];
  const errors = [];
  const seen = new Set();

  lines.forEach((line, i) => {
    const sep = line.includes("\t") ? "\t" : ",";
    const cols = line.split(sep).map((c) => c.trim());

    // ข้ามแถวหัวตาราง (ถ้าคอลัมน์แรกไม่ใช่ตัวเลข)
    if (i === 0 && isNaN(Number(cols[0]))) return;

    const [no, studentCode, prefix, firstName, lastName] = cols;

    if (!studentCode || !firstName) {
      errors.push(`บรรทัดที่ ${i + 1}: ข้อมูลไม่ครบ (ต้องมีรหัสประจำตัวและชื่อ)`);
      return;
    }
    if (studentCode.includes("/")) {
      errors.push(`บรรทัดที่ ${i + 1}: รหัสประจำตัวห้ามมีเครื่องหมาย /`);
      return;
    }
    if (seen.has(studentCode)) {
      errors.push(`บรรทัดที่ ${i + 1}: รหัส ${studentCode} ซ้ำกับบรรทัดก่อนหน้า`);
      return;
    }
    seen.add(studentCode);

    rows.push({
      no: Number(no) || 0,
      studentCode,
      prefix: prefix || "",
      firstName,
      lastName: lastName || "",
    });
  });

  return { rows, errors };
}


// ปัดเป็นจำนวนเต็มหรือ .5 แบบใกล้ที่สุด (x.25 -> x.5, x.75 -> x+1)
// คืน null ถ้าค่าว่างหรือไม่ใช่ตัวเลข
export function roundHalf(value) {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  if (isNaN(n)) return null;
  return Math.round(n * 2 + 1e-9) / 2;
}

// ปัดแล้วจำกัดไม่ให้เกินคะแนนเต็ม
export function roundScore(value, max) {
  const r = roundHalf(value);
  if (r === null) return null;
  return Math.min(Math.max(r, 0), max ?? r);
}

// แสดงผลเป็นทศนิยม 1 ตำแหน่งเสมอ เช่น 9.0  6.5  0.5
export function formatScore(value) {
  const r = roundHalf(value);
  return r === null ? "-" : r.toFixed(1);
}

export const RETAKE_PASS = 0.7;
export function finalScore(score, retake, max) {
  if (score === null || score === undefined || score === "") return null;
  const s = Number(score), m = Number(max);
  const passed = retake !== null && retake !== undefined && retake !== "" && Number(retake) >= m * RETAKE_PASS - 1e-9;
  return s < m / 2 && passed ? m / 2 : s;
}