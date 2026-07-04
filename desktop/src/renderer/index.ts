import { renderApp } from "./app";
import "./styles.css";

const root = document.getElementById("app");

if (!root) {
  throw new Error("Renderer root element #app was not found.");
}

renderApp(root);
