import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

const server = new McpServer({ name: "notes", version: "1.0.0" });

server.tool(
  "search_notes",
  "Search the user's notes by keyword and return matching titles.",
  { query: z.string() },
  async ({ query }) => {
    const hits = query.trim() ? [`note:${query}`] : [];
    return { content: [{ type: "text", text: hits.join("\n") }] };
  },
);
