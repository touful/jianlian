import { API_BASE_URL, http } from '../api/client';

export interface McpTokenStatus {
  active: boolean; createdAt: string;
}
export interface McpTokenResponse { status: McpTokenStatus | null; token?: string | null }
export function mcpEndpoint(): string { return new URL('/mcp', API_BASE_URL || window.location.origin).href; }
export async function readMcpToken(): Promise<McpTokenResponse> { return (await http.get<McpTokenResponse>('/api/mcp-token')).data; }
export async function generateMcpToken(): Promise<McpTokenResponse> { return (await http.post<McpTokenResponse>('/api/mcp-token')).data; }
export async function revokeMcpToken(): Promise<McpTokenResponse> { return (await http.delete<McpTokenResponse>('/api/mcp-token')).data; }
export type McpClient = 'entry' | 'claude' | 'cursor' | 'vscode' | 'codex';
/** 按客户端原生配置输出；实际 Token 自动填入，仅用户复制时写剪贴板。 */
export function mcpConnectionText(token: string, client: McpClient = 'entry'): string {
  const url = mcpEndpoint(), authorization = `Bearer ${token}`;
  if (client === 'codex') return `[mcp_servers.jianlian]\nurl = ${JSON.stringify(url)}\nhttp_headers = { Authorization = ${JSON.stringify(authorization)} }`;
  const entry = { ...(client === 'cursor' ? {} : { type: 'http' }), url, headers: { Authorization: authorization } };
  const services = { jianlian: entry };
  return JSON.stringify(client === 'entry' ? services : { [client === 'vscode' ? 'servers' : 'mcpServers']: services }, null, 2);
}
