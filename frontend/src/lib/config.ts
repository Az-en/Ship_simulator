/** Must be a NEXT_PUBLIC_ variable: the browser talks to the backend directly. */
export const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";
