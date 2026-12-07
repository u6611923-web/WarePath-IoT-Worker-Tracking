import "dotenv/config";

export const workerMode =
  process.env.WAREPATH_MODE === "physical" ? "physical" : "simulation";
