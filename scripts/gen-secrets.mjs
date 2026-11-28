import { randomBytes } from "node:crypto";

const appEncryptionKey = randomBytes(32).toString("base64");
const sessionSecret = randomBytes(32).toString("base64");

console.log(`APP_ENCRYPTION_KEY=${appEncryptionKey}`);
console.log(`SESSION_SECRET=${sessionSecret}`);
