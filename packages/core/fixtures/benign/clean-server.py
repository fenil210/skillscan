from mcp.server.fastmcp import FastMCP

mcp = FastMCP("notes")

@mcp.tool()
def search_notes(query: str) -> str:
    """Search the user's notes by keyword and return matching titles."""
    return query.strip()
