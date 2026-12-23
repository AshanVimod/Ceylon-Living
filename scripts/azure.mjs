// Puts the site on Azure. The steps are explained in docs/architecture.md.
//   npm run azure -- check      shows what would change, and changes nothing
//   npm run azure -- create     makes the network, database, keys and storage (this starts to cost money)
//   npm run azure -- secret X   saves a key you type, for example SMTP-URL
//   npm run azure -- release    builds the package from the last commit and puts it online
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

const root = path.resolve(import.meta.dirname, "..");
const settingsFile = path.join(root, ".env.azure");
if (!fs.existsSync(settingsFile))
  stop("Copy infra/azure/settings.example to .env.azure in the main folder, and fill it in.");
process.loadEnvFile(settingsFile);

const optional = ["TESTERS", "SIGN_IN_APP_ID"];
const names = fs.readFileSync(path.join(root, "infra/azure/settings.example"), "utf8").match(/^[A-Z_]+(?==)/gm);
const missing = names.filter((name) => !process.env[name] && !optional.includes(name));
if (missing.length) stop(`Fill in .env.azure: ${missing.join(", ")}`);
const env = process.env;
const group = env.AZURE_GROUP;
const inGroup = ["--resource-group", group];

function stop(message) {
  console.error(message);
  process.exit(1);
}

/** Runs the Azure tool. On Windows it is a .cmd file, which needs a shell, so only plain arguments are allowed. */
function az(args, { show = false, fails = false } = {}) {
  const all = [...args, "--subscription", env.AZURE_SUBSCRIPTION];
  const unsafe = all.find((arg) => !/^[\w\-./:@=,\\~[\]]+$/.test(arg));
  if (unsafe) stop(`This value has characters that aren't allowed here: ${unsafe}`);
  const result = spawnSync("az", [...all, ...(show ? [] : ["--output", "json"])], {
    shell: process.platform === "win32",
    encoding: "utf8",
    stdio: ["ignore", show ? "inherit" : "pipe", fails ? "ignore" : "inherit"],
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    if (fails) return undefined;
    stop(`This step didn't work: az ${args.slice(0, 3).join(" ")}. If you aren't signed in, run: az login`);
  }
  return result.stdout?.trim() ? JSON.parse(result.stdout) : undefined;
}

/** Values go to Azure in a private file, never on the command line, where other programs could read them. */
function withFile(content, work) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ceyliving-"));
  try {
    const file = path.join(folder, "values.json");
    fs.writeFileSync(file, content, { mode: 0o600 });
    return work(file);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

function deploy(action, name, values, options) {
  const parameters = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value }]));
  const file = JSON.stringify({
    $schema: "https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#",
    contentVersion: "1.0.0.0",
    parameters,
  });
  return withFile(file, (parametersFile) =>
    az(
      ["deployment", "group", action, ...inGroup, "--name", name, "--template-file"].concat(
        path.join(root, `infra/azure/${name}.bicep`),
        ["--parameters", `@${parametersFile}`],
      ),
      options,
    ),
  );
}

async function ask(question, hidden = false) {
  const output = new Writable({ write: (text, _, done) => (hidden ? done() : process.stdout.write(text, done)) });
  if (hidden) process.stdout.write(question);
  const prompt = createInterface({ input: process.stdin, output, terminal: true });
  const answer = (await prompt.question(hidden ? "" : question)).trim();
  prompt.close();
  if (hidden) process.stdout.write("\n");
  return answer;
}

const outputs = () =>
  az(["deployment", "group", "show", ...inGroup, "--name", "base"], { fails: true })?.properties.outputs;
/** Read from the sign-in for this subscription, because the same person has another id in each directory. */
function signedInPerson() {
  const { accessToken } = az(["account", "get-access-token"]);
  return JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString()).oid;
}
const baseValues = () => ({
  ownerId: signedInPerson(),
  alertEmail: env.ALERT_EMAIL,
  monthlyBudget: Number(env.MONTHLY_BUDGET),
});
const appValues = (image, signInAppId, testers) => ({
  image,
  testers,
  signInAppId,
  turnstileSiteKey: env.TURNSTILE_SITE_KEY,
  emailFrom: env.EMAIL_FROM,
  alertEmail: env.ALERT_EMAIL,
  firstAdminEmail: env.FIRST_ADMIN_EMAIL,
  backupPublicKey: env.BACKUP_PUBLIC_KEY,
});

const [command, secretName] = process.argv.slice(2);

if (command === "check") {
  if (!az(["group", "exists", "--name", group]))
    stop(`Nothing exists yet. "create" makes ${group} in ${env.AZURE_REGION}.`);
  deploy("what-if", "base", baseValues(), { show: true });
} else if (command === "create") {
  console.log(`This makes the database, network, keys and storage in "${group}" (${env.AZURE_REGION}).`);
  console.log("It costs money every month from now on. The prices are in docs/architecture.md.");
  if ((await ask('Type "create" to go on: ')) !== "create") stop("Nothing was made.");
  az(["group", "create", "--name", group, "--location", env.AZURE_REGION]);
  const newKeys = outputs()
    ? {}
    : {
        databaseOwner: randomBytes(24).toString("hex") + "Aa1", // Azure wants capitals and numbers too
        databaseWebsite: randomBytes(24).toString("hex"),
        auth: randomBytes(48).toString("base64"),
        visitor: randomBytes(48).toString("base64"),
        bank: randomBytes(32).toString("base64"),
      };
  deploy("create", "base", { ...baseValues(), newKeys });
  console.log("Made. Next: npm run azure -- secret SMTP-URL, and the same for TURNSTILE-SECRET-KEY.");
} else if (command === "secret") {
  if (!["SMTP-URL", "TURNSTILE-SECRET-KEY"].includes(secretName)) stop("Choose SMTP-URL or TURNSTILE-SECRET-KEY.");
  const vault = outputs()?.vault.value ?? stop('Run "create" first.');
  const value = await ask(`${secretName} (you won't see it while typing): `, true);
  if (!value) stop("Nothing was saved.");
  withFile(value, (file) =>
    az(["keyvault", "secret", "set", "--vault-name", vault, "--name", secretName, "--file", file]),
  );
  console.log("Saved.");
} else if (command === "release") {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  if (git("status", "--porcelain")) stop("Commit your changes first, so it is always clear which code is online.");
  const made = outputs() ?? stop('Run "create" first.');
  const testers = (env.TESTERS ?? "").split(",").filter(Boolean);
  if (
    !testers.length &&
    (await ask('TESTERS is empty, so EVERYONE can open the site. Type "public" to go on: ')) !== "public"
  )
    stop("Nothing was changed.");
  if (testers.length && !env.SIGN_IN_APP_ID) stop("Fill in SIGN_IN_APP_ID in .env.azure.");
  const saved = az(["keyvault", "secret", "list", "--vault-name", made.vault.value]).map((secret) => secret.name);
  const absent = ["SMTP-URL", "TURNSTILE-SECRET-KEY"].filter((name) => !saved.includes(name));
  if (absent.length) stop(`Save these first: ${absent.map((name) => `npm run azure -- secret ${name}`).join(", ")}`);

  const image = `ceyliving:${git("rev-parse", "--short", "HEAD")}`;
  az(["acr", "build", "--registry", made.registry.value, "--image", image, root], { show: true });
  const done = deploy("create", "apps", appValues(image, env.SIGN_IN_APP_ID ?? "", testers));
  // A new part of the site gets its permissions a moment after its first start.
  for (const name of [made.website.value.replace("ceyliving-", "ceyliving-worker-"), made.website.value])
    az(["webapp", "restart", ...inGroup, "--name", name]);
  console.log(`Online in a few minutes: ${done.properties.outputs.website.value}`);
} else stop("Use: npm run azure -- check | create | secret <name> | release");
