import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import EhrPage from "./EhrPage.jsx";
import "./styles.css";

// Tiny hash router: "#/app" = the Ownership Ledger (SMART app view),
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
  return <EhrPage onLaunch={() => (window.location.hash = "#/app")} />;
}

createRoot(document.getElementById("root")).render(<Root />);
