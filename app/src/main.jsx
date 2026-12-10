import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";

// Greppable on the served bundle — how a deploy is verified live.
window.__MUTO_BUILD = "mutoscope build 12";

createRoot(document.getElementById("root")).render(<App />);

// Offline shell — same ritual as Read Later.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
