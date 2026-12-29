// เรียงงาน: งานที่จัดลำดับเองแล้ว (มี order) มาก่อน
// งานที่ยังไม่มี order (เช่น งานที่เพิ่มใหม่) ต่อท้าย โดยเรียงตามวันกำหนดส่ง
export function sortAssignments(list) {
  const rank = (a) => (typeof a.order === "number" ? a.order : Number.MAX_SAFE_INTEGER);
  return [...list].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      String(a.dueDate || "").localeCompare(String(b.dueDate || "")) ||
      String(a.title || "").localeCompare(String(b.title || ""), "th", { numeric: true })
  );
}
