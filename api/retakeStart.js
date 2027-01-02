import { accessToken, getDoc, updateDoc, verifyStudent } from "./_lib/fs.js";

const reply = (res, status, body) => res.status(status).json(body);
const NUM = /^-?\d+(\.\d{1,2})?$/;
const norm = (s) =>
  String(s ?? "")
    .replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50))
    .replace(/[−–]/g, "-")
    .replace(/[$\s]/g, "");

// ส่งเฉพาะโจทย์ ไม่ส่งเฉลยและไม่ส่ง isCorrect
const publicItem = (it) => ({
  no: it.no,
  type: it.type,
  stem: it.stem,
  images: it.images || [],
  score: it.score,
  choices: (it.choices || []).map((c) => ({ label: c.label, text: c.text, image: c.image || null })),
});

// ตรวจรายข้อแบบเดียวกับ retakeSubmit.js (ถ้าแก้วิธีตรวจ ต้องแก้ทั้งสองไฟล์)
function reviewItem(it, given, showKey) {
  let key = "";
  let ok = false;
  if (it.type === "mcq") {
    key = (it.choices || []).find((c) => c.isCorrect)?.label || "";
    ok = !!key && given === key;
  } else if (it.type === "fill") {
    key = norm(it.answer);
    const g = norm(given);
    ok = NUM.test(g) && NUM.test(key) && Math.round(Number(g) * 100) === Math.round(Number(key) * 100);
  }
  return { ...publicItem(it), given: given ?? "", ok, ...(showKey ? { key } : {}) };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return reply(res, 405, { message: "method not allowed" });
  const me = await verifyStudent(req);
  if (!me) return reply(res, 401, { message: "กรุณาเข้าสู่ระบบใหม่" });
  const examId = String(req.body?.examId ?? "");
  const review = req.body?.review === true;
  if (!/^[\w-]{3,60}$/.test(examId)) return reply(res, 400, { message: "ข้อมูลไม่ถูกต้อง" });

  try {
    const token = await accessToken();
    const base = `classrooms/${me.classroomId}`;
    const attemptPath = `${base}/retakeAttempts/${examId}_${me.studentCode}`;
    const att = await getDoc(token, attemptPath);
    if (!att || att.studentCode !== me.studentCode) {
      return reply(res, 403, { message: "คุณไม่มีสิทธิ์สอบรายการนี้" });
    }
    const now = Date.now();

    // ดูข้อที่ทำผิด: ต้องส่งแล้ว และหมดเวลาเปิดสอบของรอบนั้นแล้ว
    if (review) {
      const shown = att.status === "submitted"
        ? att
        : [...(att.history || [])].reverse().find((h) => h.status === "submitted");
      if (!shown) return reply(res, 403, { message: "ยังไม่ได้ส่งข้อสอบ" });
      const exam = await getDoc(token, `${base}/retakeExams/${examId}`);
      const closesAt = Date.parse(shown.closesAt);
      if (!(now > closesAt)) {
        const when = new Date(closesAt).toLocaleString("th-TH", {
          timeZone: "Asia/Bangkok",
          dateStyle: "medium",
          timeStyle: "short",
        });
        return reply(res, 403, { message: `ดูข้อที่ผิดได้หลังปิดสอบ (${when} น.)` });
      }
      const paper = await getDoc(token, `${base}/retakePapers/${examId}`);
      const set = paper?.sets?.[shown.setLabel];
      if (!set) return reply(res, 404, { message: "ไม่พบชุดข้อสอบนี้แล้ว" });
      const showKey = exam?.showKey === true;
      return reply(res, 200, {
        title: att.title,
        showKey,
        items: set.items.map((it) => reviewItem(it, shown.answers?.[String(it.no)], showKey)),
      });
    }

    if (att.status === "submitted") return reply(res, 409, { message: "ส่งข้อสอบไปแล้ว" });

    let deadlineAt = att.deadlineAt;
    if (att.status === "assigned") {
      if (now < Date.parse(att.opensAt)) return reply(res, 403, { message: "ยังไม่ถึงเวลาสอบ" });
      if (now > Date.parse(att.closesAt)) return reply(res, 403, { message: "หมดเวลาเปิดสอบแล้ว" });
      const dl = Math.min(now + Number(att.durationMin) * 60000, Date.parse(att.closesAt));
      deadlineAt = new Date(dl).toISOString();
      await updateDoc(token, attemptPath, {
        status: "started",
        startedAt: new Date(now).toISOString(),
        deadlineAt,
      });
    } else if (now > Date.parse(deadlineAt) + 60000) {
      return reply(res, 410, { message: "หมดเวลาทำข้อสอบแล้ว กรุณาแจ้งครู" });
    }

    const paper = await getDoc(token, `${base}/retakePapers/${examId}`);
    const set = paper?.sets?.[att.setLabel];
    if (!set) return reply(res, 500, { message: "ไม่พบชุดข้อสอบ กรุณาแจ้งครู" });

    return reply(res, 200, {
      title: att.title,
      setLabel: att.setLabel,
      round: (att.history || []).length + 1,
      deadlineAt,
      serverNow: new Date().toISOString(),
      items: set.items.map(publicItem),
    });
  } catch (err) {
    console.error("retakeStart error", err);
    return reply(res, 500, { message: "ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง" });
  }
}
