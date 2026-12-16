import { startShell } from "./shell.js";
import { startOffline } from "./offline.js";
import { utilities } from "../utilities/registry.js";

startShell(utilities, startOffline());
