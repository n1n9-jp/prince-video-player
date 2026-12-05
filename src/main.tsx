import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/base.css";
import "./styles/topbar.css";
import "./styles/layout.css";
import "./styles/player.css";
import "./styles/playlist.css";
import "./styles/library.css";
import "./styles/tags.css";
import "./styles/browse.css";
import "./styles/responsive.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root が見つかりません");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
