// Cloudflare Pages Function: passes /api/* to the FastAPI backend (../server), so the site and
// the API share one address, as with the Vite proxy in development.
// Set BACKEND_URL (e.g. https://your-server.example.com) in the Pages project's variables.
export async function onRequest({ request, env }) {
  if (!env.BACKEND_URL) {
    return Response.json({ detail: "Buddy's server isn't connected yet." }, { status: 503 });
  }
  const { pathname, search } = new URL(request.url);
  try {
    return await fetch(new Request(new URL(pathname + search, env.BACKEND_URL), request));
  } catch {
    return Response.json({ detail: "Buddy's server can't be reached right now." }, { status: 502 });
  }
}
