import { Link } from "react-router-dom";
import { theme } from "./theme";

// แถบหัวหน้าเว็บที่ใช้ร่วมกันทุกหน้าฝั่งครู
export default function PageHeader({ back, backLabel, eyebrow, title, subtitle }) {
  return (
    <>
      {back && (
        <Link to={back} style={{ color: theme.accent, fontSize: 14, textDecoration: "none" }}>
          &larr; {backLabel}
        </Link>
      )}
      <div style={{ background: theme.primary, color: "#fff", borderRadius: 16, padding: "20px 22px", margin: "12px 0" }}>
        {eyebrow && <div style={{ fontSize: 13, opacity: 0.8 }}>{eyebrow}</div>}
        <h2 style={{ margin: "2px 0", fontSize: 24 }}>{title}</h2>
        {subtitle && <div style={{ fontSize: 13, opacity: 0.85, marginTop: 6 }}>{subtitle}</div>}
      </div>
    </>
  );
}
