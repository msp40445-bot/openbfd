/**
 * OpenBFD Frontend Entry Point
 *
 * Modern, clean AI assistant interface built with Lit web components.
 * No framework bloat - just fast, native web components.
 */

import "./styles/global.css";
import "./components/app-shell.js";

const app = document.getElementById("app");
if (app) {
  app.innerHTML = "<openbfd-app></openbfd-app>";
}
