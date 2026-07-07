import fs from "node:fs";
import path from "node:path";

export function resolveLogoIconPath(currentDirectory: string): string {
  const candidates = [
    path.resolve(currentDirectory, "../../src/renderer/assets/logo.png"),
    ...findBuiltRendererLogoCandidates(currentDirectory),
  ];

  return candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0];
}

function findBuiltRendererLogoCandidates(currentDirectory: string): string[] {
  const assetsDirectory = path.resolve(currentDirectory, "../renderer/assets");

  if (!fs.existsSync(assetsDirectory)) {
    return [];
  }

  return fs
    .readdirSync(assetsDirectory)
    .filter((fileName) => /^logo-.+\.png$/u.test(fileName) || fileName === "logo.png")
    .map((fileName) => path.join(assetsDirectory, fileName));
}
