import "server-only";
import type { AgentTeam } from "./contract";
import { liveTeam } from "./live";
import { simulatedTeam } from "./simulated";

export const team = (): AgentTeam => liveTeam() ?? simulatedTeam;
