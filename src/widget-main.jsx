import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AttendanceWidget from "./AttendanceWidget.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AttendanceWidget />
  </StrictMode>
);
