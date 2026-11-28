import bcrypt from "bcryptjs";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

async function main() {
  let password = process.argv[2];

  if (!password) {
    const rl = createInterface({ input, output });
    password = await rl.question("Enter admin password to hash: ");
    rl.close();
  }

  if (!password || password.length < 8) {
    console.error("Error: Password must be at least 8 characters.");
    process.exit(1);
  }

  const hash = await bcrypt.hash(password, 12);
  console.log(`ADMIN_PASSWORD_HASH=${hash.replace(/\$/g, "\\$")}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
