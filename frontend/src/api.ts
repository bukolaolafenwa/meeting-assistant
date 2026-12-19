// Set VITE_API_URL to an empty string for a same-origin reverse proxy.
export const API_URL = (import.meta.env.VITE_API_URL ?? "http://localhost:5001").replace(/\/+$/, "");
