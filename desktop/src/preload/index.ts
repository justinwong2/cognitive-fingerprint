import { contextBridge } from "electron";

const runtimeApi = {
  status: "ready",
} as const;

contextBridge.exposeInMainWorld("cognitiveFingerprint", runtimeApi);
