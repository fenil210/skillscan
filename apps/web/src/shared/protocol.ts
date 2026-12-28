export const STAGE = {
  fetchGithub: "Fetching files from GitHub…",
  fetchUrl: "Fetching the file…",
  check: "Running security checks…",
  paste: "Scanning pasted content…",
} as const;

export type PinState = "checked" | "absent" | "unreadable";
