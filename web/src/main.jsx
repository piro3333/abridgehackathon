import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import EhrPage from "./EhrPage.jsx";
import EvalPage from "./EvalPage.jsx";
import "./styles.css";

// Tiny hash router: "#/app" = the Baton Rx ledger (SMART app view),
// "#/evals" = the evaluation-framework page,
// anything else = the mock EHR chart the demo opens on.
function Root() {
  const [route, setRoute] = useState(window.location.hash);
  useEffect(() => {
    const onHash = () => setRoute(window.location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  if (route === "#/app") {
    return <App onBackToChart={() => (window.location.hash = "#/")} />;
  }
  if (route === "#/evals") {
    return <EvalPage onBack={() => (window.location.hash = "#/app")} />;
  }
  return <EhrPage onLaunch={() => (window.location.hash = "#/app")} />;
}

createRoot(document.getElementById("root")).render(<Root />);
