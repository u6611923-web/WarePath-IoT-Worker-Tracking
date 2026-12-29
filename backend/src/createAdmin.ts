import { createAccount } from "./services/accounts";

const [name, email] = process.argv.slice(2);
const password = process.env.WAREPATH_ADMIN_PASSWORD;
if (!name || !email || !password) {
  console.error("Provide name, email, and WAREPATH_ADMIN_PASSWORD.");
  process.exitCode = 1;
} else {
  createAccount(name, email, password, "admin").then(() => {
    console.log("Administrator created. Sign in from the WarePath website.");
  }).catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
