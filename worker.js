export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/config" && request.method === "GET") {
      const supabaseUrl = String(env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");
      const supabaseAnonKey = String(env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || "").trim();
      const configured = Boolean(supabaseUrl && supabaseAnonKey);

      return new Response(
        JSON.stringify({
          configured,
          supabaseUrl: configured ? supabaseUrl : "",
          supabaseAnonKey: configured ? supabaseAnonKey : "",
          plannerUrl: "https://p.phicloud.ir"
        }),
        {
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=300",
            "X-Content-Type-Options": "nosniff"
          }
        }
      );
    }

    return env.ASSETS.fetch(request);
  }
};
