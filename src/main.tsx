import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { getErrorMessage } from "./lib/errors";

window.addEventListener("unhandledrejection", (event) => {
  console.error("[unhandledrejection]", getErrorMessage(event.reason), event.reason);
});

window.addEventListener("error", (event) => {
  console.error("[window.error]", event.error || event.message);
});

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error('Root element "#root" not found');
}

createRoot(rootEl).render(<App />);
