import "dotenv/config";

import { loadEnvs } from "./envs";

// Puente temporal hasta completar la inyección de dependencias (#15):
// solo este módulo lee process.env y lo valida.
export const envs = loadEnvs();
