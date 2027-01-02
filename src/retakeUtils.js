import { formatScore, RETAKE_PASS } from "./utils";

export const passed = (a) =>
  a?.status === "submitted" && Number(a.retakeScore) >= a.maxScore * RETAKE_PASS - 1e-9;
export const failed = (a) => a?.status === "submitted" && !passed(a);
export const taking = (a) => a?.status === "started" && Date.now() <= Date.parse(a.deadlineAt) + 60000;
export const absent = (a) =>
  (a?.status === "assigned" && Date.now() > Date.parse(a.closesAt)) ||
  (a?.status === "started" && !taking(a));

const label = (a) =>
  a.status === "submitted" ? formatScore(a.retakeScore) + "/" + a.maxScore
  : absent(a) ? (a.status === "started" ? "ไม่ได้ส่ง" : "ขาดสอบ")
  : a.status === "started" ? "กำลังสอบ" : "รอสอบ";

export const roundsText = (a) =>
  a ? [...(a.history || []), a].map((r, i) => "รอบ " + (i + 1) + ": " + label(r)).join(", ") : "";
