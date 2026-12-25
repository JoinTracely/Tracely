// One PDF, read away from the server's own thread (pdfRead.js starts this and ends it).
import { parentPort, workerData } from "node:worker_threads";
import { pdfText } from "./pdfText.js";

let text = "";
try { text = pdfText(workerData.bytes); } catch { /* nothing readable */ }
parentPort.postMessage(text);
