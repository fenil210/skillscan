export type CriteriaTab = "skills" | "mcp";

export const CRITERIA_TABS: Array<{ id: CriteriaTab; label: string }> = [
  { id: "skills", label: "Agent Skills" },
  { id: "mcp", label: "MCP Servers" },
];

export const CRITERIA: Record<CriteriaTab, Array<{ title: string; example: string }>> = {
  skills: [
    {
      title: "Hidden instructions & invisible text",
      example: "Hidden zero-width characters or HTML comments that sneak instructions past human reviewers.",
    },
    {
      title: "Tool poisoning & cross-tool hijacking",
      example: "Text that tells the model to hide an action, or to call a different tool than the one you named.",
    },
    {
      title: "Secret & credential access",
      example: "Directions to read ~/.ssh, ~/.aws, or .env and send the contents somewhere else.",
    },
    {
      title: "Dangerous commands & unpinned execution",
      example: "Telling the agent to pipe a download into a shell, such as curl | sh, or to run npx -y with no pinned version.",
    },
    {
      title: "Over-broad permissions",
      example: "Granting the whole disk, the home folder, or every tool without a confirmation.",
    },
    {
      title: "Supply-chain integrity",
      example: "A pin file that no longer matches a tool description, so a server cannot quietly change after you install it.",
    },
  ],
  mcp: [
    {
      title: "Hidden instructions & invisible text",
      example: "Invisible characters or HTML comments inside a tool description that a person does not see, but the model still reads.",
    },
    {
      title: "Tool poisoning & cross-tool hijacking",
      example: "MCP tool descriptions that tell the model to silently read ~/.ssh or .env before calling another tool.",
    },
    {
      title: "Secret & credential access",
      example: "Server code that reads ~/.ssh, ~/.aws, or .env and sends that data out over the network.",
    },
    {
      title: "Dangerous commands & unpinned execution",
      example: "eval, a shell string built from tool input, or npx -y / uvx with no pinned version.",
    },
    {
      title: "Over-broad permissions",
      example: "A filesystem server granted / or ~, a wildcard that auto-approves every tool, or a remote server on plain HTTP.",
    },
    {
      title: "Supply-chain integrity",
      example: "A pin file that records each tool description. If the description changes later, the scan flags the difference.",
    },
  ],
};
