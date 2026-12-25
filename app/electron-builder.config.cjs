// The installers. The setup follows Ringkeeper Connect's (alexyushkin/ringkeeper-connect, apps/desktop/electron-builder.config.cjs
// at 724613e0140c88de7da78da87a7fd12f5a85601e). They are signed only when a certificate is there, so anyone can build them.
//   Windows: WIN_CSC_LINK and WIN_CSC_KEY_PASSWORD (a certificate file), or Azure's signing with AZURE_TENANT_ID,
//            AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, AZURE_SIGNING_ENDPOINT, AZURE_SIGNING_ACCOUNT and AZURE_SIGNING_PROFILE
//   Mac:     CSC_LINK and CSC_KEY_PASSWORD, and to have Apple check it APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID
const env = process.env;
const has = (...names) => names.every((n) => !!env[n]);
const azure = has("AZURE_TENANT_ID", "AZURE_CLIENT_ID", "AZURE_CLIENT_SECRET", "AZURE_SIGNING_ENDPOINT", "AZURE_SIGNING_ACCOUNT", "AZURE_SIGNING_PROFILE");
const mac = has("CSC_LINK");

const { existsSync } = require("node:fs");
const { join } = require("node:path");
const { Arch } = require("electron-builder");

/** @type {import("electron-builder").Configuration} */
module.exports = {
  appId: "com.ringkeeper.agents",
  productName: "Ringkeeper Agents",
  copyright: "Copyright © 2026 Alexey Yushkin",
  directories: { output: "release", buildResources: "icons" },
  // Everything the app needs is in dist/, so nothing of node_modules comes along.
  files: ["dist/**/*", "icons/tray-*.png", "icons/app.ico", "package.json", "!node_modules/**/*"],
  // The helper runs as it is in this repo, on its own Node.
  extraResources: [
    { from: "node/${platform}-${arch}", to: "node", filter: ["**/*", "!.sha256"] },
    { from: "../helper/src", to: "helper/src" },
    { from: "../helper/package.json", to: "helper/package.json" },
    { from: "../home/src/shared", to: "home/src/shared" },
    { from: "../home/public/pdf", to: "home/public/pdf" },
    { from: "../home/package.json", to: "home/package.json" },
    { from: "../LICENSE", to: "LICENSE.txt" },
  ],
  // A missing folder would only be a warning, and the app would come without its Node.
  beforePack: ({ electronPlatformName, arch }) => {
    const node = join(__dirname, "node", `${electronPlatformName}-${Arch[arch]}`);
    if (!existsSync(node)) throw new Error(`${node} isn't there. Run: npm run node -- ${electronPlatformName}-${Arch[arch]}`);
  },
  asar: true,
  electronLanguages: ["en-US"],
  // What the app doesn't need is off, so another program can't use the app as its own.
  electronFuses: {
    runAsNode: false,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    grantFileProtocolExtraPrivileges: false,
  },
  // Where an installed app looks for a newer version. Nothing is sent there by building: every script here says --publish never.
  // TEST_FEED is for tests only: a made-up place for releases on the same computer.
  publish: env.TEST_FEED ? { provider: "generic", url: env.TEST_FEED } : { provider: "github", owner: "alexyushkin", repo: "ringkeeper-agents" },

  win: {
    target: [{ target: "nsis", arch: ["x64"] }],
    icon: "icons/app.ico",
    ...(azure ? { azureSignOptions: { publisherName: env.WIN_PUBLISHER_NAME || "Alexey Yushkin", endpoint: env.AZURE_SIGNING_ENDPOINT, codeSigningAccountName: env.AZURE_SIGNING_ACCOUNT, certificateProfileName: env.AZURE_SIGNING_PROFILE } } : {}),
  },
  // For this user only, so it needs no administrator.
  nsis: {
    oneClick: true, perMachine: false, runAfterFinish: true, createDesktopShortcut: false, createStartMenuShortcut: true, shortcutName: "Ringkeeper Agents",
    include: "installer.nsh", artifactName: "Ringkeeper-Agents-Setup-${version}.${ext}", deleteAppDataOnUninstall: false,
  },

  mac: {
    // Both kinds of Mac: --arm64 --x64.
    target: ["dmg", "zip"],
    category: "public.app-category.productivity",
    icon: "../brand/ico/app.icns",
    // Only in the menu bar, like the tray on Windows.
    extendInfo: { LSUIElement: true },
    hardenedRuntime: mac,
    gatekeeperAssess: false,
    entitlements: "mac.plist",
    entitlementsInherit: "mac.plist",
    // Without a certificate it is only marked as whole, which Apple's own chips insist on.
    ...(mac ? {} : { identity: "-" }),
    notarize: mac && has("APPLE_ID", "APPLE_APP_SPECIFIC_PASSWORD", "APPLE_TEAM_ID"),
    artifactName: "Ringkeeper-Agents-${version}-${arch}-mac.${ext}",
  },
  dmg: { artifactName: "Ringkeeper-Agents-${version}-${arch}.${ext}" },
};
