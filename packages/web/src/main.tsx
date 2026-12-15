import "@ulticap/theme/fonts.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Routes } from "./Routes.tsx";
import "./styles.css";

// Keep components out of this file, or live reload runs createRoot twice.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Routes />
  </StrictMode>,
);
