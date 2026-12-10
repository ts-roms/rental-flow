/**
 * Where the stack under test answers. The defaults are the ports in
 * `.env.example`; set these variables when the stack runs somewhere else (for
 * example when another program on the machine already holds a port).
 */
function origin(name: string, fallback: string): string {
  return (process.env[name] ?? fallback).replace(/\/+$/, '');
}

export const WEB_ORIGIN = origin('E2E_WEB_URL', 'http://localhost:3000');
export const API_ORIGIN = origin('E2E_API_URL', 'http://localhost:4100');
export const MAIL_ORIGIN = origin('E2E_MAIL_URL', 'http://localhost:8025');

/** The versioned REST API the web app itself calls. */
export const API_V1 = `${API_ORIGIN}/api/v1`;
